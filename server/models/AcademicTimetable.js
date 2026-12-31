import mongoose from "mongoose";

export const ACADEMIC_WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

const periodSchema = new mongoose.Schema(
  {
    periodId: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    startTime: { type: String, required: true, trim: true }, // HH:mm
    endTime: { type: String, required: true, trim: true }, // HH:mm
    isBreak: { type: Boolean, default: false },
    order: { type: Number, default: 0 },
  },
  { _id: false },
);

const slotSchema = new mongoose.Schema(
  {
    slotId: { type: String, required: true, trim: true },
    day: {
      type: String,
      enum: ACADEMIC_WEEKDAYS,
      required: true,
    },
    periodIds: { type: [String], required: true, default: [] },
    isMerged: { type: Boolean, default: false },
    spanCount: { type: Number, default: 1, min: 1 },
    startTime: { type: String, required: true, trim: true }, // HH:mm
    endTime: { type: String, required: true, trim: true }, // HH:mm
    slotType: {
      type: String,
      enum: ["theory", "practical", "break", "free", "activity"],
      default: "free",
    },
    subjectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicSubject",
      default: null,
    },
    label: { type: String, default: "", trim: true },
    room: { type: String, default: "", trim: true },
    countsAsOneSession: { type: Boolean, default: true },
  },
  { _id: false },
);

const dayPeriodsSchema = new mongoose.Schema(
  {
    mon: { type: [periodSchema], default: [] },
    tue: { type: [periodSchema], default: [] },
    wed: { type: [periodSchema], default: [] },
    thu: { type: [periodSchema], default: [] },
    fri: { type: [periodSchema], default: [] },
    sat: { type: [periodSchema], default: [] },
    sun: { type: [periodSchema], default: [] },
  },
  { _id: false },
);

const academicTimetableSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    index: true,
  },
  name: { type: String, required: true, trim: true, default: "College Timetable" },
  version: { type: Number, default: 1, min: 1 },
  effectiveFrom: { type: String, required: true, index: true }, // YYYY-MM-DD (Asia/Kolkata)
  effectiveTo: { type: String, default: null }, // YYYY-MM-DD or null for open-ended
  isActive: { type: Boolean, default: true },
  activeDays: {
    type: [String],
    default: ["mon", "tue", "wed", "thu", "fri"],
    validate: {
      validator: (arr) =>
        Array.isArray(arr) && arr.every((d) => ACADEMIC_WEEKDAYS.includes(d)),
      message: "Invalid weekday in activeDays.",
    },
  },
  periods: { type: [periodSchema], default: [] },
  useDaySpecificPeriods: { type: Boolean, default: false },
  dayPeriods: { type: dayPeriodsSchema, default: () => ({}) },
  slots: { type: [slotSchema], default: [] },
  notes: { type: String, default: "", trim: true },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

academicTimetableSchema.index({ userId: 1, effectiveFrom: -1, version: -1 });
academicTimetableSchema.index({ userId: 1, isActive: 1 });

export const AcademicTimetable =
  mongoose.models.AcademicTimetable ||
  mongoose.model("AcademicTimetable", academicTimetableSchema);
