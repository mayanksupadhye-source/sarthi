import {
  ExpenseCategory,
  MonthlyFinancialPeriod,
  FinancialTransaction,
  PiggyBank,
  PiggyBankTransaction,
} from "../models/Finance.js";
import {
  getKolkataMonthKey,
  getKolkataTodayKey,
  isValidDateKey,
  isValidMonthKey,
  roundMoney,
} from "../services/financeEngine.js";
import {
  allocateLegacySavingsToPiggyBank,
  createOrUpdateExpense,
  deleteIncomeEntry,
  depositToPiggyBank,
  ensureMonthlyPeriod,
  ensureUserCategories,
  ensureUserPiggyBanksAndMigrate,
  getMonthlyFinanceSummary,
  payGymFeeForMonth,
  recordIncomeEntry,
  reverseGymFeeForMonth,
  reverseOrDeleteExpense,
  slugify,
  updateGymConfig,
  updateIncomeEntry,
  withdrawFromPiggyBank,
} from "../services/financeService.js";

function extractOpId(req) {
  const raw = req.body?.operationId || req.headers["x-operation-id"] || null;
  return raw ? String(raw).trim().slice(0, 120) : null;
}

export async function getSummary(req, res, next) {
  try {
    const monthKey = isValidMonthKey(req.query.month)
      ? req.query.month
      : getKolkataMonthKey();
    const summary = await getMonthlyFinanceSummary(req.user.id, monthKey);
    return res.json({ success: true, summary });
  } catch (err) {
    next(err);
  }
}

export async function getCalendar(req, res, next) {
  try {
    const monthKey = isValidMonthKey(req.query.month)
      ? req.query.month
      : getKolkataMonthKey();
    const summary = await getMonthlyFinanceSummary(req.user.id, monthKey);
    const transactions = await FinancialTransaction.find({
      userId: req.user.id,
      monthKey,
    })
      .sort({ dateKey: 1, time: 1, createdAt: 1 })
      .lean();

    const byDate = {};
    for (const tx of transactions) {
      if (!byDate[tx.dateKey]) {
        byDate[tx.dateKey] = {
          dateKey: tx.dateKey,
          totalSpent: 0,
          txCount: 0,
          categories: {},
          paymentMethods: {},
          transactions: [],
        };
      }
      const bucket = byDate[tx.dateKey];
      bucket.transactions.push(tx);
      if (tx.type === "expense" && !tx.isReversed) {
        bucket.totalSpent = roundMoney(bucket.totalSpent + Number(tx.amount || 0));
        bucket.txCount += 1;
        bucket.categories[tx.categoryName || tx.categorySlug] = roundMoney(
          (bucket.categories[tx.categoryName || tx.categorySlug] || 0) + Number(tx.amount || 0),
        );
        bucket.paymentMethods[tx.paymentMethod || "Cash"] = roundMoney(
          (bucket.paymentMethods[tx.paymentMethod || "Cash"] || 0) + Number(tx.amount || 0),
        );
      }
    }

    return res.json({
      success: true,
      monthKey,
      dailyRecommendedAllowance: summary.dailyRecommendedAllowance,
      warnings: summary.warnings,
      days: byDate,
    });
  } catch (err) {
    next(err);
  }
}

export async function addIncome(req, res, next) {
  try {
    const opId = extractOpId(req);
    const out = await recordIncomeEntry(req.user.id, req.body, opId);
    const summary = await getMonthlyFinanceSummary(req.user.id, out.monthKey);
    return res.status(out.duplicate ? 200 : 201).json({ success: true, ...out, summary });
  } catch (err) {
    next(err);
  }
}

export async function editIncome(req, res, next) {
  try {
    const out = await updateIncomeEntry(req.user.id, req.params.id, req.body);
    const summary = await getMonthlyFinanceSummary(req.user.id, out.monthKey);
    return res.json({ success: true, ...out, summary });
  } catch (err) {
    next(err);
  }
}

export async function removeIncome(req, res, next) {
  try {
    const out = await deleteIncomeEntry(req.user.id, req.params.id);
    const summary = await getMonthlyFinanceSummary(req.user.id, out.monthKey);
    return res.json({ success: true, summary });
  } catch (err) {
    next(err);
  }
}

export async function getIncomeHistory(req, res, next) {
  try {
    const periods = await MonthlyFinancialPeriod.find({ userId: req.user.id })
      .sort({ monthKey: -1 })
      .limit(24)
      .select("monthKey cycleStartDate incomeEntries")
      .lean();
    const history = periods.map((p) => ({
      monthKey: p.monthKey,
      cycleStartDate: p.cycleStartDate,
      totalIncome: roundMoney(
        (p.incomeEntries || []).reduce((s, e) => s + Number(e.amount || 0), 0),
      ),
      incomeEntries: p.incomeEntries || [],
    }));
    return res.json({ success: true, history });
  } catch (err) {
    next(err);
  }
}

export async function getCategories(req, res, next) {
  try {
    const categories = await ensureUserCategories(req.user.id);
    return res.json({ success: true, categories: categories.filter((c) => !c.isArchived) });
  } catch (err) {
    next(err);
  }
}

export async function createCategory(req, res, next) {
  try {
    const name = String(req.body.name || "").trim().slice(0, 60);
    if (!name) {
      return res.status(400).json({ success: false, error: "Category name is required." });
    }
    const baseSlug = slugify(req.body.slug || name);
    if (!baseSlug) {
      return res.status(400).json({ success: false, error: "Valid category name is required." });
    }
    const exists = await ExpenseCategory.findOne({ userId: req.user.id, slug: baseSlug });
    if (exists && !exists.isArchived) {
      return res.status(409).json({ success: false, error: "Category already exists." });
    }
    const allocatedBudget = Math.max(0, Number(req.body.allocatedBudget || 0) || 0);
    const cat = exists
      ? await ExpenseCategory.findOneAndUpdate(
          { _id: exists._id },
          {
            $set: {
              name,
              description: String(req.body.description || "").trim().slice(0, 200),
              emoji: String(req.body.emoji || "🏷️").trim().slice(0, 12),
              defaultBudgetINR: allocatedBudget,
              isArchived: false,
            },
          },
          { new: true },
        )
      : await ExpenseCategory.create({
          userId: req.user.id,
          slug: baseSlug,
          name,
          description: String(req.body.description || "").trim().slice(0, 200),
          emoji: String(req.body.emoji || "🏷️").trim().slice(0, 12),
          defaultBudgetINR: allocatedBudget,
          isDefault: false,
          order: 50,
        });

    const monthKey = isValidMonthKey(req.body.monthKey) ? req.body.monthKey : getKolkataMonthKey();
    const period = await ensureMonthlyPeriod(req.user.id, monthKey);
    const idx = period.categoryBudgets.findIndex((b) => b.categorySlug === cat.slug);
    if (idx === -1) {
      period.categoryBudgets.push({
        categorySlug: cat.slug,
        categoryName: cat.name,
        allocatedBudget,
        description: cat.description,
      });
    } else {
      period.categoryBudgets[idx].allocatedBudget = allocatedBudget;
      period.categoryBudgets[idx].categoryName = cat.name;
    }
    await period.save();

    const summary = await getMonthlyFinanceSummary(req.user.id, monthKey);
    return res.status(201).json({ success: true, category: cat, summary });
  } catch (err) {
    next(err);
  }
}

export async function updateCategory(req, res, next) {
  try {
    const slug = slugify(req.params.slug);
    const cat = await ExpenseCategory.findOne({ userId: req.user.id, slug });
    if (!cat) return res.status(404).json({ success: false, error: "Category not found." });

    if (req.body.name !== undefined && String(req.body.name).trim()) {
      cat.name = String(req.body.name).trim().slice(0, 60);
    }
    if (req.body.description !== undefined) {
      cat.description = String(req.body.description).trim().slice(0, 200);
    }
    if (req.body.emoji !== undefined && String(req.body.emoji).trim()) {
      cat.emoji = String(req.body.emoji).trim().slice(0, 12);
    }
    await cat.save();

    const monthKey = isValidMonthKey(req.body.monthKey) ? req.body.monthKey : getKolkataMonthKey();
    const period = await ensureMonthlyPeriod(req.user.id, monthKey);
    const allocEntry = period.categoryBudgets.find((b) => b.categorySlug === slug);
    if (allocEntry) {
      allocEntry.categoryName = cat.name;
      allocEntry.description = cat.description;
      if (req.body.allocatedBudget !== undefined) {
        allocEntry.allocatedBudget = Math.max(0, Number(req.body.allocatedBudget) || 0);
      }
      await period.save();
    }

    const summary = await getMonthlyFinanceSummary(req.user.id, monthKey);
    return res.json({ success: true, category: cat, summary });
  } catch (err) {
    next(err);
  }
}

export async function deleteCategory(req, res, next) {
  try {
    const slug = slugify(req.params.slug);
    const cat = await ExpenseCategory.findOne({ userId: req.user.id, slug });
    if (!cat) return res.status(404).json({ success: false, error: "Category not found." });
    if (slug === "other" || slug === "savings" || slug === "gym") {
      return res
        .status(400)
        .json({ success: false, error: "Core category cannot be deleted, only budget-adjusted." });
    }
    // Archive instead of destroying historical transactions
    cat.isArchived = true;
    await cat.save();

    const monthKey = isValidMonthKey(req.query.month) ? req.query.month : getKolkataMonthKey();
    const summary = await getMonthlyFinanceSummary(req.user.id, monthKey);
    return res.json({ success: true, summary });
  } catch (err) {
    next(err);
  }
}

export async function updateBudgets(req, res, next) {
  try {
    const monthKey = isValidMonthKey(req.body.monthKey)
      ? req.body.monthKey
      : getKolkataMonthKey();
    const period = await ensureMonthlyPeriod(req.user.id, monthKey);
    const categories = await ensureUserCategories(req.user.id);
    const catNameMap = new Map(categories.map((c) => [c.slug, c]));

    const updates = Array.isArray(req.body.budgets) ? req.body.budgets : [];
    for (const item of updates) {
      const slug = slugify(item.categorySlug || item.slug);
      if (!slug) continue;
      const amt = Math.max(0, Number(item.allocatedBudget) || 0);
      const existing = period.categoryBudgets.find((b) => b.categorySlug === slug);
      const meta = catNameMap.get(slug);
      if (existing) {
        existing.allocatedBudget = roundMoney(amt);
        if (item.description !== undefined) {
          existing.description = String(item.description).trim().slice(0, 200);
        }
      } else {
        period.categoryBudgets.push({
          categorySlug: slug,
          categoryName: meta?.name || slug,
          allocatedBudget: roundMoney(amt),
          description: String(item.description ?? meta?.description ?? "").slice(0, 200),
        });
      }
      if (meta) {
        await ExpenseCategory.updateOne(
          { userId: req.user.id, slug },
          { $set: { defaultBudgetINR: roundMoney(amt) } },
        );
      }
    }

    if (req.body.warningThresholdCaution !== undefined) {
      period.warningThresholdCaution = Math.min(
        99,
        Math.max(1, Number(req.body.warningThresholdCaution) || 70),
      );
    }
    if (req.body.warningThresholdAlert !== undefined) {
      period.warningThresholdAlert = Math.min(
        100,
        Math.max(1, Number(req.body.warningThresholdAlert) || 80),
      );
    }

    await period.save();
    const summary = await getMonthlyFinanceSummary(req.user.id, monthKey);
    return res.json({ success: true, summary });
  } catch (err) {
    next(err);
  }
}

export async function addExpense(req, res, next) {
  try {
    const opId = extractOpId(req);
    const out = await createOrUpdateExpense(req.user.id, req.body, { opId });
    const monthKey = out.transaction.monthKey;
    const summary = await getMonthlyFinanceSummary(req.user.id, monthKey);
    return res
      .status(out.duplicate ? 200 : 201)
      .json({ success: true, transaction: out.transaction, duplicate: out.duplicate, summary });
  } catch (err) {
    next(err);
  }
}

export async function editExpense(req, res, next) {
  try {
    const out = await createOrUpdateExpense(req.user.id, req.body, {
      expenseId: req.params.id,
    });
    const summary = await getMonthlyFinanceSummary(req.user.id, out.transaction.monthKey);
    return res.json({ success: true, transaction: out.transaction, summary });
  } catch (err) {
    next(err);
  }
}

export async function reverseExpense(req, res, next) {
  try {
    const reason = String(req.body?.reason || "User correction / reversal").trim().slice(0, 120);
    const out = await reverseOrDeleteExpense(req.user.id, req.params.id, reason);
    const summary = await getMonthlyFinanceSummary(req.user.id, out.transaction.monthKey);
    return res.json({ success: true, ...out, summary });
  } catch (err) {
    next(err);
  }
}

export async function saveGymConfig(req, res, next) {
  try {
    const monthKey = isValidMonthKey(req.body.monthKey)
      ? req.body.monthKey
      : getKolkataMonthKey();
    const template = await updateGymConfig(req.user.id, { ...req.body, monthKey });
    const summary = await getMonthlyFinanceSummary(req.user.id, monthKey);
    return res.json({ success: true, template, summary });
  } catch (err) {
    next(err);
  }
}

export async function payGymFee(req, res, next) {
  try {
    const opId = extractOpId(req);
    const out = await payGymFeeForMonth(req.user.id, req.body, opId);
    const monthKey = out.transaction?.monthKey || getKolkataMonthKey();
    const summary = await getMonthlyFinanceSummary(req.user.id, monthKey);
    return res
      .status(out.duplicate ? 200 : 201)
      .json({ success: true, ...out, summary });
  } catch (err) {
    next(err);
  }
}

export async function reverseGymFee(req, res, next) {
  try {
    const monthKey = isValidMonthKey(req.body.monthKey)
      ? req.body.monthKey
      : getKolkataMonthKey();
    const out = await reverseGymFeeForMonth(req.user.id, {
      monthKey,
      reason: req.body?.reason || "Gym payment reversed",
    });
    const summary = await getMonthlyFinanceSummary(req.user.id, monthKey);
    return res.json({ success: true, ...out, summary });
  } catch (err) {
    next(err);
  }
}

export async function getPiggyBanks(req, res, next) {
  try {
    const banks = await ensureUserPiggyBanksAndMigrate(req.user.id);
    const visible = banks.filter((pb) => !pb.isLegacyUnassigned || pb.currentBalance > 0);
    return res.json({ success: true, piggyBanks: visible });
  } catch (err) {
    next(err);
  }
}

export async function createPiggyBank(req, res, next) {
  try {
    const name = String(req.body.name || "").trim().slice(0, 80);
    if (!name) return res.status(400).json({ success: false, error: "Goal name is required." });
    const baseSlug = slugify(req.body.slug || name) || `goal-${Date.now()}`;
    const uniqueSlug = (await PiggyBank.exists({ userId: req.user.id, slug: baseSlug }))
      ? `${baseSlug}-${Date.now().toString(36)}`
      : baseSlug;

    const bank = await PiggyBank.create({
      userId: req.user.id,
      slug: uniqueSlug,
      name,
      description: String(req.body.description || "").trim().slice(0, 240),
      emoji: String(req.body.emoji || "🐷").trim().slice(0, 12),
      targetAmount: Math.max(0, Number(req.body.targetAmount) || 0),
      currentBalance: 0,
      createdDate: getKolkataTodayKey(),
      targetDate: isValidDateKey(req.body.targetDate) ? req.body.targetDate : "",
      status: "active",
      isDefault: false,
      order: 20,
    });
    return res.status(201).json({ success: true, piggyBank: bank });
  } catch (err) {
    next(err);
  }
}

export async function updatePiggyBank(req, res, next) {
  try {
    const bank = await PiggyBank.findOne({ _id: req.params.id, userId: req.user.id });
    if (!bank) return res.status(404).json({ success: false, error: "Piggy bank not found." });

    if (req.body.name !== undefined && String(req.body.name).trim()) {
      bank.name = String(req.body.name).trim().slice(0, 80);
    }
    if (req.body.description !== undefined) {
      bank.description = String(req.body.description).trim().slice(0, 240);
    }
    if (req.body.emoji !== undefined && String(req.body.emoji).trim()) {
      bank.emoji = String(req.body.emoji).trim().slice(0, 12);
    }
    if (req.body.targetAmount !== undefined) {
      bank.targetAmount = Math.max(0, Number(req.body.targetAmount) || 0);
    }
    if (req.body.targetDate !== undefined) {
      bank.targetDate = isValidDateKey(req.body.targetDate) ? req.body.targetDate : "";
    }
    if (req.body.status === "archived") {
      bank.status = "archived";
      bank.archivedAt = new Date();
    } else if (req.body.status === "active") {
      bank.status =
        bank.targetAmount > 0 && bank.currentBalance >= bank.targetAmount ? "completed" : "active";
      bank.archivedAt = null;
    }
    await bank.save();
    return res.json({ success: true, piggyBank: bank });
  } catch (err) {
    next(err);
  }
}

export async function depositPiggyBank(req, res, next) {
  try {
    const opId = extractOpId(req);
    const out = await depositToPiggyBank(req.user.id, req.params.id, req.body, opId);
    const monthKey = out.piggyBankTransaction?.monthKey || getKolkataMonthKey();
    const summary = await getMonthlyFinanceSummary(req.user.id, monthKey);
    return res.status(out.duplicate ? 200 : 201).json({ success: true, ...out, summary });
  } catch (err) {
    next(err);
  }
}

export async function withdrawPiggyBank(req, res, next) {
  try {
    const opId = extractOpId(req);
    const out = await withdrawFromPiggyBank(req.user.id, req.params.id, req.body, opId);
    const monthKey = out.piggyBankTransaction?.monthKey || getKolkataMonthKey();
    const summary = await getMonthlyFinanceSummary(req.user.id, monthKey);
    return res.status(out.duplicate ? 200 : 201).json({ success: true, ...out, summary });
  } catch (err) {
    next(err);
  }
}

export async function getPiggyBankHistory(req, res, next) {
  try {
    const bank = await PiggyBank.findOne({ _id: req.params.id, userId: req.user.id }).lean();
    if (!bank) return res.status(404).json({ success: false, error: "Piggy bank not found." });
    const history = await PiggyBankTransaction.find({
      userId: req.user.id,
      piggyBankId: bank._id,
    })
      .sort({ dateKey: -1, createdAt: -1 })
      .limit(200)
      .lean();
    return res.json({ success: true, piggyBank: bank, history });
  } catch (err) {
    next(err);
  }
}

export async function allocateLegacyPiggy(req, res, next) {
  try {
    const out = await allocateLegacySavingsToPiggyBank(
      req.user.id,
      req.body.targetPiggyBankId,
      req.body.amount,
    );
    const summary = await getMonthlyFinanceSummary(req.user.id, getKolkataMonthKey());
    return res.json({ success: true, ...out, summary });
  } catch (err) {
    next(err);
  }
}

function buildLedgerQuery(userId, query) {
  const filter = { userId };
  if (isValidMonthKey(query.month)) filter.monthKey = query.month;
  if (isValidDateKey(query.dateKey)) filter.dateKey = query.dateKey;
  if (query.startDate && query.endDate && isValidDateKey(query.startDate) && isValidDateKey(query.endDate)) {
    filter.dateKey = { $gte: query.startDate, $lte: query.endDate };
  }
  if (query.type && ["income", "expense", "savings_deposit", "savings_withdrawal", "reversal"].includes(query.type)) {
    filter.type = query.type;
  }
  if (query.category && query.category !== "all") {
    filter.categorySlug = slugify(query.category);
  }
  if (query.paymentMethod && query.paymentMethod !== "all") {
    filter.paymentMethod = query.paymentMethod;
  }
  if (query.search && String(query.search).trim()) {
    const safeRx = new RegExp(
      String(query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      "i",
    );
    filter.$or = [{ description: safeRx }, { merchant: safeRx }, { categoryName: safeRx }];
  }
  return filter;
}

export async function getLedger(req, res, next) {
  try {
    const filter = buildLedgerQuery(req.user.id, req.query);
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const skip = (page - 1) * limit;

    const [total, transactions] = await Promise.all([
      FinancialTransaction.countDocuments(filter),
      FinancialTransaction.find(filter)
        .sort({ dateKey: -1, time: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
    ]);

    return res.json({
      success: true,
      page,
      limit,
      total,
      pages: Math.max(1, Math.ceil(total / limit)),
      transactions,
    });
  } catch (err) {
    next(err);
  }
}

function escapeCsvCell(val) {
  const raw = String(val ?? "").replace(/\r?\n/g, " ");
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function exportLedgerCsv(req, res, next) {
  try {
    const filter = buildLedgerQuery(req.user.id, req.query);
    const rows = await FinancialTransaction.find(filter)
      .sort({ dateKey: -1, time: -1, createdAt: -1 })
      .limit(2000)
      .lean();

    const header = [
      "Date",
      "Time",
      "Type",
      "Category",
      "Amount (INR)",
      "Payment Method",
      "Merchant",
      "Description",
      "Status",
    ];
    const lines = [
      header.join(","),
      ...rows.map((r) =>
        [
          r.dateKey,
          r.time || "",
          r.type,
          r.categoryName || r.categorySlug,
          Number(r.amount || 0).toFixed(2),
          r.paymentMethod || "Cash",
          r.merchant || "",
          r.description || "",
          r.isReversed ? "Reversed" : "Active",
        ]
          .map(escapeCsvCell)
          .join(","),
      ),
    ];

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="sarthi_expenses_${req.query.month || "history"}.csv"`,
    );
    return res.send(lines.join("\n"));
  } catch (err) {
    next(err);
  }
}
