/**
 * SARTHI — Personal Finance Deterministic Calculation & Intelligence Engine
 * Pure functions enforcing strict accounting invariants, Asia/Kolkata month bounds,
 * category utilization thresholds (Normal / Caution / Warning / Exceeded), and pace analytics.
 */

export const DEFAULT_EXPENSE_CATEGORIES = [
  { slug: "food", name: "Food", emoji: "🍽️", description: "Meals, snacks, groceries & dining", order: 1 },
  { slug: "gym", name: "Gym", emoji: "🏋️", description: "Gym membership & fitness costs", order: 2 },
  { slug: "commute", name: "Commute", emoji: "🚌", description: "Daily transit, metro, auto & fuel", order: 3 },
  { slug: "travel", name: "Travel", emoji: "🧳", description: "Outstation trips & weekend travel", order: 4 },
  { slug: "personal", name: "Personal Expenses", emoji: "🧴", description: "Grooming, essentials & self-care", order: 5 },
  { slug: "college", name: "College / Education", emoji: "🎓", description: "Books, printouts, fees & courses", order: 6 },
  { slug: "entertainment", name: "Entertainment", emoji: "🎬", description: "Movies, outings & recreation", order: 7 },
  { slug: "shopping", name: "Shopping", emoji: "🛍️", description: "Clothes, gear & electronics", order: 8 },
  { slug: "savings", name: "Savings", emoji: "🏦", description: "Reserved monthly savings allocation", order: 9 },
  { slug: "other", name: "Other", emoji: "🧾", description: "Miscellaneous daily expenses", order: 10 },
];

export const DEFAULT_PIGGY_BANKS = [
  {
    slug: "friends-trip",
    name: "Friends Trip",
    description: "Saving money for a trip with friends.",
    emoji: "🏔️",
    targetAmount: 5000,
    order: 1,
  },
  {
    slug: "solo-trip",
    name: "Solo Trip",
    description: "Saving money for my personal solo trip.",
    emoji: "🧭",
    targetAmount: 5000,
    order: 2,
  },
  {
    slug: "girlfriend-trip",
    name: "Girlfriend Trip",
    description: "Saving money for a trip with my girlfriend.",
    emoji: "🌅",
    targetAmount: 5000,
    order: 3,
  },
];

export function getKolkataTodayKey(now = new Date()) {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export function getKolkataMonthKey(now = new Date()) {
  return getKolkataTodayKey(now).slice(0, 7);
}

export function isValidDateKey(val) {
  if (typeof val !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const d = new Date(`${val}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === val;
}

export function isValidMonthKey(val) {
  if (typeof val !== "string" || !/^\d{4}-\d{2}$/.test(val)) return false;
  const [y, m] = val.split("-").map(Number);
  return y >= 2000 && y <= 2100 && m >= 1 && m <= 12;
}

export function getDaysInMonth(monthKey) {
  const [y, m] = String(monthKey).split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function computeMonthWindowState(monthKey, todayKey = getKolkataTodayKey()) {
  const totalDays = getDaysInMonth(monthKey);
  const currentMonthKey = todayKey.slice(0, 7);
  if (monthKey < currentMonthKey) {
    return {
      totalDays,
      dayOfMonth: totalDays,
      daysRemaining: 0,
      isCurrentMonth: false,
      isPastMonth: true,
      isFutureMonth: false,
    };
  }
  if (monthKey > currentMonthKey) {
    return {
      totalDays,
      dayOfMonth: 0,
      daysRemaining: totalDays,
      isCurrentMonth: false,
      isPastMonth: false,
      isFutureMonth: true,
    };
  }
  const dayOfMonth = Number(todayKey.slice(8, 10));
  const daysRemaining = Math.max(1, totalDays - dayOfMonth + 1);
  return {
    totalDays,
    dayOfMonth,
    daysRemaining,
    isCurrentMonth: true,
    isPastMonth: false,
    isFutureMonth: false,
  };
}

export function classifyWarningLevel(
  utilizationPct,
  { cautionThreshold = 70, warningThreshold = 80 } = {},
) {
  if (utilizationPct >= 100) return "exceeded";
  if (utilizationPct >= warningThreshold) return "warning";
  if (utilizationPct >= cautionThreshold) return "caution";
  return "normal";
}

export function roundMoney(val) {
  return Math.round((Number(val) || 0) * 100) / 100;
}

/**
 * Computes authoritative monthly financial summary, category metrics, warnings,
 * and remaining-month daily pace intelligence.
 *
 * Accounting Invariants:
 *   Net Savings Transfers = Savings Deposits - Savings Withdrawals (returned to spendable)
 *   Available Balance = Total Income - Total Expenses - Net Savings Transfers
 *   Note: Category Budgets are spending limits, NEVER deducted from Available Balance.
 */
export function computeMonthlyFinanceSummary({
  monthKey,
  period,
  categories = [],
  transactions = [],
  piggyBanks = [],
  todayKey = getKolkataTodayKey(),
}) {
  const windowState = computeMonthWindowState(monthKey, todayKey);
  const cautionThreshold = Number(period?.warningThresholdCaution || 70);
  const warningThreshold = Number(period?.warningThresholdAlert || 80);

  const incomeEntries = Array.isArray(period?.incomeEntries)
    ? period.incomeEntries
    : [];
  const totalIncome = roundMoney(
    incomeEntries.reduce((sum, entry) => sum + Number(entry.amount || 0), 0),
  );
  const hasIncome = incomeEntries.length > 0 && totalIncome > 0;

  let totalExpenses = 0;
  let totalSavingsDeposits = 0;
  let totalSavingsReturnedWithdrawals = 0;
  const spentByCategory = {};
  const spentByMethod = {};
  const txCountByDate = {};
  const spentByDate = {};

  for (const tx of transactions) {
    const amt = Number(tx.amount || 0);
    if (!Number.isFinite(amt) || amt <= 0) continue;

    if (tx.type === "expense" && !tx.isReversed) {
      totalExpenses += amt;
      const slug = tx.categorySlug || "other";
      spentByCategory[slug] = roundMoney((spentByCategory[slug] || 0) + amt);
      const pm = tx.paymentMethod || "Cash";
      spentByMethod[pm] = roundMoney((spentByMethod[pm] || 0) + amt);
      spentByDate[tx.dateKey] = roundMoney((spentByDate[tx.dateKey] || 0) + amt);
      txCountByDate[tx.dateKey] = (txCountByDate[tx.dateKey] || 0) + 1;
    } else if (tx.type === "savings_deposit" && !tx.isReversed) {
      totalSavingsDeposits += amt;
      txCountByDate[tx.dateKey] = (txCountByDate[tx.dateKey] || 0) + 1;
    } else if (
      tx.type === "savings_withdrawal" &&
      !tx.isReversed &&
      tx.returnToSpendable
    ) {
      totalSavingsReturnedWithdrawals += amt;
      txCountByDate[tx.dateKey] = (txCountByDate[tx.dateKey] || 0) + 1;
    }
  }

  totalExpenses = roundMoney(totalExpenses);
  totalSavingsDeposits = roundMoney(totalSavingsDeposits);
  totalSavingsReturnedWithdrawals = roundMoney(totalSavingsReturnedWithdrawals);
  const netSavingsTransfers = roundMoney(
    totalSavingsDeposits - totalSavingsReturnedWithdrawals,
  );
  const availableBalance = roundMoney(
    totalIncome - totalExpenses - netSavingsTransfers,
  );

  // Build category budget breakdown without division-by-zero
  const allocMap = new Map();
  for (const b of period?.categoryBudgets || []) {
    allocMap.set(b.categorySlug, b);
  }

  const knownSlugs = new Set();
  const categoryBreakdown = [];
  let totalBudget = 0;

  for (const cat of categories) {
    if (cat.isArchived) continue;
    knownSlugs.add(cat.slug);
    const alloc = allocMap.get(cat.slug);
    const allocatedBudget = roundMoney(
      alloc ? alloc.allocatedBudget : cat.defaultBudgetINR || 0,
    );
    const actualSpent = roundMoney(spentByCategory[cat.slug] || 0);
    const remainingBudget = roundMoney(allocatedBudget - actualSpent);
    const utilizationPercent =
      allocatedBudget > 0
        ? Math.round((actualSpent / allocatedBudget) * 1000) / 10
        : actualSpent > 0
          ? 100
          : 0;
    const warningLevel =
      allocatedBudget > 0
        ? classifyWarningLevel(utilizationPercent, {
            cautionThreshold,
            warningThreshold,
          })
        : actualSpent > 0
          ? "exceeded"
          : "normal";

    if (cat.slug !== "savings") {
      totalBudget += allocatedBudget;
    }

    categoryBreakdown.push({
      slug: cat.slug,
      name: cat.name,
      emoji: cat.emoji || "💸",
      description: alloc?.description ?? cat.description ?? "",
      allocatedBudget,
      actualSpent,
      remainingBudget,
      isOverBudget: allocatedBudget > 0 ? actualSpent > allocatedBudget : actualSpent > 0,
      utilizationPercent,
      warningLevel,
      isDefault: Boolean(cat.isDefault),
    });
  }

  // Include historical orphaned categories if expenses exist for deleted/custom slugs
  for (const [slug, actualSpent] of Object.entries(spentByCategory)) {
    if (knownSlugs.has(slug)) continue;
    const alloc = allocMap.get(slug);
    const allocatedBudget = roundMoney(alloc?.allocatedBudget || 0);
    const utilizationPercent =
      allocatedBudget > 0
        ? Math.round((actualSpent / allocatedBudget) * 1000) / 10
        : 100;
    categoryBreakdown.push({
      slug,
      name: alloc?.categoryName || slug,
      emoji: "🧾",
      description: alloc?.description || "Historical category",
      allocatedBudget,
      actualSpent,
      remainingBudget: roundMoney(allocatedBudget - actualSpent),
      isOverBudget: actualSpent > allocatedBudget,
      utilizationPercent,
      warningLevel:
        allocatedBudget > 0
          ? classifyWarningLevel(utilizationPercent, {
              cautionThreshold,
              warningThreshold,
            })
          : "exceeded",
      isHistoricalOnly: true,
    });
  }

  totalBudget = roundMoney(totalBudget);
  const overallBudgetUtilization =
    totalBudget > 0 ? Math.round((totalExpenses / totalBudget) * 1000) / 10 : 0;

  // Remaining-month intelligence & pace
  const dailyRecommendedAllowance =
    windowState.daysRemaining > 0
      ? roundMoney(Math.max(0, availableBalance / windowState.daysRemaining))
      : roundMoney(Math.max(0, availableBalance));
  const elapsedDays = Math.max(1, windowState.dayOfMonth || 1);
  const currentDailySpendPace = roundMoney(totalExpenses / elapsedDays);
  const projectedMonthEndExpenses = windowState.isCurrentMonth
    ? roundMoney(currentDailySpendPace * windowState.totalDays)
    : totalExpenses;
  const paceExceedsIncome =
    hasIncome && windowState.isCurrentMonth && projectedMonthEndExpenses + netSavingsTransfers > totalIncome;

  // Intelligent Spending Warnings
  const warnings = [];
  for (const cat of categoryBreakdown) {
    if (cat.slug === "savings") continue;
    if (cat.allocatedBudget <= 0) {
      if (cat.actualSpent > 0) {
        warnings.push({
          key: `zero-budget-${monthKey}-${cat.slug}`,
          severity: "caution",
          categorySlug: cat.slug,
          message: `You spent ₹${cat.actualSpent.toLocaleString("en-IN")} in ${cat.name}, which has a ₹0 budget allocated.`,
        });
      }
      continue;
    }

    if (cat.utilizationPercent >= 100) {
      warnings.push({
        key: `exceeded-${monthKey}-${cat.slug}`,
        severity: "exceeded",
        categorySlug: cat.slug,
        message: `${cat.name} budget exceeded (${cat.utilizationPercent}% used: ₹${cat.actualSpent.toLocaleString("en-IN")} / ₹${cat.allocatedBudget.toLocaleString("en-IN")}).`,
      });
    } else if (
      cat.utilizationPercent >= warningThreshold &&
      windowState.isCurrentMonth &&
      windowState.dayOfMonth <= 15
    ) {
      warnings.push({
        key: `early-pace-${monthKey}-${cat.slug}`,
        severity: "warning",
        categorySlug: cat.slug,
        message: `You have used ${cat.utilizationPercent}% of your ${cat.name} budget, with half the month remaining.`,
      });
    } else if (cat.utilizationPercent >= warningThreshold) {
      warnings.push({
        key: `warning-${monthKey}-${cat.slug}`,
        severity: "warning",
        categorySlug: cat.slug,
        message: `${cat.name} has reached ${cat.utilizationPercent}% of its ₹${cat.allocatedBudget.toLocaleString("en-IN")} budget.`,
      });
    } else if (cat.utilizationPercent >= cautionThreshold) {
      warnings.push({
        key: `caution-${monthKey}-${cat.slug}`,
        severity: "caution",
        categorySlug: cat.slug,
        message: `${cat.name} is at ${cat.utilizationPercent}% utilization (Caution zone).`,
      });
    }
  }

  if (hasIncome && availableBalance <= 0 && windowState.isCurrentMonth) {
    warnings.push({
      key: `low-balance-${monthKey}`,
      severity: "exceeded",
      categorySlug: "overall",
      message: `Your available monthly balance is depleted (₹${availableBalance.toLocaleString("en-IN")}).`,
    });
  } else if (
    hasIncome &&
    availableBalance > 0 &&
    availableBalance <= totalIncome * 0.15 &&
    windowState.isCurrentMonth &&
    windowState.daysRemaining > 3
  ) {
    warnings.push({
      key: `critical-low-${monthKey}`,
      severity: "warning",
      categorySlug: "overall",
      message: `Critically low remaining balance: ₹${availableBalance.toLocaleString("en-IN")} left for ${windowState.daysRemaining} days (limit ₹${dailyRecommendedAllowance.toLocaleString("en-IN")}/day).`,
    });
  } else if (paceExceedsIncome) {
    warnings.push({
      key: `pace-alert-${monthKey}`,
      severity: "caution",
      categorySlug: "overall",
      message: `At your current pace (₹${currentDailySpendPace.toLocaleString("en-IN")}/day), projected expenses (₹${projectedMonthEndExpenses.toLocaleString("en-IN")}) exceed your spendable allowance.`,
    });
  }

  const piggySummary = piggyBanks.map((pb) => {
    const target = Number(pb.targetAmount || 0);
    const saved = roundMoney(pb.currentBalance || 0);
    const remaining = roundMoney(Math.max(0, target - saved));
    const progressPercent =
      target > 0 ? Math.min(100, Math.round((saved / target) * 1000) / 10) : saved > 0 ? 100 : 0;
    return {
      ...pb,
      currentBalance: saved,
      targetAmount: target,
      remainingAmount: remaining,
      progressPercent,
    };
  });

  return {
    monthKey,
    cycleStartDate: period?.cycleStartDate || `${monthKey}-01`,
    hasIncome,
    incomeEntries,
    totalIncome,
    totalBudget,
    totalExpenses,
    totalSavingsDeposits,
    totalSavingsReturnedWithdrawals,
    netSavingsTransfers,
    availableBalance,
    overallBudgetUtilization,
    overallWarningLevel:
      totalBudget > 0
        ? classifyWarningLevel(overallBudgetUtilization, {
            cautionThreshold,
            warningThreshold,
          })
        : "normal",
    windowState,
    dailyRecommendedAllowance,
    currentDailySpendPace,
    projectedMonthEndExpenses,
    paceExceedsIncome,
    paceMessage: hasIncome
      ? `You have ₹${availableBalance.toLocaleString("en-IN")} remaining and ${windowState.daysRemaining} day${windowState.daysRemaining === 1 ? "" : "s"} left. Your recommended daily spending limit is ₹${dailyRecommendedAllowance.toLocaleString("en-IN")}.`
      : `Monthly income is not recorded yet for ${monthKey}. Add your allowance or income to unlock daily spending limits.`,
    warnings,
    categoryBreakdown,
    paymentMethodBreakdown: spentByMethod,
    spentByDate,
    txCountByDate,
    gymFeeStatus: period?.gymFeeStatus || {
      amount: 800,
      isPaid: false,
      paidDate: null,
      paymentMethod: "Cash",
      note: "",
      transactionId: null,
    },
    piggyBanks: piggySummary,
  };
}
