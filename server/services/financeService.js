import mongoose from "mongoose";
import {
  ExpenseCategory,
  MonthlyFinancialPeriod,
  FinancialTransaction,
  PiggyBank,
  PiggyBankTransaction,
  RecurringCostTemplate,
} from "../models/Finance.js";
import { SavingsDeposit } from "../models/SavingsDeposit.js";
import { Reward, SavingsEntry } from "../models/Reward.js";
import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_PIGGY_BANKS,
  computeMonthlyFinanceSummary,
  getKolkataMonthKey,
  getKolkataTodayKey,
  isValidDateKey,
  isValidMonthKey,
  roundMoney,
} from "./financeEngine.js";

function slugify(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
}

/**
 * Runs work inside a MongoDB transaction when supported (Atlas / replica set)
 * and falls back gracefully on standalone Mongo instances.
 */
async function runWithOptionalTransaction(work) {
  let session = null;
  try {
    session = await mongoose.startSession();
    let out;
    await session.withTransaction(async () => {
      out = await work(session);
    });
    return out;
  } catch (err) {
    const msg = String(err?.message || "");
    if (
      msg.includes("Transaction numbers are only allowed") ||
      msg.includes("not supported") ||
      msg.includes("sessions are not supported")
    ) {
      return work(null);
    }
    throw err;
  } finally {
    if (session) {
      await session.endSession().catch(() => {});
    }
  }
}

export async function ensureUserCategories(userId) {
  const existing = await ExpenseCategory.find({ userId }).sort({ order: 1, name: 1 });
  const existingSlugs = new Set(existing.map((c) => c.slug));
  const missing = DEFAULT_EXPENSE_CATEGORIES.filter((d) => !existingSlugs.has(d.slug));

  if (missing.length > 0) {
    try {
      await ExpenseCategory.insertMany(
        missing.map((d) => ({
          userId,
          slug: d.slug,
          name: d.name,
          description: d.description,
          emoji: d.emoji,
          defaultBudgetINR: 0,
          isDefault: true,
          order: d.order,
        })),
        { ordered: false },
      );
    } catch (err) {
      if (err?.code !== 11000) throw err;
    }
    return ExpenseCategory.find({ userId }).sort({ order: 1, name: 1 }).lean();
  }
  return existing.map((c) => c.toObject());
}

export async function ensureGymTemplate(userId) {
  return RecurringCostTemplate.findOneAndUpdate(
    { userId, slug: "gym-fee" },
    {
      $setOnInsert: {
        userId,
        slug: "gym-fee",
        name: "Gym Membership",
        amount: 800,
        categorySlug: "gym",
        paymentMethod: "Cash",
        description: "Monthly gym membership fee (configurable amount)",
        isActive: true,
      },
    },
    { upsert: true, new: true },
  );
}

export async function ensureUserPiggyBanksAndMigrate(userId, session = null) {
  const todayKey = getKolkataTodayKey();

  // 1. Ensure the 3 independent default Piggy Banks exist idempotently
  for (const def of DEFAULT_PIGGY_BANKS) {
    await PiggyBank.findOneAndUpdate(
      { userId, slug: def.slug },
      {
        $setOnInsert: {
          userId,
          slug: def.slug,
          name: def.name,
          description: def.description,
          emoji: def.emoji,
          targetAmount: def.targetAmount,
          currentBalance: 0,
          createdDate: todayKey,
          status: "active",
          isDefault: true,
          isLegacyUnassigned: false,
          order: def.order,
        },
      },
      { upsert: true, new: true, ...(session ? { session } : {}) },
    );
  }

  // 2. Idempotently migrate historical Rewards savings deposits into a Legacy Unassigned Piggy Bank
  const legacyDeposits = await SavingsDeposit.find({ userId })
    .sort({ dateKey: 1, serialNumber: 1 })
    .lean()
    .session(session || null);
  const legacyEntries = await SavingsEntry.find({ userId })
    .lean()
    .session(session || null);

  const candidates = [];
  for (const dep of legacyDeposits) {
    const amt = Number(dep.amount || 0);
    if (amt > 0) {
      candidates.push({
        legacyDepositId: `sd:${String(dep._id)}`,
        amount: amt,
        dateKey: isValidDateKey(dep.dateKey)
          ? dep.dateKey
          : getKolkataTodayKey(new Date(dep.date || Date.now())),
        note: dep.message || "Migrated from historical Rewards savings",
        source: dep.source || "legacy-rewards-savings",
      });
    }
  }

  // Also preserve any SavingsEntry contributions that weren't in SavingsDeposit yet
  if (legacyDeposits.length === 0 && legacyEntries.length > 0) {
    for (const entry of legacyEntries) {
      for (let i = 0; i < (entry.contributions || []).length; i += 1) {
        const c = entry.contributions[i];
        const amt = Number(c.amount || 0);
        if (amt <= 0) continue;
        const dk = isValidDateKey(c.date) ? c.date : todayKey;
        candidates.push({
          legacyDepositId: `se:${String(c._id || `${entry._id}-${i}`)}`,
          amount: amt,
          dateKey: dk,
          note: c.note || "Migrated from historical savings contribution",
          source: c.source || "legacy-rewards-savings",
        });
      }
    }
  }

  if (candidates.length > 0) {
    const legacyBank = await PiggyBank.findOneAndUpdate(
      { userId, slug: "legacy-savings" },
      {
        $setOnInsert: {
          userId,
          slug: "legacy-savings",
          name: "Legacy Rewards Savings (Unassigned)",
          description:
            "Preserved historical savings from the previous Rewards system. Allocate funds anytime to Friends Trip, Solo Trip, or Girlfriend Trip.",
          emoji: "🪙",
          targetAmount: 0,
          currentBalance: 0,
          createdDate: todayKey,
          status: "legacy",
          isDefault: false,
          isLegacyUnassigned: true,
          order: 99,
        },
      },
      { upsert: true, new: true, ...(session ? { session } : {}) },
    );

    let addedBalance = 0;
    for (const item of candidates) {
      const exists = await PiggyBankTransaction.exists({
        userId,
        legacyDepositId: item.legacyDepositId,
      }).session(session || null);
      if (exists) continue;

      await PiggyBankTransaction.create(
        [
          {
            userId,
            piggyBankId: legacyBank._id,
            monthKey: item.dateKey.slice(0, 7),
            type: "migration",
            amount: item.amount,
            dateKey: item.dateKey,
            note: item.note,
            source: item.source,
            reason: "Idempotent migration from legacy Rewards module",
            returnToSpendable: false,
            legacyDepositId: item.legacyDepositId,
          },
        ],
        session ? { session } : {},
      );
      addedBalance += item.amount;
    }

    if (addedBalance > 0) {
      await PiggyBank.updateOne(
        { _id: legacyBank._id },
        {
          $inc: { currentBalance: roundMoney(addedBalance) },
          $max: { targetAmount: roundMoney(legacyBank.currentBalance + addedBalance) },
        },
        session ? { session } : {},
      );
    }
  }

  return PiggyBank.find({ userId })
    .sort({ order: 1, createdAt: 1 })
    .lean()
    .session(session || null);
}

export async function ensureMonthlyPeriod(userId, monthKey) {
  if (!isValidMonthKey(monthKey)) {
    throw Object.assign(new Error(`Invalid month key "${monthKey}". Expected YYYY-MM.`), {
      status: 400,
    });
  }

  const existing = await MonthlyFinancialPeriod.findOne({ userId, monthKey });
  if (existing) return existing;

  const [categories, gymTemplate, priorPeriod] = await Promise.all([
    ensureUserCategories(userId),
    ensureGymTemplate(userId),
    MonthlyFinancialPeriod.findOne({ userId, monthKey: { $lt: monthKey } })
      .sort({ monthKey: -1 })
      .lean(),
  ]);

  // Carry forward prior period's budget structure if present, else category defaults (all 0 until set)
  const priorBudgetMap = new Map(
    (priorPeriod?.categoryBudgets || []).map((b) => [b.categorySlug, b]),
  );

  const initialBudgets = categories
    .filter((c) => !c.isArchived)
    .map((c) => {
      const prior = priorBudgetMap.get(c.slug);
      return {
        categorySlug: c.slug,
        categoryName: c.name,
        allocatedBudget: prior ? Number(prior.allocatedBudget || 0) : Number(c.defaultBudgetINR || 0),
        description: prior?.description ?? c.description ?? "",
      };
    });

  try {
    return await MonthlyFinancialPeriod.findOneAndUpdate(
      { userId, monthKey },
      {
        $setOnInsert: {
          userId,
          monthKey,
          cycleStartDate: `${monthKey}-01`,
          incomeEntries: [],
          categoryBudgets: initialBudgets,
          gymFeeStatus: {
            amount: Number(gymTemplate?.amount ?? 800),
            isPaid: false,
            paidDate: null,
            paymentMethod: gymTemplate?.paymentMethod || "Cash",
            note: "",
            transactionId: null,
          },
        },
      },
      { upsert: true, new: true },
    );
  } catch (err) {
    if (err?.code === 11000) {
      return MonthlyFinancialPeriod.findOne({ userId, monthKey });
    }
    throw err;
  }
}

export async function getMonthlyFinanceSummary(userId, monthKey = getKolkataMonthKey()) {
  const [period, categories, piggyBanks] = await Promise.all([
    ensureMonthlyPeriod(userId, monthKey),
    ensureUserCategories(userId),
    ensureUserPiggyBanksAndMigrate(userId),
  ]);

  const [transactions, recentTransactions, legacyRewardsCount] = await Promise.all([
    FinancialTransaction.find({ userId, monthKey }).sort({ dateKey: -1, time: -1, createdAt: -1 }).lean(),
    FinancialTransaction.find({ userId, monthKey })
      .sort({ dateKey: -1, time: -1, createdAt: -1 })
      .limit(20)
      .lean(),
    Reward.countDocuments({ userId, isUnlocked: true }),
  ]);

  const summary = computeMonthlyFinanceSummary({
    monthKey,
    period: period.toObject(),
    categories,
    transactions,
    piggyBanks,
  });

  // Hide empty legacy piggy bank unless it actually has preserved funds or history
  summary.piggyBanks = summary.piggyBanks.filter(
    (pb) => !pb.isLegacyUnassigned || pb.currentBalance > 0,
  );
  summary.recentTransactions = recentTransactions;
  summary.legacyRewardsPreservedCount = legacyRewardsCount;
  return summary;
}

export async function recordIncomeEntry(userId, payload, opId = null) {
  const amount = Number(payload.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw Object.assign(new Error("Income amount must be greater than ₹0."), { status: 400 });
  }
  const receivedDate = payload.receivedDate || `${getKolkataMonthKey()}-01`;
  if (!isValidDateKey(receivedDate)) {
    throw Object.assign(new Error("Valid received date (YYYY-MM-DD) is required."), { status: 400 });
  }
  const monthKey = isValidMonthKey(payload.monthKey)
    ? payload.monthKey
    : receivedDate.slice(0, 7);
  const description = String(payload.description || "Monthly allowance").trim().slice(0, 200);

  return runWithOptionalTransaction(async (session) => {
    const period = await ensureMonthlyPeriod(userId, monthKey);
    if (opId) {
      const existingIncome = period.incomeEntries.find((e) => e.operationId === opId);
      if (existingIncome) {
        return { duplicate: true, incomeEntry: existingIncome, monthKey };
      }
      const existingTx = await FinancialTransaction.findOne({ userId, operationId: opId }).session(
        session,
      );
      if (existingTx) {
        return { duplicate: true, transaction: existingTx, monthKey };
      }
    }

    const entryId = new mongoose.Types.ObjectId();
    await MonthlyFinancialPeriod.updateOne(
      { _id: period._id, userId },
      {
        $push: {
          incomeEntries: {
            _id: entryId,
            amount: roundMoney(amount),
            receivedDate,
            description,
            operationId: opId || null,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        },
      },
      session ? { session } : {},
    );

    await FinancialTransaction.create(
      [
        {
          userId,
          monthKey,
          type: "income",
          amount: roundMoney(amount),
          categorySlug: "income",
          categoryName: "Monthly Income",
          dateKey: receivedDate,
          description,
          paymentMethod: payload.paymentMethod || "Bank Transfer",
          source: String(entryId),
          operationId: opId || undefined,
        },
      ],
      session ? { session } : {},
    );

    return { duplicate: false, entryId, monthKey };
  });
}

export async function updateIncomeEntry(userId, incomeId, payload) {
  const amount = Number(payload.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw Object.assign(new Error("Income amount must be greater than ₹0."), { status: 400 });
  }
  const period = await MonthlyFinancialPeriod.findOne({
    userId,
    "incomeEntries._id": incomeId,
  });
  if (!period) {
    throw Object.assign(new Error("Income entry not found."), { status: 404 });
  }
  const entry = period.incomeEntries.id(incomeId);
  entry.amount = roundMoney(amount);
  if (payload.receivedDate && isValidDateKey(payload.receivedDate)) {
    entry.receivedDate = payload.receivedDate;
  }
  if (payload.description !== undefined) {
    entry.description = String(payload.description).trim().slice(0, 200);
  }
  entry.updatedAt = new Date();
  await period.save();

  await FinancialTransaction.updateOne(
    { userId, type: "income", source: String(incomeId) },
    {
      $set: {
        amount: entry.amount,
        dateKey: entry.receivedDate,
        description: entry.description,
      },
    },
  );
  return { monthKey: period.monthKey, entry };
}

export async function deleteIncomeEntry(userId, incomeId) {
  const period = await MonthlyFinancialPeriod.findOne({
    userId,
    "incomeEntries._id": incomeId,
  });
  if (!period) {
    throw Object.assign(new Error("Income entry not found."), { status: 404 });
  }
  const removed = period.incomeEntries.id(incomeId);
  const removedAmt = removed.amount;
  const removedDesc = removed.description;
  period.incomeEntries.pull({ _id: incomeId });
  await period.save();

  await FinancialTransaction.updateOne(
    { userId, type: "income", source: String(incomeId) },
    { $set: { isReversed: true } },
  );
  await FinancialTransaction.create({
    userId,
    monthKey: period.monthKey,
    type: "reversal",
    amount: removedAmt,
    categorySlug: "income",
    categoryName: "Income Correction",
    dateKey: getKolkataTodayKey(),
    description: `Income correction: removed "${removedDesc}" (₹${removedAmt})`,
    paymentMethod: "Other",
  });
  return { monthKey: period.monthKey };
}

export async function createOrUpdateExpense(userId, payload, { expenseId = null, opId = null } = {}) {
  const amount = Number(payload.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw Object.assign(new Error("Expense amount must be greater than ₹0."), { status: 400 });
  }
  const dateKey = payload.dateKey || getKolkataTodayKey();
  if (!isValidDateKey(dateKey)) {
    throw Object.assign(new Error("Valid transaction date (YYYY-MM-DD) is required."), { status: 400 });
  }
  const monthKey = dateKey.slice(0, 7);
  await ensureMonthlyPeriod(userId, monthKey);
  const categories = await ensureUserCategories(userId);

  const requestedSlug = slugify(payload.categorySlug || "other") || "other";
  const matchedCat = categories.find((c) => c.slug === requestedSlug) || {
    slug: requestedSlug,
    name: payload.categoryName || requestedSlug,
  };

  if (opId && !expenseId) {
    const existing = await FinancialTransaction.findOne({ userId, operationId: opId });
    if (existing) return { duplicate: true, transaction: existing };
  }

  const cleanTags = Array.isArray(payload.tags)
    ? payload.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8)
    : typeof payload.tags === "string"
      ? payload.tags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean)
          .slice(0, 8)
      : [];

  if (expenseId) {
    const tx = await FinancialTransaction.findOne({ _id: expenseId, userId, type: "expense" });
    if (!tx) throw Object.assign(new Error("Expense transaction not found."), { status: 404 });

    tx.amount = roundMoney(amount);
    tx.dateKey = dateKey;
    tx.monthKey = monthKey;
    tx.time = String(payload.time || "").trim().slice(0, 10);
    tx.categorySlug = matchedCat.slug;
    tx.categoryName = matchedCat.name;
    tx.description = String(payload.description || "").trim().slice(0, 240);
    tx.merchant = String(payload.merchant || "").trim().slice(0, 120);
    tx.paymentMethod = payload.paymentMethod || tx.paymentMethod || "Cash";
    tx.tags = cleanTags;
    await tx.save();
    return { duplicate: false, transaction: tx };
  }

  const created = await FinancialTransaction.create({
    userId,
    monthKey,
    type: "expense",
    amount: roundMoney(amount),
    categorySlug: matchedCat.slug,
    categoryName: matchedCat.name,
    dateKey,
    time: String(payload.time || "").trim().slice(0, 10),
    description: String(payload.description || "").trim().slice(0, 240),
    merchant: String(payload.merchant || "").trim().slice(0, 120),
    paymentMethod: payload.paymentMethod || "Cash",
    tags: cleanTags,
    source: "manual",
    operationId: opId || undefined,
  });
  return { duplicate: false, transaction: created };
}

export async function reverseOrDeleteExpense(userId, expenseId, reason = "User correction / reversal") {
  return runWithOptionalTransaction(async (session) => {
    const tx = await FinancialTransaction.findOne({ _id: expenseId, userId }).session(session);
    if (!tx) throw Object.assign(new Error("Transaction not found."), { status: 404 });
    if (tx.isReversed) return { alreadyReversed: true, transaction: tx };

    const [reversalTx] = await FinancialTransaction.create(
      [
        {
          userId,
          monthKey: tx.monthKey,
          type: "reversal",
          amount: tx.amount,
          categorySlug: tx.categorySlug,
          categoryName: tx.categoryName,
          dateKey: getKolkataTodayKey(),
          description: `Reversal (${reason}): ${tx.description || tx.categoryName} (₹${tx.amount})`,
          paymentMethod: tx.paymentMethod || "Cash",
          reversesTxId: tx._id,
        },
      ],
      session ? { session } : {},
    );

    tx.isReversed = true;
    tx.reversedByTxId = reversalTx._id;
    await tx.save(session ? { session } : undefined);

    if (tx.isGymFee) {
      await MonthlyFinancialPeriod.updateOne(
        { userId, monthKey: tx.monthKey, "gymFeeStatus.transactionId": tx._id },
        {
          $set: {
            "gymFeeStatus.isPaid": false,
            "gymFeeStatus.paidDate": null,
            "gymFeeStatus.transactionId": null,
            "gymFeeStatus.note": `Reversed: ${reason}`,
          },
        },
        session ? { session } : {},
      );
    }

    return { alreadyReversed: false, transaction: tx, reversal: reversalTx };
  });
}

export async function updateGymConfig(userId, { monthKey = getKolkataMonthKey(), amount, paymentMethod, note }) {
  const cleanAmount = Number(amount);
  if (!Number.isFinite(cleanAmount) || cleanAmount < 0) {
    throw Object.assign(new Error("Gym fee amount must be ₹0 or greater."), { status: 400 });
  }
  const tpl = await RecurringCostTemplate.findOneAndUpdate(
    { userId, slug: "gym-fee" },
    {
      $set: {
        amount: roundMoney(cleanAmount),
        ...(paymentMethod ? { paymentMethod } : {}),
        ...(note !== undefined ? { description: String(note).trim().slice(0, 200) } : {}),
      },
    },
    { upsert: true, new: true },
  );
  await ensureMonthlyPeriod(userId, monthKey);
  await MonthlyFinancialPeriod.updateOne(
    { userId, monthKey, "gymFeeStatus.isPaid": false },
    {
      $set: {
        "gymFeeStatus.amount": roundMoney(cleanAmount),
        ...(paymentMethod ? { "gymFeeStatus.paymentMethod": paymentMethod } : {}),
      },
    },
  );
  return tpl;
}

export async function payGymFeeForMonth(userId, payload, opId = null) {
  const monthKey = isValidMonthKey(payload.monthKey) ? payload.monthKey : getKolkataMonthKey();
  const paidDate = payload.paidDate || getKolkataTodayKey();
  if (!isValidDateKey(paidDate)) {
    throw Object.assign(new Error("Valid payment date is required."), { status: 400 });
  }
  const paymentMethod = payload.paymentMethod || "Cash";
  const note = String(payload.note || "Monthly Gym Membership fee").trim().slice(0, 200);

  return runWithOptionalTransaction(async (session) => {
    const period = await ensureMonthlyPeriod(userId, monthKey);
    const tpl = await ensureGymTemplate(userId);

    const amount = Number(
      payload.amount !== undefined ? payload.amount : period.gymFeeStatus?.amount ?? tpl.amount ?? 800,
    );
    if (!Number.isFinite(amount) || amount <= 0) {
      throw Object.assign(new Error("Gym fee amount must be greater than ₹0."), { status: 400 });
    }

    // Prevent duplicate gym payment in the same month
    if (period.gymFeeStatus?.isPaid && period.gymFeeStatus?.transactionId) {
      const existing = await FinancialTransaction.findOne({
        _id: period.gymFeeStatus.transactionId,
        userId,
        isReversed: false,
      }).session(session);
      if (existing) {
        return { duplicate: true, transaction: existing, gymFeeStatus: period.gymFeeStatus };
      }
    }

    const opKey = opId || `gym-pay-${monthKey}-${userId}`;
    const existingByOp = await FinancialTransaction.findOne({
      userId,
      operationId: opKey,
      isReversed: false,
    }).session(session);
    if (existingByOp) {
      return { duplicate: true, transaction: existingByOp, gymFeeStatus: period.gymFeeStatus };
    }

    const [createdTx] = await FinancialTransaction.create(
      [
        {
          userId,
          monthKey,
          type: "expense",
          amount: roundMoney(amount),
          categorySlug: "gym",
          categoryName: "Gym",
          dateKey: paidDate,
          description: note,
          merchant: "Gym Membership",
          paymentMethod,
          isGymFee: true,
          source: "recurring-gym",
          operationId: opKey,
        },
      ],
      session ? { session } : {},
    );

    const nextGymStatus = {
      amount: roundMoney(amount),
      isPaid: true,
      paidDate,
      paymentMethod,
      note,
      transactionId: createdTx._id,
    };

    await MonthlyFinancialPeriod.updateOne(
      { _id: period._id, userId },
      { $set: { gymFeeStatus: nextGymStatus } },
      session ? { session } : {},
    );
    await RecurringCostTemplate.updateOne(
      { userId, slug: "gym-fee" },
      { $set: { amount: roundMoney(amount), paymentMethod } },
      session ? { session } : {},
    );

    return { duplicate: false, transaction: createdTx, gymFeeStatus: nextGymStatus };
  });
}

export async function reverseGymFeeForMonth(userId, { monthKey = getKolkataMonthKey(), reason = "Correction requested by user" }) {
  const period = await ensureMonthlyPeriod(userId, monthKey);
  if (!period.gymFeeStatus?.isPaid || !period.gymFeeStatus?.transactionId) {
    throw Object.assign(new Error("Gym fee is not currently marked paid for this month."), {
      status: 400,
    });
  }
  return reverseOrDeleteExpense(userId, period.gymFeeStatus.transactionId, reason);
}

export async function depositToPiggyBank(userId, piggyBankId, payload, opId = null) {
  const amount = Number(payload.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw Object.assign(new Error("Deposit amount must be greater than ₹0."), { status: 400 });
  }
  const dateKey = payload.dateKey || getKolkataTodayKey();
  if (!isValidDateKey(dateKey)) {
    throw Object.assign(new Error("Valid deposit date (YYYY-MM-DD) is required."), { status: 400 });
  }
  const monthKey = dateKey.slice(0, 7);
  await ensureMonthlyPeriod(userId, monthKey);

  return runWithOptionalTransaction(async (session) => {
    if (opId) {
      const existingPbTx = await PiggyBankTransaction.findOne({ userId, operationId: opId }).session(
        session,
      );
      if (existingPbTx) {
        const bank = await PiggyBank.findOne({ _id: existingPbTx.piggyBankId, userId }).session(session);
        return { duplicate: true, piggyBank: bank, piggyBankTransaction: existingPbTx };
      }
    }

    const bank = await PiggyBank.findOne({ _id: piggyBankId, userId }).session(session);
    if (!bank) throw Object.assign(new Error("Piggy bank not found."), { status: 404 });

    const note = String(payload.note || "").trim().slice(0, 200);
    const source = String(payload.source || "monthly-balance").trim().slice(0, 80);

    const [finTx] = await FinancialTransaction.create(
      [
        {
          userId,
          monthKey,
          type: "savings_deposit",
          amount: roundMoney(amount),
          categorySlug: "savings",
          categoryName: `Piggy Bank · ${bank.name}`,
          dateKey,
          description: note || `Saved into ${bank.name}`,
          merchant: bank.name,
          paymentMethod: payload.paymentMethod || "Cash",
          piggyBankId: bank._id,
          source,
          operationId: opId ? `fin-${opId}` : undefined,
        },
      ],
      session ? { session } : {},
    );

    const [pbTx] = await PiggyBankTransaction.create(
      [
        {
          userId,
          piggyBankId: bank._id,
          monthKey,
          type: "deposit",
          amount: roundMoney(amount),
          dateKey,
          note,
          source,
          financialTransactionId: finTx._id,
          operationId: opId || undefined,
        },
      ],
      session ? { session } : {},
    );

    const nextBalance = roundMoney((bank.currentBalance || 0) + amount);
    bank.currentBalance = nextBalance;
    if (bank.targetAmount > 0 && nextBalance >= bank.targetAmount && bank.status === "active") {
      bank.status = "completed";
    }
    await bank.save(session ? { session } : undefined);

    return { duplicate: false, piggyBank: bank, piggyBankTransaction: pbTx, financialTransaction: finTx };
  });
}

export async function withdrawFromPiggyBank(userId, piggyBankId, payload, opId = null) {
  const amount = Number(payload.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw Object.assign(new Error("Withdrawal amount must be greater than ₹0."), { status: 400 });
  }
  const dateKey = payload.dateKey || getKolkataTodayKey();
  if (!isValidDateKey(dateKey)) {
    throw Object.assign(new Error("Valid withdrawal date (YYYY-MM-DD) is required."), { status: 400 });
  }
  const reason = String(payload.reason || "").trim().slice(0, 200);
  if (!reason) {
    throw Object.assign(new Error("Please provide a brief reason for withdrawing from this piggy bank."), {
      status: 400,
    });
  }
  const returnToSpendable = Boolean(payload.returnToSpendable);
  const monthKey = dateKey.slice(0, 7);
  await ensureMonthlyPeriod(userId, monthKey);

  return runWithOptionalTransaction(async (session) => {
    if (opId) {
      const existingPbTx = await PiggyBankTransaction.findOne({ userId, operationId: opId }).session(
        session,
      );
      if (existingPbTx) {
        const bank = await PiggyBank.findOne({ _id: existingPbTx.piggyBankId, userId }).session(session);
        return { duplicate: true, piggyBank: bank, piggyBankTransaction: existingPbTx };
      }
    }

    const bank = await PiggyBank.findOne({ _id: piggyBankId, userId }).session(session);
    if (!bank) throw Object.assign(new Error("Piggy bank not found."), { status: 404 });
    if (amount > bank.currentBalance) {
      throw Object.assign(
        new Error(`Insufficient piggy bank balance (₹${bank.currentBalance} available).`),
        { status: 400 },
      );
    }

    const [finTx] = await FinancialTransaction.create(
      [
        {
          userId,
          monthKey,
          type: "savings_withdrawal",
          amount: roundMoney(amount),
          categorySlug: "savings",
          categoryName: `Piggy Bank · ${bank.name}`,
          dateKey,
          description: `Withdrawal from ${bank.name}: ${reason}`,
          merchant: bank.name,
          paymentMethod: "Cash",
          piggyBankId: bank._id,
          returnToSpendable,
          source: returnToSpendable ? "returned-to-spendable" : "goal-spend",
          operationId: opId ? `fin-${opId}` : undefined,
        },
      ],
      session ? { session } : {},
    );

    const [pbTx] = await PiggyBankTransaction.create(
      [
        {
          userId,
          piggyBankId: bank._id,
          monthKey,
          type: "withdrawal",
          amount: roundMoney(amount),
          dateKey,
          note: reason,
          reason,
          returnToSpendable,
          financialTransactionId: finTx._id,
          operationId: opId || undefined,
        },
      ],
      session ? { session } : {},
    );

    bank.currentBalance = roundMoney(Math.max(0, (bank.currentBalance || 0) - amount));
    if (bank.targetAmount > 0 && bank.currentBalance < bank.targetAmount && bank.status === "completed") {
      bank.status = "active";
    }
    await bank.save(session ? { session } : undefined);

    return { duplicate: false, piggyBank: bank, piggyBankTransaction: pbTx, financialTransaction: finTx };
  });
}

export async function allocateLegacySavingsToPiggyBank(userId, targetPiggyBankId, amount) {
  const numAmt = Number(amount);
  if (!Number.isFinite(numAmt) || numAmt <= 0) {
    throw Object.assign(new Error("Allocation amount must be greater than ₹0."), { status: 400 });
  }
  const todayKey = getKolkataTodayKey();

  return runWithOptionalTransaction(async (session) => {
    const legacy = await PiggyBank.findOne({ userId, isLegacyUnassigned: true }).session(session);
    const target = await PiggyBank.findOne({ _id: targetPiggyBankId, userId }).session(session);
    if (!legacy || !target) {
      throw Object.assign(new Error("Source or target piggy bank not found."), { status: 404 });
    }
    if (String(legacy._id) === String(target._id)) {
      throw Object.assign(new Error("Select one of your active piggy banks as the destination."), {
        status: 400,
      });
    }
    if (numAmt > legacy.currentBalance) {
      throw Object.assign(
        new Error(`Only ₹${legacy.currentBalance} remains in Legacy Rewards Savings.`),
        { status: 400 },
      );
    }

    legacy.currentBalance = roundMoney(legacy.currentBalance - numAmt);
    await legacy.save(session ? { session } : undefined);

    target.currentBalance = roundMoney((target.currentBalance || 0) + numAmt);
    if (target.targetAmount > 0 && target.currentBalance >= target.targetAmount && target.status === "active") {
      target.status = "completed";
    }
    await target.save(session ? { session } : undefined);

    await PiggyBankTransaction.create(
      [
        {
          userId,
          piggyBankId: legacy._id,
          monthKey: todayKey.slice(0, 7),
          type: "withdrawal",
          amount: roundMoney(numAmt),
          dateKey: todayKey,
          reason: `Allocated to ${target.name}`,
          note: `Allocated ₹${roundMoney(numAmt)} into ${target.name}`,
          returnToSpendable: false,
        },
        {
          userId,
          piggyBankId: target._id,
          monthKey: todayKey.slice(0, 7),
          type: "migration",
          amount: roundMoney(numAmt),
          dateKey: todayKey,
          source: "legacy-rewards-allocation",
          note: `Allocated from Legacy Rewards Savings`,
          returnToSpendable: false,
        },
      ],
      session ? { session } : {},
    );

    return { legacy, target };
  });
}

export { slugify };
