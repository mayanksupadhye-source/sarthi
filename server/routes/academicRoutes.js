import express from "express";
import {
  getSubjects,
  createSubject,
  updateSubject,
  archiveSubject,
  markAttendance,
  getAttendanceHistory,
  getTodayAcademicAttendance,
  previewBulkAttendance,
  commitBulkAttendance,
  getAcademicTimetables,
  createAcademicTimetable,
  updateAcademicTimetable,
  mergeTimetablePeriods,
  unmergeTimetableSlot,
  updateAcademicSettings,
  getAssignments,
  createAssignment,
  updateAssignment,
  getExaminations,
  createExamination,
  updateExamination,
  deleteExamination,
  toggleExamMode,
  getExamPrepSummary,
  addExamPrepDate,
  removeExamPrepDate,
  toggleAcademicCheckin,
} from "../controllers/academicController.js";
import { authenticate } from "../middleware/auth.js";

const router = express.Router();
router.use(authenticate);

router.post("/checkin", toggleAcademicCheckin);
router.put("/settings", updateAcademicSettings);
router.get("/subjects", getSubjects);
router.post("/subjects", createSubject);
router.put("/subjects/:id", updateSubject);
router.delete("/subjects/:id", archiveSubject);

router.get("/timetables", getAcademicTimetables);
router.post("/timetables", createAcademicTimetable);
router.put("/timetables/:id", updateAcademicTimetable);
router.post("/timetables/:id/merge", mergeTimetablePeriods);
router.post("/timetables/:id/unmerge", unmergeTimetableSlot);

router.get("/attendance/today", getTodayAcademicAttendance);
router.post("/attendance/bulk/preview", previewBulkAttendance);
router.post("/attendance/bulk/commit", commitBulkAttendance);
router.post("/attendance", markAttendance);
router.get("/attendance/history", getAttendanceHistory);
router.get("/assignments", getAssignments);
router.post("/assignments", createAssignment);
router.put("/assignments/:id", updateAssignment);
router.get("/exams", getExaminations);
router.post("/exams", createExamination);
router.put("/exams/:id", updateExamination);
router.delete("/exams/:id", deleteExamination);
router.post("/exam-mode", toggleExamMode);
router.get("/exams/prep-summary", getExamPrepSummary);
router.post("/exams/:id/prep-dates", addExamPrepDate);
router.delete("/exams/:id/prep-dates/:date", removeExamPrepDate);

export default router;
