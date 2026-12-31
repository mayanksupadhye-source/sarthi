import express from "express";
import { authenticate } from "../middleware/auth.js";
import {
  addExpense,
  addIncome,
  allocateLegacyPiggy,
  createCategory,
  createPiggyBank,
  deleteCategory,
  depositPiggyBank,
  editExpense,
  editIncome,
  exportLedgerCsv,
  getCalendar,
  getCategories,
  getIncomeHistory,
  getLedger,
  getPiggyBankHistory,
  getPiggyBanks,
  getSummary,
  payGymFee,
  removeIncome,
  reverseExpense,
  reverseGymFee,
  saveGymConfig,
  updateBudgets,
  updateCategory,
  updatePiggyBank,
  withdrawPiggyBank,
} from "../controllers/financeController.js";

const router = express.Router();
router.use(authenticate);

// Monthly Summary & Calendar
router.get("/summary", getSummary);
router.get("/calendar", getCalendar);

// Monthly Income Management
router.post("/income", addIncome);
router.put("/income/:id", editIncome);
router.delete("/income/:id", removeIncome);
router.get("/income/history", getIncomeHistory);

// Expense Categories & Budgets
router.get("/categories", getCategories);
router.post("/categories", createCategory);
router.put("/categories/:slug", updateCategory);
router.delete("/categories/:slug", deleteCategory);
router.put("/budgets", updateBudgets);

// Daily Expenses CRUD & Reversal
router.post("/expenses", addExpense);
router.put("/expenses/:id", editExpense);
router.delete("/expenses/:id", reverseExpense);
router.post("/expenses/:id/reverse", reverseExpense);

// Gym Fee & Variable Monthly Cost
router.put("/gym/config", saveGymConfig);
router.post("/gym/pay", payGymFee);
router.post("/gym/reverse", reverseGymFee);

// Piggy Banks & Legacy Savings Migration Allocation
router.get("/piggy-banks", getPiggyBanks);
router.post("/piggy-banks", createPiggyBank);
router.post("/piggy-banks/allocate-legacy", allocateLegacyPiggy);
router.put("/piggy-banks/:id", updatePiggyBank);
router.post("/piggy-banks/:id/deposit", depositPiggyBank);
router.post("/piggy-banks/:id/withdraw", withdrawPiggyBank);
router.get("/piggy-banks/:id/history", getPiggyBankHistory);

// Unified Transaction Ledger & CSV Export
router.get("/ledger", getLedger);
router.get("/ledger/export.csv", exportLedgerCsv);

export default router;
