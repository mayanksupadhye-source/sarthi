import mongoose from "mongoose";

const attendanceRecordSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    index: true,
  },
  subjectId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "AcademicSubject",
    required: true,
    index: true,
  },
  date: { type: String, required: true }, // YYYY-MM-DD in Asia/Kolkata
  type: { type: String, enum: ["theory", "practical"], default: "theory" },
  slotKey: { type: String, default: "manual", trim: true },
  timetableId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "AcademicTimetable",
    default: null,
  },
  timetableVersion: { type: Number, default: 1 },
  periodIds: { type: [String], default: [] },
  startTime: { type: String, default: "" },
  endTime: { type: String, default: "" },
  source: {
    type: String,
    enum: ["daily", "bulk", "manual"],
    default: "daily",
  },
  bulkBatchId: { type: String, default: null },
  status: {
    type: String,
    enum: ["present", "absent", "cancelled", "exempted"],
    required: true,
  },
  notes: { type: String, default: "" },
  correctionHistory: [
    {
      previousStatus: {
        type: String,
        enum: ["present", "absent", "cancelled", "exempted"],
      },
      previousNotes: { type: String, default: "" },
      previousDate: { type: String },
      previousSource: { type: String, default: "daily" },
      correctedAt: { type: Date, default: Date.now },
    },
  ],
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

attendanceRecordSchema.index(
  { userId: 1, subjectId: 1, date: 1, type: 1, slotKey: 1 },
  { unique: true },
);
attendanceRecordSchema.index({ userId: 1, date: -1 });
attendanceRecordSchema.index({ userId: 1, bulkBatchId: 1 }, { sparse: true });

export const AttendanceRecord =
  mongoose.models.AttendanceRecord ||
  mongoose.model("AttendanceRecord", attendanceRecordSchema);
