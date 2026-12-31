import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import mongoose from "mongoose";

import { app } from "../server/app.js";
import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_PIGGY_BANKS,
  classifyWarningLevel,
  computeMonthWindowState,
  computeMonthlyFinanceSummary,
  roundMoney,
} from "../server/services/financeEngine.js";
import {
  ExpenseCategory,
  FinancialTransaction,
  MonthlyFinancialPeriod,
  PiggyBank,
  PiggyBankTransaction,
  RecurringCostTemplate,
} from "../server/models/Finance.js";
import { SavingsDeposit } from "../server/models/SavingsDeposit.js";
import { Reward, SavingsEntry } from "../server/models/Reward.js";
import {
  allocateLegacySavingsToPiggyBank,
  createOrUpdateExpense,
  depositToPiggyBank,
  ensureUserPiggyBanksAndMigrate,
  payGymFeeForMonth,
  recordIncomeEntry,
  reverseGymFeeForMonth,
  reverseOrDeleteExpense,
  withdrawFromPiggyBank,
} from "../server/services/financeService.js";
import { exportLedgerCsv } from "../server/controllers/financeController.js";
import { generateReminderPlan } from "../server/services/reminderPlanEngine.js";
import { Setting } from "../server/models/Setting.js";
import { UserProfile } from "../server/models/UserProfile.js";
import { ScheduleTemplate } from "../server/models/ScheduleTemplate.js";
import { TimetableActivation } from "../server/models/TimetableActivation.js";
import { ScheduleException } from "../server/models/ScheduleException.js";
import { Task } from "../server/models/Task.js";
import { Assignment } from "../server/models/Assignment.js";
import { Hackathon } from "../server/models/Hackathon.js";
import { Examination } from "../server/models/Examination.js";

const ROOT = process.cwd();

test("1. Finance engine defaults and Asia/Kolkata month window math", () => {
  assert.equal(DEFAULT_EXPENSE_CATEGORIES.length, 10);
  const slugs = DEFAULT_EXPENSE_CATEGORIES.map((c) => c.slug);
  for (const required of [
    "food",
    "gym",
    "commute",
    "travel",
    "personal",
    "college",
    "entertainment",
    "shopping",
    "savings",
    "other",
  ]) {
    assert.ok(slugs.includes(required), `Missing category ${required}`);
  }

  assert.equal(DEFAULT_PIGGY_BANKS.length, 3);
  assert.deepEqual(
    DEFAULT_PIGGY_BANKS.map((p) => p.name),
    ["Friends Trip", "Solo Trip", "Girlfriend Trip"],
  );

  // Current month window in middle of 30-day April
  const midApril = computeMonthWindowState("2026-04", "2026-04-15");
  assert.equal(midApril.totalDays, 30);
  assert.equal(midApril.dayOfMonth, 15);
  assert.equal(midApril.daysRemaining, 16); // inclusive of 15th
  assert.equal(midApril.isPastMonth, false);
  assert.equal(midApril.isCurrentMonth, true);

  // Past month has 0 days remaining
  const past = computeMonthWindowState("2026-03", "2026-04-15");
  assert.equal(past.isPastMonth, true);
  assert.equal(past.daysRemaining, 0);
  assert.equal(past.dayOfMonth, 31);
});

test("2. Exact Monthly Balance Equation & Piggy Bank separation (no double-counting)", () => {
  const categories = DEFAULT_EXPENSE_CATEGORIES;
  const period = {
    monthKey: "2026-04",
    incomeEntries: [
      { _id: "inc1", amount: 10000, receivedDate: "2026-04-01", description: "Allowance" },
    ],
    categoryBudgets: [
      { categorySlug: "food", allocatedBudget: 4000 },
      { categorySlug: "commute", allocatedBudget: 2000 },
      { categorySlug: "gym", allocatedBudget: 1000 },
      { categorySlug: "other", allocatedBudget: 1000 },
    ],
    gymFeeStatus: { amount: 800, isPaid: false },
  };
  const transactions = [
    {
      _id: "tx1",
      type: "expense",
      amount: 2500,
      categorySlug: "food",
      dateKey: "2026-04-05",
      paymentMethod: "Cash",
    },
    {
      _id: "tx2",
      type: "expense",
      amount: 2000,
      categorySlug: "commute",
      dateKey: "2026-04-08",
      paymentMethod: "Cash",
    },
    // Savings deposit goes into Piggy Bank — MUST NOT count as ordinary expense!
    {
      _id: "tx3",
      type: "savings_deposit",
      amount: 1000,
      categorySlug: "savings",
      dateKey: "2026-04-10",
      paymentMethod: "Cash",
    },
    // Reversed transaction MUST be excluded
    {
      _id: "tx4",
      type: "expense",
      amount: 999,
      categorySlug: "food",
      dateKey: "2026-04-09",
      isReversed: true,
    },
  ];
  const piggyBanks = [
    { _id: "pb1", slug: "friends-trip", name: "Friends Trip", targetAmount: 15000, currentBalance: 1000, status: "active" },
  ];

  const summary = computeMonthlyFinanceSummary({
    monthKey: "2026-04",
    period,
    categories,
    transactions,
    piggyBanks,
    todayKey: "2026-04-11",
  });

  // Core prompt numbers: Income 10,000, Budget 8,000, Expenses 4,500, Savings 1,000 -> Available 4,500
  assert.equal(summary.totalIncome, 10000);
  assert.equal(summary.totalBudget, 8000);
  assert.equal(summary.totalExpenses, 4500);
  assert.equal(summary.totalSavingsDeposits, 1000);
  assert.equal(summary.netSavingsTransfers, 1000);
  assert.equal(summary.availableBalance, 4500);
  assert.equal(summary.overallBudgetUtilization, 56.3);
  assert.equal(summary.hasIncome, true);
  assert.equal(summary.windowState.daysRemaining, 20); // Apr 11..30 inclusive
  assert.equal(summary.dailyRecommendedAllowance, roundMoney(4500 / 20));
});

test("3. Piggy Bank withdrawal returnToSpendable toggle & missing-income zero-budget edge cases", () => {
  // Missing income + zero budget + spending against ₹0 category budget
  const zeroSummary = computeMonthlyFinanceSummary({
    monthKey: "2026-05",
    period: { monthKey: "2026-05", incomeEntries: [], categoryBudgets: [] },
    categories: DEFAULT_EXPENSE_CATEGORIES,
    transactions: [
      { _id: "e1", type: "expense", amount: 250, categorySlug: "food", dateKey: "2026-05-02", paymentMethod: "Cash" },
    ],
    piggyBanks: [],
    todayKey: "2026-05-02",
  });

  assert.equal(zeroSummary.hasIncome, false);
  assert.equal(zeroSummary.totalBudget, 0);
  assert.equal(zeroSummary.overallBudgetUtilization, 0);
  assert.equal(Number.isNaN(zeroSummary.overallBudgetUtilization), false);
  assert.equal(zeroSummary.availableBalance, -250);
  assert.equal(zeroSummary.totalExpenses, 250);

  const foodCat = zeroSummary.categoryBreakdown.find((c) => c.slug === "food");
  assert.equal(foodCat.actualSpent, 250);
  assert.equal(foodCat.utilizationPercent, 100);
  assert.equal(foodCat.warningLevel, "exceeded");

  // Piggy Bank deposit (1000) minus withdrawal returned (400) -> netSavingsTransfers = 600
  // Plus a withdrawal NOT returned to spendable (200) -> stays excluded from spendable balance
  const withWithdrawals = computeMonthlyFinanceSummary({
    monthKey: "2026-04",
    period: {
      monthKey: "2026-04",
      incomeEntries: [{ _id: "i1", amount: 5000, receivedDate: "2026-04-01" }],
      categoryBudgets: [{ categorySlug: "food", allocatedBudget: 3000 }],
    },
    categories: DEFAULT_EXPENSE_CATEGORIES,
    transactions: [
      { _id: "txd", type: "savings_deposit", amount: 1000, categorySlug: "savings", dateKey: "2026-04-02" },
      {
        _id: "txw1",
        type: "savings_withdrawal",
        amount: 400,
        categorySlug: "savings",
        dateKey: "2026-04-04",
        returnToSpendable: true,
      },
      {
        _id: "txw2",
        type: "savings_withdrawal",
        amount: 200,
        categorySlug: "savings",
        dateKey: "2026-04-05",
        returnToSpendable: false,
      },
    ],
    piggyBanks: [],
    todayKey: "2026-04-10",
  });

  // 5000 - (1000 - 400) = 4400
  assert.equal(withWithdrawals.netSavingsTransfers, 600);
  assert.equal(withWithdrawals.availableBalance, 4400);
});

test("4. Spending intelligence thresholds (70% caution, 80% early-15-day alert, 100% exceeded)", () => {
  assert.equal(classifyWarningLevel(69.9), "normal");
  assert.equal(classifyWarningLevel(70), "caution");
  assert.equal(classifyWarningLevel(80), "warning");
  assert.equal(classifyWarningLevel(100), "exceeded");

  const earlySummary = computeMonthlyFinanceSummary({
    monthKey: "2026-04",
    period: {
      monthKey: "2026-04",
      incomeEntries: [{ _id: "i1", amount: 10000, receivedDate: "2026-04-01" }],
      categoryBudgets: [
        { categorySlug: "food", allocatedBudget: 2000 },
        { categorySlug: "shopping", allocatedBudget: 1000 },
        { categorySlug: "other", allocatedBudget: 1000 },
      ],
    },
    categories: DEFAULT_EXPENSE_CATEGORIES,
    transactions: [
      { _id: "a1", type: "expense", amount: 1620, categorySlug: "food", dateKey: "2026-04-06" }, // 81%
      { _id: "a2", type: "expense", amount: 720, categorySlug: "shopping", dateKey: "2026-04-06" }, // 72%
      { _id: "a3", type: "expense", amount: 1100, categorySlug: "other", dateKey: "2026-04-07" }, // 110%
    ],
    piggyBanks: [],
    todayKey: "2026-04-08", // <= day 15 -> early pace warning triggered!
  });

  const earlyFoodAlert = earlySummary.warnings.find(
    (w) => w.key === "early-pace-2026-04-food" && w.categorySlug === "food",
  );
  assert.ok(earlyFoodAlert, "Expected early pace alert for Food at 81% on Apr 8");
  assert.match(earlyFoodAlert.message, /81% of your Food budget, with half the month remaining/i);

  assert.ok(
    earlySummary.warnings.some((w) => w.severity === "caution" && w.categorySlug === "shopping"),
  );
  assert.ok(
    earlySummary.warnings.some((w) => w.severity === "exceeded" && w.categorySlug === "other"),
  );
});

test("5. Service CRUD: Duplicate guard, Gym fee payment/reversal, & Idempotent Legacy Rewards migration", async () => {
  const userId = new mongoose.Types.ObjectId();
  const state = {
    categories: [],
    periods: [],
    transactions: [],
    templates: [],
    piggyBanks: [],
    pbTxs: [],
    legacyDeposits: [
      {
        _id: new mongoose.Types.ObjectId(),
        userId,
        amount: 450,
        dateKey: "2026-03-20",
        message: "Legacy reward milestone",
        source: "rewards-savings",
        serialNumber: 1,
      },
      {
        _id: new mongoose.Types.ObjectId(),
        userId,
        amount: 350,
        dateKey: "2026-03-25",
        message: "Legacy bonus",
        source: "rewards-savings",
        serialNumber: 2,
      },
    ],
  };

  const makeQuery = (rows) => ({
    _rows: rows,
    sort() { return this; },
    select() { return this; },
    lean() { return this; },
    session() { return this; },
    then(resolve, reject) { return Promise.resolve(this._rows).then(resolve, reject); },
  });
  const makeSingleQuery = (doc) => ({
    sort() { return this; },
    select() { return this; },
    session() { return this; },
    lean() { return this; },
    then(resolve, reject) { return Promise.resolve(doc).then(resolve, reject); },
  });

  const origStartSession = mongoose.startSession;
  const originals = {
    catFind: ExpenseCategory.find,
    catInsert: ExpenseCategory.insertMany,
    tplFindOneAndUpdate: RecurringCostTemplate.findOneAndUpdate,
    tplUpdateOne: RecurringCostTemplate.updateOne,
    perFindOneAndUpdate: MonthlyFinancialPeriod.findOneAndUpdate,
    perFindOne: MonthlyFinancialPeriod.findOne,
    perUpdateOne: MonthlyFinancialPeriod.updateOne,
    txFindOne: FinancialTransaction.findOne,
    txCreate: FinancialTransaction.create,
    txFind: FinancialTransaction.find,
    txUpdateOne: FinancialTransaction.updateOne,
    pbFindOneAndUpdate: PiggyBank.findOneAndUpdate,
    pbFindOne: PiggyBank.findOne,
    pbFind: PiggyBank.find,
    pbUpdateOne: PiggyBank.updateOne,
    pbtFindOne: PiggyBankTransaction.findOne,
    pbtExists: PiggyBankTransaction.exists,
    pbtCreate: PiggyBankTransaction.create,
    pbtFind: PiggyBankTransaction.find,
    sdFind: SavingsDeposit.find,
    seFind: SavingsEntry.find,
  };

  const wrapDoc = (obj, coll) => ({
    ...obj,
    _id: obj._id || new mongoose.Types.ObjectId(),
    toObject() { return { ...this }; },
    async save() {
      const idx = coll.findIndex((x) => String(x._id) === String(this._id));
      if (idx >= 0) coll[idx] = this;
      else coll.push(this);
      return this;
    },
  });

  try {
    mongoose.startSession = async () => ({
      async withTransaction() {
        throw new Error("Transaction numbers are only allowed on a replica set member");
      },
      async endSession() {},
    });

    ExpenseCategory.find = (q) => makeQuery(state.categories.filter((c) => String(c.userId) === String(q.userId)));
    ExpenseCategory.insertMany = async (docs) => {
      for (const d of docs) state.categories.push(wrapDoc(d, state.categories));
      return docs;
    };

    RecurringCostTemplate.findOneAndUpdate = (q, update) => {
      let tpl = state.templates.find((t) => String(t.userId) === String(q.userId) && t.slug === q.slug);
      if (!tpl) {
        tpl = wrapDoc({ ...(update.$setOnInsert || {}), ...q }, state.templates);
        state.templates.push(tpl);
      }
      return makeSingleQuery(tpl);
    };
    RecurringCostTemplate.updateOne = async (q, update) => {
      const tpl = state.templates.find((t) => String(t.userId) === String(q.userId) && t.slug === q.slug);
      if (tpl && update.$set) Object.assign(tpl, update.$set);
      return { modifiedCount: tpl ? 1 : 0 };
    };

    MonthlyFinancialPeriod.findOneAndUpdate = (q, update) => {
      let per = state.periods.find((p) => String(p.userId) === String(q.userId) && p.monthKey === q.monthKey);
      if (!per) {
        per = wrapDoc({ ...(update.$setOnInsert || {}), incomeEntries: [], categoryBudgets: [] }, state.periods);
        state.periods.push(per);
      }
      return makeSingleQuery(per);
    };
    MonthlyFinancialPeriod.findOne = (q) => {
      const per = state.periods.find((p) => {
        if (q.userId && String(p.userId) !== String(q.userId)) return false;
        if (typeof q.monthKey === "string" && p.monthKey !== q.monthKey) return false;
        if (q.monthKey && typeof q.monthKey === "object" && q.monthKey.$lt && !(p.monthKey < q.monthKey.$lt)) {
          return false;
        }
        if (q["gymFeeStatus.transactionId"]) {
          return String(p.gymFeeStatus?.transactionId) === String(q["gymFeeStatus.transactionId"]);
        }
        return true;
      }) || null;
      return makeSingleQuery(per);
    };
    MonthlyFinancialPeriod.updateOne = async (q, update) => {
      const per = state.periods.find((p) => {
        if (q._id && String(p._id) !== String(q._id)) return false;
        if (q.monthKey && p.monthKey !== q.monthKey) return false;
        if (q["incomeEntries.operationId"]) {
          return (p.incomeEntries || []).some((e) => e.operationId === q["incomeEntries.operationId"]);
        }
        if (q["gymFeeStatus.transactionId"]) {
          return String(p.gymFeeStatus?.transactionId) === String(q["gymFeeStatus.transactionId"]);
        }
        return true;
      });
      if (!per) return { matchedCount: 0 };
      if (update.$push?.incomeEntries) per.incomeEntries.push(update.$push.incomeEntries);
      if (update.$set) {
        for (const [k, v] of Object.entries(update.$set)) {
          if (k.includes(".")) {
            const [parent, child] = k.split(".");
            per[parent] = { ...(per[parent] || {}), [child]: v };
          } else {
            per[k] = v;
          }
        }
      }
      return { matchedCount: 1 };
    };

    FinancialTransaction.findOne = (q) => {
      const found = state.transactions.find((t) => {
        if (q._id && String(t._id) !== String(q._id)) return false;
        if (q.userId && String(t.userId) !== String(q.userId)) return false;
        if (q.operationId && t.operationId !== q.operationId) return false;
        return true;
      }) || null;
      return makeSingleQuery(found);
    };
    FinancialTransaction.create = async (docs) => {
      const arr = Array.isArray(docs) ? docs : [docs];
      const created = arr.map((d) => {
        const doc = wrapDoc({ isReversed: false, ...d }, state.transactions);
        state.transactions.push(doc);
        return doc;
      });
      return Array.isArray(docs) ? created : created[0];
    };
    FinancialTransaction.find = (q) =>
      makeQuery(
        state.transactions.filter(
          (t) =>
            String(t.userId) === String(q.userId) &&
            (!q.monthKey || t.monthKey === q.monthKey) &&
            (q.isReversed === undefined || Boolean(t.isReversed) === q.isReversed),
        ),
      );
    FinancialTransaction.updateOne = async (q, update) => {
      const tx = state.transactions.find((t) => String(t._id) === String(q._id));
      if (tx && update.$set) Object.assign(tx, update.$set);
      return { modifiedCount: tx ? 1 : 0 };
    };

    SavingsDeposit.find = (q) => makeQuery(state.legacyDeposits.filter((d) => String(d.userId) === String(q.userId)));
    SavingsEntry.find = () => makeQuery([]);

    PiggyBank.findOneAndUpdate = (q, update) => {
      let pb = state.piggyBanks.find((b) => String(b.userId) === String(q.userId) && b.slug === q.slug);
      if (!pb) {
        pb = wrapDoc({ ...(update.$setOnInsert || {}), ...q }, state.piggyBanks);
        state.piggyBanks.push(pb);
      }
      return makeSingleQuery(pb);
    };
    PiggyBank.findOne = (q) => {
      const pb = state.piggyBanks.find((b) => {
        if (q._id && String(b._id) !== String(q._id)) return false;
        if (q.userId && String(b.userId) !== String(q.userId)) return false;
        if (q.slug && b.slug !== q.slug) return false;
        if (q.isLegacyUnassigned !== undefined && Boolean(b.isLegacyUnassigned) !== q.isLegacyUnassigned) {
          return false;
        }
        return true;
      }) || null;
      return makeSingleQuery(pb);
    };
    PiggyBank.find = (q) => makeQuery(state.piggyBanks.filter((b) => String(b.userId) === String(q.userId)));
    PiggyBank.updateOne = async (q, update) => {
      const pb = state.piggyBanks.find((b) => String(b._id) === String(q._id));
      if (!pb) return { matchedCount: 0 };
      if (update.$inc?.currentBalance) pb.currentBalance = (pb.currentBalance || 0) + update.$inc.currentBalance;
      if (update.$max?.targetAmount !== undefined) {
        pb.targetAmount = Math.max(pb.targetAmount || 0, update.$max.targetAmount);
      }
      if (update.$set) Object.assign(pb, update.$set);
      return { matchedCount: 1 };
    };

    const findPbTx = (q) =>
      state.pbTxs.find((t) => {
        if (q.userId && String(t.userId) !== String(q.userId)) return false;
        if (q.operationId && t.operationId !== q.operationId) return false;
        if (q.legacyDepositId && t.legacyDepositId !== q.legacyDepositId) return false;
        return true;
      }) || null;

    PiggyBankTransaction.findOne = (q) => makeSingleQuery(findPbTx(q));
    PiggyBankTransaction.exists = (q) => makeSingleQuery(findPbTx(q) ? { _id: "exists" } : null);
    PiggyBankTransaction.create = async (docs) => {
      const arr = Array.isArray(docs) ? docs : [docs];
      const created = arr.map((d) => {
        const doc = wrapDoc({ ...d }, state.pbTxs);
        state.pbTxs.push(doc);
        return doc;
      });
      return Array.isArray(docs) ? created : created[0];
    };

    // A. Run legacy migration TWICE -> strictly idempotent ₹800 legacy piggy bank
    await ensureUserPiggyBanksAndMigrate(userId);
    await ensureUserPiggyBanksAndMigrate(userId);
    const legacyBank = state.piggyBanks.find((b) => b.slug === "legacy-savings");
    assert.ok(legacyBank, "Legacy Rewards Savings piggy bank must exist");
    assert.equal(legacyBank.currentBalance, 800);
    assert.equal(state.pbTxs.length, 2);

    // Allocate ₹500 from Legacy to Friends Trip
    const friendsBank = state.piggyBanks.find((b) => b.slug === "friends-trip");
    await allocateLegacySavingsToPiggyBank(userId, friendsBank._id, 500);
    assert.equal(legacyBank.currentBalance, 300);
    assert.equal(friendsBank.currentBalance, 500);

    // B. Income + Expense with idempotent duplicate operationId
    const incRes1 = await recordIncomeEntry(userId, { amount: 12000, monthKey: "2026-04", receivedDate: "2026-04-01" }, "op-inc-1");
    const incRes2 = await recordIncomeEntry(userId, { amount: 12000, monthKey: "2026-04", receivedDate: "2026-04-01" }, "op-inc-1");
    assert.equal(incRes1.duplicate, false);
    assert.equal(incRes2.duplicate, true);

    const expRes1 = await createOrUpdateExpense(userId, { amount: 250, categorySlug: "food", dateKey: "2026-04-05", paymentMethod: "Cash" }, { opId: "op-exp-1" });
    const expRes2 = await createOrUpdateExpense(userId, { amount: 250, categorySlug: "food", dateKey: "2026-04-05", paymentMethod: "Cash" }, { opId: "op-exp-1" });
    assert.equal(expRes1.duplicate, false);
    assert.equal(expRes2.duplicate, true);
    assert.equal(expRes1.transaction.paymentMethod, "Cash");

    // C. Safe Reversal creates reversal record instead of losing history
    const rev = await reverseOrDeleteExpense(userId, expRes1.transaction._id, "Entered twice by mistake");
    assert.equal(rev.transaction.isReversed, true);
    assert.equal(rev.reversal.type, "reversal");
    assert.equal(rev.reversal.amount, 250);

    // D. Gym fee payment (₹900 override) + idempotent duplicate prevention + safe reversal
    const gymPay = await payGymFeeForMonth(userId, { monthKey: "2026-04", amount: 900, paidDate: "2026-04-03", paymentMethod: "Cash" }, "op-gym-1");
    assert.equal(gymPay.gymFeeStatus.isPaid, true);
    assert.equal(gymPay.transaction.amount, 900);
    const txCountBeforeDupGym = state.transactions.length;
    const gymDup = await payGymFeeForMonth(userId, { monthKey: "2026-04", amount: 900, paidDate: "2026-04-04" }, "op-gym-2");
    assert.equal(gymDup.duplicate, true);
    assert.equal(state.transactions.length, txCountBeforeDupGym, "Must not create duplicate gym transaction in same month");
    await reverseGymFeeForMonth(userId, { monthKey: "2026-04", reason: "Refunded by gym" });
    const aprilPeriod = state.periods.find((p) => p.monthKey === "2026-04");
    assert.equal(aprilPeriod.gymFeeStatus.isPaid, false);

    // E. Piggy Bank deposit & partial withdrawal with over-withdraw guard
    await depositToPiggyBank(userId, friendsBank._id, { amount: 1500, dateKey: "2026-04-10", note: "Train tickets" }, "op-pb-dep-1");
    assert.equal(friendsBank.currentBalance, 2000);
    await assert.rejects(
      () => withdrawFromPiggyBank(userId, friendsBank._id, { amount: 5000, dateKey: "2026-04-11", reason: "Too big" }, "op-pb-wdr-fail"),
      /insufficient piggy bank balance/i,
    );
    await withdrawFromPiggyBank(userId, friendsBank._id, { amount: 400, dateKey: "2026-04-11", reason: "Stationery", returnToSpendable: true }, "op-pb-wdr-ok");
    assert.equal(friendsBank.currentBalance, 1600);
  } finally {
    mongoose.startSession = origStartSession;
    ExpenseCategory.find = originals.catFind;
    ExpenseCategory.insertMany = originals.catInsert;
    RecurringCostTemplate.findOneAndUpdate = originals.tplFindOneAndUpdate;
    RecurringCostTemplate.updateOne = originals.tplUpdateOne;
    MonthlyFinancialPeriod.findOneAndUpdate = originals.perFindOneAndUpdate;
    MonthlyFinancialPeriod.findOne = originals.perFindOne;
    MonthlyFinancialPeriod.updateOne = originals.perUpdateOne;
    FinancialTransaction.findOne = originals.txFindOne;
    FinancialTransaction.create = originals.txCreate;
    FinancialTransaction.find = originals.txFind;
    FinancialTransaction.updateOne = originals.txUpdateOne;
    PiggyBank.findOneAndUpdate = originals.pbFindOneAndUpdate;
    PiggyBank.findOne = originals.pbFindOne;
    PiggyBank.find = originals.pbFind;
    PiggyBank.updateOne = originals.pbUpdateOne;
    PiggyBankTransaction.findOne = originals.pbtFindOne;
    PiggyBankTransaction.exists = originals.pbtExists;
    PiggyBankTransaction.create = originals.pbtCreate;
    SavingsDeposit.find = originals.sdFind;
    SavingsEntry.find = originals.seFind;
  }
});

test("6. Unified Notification Engine generates Finance warnings without duplicates", async () => {
  const originals = {
    settingFindOne: Setting.findOne,
    profileFindOne: UserProfile.findOne,
    templateFind: ScheduleTemplate.find,
    activationFind: TimetableActivation.find,
    exceptionFind: ScheduleException.find,
    taskFind: Task.find,
    assignmentFind: Assignment.find,
    hackathonFind: Hackathon.find,
    examFind: Examination.find,
    rewardFind: Reward.find,
    perFindOne: MonthlyFinancialPeriod.findOne,
    catFind: ExpenseCategory.find,
    txFind: FinancialTransaction.find,
    pbFind: PiggyBank.find,
  };
  const makeChain = (val) => ({
    select() { return this; },
    sort() { return this; },
    lean: async () => val,
  });

  try {
    Setting.findOne = () => makeChain({ notificationsEnabled: true, sleepWindowStart: "23:30", sleepWindowEnd: "05:00" });
    UserProfile.findOne = () => makeChain(null);
    ScheduleTemplate.find = () => makeChain([]);
    TimetableActivation.find = () => makeChain([]);
    ScheduleException.find = () => makeChain([]);
    Task.find = () => makeChain([]);
    Assignment.find = () => makeChain([]);
    Hackathon.find = () => makeChain([]);
    Examination.find = () => makeChain([]);
    Reward.find = () => makeChain([]);

    const monthKey = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
    }).format(new Date());
    const todayKey = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

    MonthlyFinancialPeriod.findOne = () =>
      makeChain({
        monthKey,
        incomeEntries: [{ _id: "i1", amount: 5000, receivedDate: `${monthKey}-01` }],
        categoryBudgets: [{ categorySlug: "food", allocatedBudget: 1000 }],
        gymFeeStatus: { amount: 800, isPaid: false },
      });
    ExpenseCategory.find = () => makeChain(DEFAULT_EXPENSE_CATEGORIES);
    FinancialTransaction.find = () =>
      makeChain([
        { _id: "t1", type: "expense", amount: 1100, categorySlug: "food", dateKey: todayKey },
      ]);
    PiggyBank.find = () =>
      makeChain([
        { _id: "pb-fin", slug: "friends-trip", name: "Friends Trip", targetAmount: 5000, currentBalance: 5000, status: "completed" },
      ]);

    const reminders1 = await generateReminderPlan({
      userId: "507f1f77bcf86cd799439011",
      from: todayKey,
      to: todayKey,
      now: new Date(),
    });
    const reminders2 = await generateReminderPlan({
      userId: "507f1f77bcf86cd799439011",
      from: todayKey,
      to: todayKey,
      now: new Date(),
    });

    const finItems = reminders1.filter((r) => r.kind === "finance");
    assert.ok(finItems.length >= 2, "Expected Finance warnings and piggy milestone in reminder plan");
    assert.ok(finItems.some((r) => r.route === "pages/expenses.html#monthly"));
    assert.ok(finItems.some((r) => r.route === "pages/expenses.html#piggybanks"));

    const keys1 = finItems.map((r) => r.key);
    assert.equal(new Set(keys1).size, keys1.length, "Finance notification keys must be unique");
    assert.deepEqual(
      keys1,
      reminders2.filter((r) => r.kind === "finance").map((r) => r.key),
      "Finance reminder keys must be deterministic across refreshes",
    );
  } finally {
    Setting.findOne = originals.settingFindOne;
    UserProfile.findOne = originals.profileFindOne;
    ScheduleTemplate.find = originals.templateFind;
    TimetableActivation.find = originals.activationFind;
    ScheduleException.find = originals.exceptionFind;
    Task.find = originals.taskFind;
    Assignment.find = originals.assignmentFind;
    Hackathon.find = originals.hackathonFind;
    Examination.find = originals.examFind;
    Reward.find = originals.rewardFind;
    MonthlyFinancialPeriod.findOne = originals.perFindOne;
    ExpenseCategory.find = originals.catFind;
    FinancialTransaction.find = originals.txFind;
    PiggyBank.find = originals.pbFind;
  }
});

import express from "express";
import financeRoutes from "../server/routes/financeRoutes.js";

test("7. HTTP Express auth protection on /api/finance/* & CSV formula-injection neutralization", async () => {
  const isolatedApp = express();
  isolatedApp.use(express.json());
  isolatedApp.use("/api/finance", financeRoutes);

  const server = await new Promise((resolve) => {
    const s = http.createServer(isolatedApp).listen(0, "127.0.0.1", () => resolve(s));
  });
  try {
    const { port } = server.address();
    for (const [method, urlPath] of [
      ["GET", "/api/finance/summary"],
      ["POST", "/api/finance/expenses"],
      ["GET", "/api/finance/piggy-banks"],
      ["GET", "/api/finance/ledger/export.csv"],
    ]) {
      const res = await fetch(`http://127.0.0.1:${port}${urlPath}`, { method });
      assert.equal(res.status, 401, `${method} ${urlPath} must reject unauthenticated callers`);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  // Also confirm production app responds on /api/finance/summary (503 when DB disconnected, not 404)
  const mainServer = await new Promise((resolve) => {
    const s = http.createServer(app).listen(0, "127.0.0.1", () => resolve(s));
  });
  try {
    const { port } = mainServer.address();
    const res = await fetch(`http://127.0.0.1:${port}/api/finance/summary`);
    assert.ok(res.status === 401 || res.status === 503, `Expected 401 or 503, got ${res.status}`);
  } finally {
    await new Promise((resolve) => mainServer.close(resolve));
  }

  // Verify CSV export escapes leading formula characters inside quotes & scopes query by userId
  const origFind = FinancialTransaction.find;
  let capturedFilter = null;
  try {
    FinancialTransaction.find = (filter) => {
      capturedFilter = filter;
      return {
        sort() { return this; },
        limit() { return this; },
        lean: async () => [
          {
            dateKey: "2026-04-12",
            time: "14:30",
            type: "expense",
            categoryName: "Food",
            amount: 120,
            paymentMethod: "Cash",
            merchant: "=CMD(\"calc\"),Evil",
            description: "+SUM(A1:A2)",
            isReversed: false,
          },
        ],
      };
    };

    const headers = {};
    let sentBody = "";
    const req = { user: { id: "user-abc-123" }, query: { month: "2026-04" } };
    const res = {
      setHeader(k, v) { headers[k] = v; },
      send(body) { sentBody = body; return body; },
    };
    await exportLedgerCsv(req, res, (e) => { throw e; });
    assert.equal(capturedFilter.userId, "user-abc-123");
    assert.match(headers["Content-Type"], /text\/csv/);
    assert.match(sentBody, /"'=CMD\(""calc""\),Evil"/);
    assert.match(sentBody, /"'\+SUM\(A1:A2\)"/);
  } finally {
    FinancialTransaction.find = origFind;
  }
});

test("8. Navigation, Rewards redirect, Analytics Piggy Bank integration, and Expenses UI audit", () => {
  const navSrc = fs.readFileSync(path.join(ROOT, "client/assets/js/nav.js"), "utf8");
  assert.match(navSrc, /href="expenses\.html"[^>]*>.*?\bExpenses\b/s);
  assert.equal(navSrc.includes("rewards.html"), false, "nav.js must not link to legacy rewards.html");

  const rewardsHtml = fs.readFileSync(path.join(ROOT, "client/pages/rewards.html"), "utf8");
  assert.match(rewardsHtml, /route-guard\.js/);
  assert.match(rewardsHtml, /viewport-fit=cover/);
  assert.match(rewardsHtml, /expenses\.html/);

  const expensesHtml = fs.readFileSync(path.join(ROOT, "client/pages/expenses.html"), "utf8");
  assert.match(expensesHtml, /route-guard\.js/);
  assert.match(expensesHtml, /viewport-fit=cover/);
  assert.match(expensesHtml, /id="sectionMonthlyExpenses"/);
  assert.match(expensesHtml, /id="sectionPiggyBanks"/);
  assert.match(expensesHtml, /value="Cash"[^>]*selected/);
  assert.match(expensesHtml, /data-fincal-view="month"/);
  assert.match(expensesHtml, /data-fincal-view="week"/);
  assert.match(expensesHtml, /data-fincal-view="day"/);
  assert.match(expensesHtml, /id="btnMobileQuickExpense"/);
  assert.equal(expensesHtml.includes("localhost:5000"), false);

  const analyticsHtml = fs.readFileSync(path.join(ROOT, "client/pages/analytics.html"), "utf8");
  assert.match(analyticsHtml, /expenses\.html#piggybanks/);
  assert.match(analyticsHtml, /\/finance\/piggy-banks/);
});
