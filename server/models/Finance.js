import mongoose from "mongoose";

export const PAYMENT_METHODS = ["Cash", "UPI", "Card", "Bank Transfer", "Other"];
export const TRANSACTION_TYPES = [
  "income",
  "expense",
  "savings_deposit",
  "savings_withdrawal",
  "reversal",
];

const expenseCategorySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    slug: { type: String, required: true, trim: true, lowercase: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, default: "", maxlength: 200 },
    emoji: { type: String, default: "💸", maxlength: 12 },
    defaultBudgetINR: { type: Number, default: 0, min: 0 },
    isDefault: { type: Boolean, default: false },
    order: { type: Number, default: 100 },
    isArchived: { type: Boolean, default: false },
  },
  { timestamps: true },
);

expenseCategorySchema.index({ userId: 1, slug: 1 }, { unique: true });

const incomeEntrySchema = new mongoose.Schema(
  {
    amount: { type: Number, required: true, min: 0.01 },
    receivedDate: { type: String, required: true },
    description: { type: String, default: "Monthly allowance", maxlength: 200 },
    operationId: { type: String, default: null },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now },
  },
  { _id: true },
);

const categoryBudgetAllocationSchema = new mongoose.Schema(
  {
    categorySlug: { type: String, required: true, trim: true, lowercase: true },
    categoryName: { type: String, required: true, trim: true },
    allocatedBudget: { type: Number, default: 0, min: 0 },
    description: { type: String, default: "", maxlength: 200 },
  },
  { _id: false },
);

const monthlyFinancialPeriodSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    monthKey: { type: String, required: true }, // YYYY-MM
    cycleStartDate: { type: String, required: true }, // YYYY-MM-01
    incomeEntries: { type: [incomeEntrySchema], default: [] },
    categoryBudgets: { type: [categoryBudgetAllocationSchema], default: [] },
    gymFeeStatus: {
      amount: { type: Number, default: 800, min: 0 },
      isPaid: { type: Boolean, default: false },
      paidDate: { type: String, default: null },
      paymentMethod: { type: String, enum: PAYMENT_METHODS, default: "Cash" },
      note: { type: String, default: "" },
      transactionId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "FinancialTransaction",
        default: null,
      },
    },
    warningThresholdCaution: { type: Number, default: 70, min: 1, max: 100 },
    warningThresholdAlert: { type: Number, default: 80, min: 1, max: 100 },
    dismissedWarningKeys: { type: [String], default: [] },
  },
  { timestamps: true },
);

monthlyFinancialPeriodSchema.index({ userId: 1, monthKey: 1 }, { unique: true });

const financialTransactionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    monthKey: { type: String, required: true, index: true },
    type: { type: String, enum: TRANSACTION_TYPES, required: true, index: true },
    amount: { type: Number, required: true, min: 0.01 },
    categorySlug: { type: String, default: "other", trim: true, lowercase: true },
    categoryName: { type: String, default: "Other", trim: true },
    dateKey: { type: String, required: true, index: true },
    time: { type: String, default: "" },
    description: { type: String, default: "", maxlength: 240 },
    merchant: { type: String, default: "", maxlength: 120 },
    paymentMethod: { type: String, enum: PAYMENT_METHODS, default: "Cash" },
    tags: { type: [String], default: [] },
    isGymFee: { type: Boolean, default: false },
    isReversed: { type: Boolean, default: false },
    reversesTxId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FinancialTransaction",
      default: null,
    },
    reversedByTxId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FinancialTransaction",
      default: null,
    },
    piggyBankId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PiggyBank",
      default: null,
    },
    returnToSpendable: { type: Boolean, default: false },
    source: { type: String, default: "manual" },
    operationId: { type: String, default: undefined },
  },
  { timestamps: true },
);

financialTransactionSchema.index({ userId: 1, monthKey: 1, dateKey: -1, createdAt: -1 });
financialTransactionSchema.index({ userId: 1, categorySlug: 1, monthKey: 1 });
financialTransactionSchema.index(
  { userId: 1, operationId: 1 },
  {
    unique: true,
    partialFilterExpression: { operationId: { $type: "string" } },
  },
);

const piggyBankSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    slug: { type: String, required: true, trim: true, lowercase: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    description: { type: String, default: "", maxlength: 240 },
    emoji: { type: String, default: "🐷", maxlength: 12 },
    targetAmount: { type: Number, default: 5000, min: 0 },
    currentBalance: { type: Number, default: 0, min: 0 },
    createdDate: { type: String, required: true },
    targetDate: { type: String, default: "" },
    status: {
      type: String,
      enum: ["active", "completed", "archived", "legacy"],
      default: "active",
    },
    isDefault: { type: Boolean, default: false },
    isLegacyUnassigned: { type: Boolean, default: false },
    archivedAt: { type: Date, default: null },
    order: { type: Number, default: 10 },
  },
  { timestamps: true },
);

piggyBankSchema.index({ userId: 1, slug: 1 }, { unique: true });

const piggyBankTransactionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    piggyBankId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PiggyBank",
      required: true,
      index: true,
    },
    monthKey: { type: String, required: true, index: true },
    type: {
      type: String,
      enum: ["deposit", "withdrawal", "migration"],
      required: true,
    },
    amount: { type: Number, required: true, min: 0.01 },
    dateKey: { type: String, required: true },
    note: { type: String, default: "", maxlength: 200 },
    source: { type: String, default: "monthly-balance", maxlength: 80 },
    reason: { type: String, default: "", maxlength: 200 },
    returnToSpendable: { type: Boolean, default: false },
    financialTransactionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FinancialTransaction",
      default: null,
    },
    legacyDepositId: { type: String, default: undefined },
    operationId: { type: String, default: undefined },
  },
  { timestamps: true },
);

piggyBankTransactionSchema.index({ userId: 1, piggyBankId: 1, dateKey: -1, createdAt: -1 });
piggyBankTransactionSchema.index(
  { userId: 1, legacyDepositId: 1 },
  {
    unique: true,
    partialFilterExpression: { legacyDepositId: { $type: "string" } },
  },
);
piggyBankTransactionSchema.index(
  { userId: 1, operationId: 1 },
  {
    unique: true,
    partialFilterExpression: { operationId: { $type: "string" } },
  },
);

const recurringCostTemplateSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    slug: { type: String, required: true, trim: true, lowercase: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    amount: { type: Number, default: 800, min: 0 },
    categorySlug: { type: String, default: "gym", trim: true, lowercase: true },
    paymentMethod: { type: String, enum: PAYMENT_METHODS, default: "Cash" },
    description: { type: String, default: "Configurable monthly recurring cost" },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

recurringCostTemplateSchema.index({ userId: 1, slug: 1 }, { unique: true });

export const ExpenseCategory =
  mongoose.models.ExpenseCategory ||
  mongoose.model("ExpenseCategory", expenseCategorySchema);
export const MonthlyFinancialPeriod =
  mongoose.models.MonthlyFinancialPeriod ||
  mongoose.model("MonthlyFinancialPeriod", monthlyFinancialPeriodSchema);
export const FinancialTransaction =
  mongoose.models.FinancialTransaction ||
  mongoose.model("FinancialTransaction", financialTransactionSchema);
export const PiggyBank =
  mongoose.models.PiggyBank || mongoose.model("PiggyBank", piggyBankSchema);
export const PiggyBankTransaction =
  mongoose.models.PiggyBankTransaction ||
  mongoose.model("PiggyBankTransaction", piggyBankTransactionSchema);
export const RecurringCostTemplate =
  mongoose.models.RecurringCostTemplate ||
  mongoose.model("RecurringCostTemplate", recurringCostTemplateSchema);
