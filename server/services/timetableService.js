import {
  VALID_PRIORITIES,
  VALID_DAYS_OF_WEEK,
  PREDEFINED_TIMETABLE_CATEGORIES,
  normalizeBlockType,
  resolveBlockFlexible,
} from "../models/ScheduleTemplate.js";

const PRIORITY_WEIGHT = { P1: 1, P2: 2, P3: 3, P4: 4 };
const DAY_WEIGHT = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 7 };

export function normalizePriority(value, fallback = "P2") {
  const upper = String(value || "").trim().toUpperCase();
  return VALID_PRIORITIES.includes(upper) ? upper : fallback;
}

export function isValidPriorityInput(value) {
  if (value === undefined || value === null || value === "") return true;
  return VALID_PRIORITIES.includes(String(value).trim().toUpperCase());
}

export function normalizeDaysOfWeek(days) {
  if (!Array.isArray(days)) return [];
  const seen = new Set();
  const out = [];
  for (const d of days) {
    const code = String(d || "").trim().toLowerCase().slice(0, 3);
    if (VALID_DAYS_OF_WEEK.includes(code) && !seen.has(code)) {
      seen.add(code);
      out.push(code);
    }
  }
  return out;
}

export function normalizeTags(tags) {
  const rawList = Array.isArray(tags)
    ? tags
    : typeof tags === "string"
      ? tags.split(",")
      : [];
  const seen = new Set();
  const out = [];
  for (const item of rawList) {
    const clean = String(item || "").trim();
    if (clean && !seen.has(clean.toLowerCase())) {
      seen.add(clean.toLowerCase());
      out.push(clean);
    }
  }
  return out;
}

export function slugifyTimetableTitle(title) {
  return String(title || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function isValidTimeStr(str) {
  return typeof str === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(str.trim());
}

export function timeToMinutes(timeStr) {
  if (!timeStr || typeof timeStr !== "string") return 0;
  const [h, m] = timeStr.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

/**
 * Splits a time range into [start, end] minute segments within [0, 1440].
 */
function getDaySegments(startTime, endTime) {
  const s = timeToMinutes(startTime);
  const e = timeToMinutes(endTime);
  if (s === e) return [];
  if (e > s) return [[s, e]];
  return [
    [s, 1440],
    [0, e],
  ];
}

function daysOverlap(daysA = [], daysB = []) {
  const a = Array.isArray(daysA) ? daysA : [];
  const b = Array.isArray(daysB) ? daysB : [];
  if (a.length === 0 || b.length === 0) return true;
  return a.some((d) => b.includes(d));
}

export function blocksTimeOverlap(b1, b2) {
  if (!daysOverlap(b1.daysOfWeek, b2.daysOfWeek)) return false;
  const segs1 = getDaySegments(b1.startTime, b1.endTime);
  const segs2 = getDaySegments(b2.startTime, b2.endTime);
  for (const [s1, e1] of segs1) {
    for (const [s2, e2] of segs2) {
      if (s1 < e2 && s2 < e1) return true;
    }
  }
  return false;
}

export function findDayAwareOverlaps(blocks = [], candidateBlock = null, excludeBlockId = null) {
  const conflicts = [];
  if (candidateBlock) {
    for (const existing of blocks) {
      if (excludeBlockId && existing.blockId === excludeBlockId) continue;
      if (blocksTimeOverlap(candidateBlock, existing)) {
        conflicts.push({
          type: "time_overlap",
          block1: candidateBlock.label,
          block2: existing.label,
          time1: `${candidateBlock.startTime}-${candidateBlock.endTime}`,
          time2: `${existing.startTime}-${existing.endTime}`,
          message: `Overlap detected between "${candidateBlock.label}" and "${existing.label}".`,
        });
      }
    }
    return conflicts;
  }

  for (let i = 0; i < blocks.length; i += 1) {
    for (let j = i + 1; j < blocks.length; j += 1) {
      const b1 = blocks[i];
      const b2 = blocks[j];
      if (blocksTimeOverlap(b1, b2)) {
        conflicts.push({
          type: "time_overlap",
          block1: b1.label,
          block2: b2.label,
          time1: `${b1.startTime}-${b1.endTime}`,
          time2: `${b2.startTime}-${b2.endTime}`,
          message: `Overlap detected between "${b1.label}" and "${b2.label}".`,
        });
      }
    }
  }
  return conflicts;
}

export function normalizeBlockRecord(b = {}) {
  const plain = b.toObject ? b.toObject() : { ...b };
  return {
    ...plain,
    priority: normalizePriority(plain.priority, "P2"),
    category: String(plain.category || "study").trim() || "study",
    subjectOrProject: String(plain.subjectOrProject || "").trim(),
    description: String(plain.description || "").trim(),
    daysOfWeek: normalizeDaysOfWeek(plain.daysOfWeek || []),
    tags: normalizeTags(plain.tags || []),
    completed: Boolean(plain.completed),
    completedDates: Array.isArray(plain.completedDates) ? plain.completedDates : [],
    blockType: normalizeBlockType(plain),
    isFlexible: resolveBlockFlexible(plain),
  };
}

export function normalizeTemplateRecord(t) {
  const obj = t.toObject ? t.toObject() : { ...t };
  obj.blocks = (obj.blocks || []).map(normalizeBlockRecord);
  obj.days = normalizeDaysOfWeek(obj.days || []);
  obj.customCategories = Array.isArray(obj.customCategories) ? obj.customCategories : [];
  return obj;
}

export function collectCustomCategory(template, categoryName) {
  const clean = String(categoryName || "").trim();
  if (!clean) return;
  const predefinedSet = new Set(PREDEFINED_TIMETABLE_CATEGORIES.map((c) => c.value.toLowerCase()));
  const legacyBuiltins = new Set(["study", "college", "gym", "routine", "webdev", "dsa", "oratory", "exploration", "rest", "personal", "flexible"]);
  if (predefinedSet.has(clean.toLowerCase()) || legacyBuiltins.has(clean.toLowerCase())) return;
  const existing = Array.isArray(template.customCategories) ? template.customCategories : [];
  if (!existing.some((c) => c.toLowerCase() === clean.toLowerCase())) {
    template.customCategories = [...existing, clean];
  }
}

/**
 * Combines multi-criteria filtering and sorting over timetable blocks.
 */
export function filterAndSortBlocks(blocks = [], filters = {}) {
  const {
    priorities = [],
    categories = [],
    days = [],
    timeStart = "",
    timeEnd = "",
    completion = "all",
    activityTypes = [],
    tags = [],
    search = "",
    sortBy = "time",
    sortOrder = "asc",
    timetableDays = [],
  } = filters;

  const pSet = new Set((Array.isArray(priorities) ? priorities : String(priorities || "").split(",")).map((v) => v.trim().toUpperCase()).filter(Boolean));
  const cSet = new Set((Array.isArray(categories) ? categories : String(categories || "").split(",")).map((v) => v.trim().toLowerCase()).filter(Boolean));
  const dSet = new Set((Array.isArray(days) ? days : String(days || "").split(",")).map((v) => v.trim().toLowerCase().slice(0, 3)).filter(Boolean));
  const tSet = new Set((Array.isArray(activityTypes) ? activityTypes : String(activityTypes || "").split(",")).map((v) => v.trim().toLowerCase()).filter(Boolean));
  const tagList = (Array.isArray(tags) ? tags : String(tags || "").split(",")).map((v) => v.trim().toLowerCase()).filter(Boolean);
  const query = String(search || "").trim().toLowerCase();

  const minBound = isValidTimeStr(timeStart) ? timeToMinutes(timeStart) : null;
  const maxBound = isValidTimeStr(timeEnd) ? timeToMinutes(timeEnd) : null;

  const filtered = blocks.filter((raw) => {
    const b = normalizeBlockRecord(raw);

    if (pSet.size > 0 && !pSet.has(b.priority)) return false;

    if (cSet.size > 0 && !cSet.has(b.category.toLowerCase())) return false;

    if (dSet.size > 0) {
      const effectiveDays = b.daysOfWeek.length > 0 ? b.daysOfWeek : timetableDays;
      if (effectiveDays.length > 0 && !effectiveDays.some((d) => dSet.has(d))) {
        return false;
      }
    }

    if (minBound !== null) {
      if (timeToMinutes(b.startTime) < minBound) return false;
    }
    if (maxBound !== null) {
      if (timeToMinutes(b.startTime) > maxBound) return false;
    }

    if (completion === "completed" && !b.completed) return false;
    if (completion === "incomplete" && b.completed) return false;

    if (tSet.size > 0 && !tSet.has(String(b.blockType || "").toLowerCase())) return false;

    if (tagList.length > 0) {
      const bTags = b.tags.map((x) => x.toLowerCase());
      if (!tagList.some((tg) => bTags.some((bt) => bt.includes(tg)))) return false;
    }

    if (query) {
      const haystack = [
        b.label,
        b.subjectOrProject,
        b.description,
        b.notes,
        b.category,
        ...b.tags,
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }

    return true;
  });

  const dir = sortOrder === "desc" ? -1 : 1;
  return filtered.sort((aRaw, bRaw) => {
    const a = normalizeBlockRecord(aRaw);
    const b = normalizeBlockRecord(bRaw);
    let cmp = 0;

    if (sortBy === "priority") {
      cmp = (PRIORITY_WEIGHT[a.priority] || 2) - (PRIORITY_WEIGHT[b.priority] || 2);
    } else if (sortBy === "category") {
      cmp = a.category.localeCompare(b.category);
    } else if (sortBy === "day") {
      const da = a.daysOfWeek.length ? Math.min(...a.daysOfWeek.map((d) => DAY_WEIGHT[d] || 99)) : 0;
      const db = b.daysOfWeek.length ? Math.min(...b.daysOfWeek.map((d) => DAY_WEIGHT[d] || 99)) : 0;
      cmp = da - db;
    } else if (sortBy === "completion") {
      cmp = Number(a.completed) - Number(b.completed);
    }

    if (cmp === 0) {
      cmp = timeToMinutes(a.startTime) - timeToMinutes(b.startTime);
    }
    return cmp * dir;
  });
}
