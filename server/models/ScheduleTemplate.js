import mongoose from "mongoose";

export const VALID_PRIORITIES = ["P1", "P2", "P3", "P4"];

export const PREDEFINED_TIMETABLE_CATEGORIES = [
  { value: "academics", label: "Academics", group: "Academic & Learning" },
  { value: "programming", label: "Programming", group: "Tech & Engineering" },
  { value: "dsa-cp", label: "DSA & Competitive Programming", group: "Tech & Engineering" },
  { value: "software-dev", label: "Software Development", group: "Tech & Engineering" },
  { value: "ai-ml", label: "AI & Machine Learning", group: "Tech & Engineering" },
  { value: "research", label: "Research & Publications", group: "Academic & Learning" },
  { value: "hackathons", label: "Hackathons & Competitions", group: "Tech & Engineering" },
  { value: "project-dev", label: "Project Development", group: "Tech & Engineering" },
  { value: "business", label: "Entrepreneurship & Business", group: "Career & Growth" },
  { value: "career", label: "Career Development", group: "Career & Growth" },
  { value: "interview-prep", label: "Interview Preparation", group: "Career & Growth" },
  { value: "reading", label: "Reading & Learning", group: "Academic & Learning" },
  { value: "exam-prep", label: "Revision & Examination Preparation", group: "Academic & Learning" },
  { value: "fitness", label: "Physical Fitness", group: "Wellness & Routine" },
  { value: "personal-dev", label: "Personal Development", group: "Wellness & Routine" },
  { value: "creative", label: "Creative Work", group: "Career & Growth" },
  { value: "admin", label: "Administrative Work", group: "Operations" },
  { value: "breaks", label: "Breaks & Recreation", group: "Wellness & Routine" },
  { value: "other", label: "Other / Custom", group: "Operations" },
];

export const VALID_DAYS_OF_WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

const scheduleBlockSchema = new mongoose.Schema(
  {
    blockId: { type: String, required: true },
    label: { type: String, required: true },
    startTime: { type: String, required: true }, // "05:00"
    endTime: { type: String, required: true }, // "07:30"
    durationMinutes: { type: Number, required: true },
    category: {
      type: String,
      trim: true,
      default: "study",
    },
    priority: {
      type: String,
      enum: ["P1", "P2", "P3", "P4"],
      default: "P2",
    },
    subjectOrProject: { type: String, trim: true, default: "" },
    description: { type: String, trim: true, default: "" },
    daysOfWeek: { type: [String], default: [] },
    tags: { type: [String], default: [] },
    completed: { type: Boolean, default: false },
    completedDates: { type: [String], default: [] },
    blockType: {
      type: String,
      enum: [
        "course",
        "reading",
        "night_routine",
        "checklist",
        "rest",
        "needs_review",
        // Legacy values retained for backward compatibility with pre-migration blocks
        "fixed_routine",
        "actionable_routine",
        "learning",
        "exploration",
        "deadline",
      ],
      default: "course",
    },
    courseSlug: { type: String, default: null }, // Optional link to a dynamic Course (e.g. 'dsa', 'web-development')
    isFlexible: { type: Boolean, default: undefined }, // Optional toggle for Course & Reading: can be shortened & host overflow
    isTrackable: { type: Boolean, default: false }, // Legacy field retained for migration
    isProtected: { type: Boolean, default: false }, // Legacy field retained for migration
    notes: { type: String, default: "" },
  },
  { _id: false },
);

const scheduleTemplateSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    index: true,
  },
  dayType: {
    type: String,
    trim: true,
    required: true,
  },
  slug: { type: String, trim: true },
  title: { type: String, required: true, trim: true },
  description: { type: String, trim: true, default: "" },
  days: { type: [String], default: [] },
  customCategories: { type: [String], default: [] },
  effectiveFrom: { type: String, default: "2026-01-01", index: true }, // "YYYY-MM-DD"
  version: { type: Number, default: 1 },
  blocks: [scheduleBlockSchema],
  isDefault: { type: Boolean, default: false },
  isActive: { type: Boolean, default: false },
  isSystem: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

scheduleTemplateSchema.index({ userId: 1, dayType: 1, effectiveFrom: -1 });
scheduleTemplateSchema.index({ userId: 1, isActive: 1 });
scheduleTemplateSchema.index({ userId: 1, slug: 1 });

export function normalizeBlockType(block = {}) {
  const lbl = String(block.label || "").toLowerCase();
  const cat = String(block.category || "").toLowerCase();
  const slug = String(block.courseSlug || "").toLowerCase();

  // 1. Never map night-routine to "rest." Titles or categories containing "night routine" map to night_routine.
  if (
    lbl.includes("night routine") ||
    lbl.includes("night-routine") ||
    lbl.includes("nightroutine") ||
    cat.includes("night routine") ||
    cat.includes("night-routine")
  ) {
    return "night_routine";
  }

  // 2. Only sleep maps to rest.
  if (lbl.includes("sleep") || cat === "sleep" || (lbl.includes("rest") && lbl.includes("window"))) {
    return "rest";
  }

  // 3. Reading maps to reading.
  if (cat === "reading" || slug === "reading" || lbl.includes("reading") || lbl.includes("book")) {
    return "reading";
  }

  // 4. Wake-up, meals, college, classes, practicals and oratory map to checklist.
  const checklistKeywords = [
    "wake",
    "wakeup",
    "wake-up",
    "getting ready",
    "grooming",
    "meal",
    "meals",
    "breakfast",
    "brunch",
    "lunch",
    "dinner",
    "college",
    "class",
    "classes",
    "practical",
    "practicals",
    "oratory",
    "speech",
    "gym",
    "yoga",
    "cycling",
    "exercise",
    "workout",
    "bath",
    "fresh",
    "commute",
    "travel",
    "chill",
    "movie",
    "personal",
    "tea break",
    "break",
    "breaks",
    "fitness",
    "hostel",
  ];
  if (checklistKeywords.some((kw) => lbl.includes(kw) || cat.includes(kw))) {
    return "checklist";
  }

  // 5. Course maps to active courses (Web Dev, DSA, Exploration, Programming, AI/ML, Research, Exam Prep). Progress tracked in minutes.
  if (
    (slug && slug !== "oratory") ||
    [
      "study",
      "webdev",
      "dsa",
      "dsa-cp",
      "programming",
      "software-dev",
      "ai-ml",
      "research",
      "hackathons",
      "project-dev",
      "interview-prep",
      "academics",
      "exam-prep",
      "exploration",
    ].includes(cat) ||
    lbl.includes("dsa") ||
    lbl.includes("web dev") ||
    lbl.includes("webdev") ||
    lbl.includes("bootcamp") ||
    lbl.includes("typing") ||
    lbl.includes("excel") ||
    lbl.includes("c++") ||
    lbl.includes("lecture") ||
    lbl.includes("coding") ||
    lbl.includes("programming") ||
    lbl.includes("leetcode")
  ) {
    return "course";
  }

  // If block explicitly has a canonical blockType set (e.g. user manually selected it in UI)
  const canonical = ["course", "reading", "night_routine", "checklist", "rest"];
  if (block.blockType && canonical.includes(block.blockType) && block.blockType !== "course") {
    return block.blockType;
  }

  // 6. A block you cannot classify confidently is marked "needs review". Do not guess silently.
  return "needs_review";
}

export function resolveBlockFlexible(block = {}, courseCategory = "") {
  const canonicalType = normalizeBlockType(block);
  if (!["course", "reading"].includes(canonicalType)) return false;
  if (typeof block.isFlexible === "boolean") return block.isFlexible;
  const cat = String(block.category || courseCategory || "").toLowerCase();
  const slug = String(block.courseSlug || "").toLowerCase();
  if (canonicalType === "reading" || cat === "exploration" || slug.includes("typing") || slug.includes("excel")) {
    return true;
  }
  return false;
}

export const ScheduleTemplate =
  mongoose.models.ScheduleTemplate ||
  mongoose.model("ScheduleTemplate", scheduleTemplateSchema);
