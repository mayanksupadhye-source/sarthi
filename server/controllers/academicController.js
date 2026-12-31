import { AcademicSubject } from "../models/AcademicSubject.js";
import { AcademicTimetable, ACADEMIC_WEEKDAYS } from "../models/AcademicTimetable.js";
import { AttendanceRecord } from "../models/AttendanceRecord.js";
import { Assignment } from "../models/Assignment.js";
import { Examination } from "../models/Examination.js";
import { ScheduleException } from "../models/ScheduleException.js";
import { Setting } from "../models/Setting.js";
import { AttendanceEngine } from "../services/attendanceEngine.js";
import { Task } from "../models/Task.js";
import { AllocationService } from "../services/allocationService.js";
import { getTodayString } from "../utils/timeFormat.js";
import crypto from "crypto";

async function recalcSubjectTotals(userId, subjectId) {
  const subject = await AcademicSubject.findOne({ _id: subjectId, userId });
  if (!subject) return null;
  const allRecords = await AttendanceRecord.find({ userId, subjectId }).lean();
  const theoryConducted = allRecords.filter(
    (r) => r.type === "theory" && (r.status === "present" || r.status === "absent"),
  );
  const theoryAttended = theoryConducted.filter((r) => r.status === "present");
  const pracConducted = allRecords.filter(
    (r) => r.type === "practical" && (r.status === "present" || r.status === "absent"),
  );
  const pracAttended = pracConducted.filter((r) => r.status === "present");

  subject.totalTheorySessions = theoryConducted.length;
  subject.attendedTheorySessions = theoryAttended.length;
  subject.totalPracticalSessions = pracConducted.length;
  subject.attendedPracticalSessions = pracAttended.length;
  await subject.save();
  return subject;
}

export async function toggleAcademicCheckin(req, res, next) {
  try {
    const userId = req.user.id;
    const { date, label, blockId } = req.body;
    const targetDate = date || getTodayString();
    const taskTitle = label || "College Academics & Exam Prep";

    let task = await Task.findOne({
      userId,
      scheduledDate: targetDate,
      category: "academic",
      $or: [
        { title: taskTitle },
        { title: { $regex: /academic/i } }
      ]
    });

    if (!task) {
      task = new Task({
        userId,
        title: taskTitle,
        category: "academic",
        scheduledDate: targetDate,
        priority: "P2",
        status: "completed",
        completedAt: new Date(),
        estimatedMinutes: 0,
        actualMinutes: 0,
        remainingMinutes: 0,
        description: `Checklist completed for block ${blockId || ""}`.trim(),
      });
    } else {
      task.status = task.status === "completed" ? "pending" : "completed";
      task.completedAt = task.status === "completed" ? new Date() : null;
    }

    await task.save();
    return res.json({ success: true, task });
  } catch (err) {
    next(err);
  }
}

export async function getSubjects(req, res, next) {
  try {
    const includeArchived = req.query.includeArchived === "true";
    const filter = { userId: req.user.id };
    if (!includeArchived) filter.archivedAt = null;

    const [subjects, settings, timetables] = await Promise.all([
      AcademicSubject.find(filter).sort({ archivedAt: 1, name: 1 }).lean(),
      Setting.findOne({ userId: req.user.id }).lean(),
      AcademicTimetable.find({ userId: req.user.id }).sort({ effectiveFrom: -1 }).lean(),
    ]);

    const defaultThreshold = settings?.defaultAttendanceThreshold || 75;
    const today = getTodayString();
    const activeTT = AttendanceEngine.resolveTimetableForDate(timetables, today);

    // Derive weekly frequency from active timetable when available
    const weeklyCounts = new Map();
    if (activeTT && Array.isArray(activeTT.slots)) {
      for (const s of activeTT.slots) {
        if (!s.subjectId || !["theory", "practical"].includes(s.slotType)) continue;
        if (!(activeTT.activeDays || []).includes(s.day)) continue;
        const key = String(s.subjectId);
        if (!weeklyCounts.has(key)) weeklyCounts.set(key, { theory: 0, practical: 0 });
        weeklyCounts.get(key)[s.slotType] += 1;
      }
    }

    // Enrich with computed theory, practical, and explicitly labeled combined status
    const enriched = subjects.map((s) => {
      const target = s.targetAttendancePercent || defaultThreshold;
      const theoryStatus = AttendanceEngine.calculateEnhancedStatus(
        s.attendedTheorySessions,
        s.totalTheorySessions,
        target,
      );
      const practicalStatus =
        s.type !== "theory"
          ? AttendanceEngine.calculateEnhancedStatus(
              s.attendedPracticalSessions,
              s.totalPracticalSessions,
              target,
            )
          : null;
      const combinedStatus =
        s.type === "both"
          ? AttendanceEngine.calculateCombinedStatus(s, target)
          : null;
      const derived = weeklyCounts.get(String(s._id)) || { theory: 0, practical: 0 };

      return {
        ...s,
        isActive: s.isActive !== false && !s.archivedAt,
        derivedWeeklyTheory: derived.theory,
        derivedWeeklyPractical: derived.practical,
        theoryStatus,
        practicalStatus,
        combinedStatus,
      };
    });

    return res.json({
      success: true,
      count: enriched.length,
      defaultAttendanceThreshold: defaultThreshold,
      subjects: enriched,
    });
  } catch (err) {
    next(err);
  }
}

export async function createSubject(req, res, next) {
  try {
    const {
      code = "",
      name,
      type = "theory",
      weeklyLectureFrequency = 0,
      weeklyPracticalFrequency = 0,
      isActive = true,
      faculty = "",
      room = "",
      minimumAttendancePercent,
      targetAttendancePercent,
    } = req.body;

    if (!name || !String(name).trim()) {
      return res
        .status(400)
        .json({ success: false, error: "Subject name is required." });
    }
    if (!["theory", "practical", "both"].includes(type)) {
      return res
        .status(400)
        .json({ success: false, error: "Invalid subject type." });
    }

    const settings = await Setting.findOne({ userId: req.user.id }).lean();
    const defaultThreshold = settings?.defaultAttendanceThreshold || 75;

    const subject = await AcademicSubject.create({
      userId: req.user.id,
      code: String(code || "").trim(),
      name: String(name).trim(),
      type,
      weeklyLectureFrequency: Math.max(0, Number(weeklyLectureFrequency) || 0),
      weeklyPracticalFrequency: Math.max(0, Number(weeklyPracticalFrequency) || 0),
      isActive: Boolean(isActive),
      faculty: String(faculty || "").trim(),
      room: String(room || "").trim(),
      minimumAttendancePercent: Math.min(100, Math.max(1, Number(minimumAttendancePercent) || defaultThreshold)),
      targetAttendancePercent: Math.min(100, Math.max(1, Number(targetAttendancePercent) || defaultThreshold)),
    });

    return res.status(201).json({ success: true, subject });
  } catch (err) {
    next(err);
  }
}

export async function updateSubject(req, res, next) {
  try {
    const subject = await AcademicSubject.findOne({
      _id: req.params.id,
      userId: req.user.id,
    });
    if (!subject) {
      return res.status(404).json({ success: false, error: "Subject not found." });
    }
    const allowed = [
      "name",
      "code",
      "type",
      "weeklyLectureFrequency",
      "weeklyPracticalFrequency",
      "isActive",
      "faculty",
      "room",
      "minimumAttendancePercent",
      "targetAttendancePercent",
    ];
    for (const key of allowed) {
      if (req.body[key] === undefined) continue;
      if (key === "type" && !["theory", "practical", "both"].includes(req.body[key])) {
        return res.status(400).json({ success: false, error: "Invalid subject type." });
      }
      if (key === "name" && !String(req.body[key]).trim()) {
        return res.status(400).json({ success: false, error: "Subject name cannot be empty." });
      }
      subject[key] = req.body[key];
    }
    if (req.body.restore === true) {
      subject.archivedAt = null;
      subject.isActive = true;
    }
    await subject.save();
    return res.json({ success: true, subject });
  } catch (err) {
    next(err);
  }
}

export async function archiveSubject(req, res, next) {
  try {
    const permanent = req.query.permanent === "true";
    if (permanent) {
      const historyCount = await AttendanceRecord.countDocuments({
        userId: req.user.id,
        subjectId: req.params.id,
      });
      if (historyCount > 0) {
        return res.status(400).json({
          success: false,
          error: `Cannot permanently delete subject with ${historyCount} attendance record(s). Archive it instead to preserve history.`,
        });
      }
      const deleted = await AcademicSubject.findOneAndDelete({
        _id: req.params.id,
        userId: req.user.id,
      });
      if (!deleted) {
        return res.status(404).json({ success: false, error: "Subject not found." });
      }
      return res.json({ success: true, deleted: true, subjectId: req.params.id });
    }

    const subject = await AcademicSubject.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.id, archivedAt: null },
      { $set: { archivedAt: new Date(), isActive: false } },
      { new: true },
    );
    if (!subject)
      return res
        .status(404)
        .json({ success: false, error: "Active subject not found." });
    return res.json({ success: true, subject });
  } catch (err) {
    next(err);
  }
}

export async function markAttendance(req, res, next) {
  try {
    const {
      subjectId,
      date,
      type = "theory",
      status,
      notes = "",
      slotKey = "manual",
      timetableId = null,
      timetableVersion = 1,
      periodIds = [],
      startTime = "",
      endTime = "",
      source = "daily",
    } = req.body;

    if (
      !subjectId ||
      !date ||
      !["present", "absent", "cancelled", "exempted"].includes(status) ||
      !["theory", "practical"].includes(type) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date
    ) {
      return res.status(400).json({
        success: false,
        error: "Provide a valid subject, date, session type and attendance status.",
      });
    }

    const subject = await AcademicSubject.findOne({
      _id: subjectId,
      userId: req.user.id,
    });
    if (!subject) {
      return res.status(404).json({ success: false, error: "Subject not found." });
    }

    const safeSlotKey = String(slotKey || "manual").trim() || "manual";
    const safeSource = ["daily", "bulk", "manual"].includes(source) ? source : "daily";

    const previous = await AttendanceRecord.findOne({
      userId: req.user.id,
      subjectId,
      date,
      type,
      slotKey: safeSlotKey,
    });
    const correctionHistory = previous
      ? [
          ...(previous.correctionHistory || []),
          {
            previousStatus: previous.status,
            previousNotes: previous.notes,
            previousDate: previous.date,
            previousSource: previous.source || "daily",
            correctedAt: new Date(),
          },
        ]
      : [];

    const record = await AttendanceRecord.findOneAndUpdate(
      { userId: req.user.id, subjectId, date, type, slotKey: safeSlotKey },
      {
        $set: {
          status,
          notes,
          timetableId: timetableId || previous?.timetableId || null,
          timetableVersion: Number(timetableVersion) || previous?.timetableVersion || 1,
          periodIds: Array.isArray(periodIds) && periodIds.length > 0 ? periodIds : previous?.periodIds || [],
          startTime: startTime || previous?.startTime || "",
          endTime: endTime || previous?.endTime || "",
          source: safeSource,
          correctionHistory,
          updatedAt: new Date(),
        },
      },
      { upsert: true, new: true },
    );

    const updatedSubject = await recalcSubjectTotals(req.user.id, subjectId);

    const analysis = AttendanceEngine.calculateEnhancedStatus(
      type === "theory"
        ? updatedSubject.attendedTheorySessions
        : updatedSubject.attendedPracticalSessions,
      type === "theory"
        ? updatedSubject.totalTheorySessions
        : updatedSubject.totalPracticalSessions,
      updatedSubject.targetAttendancePercent || 75,
    );

    return res.json({
      success: true,
      record,
      subject: updatedSubject,
      analysis,
    });
  } catch (err) {
    next(err);
  }
}

export async function getAttendanceHistory(req, res, next) {
  try {
    const { subjectId, date, type, source } = req.query;
    const filter = { userId: req.user.id };
    if (subjectId) filter.subjectId = subjectId;
    if (date) filter.date = date;
    if (type && ["theory", "practical"].includes(type)) filter.type = type;
    if (source && ["daily", "bulk", "manual"].includes(source)) filter.source = source;

    const records = await AttendanceRecord.find(filter)
      .populate("subjectId", "name code type")
      .sort({ date: -1, startTime: 1, createdAt: -1 })
      .lean();

    return res.json({ success: true, count: records.length, records });
  } catch (err) {
    next(err);
  }
}

// ============================================================================
// Academic Timetable CRUD, Versioning, Practical Merge/Unmerge
// ============================================================================

export async function getAcademicTimetables(req, res, next) {
  try {
    const timetables = await AcademicTimetable.find({ userId: req.user.id })
      .sort({ effectiveFrom: -1, version: -1 })
      .populate("slots.subjectId", "name code type")
      .lean();
    const today = getTodayString();
    const active = AttendanceEngine.resolveTimetableForDate(timetables, today);
    return res.json({
      success: true,
      count: timetables.length,
      activeTimetableId: active?._id || null,
      timetables,
    });
  } catch (err) {
    next(err);
  }
}

export async function createAcademicTimetable(req, res, next) {
  try {
    const userId = req.user.id;
    const {
      name = "College Timetable",
      effectiveFrom,
      effectiveTo = null,
      activeDays = ["mon", "tue", "wed", "thu", "fri"],
      periods = [],
      useDaySpecificPeriods = false,
      dayPeriods = {},
      slots = [],
      notes = "",
    } = req.body;

    const start = isDateKey(effectiveFrom) ? effectiveFrom : getTodayString();
    if (effectiveTo && (!isDateKey(effectiveTo) || effectiveTo < start)) {
      return res.status(400).json({
        success: false,
        error: "Effective end date must be on or after the start date.",
      });
    }

    const cleanDays = (Array.isArray(activeDays) ? activeDays : []).filter((d) =>
      ACADEMIC_WEEKDAYS.includes(d),
    );
    const existingCount = await AcademicTimetable.countDocuments({ userId });

    // Close previous open-ended timetable right before the new effectiveFrom date
    // so historical attendance stays anchored to the old timetable version.
    if (existingCount > 0) {
      const [y, m, d] = start.split("-").map(Number);
      const prevEnd = new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
      await AcademicTimetable.updateMany(
        {
          userId,
          effectiveFrom: { $lt: start },
          $or: [{ effectiveTo: null }, { effectiveTo: { $gte: start } }],
        },
        { $set: { effectiveTo: prevEnd, updatedAt: new Date() } },
      );
    }

    const timetable = await AcademicTimetable.create({
      userId,
      name: String(name || "College Timetable").trim(),
      version: existingCount + 1,
      effectiveFrom: start,
      effectiveTo: effectiveTo || null,
      isActive: true,
      activeDays: cleanDays.length > 0 ? cleanDays : ["mon", "tue", "wed", "thu", "fri"],
      periods: Array.isArray(periods) ? periods : [],
      useDaySpecificPeriods: Boolean(useDaySpecificPeriods),
      dayPeriods: dayPeriods || {},
      slots: Array.isArray(slots) ? slots : [],
      notes: String(notes || "").trim(),
    });

    return res.status(201).json({ success: true, timetable });
  } catch (err) {
    next(err);
  }
}

export async function updateAcademicTimetable(req, res, next) {
  try {
    const timetable = await AcademicTimetable.findOne({
      _id: req.params.id,
      userId: req.user.id,
    });
    if (!timetable) {
      return res.status(404).json({ success: false, error: "Academic timetable not found." });
    }
    const allowed = [
      "name",
      "effectiveFrom",
      "effectiveTo",
      "activeDays",
      "periods",
      "useDaySpecificPeriods",
      "dayPeriods",
      "slots",
      "notes",
      "isActive",
    ];
    for (const key of allowed) {
      if (req.body[key] === undefined) continue;
      if (key === "activeDays") {
        timetable.activeDays = (Array.isArray(req.body.activeDays) ? req.body.activeDays : []).filter((d) =>
          ACADEMIC_WEEKDAYS.includes(d),
        );
      } else {
        timetable[key] = req.body[key];
      }
    }
    if (timetable.effectiveTo && timetable.effectiveTo < timetable.effectiveFrom) {
      return res.status(400).json({
        success: false,
        error: "Effective end date must be on or after the start date.",
      });
    }
    timetable.updatedAt = new Date();
    await timetable.save();
    return res.json({ success: true, timetable });
  } catch (err) {
    next(err);
  }
}

export async function mergeTimetablePeriods(req, res, next) {
  try {
    const timetable = await AcademicTimetable.findOne({
      _id: req.params.id,
      userId: req.user.id,
    });
    if (!timetable) {
      return res.status(404).json({ success: false, error: "Academic timetable not found." });
    }
    const { day, periodIds, subjectId = null, slotType = "practical", label = "", room = "" } = req.body;
    if (!ACADEMIC_WEEKDAYS.includes(day)) {
      return res.status(400).json({ success: false, error: "Valid weekday is required." });
    }
    if (subjectId) {
      const exists = await AcademicSubject.exists({ _id: subjectId, userId: req.user.id });
      if (!exists) return res.status(404).json({ success: false, error: "Registered subject not found." });
    }
    try {
      timetable.slots = AttendanceEngine.mergeConsecutivePeriods(timetable.toObject(), {
        day,
        periodIds,
        subjectId,
        slotType,
        label,
        room,
      });
    } catch (mergeErr) {
      return res.status(400).json({ success: false, error: mergeErr.message });
    }
    timetable.updatedAt = new Date();
    await timetable.save();
    return res.json({ success: true, timetable });
  } catch (err) {
    next(err);
  }
}

export async function unmergeTimetableSlot(req, res, next) {
  try {
    const timetable = await AcademicTimetable.findOne({
      _id: req.params.id,
      userId: req.user.id,
    });
    if (!timetable) {
      return res.status(404).json({ success: false, error: "Academic timetable not found." });
    }
    const { slotId } = req.body;
    try {
      timetable.slots = AttendanceEngine.unmergeSlot(timetable.toObject(), slotId);
    } catch (err2) {
      return res.status(400).json({ success: false, error: err2.message });
    }
    timetable.updatedAt = new Date();
    await timetable.save();
    return res.json({ success: true, timetable });
  } catch (err) {
    next(err);
  }
}

export async function getTodayAcademicAttendance(req, res, next) {
  try {
    const userId = req.user.id;
    const date = isDateKey(req.query.date) ? req.query.date : getTodayString();

    const [timetables, exceptions, subjects, records, settings] = await Promise.all([
      AcademicTimetable.find({ userId }).lean(),
      ScheduleException.find({ userId, date }).lean(),
      AcademicSubject.find({ userId }).lean(),
      AttendanceRecord.find({ userId, date }).lean(),
      Setting.findOne({ userId }).lean(),
    ]);

    const subjectsById = new Map(subjects.map((s) => [String(s._id), s]));
    const scheduled = AttendanceEngine.generateScheduledSessionsForRange({
      timetables,
      exceptions,
      subjectsById,
      startDate: date,
      endDate: date,
    });

    const sessions = scheduled.map((sess) => {
      const matched = records.find(
        (r) =>
          String(r.subjectId) === sess.subjectId &&
          r.type === sess.type &&
          (r.slotKey === sess.slotKey || !r.slotKey || r.slotKey === "manual"),
      );
      return {
        ...sess,
        status: matched ? matched.status : "pending",
        recordId: matched?._id || null,
        source: matched?.source || null,
        notes: matched?.notes || "",
        correctionCount: matched?.correctionHistory?.length || 0,
      };
    });

    // Overall, Theory, and Practical smart summaries
    const activeSubjects = subjects.filter((s) => !s.archivedAt);
    const tAtt = activeSubjects.reduce((sum, s) => sum + (s.attendedTheorySessions || 0), 0);
    const tTot = activeSubjects.reduce((sum, s) => sum + (s.totalTheorySessions || 0), 0);
    const pAtt = activeSubjects.reduce((sum, s) => sum + (s.attendedPracticalSessions || 0), 0);
    const pTot = activeSubjects.reduce((sum, s) => sum + (s.totalPracticalSessions || 0), 0);

    const activeTimetable = AttendanceEngine.resolveTimetableForDate(timetables, date);
    const summary = {
      date,
      scheduledToday: sessions.length,
      presentToday: sessions.filter((s) => s.status === "present").length,
      absentToday: sessions.filter((s) => s.status === "absent").length,
      cancelledToday: sessions.filter((s) => s.status === "cancelled").length,
      pendingToday: sessions.filter((s) => s.status === "pending").length,
      overallPercent: AttendanceEngine.calculatePercentage(tAtt + pAtt, tTot + pTot),
      theoryPercent: AttendanceEngine.calculatePercentage(tAtt, tTot),
      practicalPercent: AttendanceEngine.calculatePercentage(pAtt, pTot),
      defaultThreshold: settings?.defaultAttendanceThreshold || 75,
      activeTimetableName: activeTimetable?.name || null,
      activeTimetableVersion: activeTimetable?.version || null,
      collegeMinutesToday: sessions
        .filter((s) => s.status !== "cancelled")
        .reduce((sum, s) => sum + (s.durationMinutes || 0), 0),
    };

    return res.json({ success: true, date, summary, sessions });
  } catch (err) {
    next(err);
  }
}

export async function previewBulkAttendance(req, res, next) {
  try {
    const userId = req.user.id;
    const { startDate, endDate } = req.body;
    if (!isDateKey(startDate) || !isDateKey(endDate) || startDate > endDate) {
      return res.status(400).json({
        success: false,
        error: "Provide valid start and end dates (start <= end).",
      });
    }

    const [timetables, exceptions, subjects, existingRecords] = await Promise.all([
      AcademicTimetable.find({ userId }).lean(),
      ScheduleException.find({ userId, date: { $gte: startDate, $lte: endDate } }).lean(),
      AcademicSubject.find({ userId }).lean(),
      AttendanceRecord.find({ userId, date: { $gte: startDate, $lte: endDate } }).lean(),
    ]);

    const subjectsById = new Map(subjects.map((s) => [String(s._id), s]));
    const scheduledSessions = AttendanceEngine.generateScheduledSessionsForRange({
      timetables,
      exceptions,
      subjectsById,
      startDate,
      endDate,
    });

    const groups = AttendanceEngine.buildBulkPreview({
      scheduledSessions,
      existingRecords,
      subjectsById,
    });

    return res.json({
      success: true,
      startDate,
      endDate,
      totalScheduled: scheduledSessions.length,
      totalPending: groups.reduce((s, g) => s + g.pendingCount, 0),
      groups,
    });
  } catch (err) {
    next(err);
  }
}

export async function commitBulkAttendance(req, res, next) {
  try {
    const userId = req.user.id;
    const { entries = [], allocations = [] } = req.body;
    const batchId = `bulk_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;

    let toWrite = [];
    if (Array.isArray(allocations) && allocations.length > 0) {
      // Explicit per-session reviewed preview from UI
      toWrite = allocations;
    } else if (Array.isArray(entries) && entries.length > 0) {
      // Compute chronological allocations per entry server-side
      for (const entry of entries) {
        if (!Array.isArray(entry.pendingSessions)) continue;
        const allocated = AttendanceEngine.allocateBulkUpdates({
          pendingSessions: entry.pendingSessions,
          attended: entry.attended || 0,
          absent: entry.absent || 0,
          cancelled: entry.cancelled || 0,
        });
        toWrite.push(...allocated);
      }
    }

    if (toWrite.length === 0) {
      return res.status(400).json({
        success: false,
        error: "No bulk attendance entries to save.",
      });
    }

    const touchedSubjects = new Set();
    let savedCount = 0;

    for (const item of toWrite) {
      const status = item.proposedStatus || item.status;
      if (!["present", "absent", "cancelled", "exempted"].includes(status)) continue;
      if (!item.subjectId || !isDateKey(item.date) || !["theory", "practical"].includes(item.type)) continue;

      const slotKey = String(item.slotKey || "manual").trim() || "manual";
      // Never silently overwrite an already-recorded daily entry during bulk commit
      const existing = await AttendanceRecord.findOne({
        userId,
        subjectId: item.subjectId,
        date: item.date,
        type: item.type,
        slotKey,
      }).lean();
      if (existing) continue;

      await AttendanceRecord.create({
        userId,
        subjectId: item.subjectId,
        date: item.date,
        type: item.type,
        slotKey,
        timetableId: item.timetableId || null,
        timetableVersion: Number(item.timetableVersion) || 1,
        periodIds: Array.isArray(item.periodIds) ? item.periodIds : [],
        startTime: item.startTime || "",
        endTime: item.endTime || "",
        status,
        source: "bulk",
        bulkBatchId: batchId,
        notes: item.notes || "Entered via Bulk Attendance Update",
      });
      touchedSubjects.add(String(item.subjectId));
      savedCount += 1;
    }

    for (const sid of touchedSubjects) {
      await recalcSubjectTotals(userId, sid);
    }

    return res.status(201).json({
      success: true,
      batchId,
      savedCount,
      updatedSubjects: touchedSubjects.size,
    });
  } catch (err) {
    next(err);
  }
}

export async function updateAcademicSettings(req, res, next) {
  try {
    const allowed = {};
    if (req.body.defaultAttendanceThreshold !== undefined) {
      const v = Number(req.body.defaultAttendanceThreshold);
      if (!Number.isFinite(v) || v < 1 || v > 100) {
        return res.status(400).json({ success: false, error: "Attendance threshold must be between 1 and 100." });
      }
      allowed.defaultAttendanceThreshold = Math.round(v);
    }
    if (req.body.calendarRangeStart !== undefined) {
      if (req.body.calendarRangeStart && !isDateKey(req.body.calendarRangeStart)) {
        return res.status(400).json({ success: false, error: "Invalid calendar start date." });
      }
      allowed.calendarRangeStart = req.body.calendarRangeStart || "";
    }
    if (req.body.calendarRangeEnd !== undefined) {
      if (req.body.calendarRangeEnd && !isDateKey(req.body.calendarRangeEnd)) {
        return res.status(400).json({ success: false, error: "Invalid calendar end date." });
      }
      allowed.calendarRangeEnd = req.body.calendarRangeEnd || "";
    }
    if (allowed.calendarRangeStart && allowed.calendarRangeEnd && allowed.calendarRangeStart > allowed.calendarRangeEnd) {
      return res.status(400).json({ success: false, error: "Calendar end date must be on or after start date." });
    }
    allowed.updatedAt = new Date();

    const settings = await Setting.findOneAndUpdate(
      { userId: req.user.id },
      { $set: allowed },
      { upsert: true, new: true },
    );

    return res.json({
      success: true,
      defaultAttendanceThreshold: settings.defaultAttendanceThreshold || 75,
      calendarRangeStart: settings.calendarRangeStart || "",
      calendarRangeEnd: settings.calendarRangeEnd || "",
    });
  } catch (err) {
    next(err);
  }
}

export async function getAssignments(req, res, next) {
  try {
    const assignments = await Assignment.find({ userId: req.user.id })
      .populate("subjectId", "name code")
      .sort({ dueDate: 1, priority: 1 });
    return res.json({ success: true, count: assignments.length, assignments });
  } catch (err) {
    next(err);
  }
}

export async function createAssignment(req, res, next) {
  try {
    const {
      title,
      subjectId,
      dueDate,
      startDate = null,
      priority = "P1",
      estimatedMinutes = 60,
      description = "",
      workRequired = "",
      notes = "",
      reminderDaysBefore = [3, 2],
    } = req.body;
    if (
      !title ||
      !isDateKey(dueDate) ||
      (startDate && !isDateKey(startDate)) ||
      (startDate && startDate > dueDate)
    ) {
      return res
        .status(400)
        .json({
          success: false,
          error:
            "Assignment title, valid dates, and a deadline on/after the start date are required.",
        });
    }
    if (
      subjectId &&
      !(await AcademicSubject.exists({ _id: subjectId, userId: req.user.id }))
    )
      return res
        .status(404)
        .json({ success: false, error: "Subject not found." });

    const assignment = await Assignment.create({
      userId: req.user.id,
      title: title.trim(),
      subjectId: subjectId || null,
      dueDate,
      startDate,
      priority,
      estimatedMinutes: Number(estimatedMinutes) || 60,
      description,
      workRequired,
      notes,
      reminderDaysBefore: normalizeReminderDays(reminderDaysBefore),
      changeHistory: [
        {
          action: "created",
          after: { title: title.trim(), dueDate, status: "pending" },
        },
      ],
    });

    return res.status(201).json({ success: true, assignment });
  } catch (err) {
    next(err);
  }
}

export async function updateAssignment(req, res, next) {
  try {
    const { id } = req.params;
    const updates = { ...req.body };
    delete updates.userId;
    const allowed = [
      "title",
      "subjectId",
      "dueDate",
      "startDate",
      "priority",
      "estimatedMinutes",
      "description",
      "workRequired",
      "notes",
      "reminderDaysBefore",
      "status",
    ];
    for (const key of Object.keys(updates))
      if (!allowed.includes(key)) delete updates[key];
    if (updates.dueDate !== undefined && !isDateKey(updates.dueDate))
      return res
        .status(400)
        .json({ success: false, error: "Valid deadline is required." });
    if (updates.startDate && !isDateKey(updates.startDate))
      return res
        .status(400)
        .json({ success: false, error: "Valid start date is required." });
    if (updates.subjectId) {
      const subject = await AcademicSubject.exists({
        _id: updates.subjectId,
        userId: req.user.id,
      });
      if (!subject)
        return res
          .status(404)
          .json({ success: false, error: "Subject not found." });
    }

    const assignment = await Assignment.findOne({
      _id: id,
      userId: req.user.id,
    });

    if (!assignment)
      return res
        .status(404)
        .json({ success: false, error: "Assignment not found." });
    if (
      (updates.startDate || assignment.startDate) &&
      (updates.dueDate || assignment.dueDate) &&
      (updates.startDate || assignment.startDate) >
        (updates.dueDate || assignment.dueDate)
    )
      return res
        .status(400)
        .json({
          success: false,
          error: "Deadline must be on or after the start date.",
        });
    const before = Object.fromEntries(
      Object.keys(updates).map((key) => [key, assignment[key]]),
    );
    for (const [key, value] of Object.entries(updates))
      assignment[key] =
        key === "reminderDaysBefore" ? normalizeReminderDays(value) : value;
    assignment.changeHistory.push({
      action: updates.status === "cancelled" ? "cancelled" : "updated",
      before,
      after: updates,
    });
    await assignment.save();

    return res.json({ success: true, assignment });
  } catch (err) {
    next(err);
  }
}

export async function getExaminations(req, res, next) {
  try {
    const exams = await Examination.find({ userId: req.user.id }).sort({
      examDate: 1,
    });
    return res.json({ success: true, count: exams.length, exams });
  } catch (err) {
    next(err);
  }
}

export async function createExamination(req, res, next) {
  try {
    const {
      subjectName,
      subjectId,
      examType = "in-sem",
      examDate,
      endDate = null,
      affectedBlocks = [],
      priority = "P1",
      startTime = "10:00",
      durationMinutes = 120,
      syllabusTopics = [],
      targetMarks = 80,
      maxMarks = 100,
      notes = "",
    } = req.body;
    if (
      !subjectName ||
      !isDateKey(examDate) ||
      (endDate && (!isDateKey(endDate) || endDate < examDate))
    ) {
      return res
        .status(400)
        .json({
          success: false,
          error:
            "Examination title, valid start date, and valid end date on/after start are required.",
        });
    }
    if (
      subjectId &&
      !(await AcademicSubject.exists({ _id: subjectId, userId: req.user.id }))
    )
      return res
        .status(404)
        .json({ success: false, error: "Subject not found." });
    if (
      !Array.isArray(affectedBlocks) ||
      !(await validBlockIds(req.user.id, affectedBlocks))
    )
      return res
        .status(400)
        .json({
          success: false,
          error: "Select timetable blocks belonging to your schedule.",
        });

    const exam = await Examination.create({
      userId: req.user.id,
      subjectName: subjectName.trim(),
      subjectId: subjectId || null,
      examType,
      examDate,
      endDate,
      affectedBlocks: Array.isArray(affectedBlocks) ? affectedBlocks : [],
      priority,
      startTime,
      durationMinutes: Number(durationMinutes) || 120,
      syllabusTopics: Array.isArray(syllabusTopics)
        ? syllabusTopics
        : [syllabusTopics],
      targetMarks: Number(targetMarks) || 80,
      maxMarks: Number(maxMarks) || 100,
      notes,
      changeHistory: [
        {
          action: "created",
          after: {
            subjectName: subjectName.trim(),
            examDate,
            endDate,
            affectedBlocks,
            priority,
          },
        },
      ],
    });

    try {
      await AllocationService.replanFrom(req.user.id, getTodayString());
    } catch (replanErr) {
      console.warn("[createExamination] Replan notice:", replanErr.message);
    }

    return res.status(201).json({ success: true, exam });
  } catch (err) {
    next(err);
  }
}

export async function updateExamination(req, res, next) {
  try {
    const updates = { ...req.body };
    const allowed = [
      "subjectName",
      "subjectId",
      "examType",
      "examDate",
      "endDate",
      "affectedBlocks",
      "priority",
      "startTime",
      "durationMinutes",
      "syllabusTopics",
      "targetMarks",
      "maxMarks",
      "notes",
      "status",
    ];
    for (const key of Object.keys(updates))
      if (!allowed.includes(key)) delete updates[key];
    if (updates.subjectId) {
      const subject = await AcademicSubject.exists({
        _id: updates.subjectId,
        userId: req.user.id,
      });
      if (!subject)
        return res
          .status(404)
          .json({ success: false, error: "Subject not found." });
    }
    if (updates.examDate && !isDateKey(updates.examDate))
      return res
        .status(400)
        .json({ success: false, error: "Valid examination date is required." });
    if (
      updates.endDate &&
      (!isDateKey(updates.endDate) ||
        (updates.examDate ||
          (
            await Examination.findOne({
              _id: req.params.id,
              userId: req.user.id,
            })
          )?.examDate) > updates.endDate)
    )
      return res
        .status(400)
        .json({
          success: false,
          error: "Examination end date must be on/after start date.",
        });
    if (
      updates.affectedBlocks !== undefined &&
      (!Array.isArray(updates.affectedBlocks) ||
        !(await validBlockIds(req.user.id, updates.affectedBlocks)))
    )
      return res
        .status(400)
        .json({
          success: false,
          error: "Select timetable blocks belonging to your schedule.",
        });
    const exam = await Examination.findOne({
      _id: req.params.id,
      userId: req.user.id,
    });
    if (!exam)
      return res
        .status(404)
        .json({ success: false, error: "Examination not found." });
    const before = Object.fromEntries(
      Object.keys(updates).map((key) => [key, exam[key]]),
    );
    for (const [key, value] of Object.entries(updates)) exam[key] = value;
    exam.changeHistory.push({ action: "updated", before, after: updates });
    await exam.save();
    try {
      await AllocationService.replanFrom(req.user.id, getTodayString());
    } catch (replanErr) {
      console.warn("[updateExamination] Replan notice:", replanErr.message);
    }
    return res.json({ success: true, exam });
  } catch (err) {
    next(err);
  }
}

export async function deleteExamination(req, res, next) {
  try {
    const exam = await Examination.findOne({
      _id: req.params.id,
      userId: req.user.id,
    });
    if (!exam)
      return res
        .status(404)
        .json({ success: false, error: "Examination not found." });
    const before = {
      status: exam.status,
      subjectName: exam.subjectName,
      examDate: exam.examDate,
      endDate: exam.endDate,
    };
    exam.status = "cancelled";
    exam.changeHistory.push({
      action: "cancelled",
      before,
      after: { status: "cancelled" },
    });
    await exam.save();
    try {
      await AllocationService.replanFrom(req.user.id, getTodayString());
    } catch (replanErr) {
      console.warn("[updateExamination] Replan notice:", replanErr.message);
    }
    return res.json({ success: true, exam });
  } catch (err) {
    next(err);
  }
}

function normalizeReminderDays(value) {
  const days = (Array.isArray(value) ? value : [])
    .map(Number)
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 30);
  return [...new Set(days)].sort((a, b) => b - a);
}

function isDateKey(value) {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
  );
}

async function validBlockIds(userId, blockIds) {
  const wanted = [...new Set(blockIds.map(String))];
  if (wanted.length !== blockIds.length) return false;
  if (!wanted.length) return true;
  const templates = await (
    await import("../models/ScheduleTemplate.js")
  ).ScheduleTemplate.find({ userId })
    .select("blocks.blockId")
    .lean();
  const available = new Set(
    templates.flatMap((t) => (t.blocks || []).map((b) => b.blockId)),
  );
  return wanted.every((id) => available.has(id));
}

export async function toggleExamMode(req, res, next) {
  try {
    const { enabled, focusSubjects = [] } = req.body;

    const setting = await Setting.findOneAndUpdate(
      { userId: req.user.id },
      {
        $set: {
          examModeEnabled: Boolean(enabled),
          examModeFocusSubjects: focusSubjects,
          updatedAt: new Date(),
        },
      },
      { new: true, upsert: true },
    );

    try {
      await AllocationService.replanFrom(req.user.id, getTodayString());
    } catch (replanErr) {
      console.warn("[toggleExamMode] Replan notice:", replanErr.message);
    }

    return res.json({
      success: true,
      message: enabled
        ? "Exam Mode activated. Academic blocks and revision sessions are prioritised without deleting your other course progress."
        : "Exam Mode deactivated. Normal balanced daily schedule restored.",
      examModeEnabled: setting.examModeEnabled,
      focusSubjects: setting.examModeFocusSubjects,
    });
  } catch (err) {
    next(err);
  }
}

export async function getExamPrepSummary(req, res, next) {
  try {
    const userId = req.user.id;
    const settings = (await Setting.findOne({ userId })) || {
      examPreparationAllowanceSemester: 15,
      examPreparationMaxPerMonth: 7,
    };
    const maxSemester = settings.examPreparationAllowanceSemester || 15;
    const maxMonth = settings.examPreparationMaxPerMonth || 7;

    const exams = await Examination.find({ userId });
    const allPrepDates = [];
    const monthUsage = {};

    for (const exam of exams) {
      if (exam.preparationDates && exam.preparationDates.length > 0) {
        for (const p of exam.preparationDates) {
          allPrepDates.push({
            examId: exam._id,
            subjectName: exam.subjectName,
            date: p.date,
            templateOverride: p.templateOverride,
            notes: p.notes,
          });
          const mKey = p.date.slice(0, 7);
          monthUsage[mKey] = (monthUsage[mKey] || 0) + 1;
        }
      }
    }

    allPrepDates.sort((a, b) => a.date.localeCompare(b.date));

    return res.json({
      success: true,
      allowanceSemester: maxSemester,
      usedSemester: allPrepDates.length,
      remainingSemester: Math.max(0, maxSemester - allPrepDates.length),
      maxPerMonth: maxMonth,
      monthUsage,
      preparationDates: allPrepDates,
    });
  } catch (err) {
    next(err);
  }
}

export async function addExamPrepDate(req, res, next) {
  try {
    const { id } = req.params;
    const { date, templateOverride = "holiday", notes = "" } = req.body;
    const userId = req.user.id;

    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res
        .status(400)
        .json({
          success: false,
          error: "Valid date (YYYY-MM-DD) is required.",
        });
    }

    const exam = await Examination.findOne({ _id: id, userId });
    if (!exam) {
      return res
        .status(404)
        .json({ success: false, error: "Examination not found." });
    }

    const settings = (await Setting.findOne({ userId })) || {
      examPreparationAllowanceSemester: 15,
      examPreparationMaxPerMonth: 7,
    };
    const maxSemester = settings.examPreparationAllowanceSemester || 15;
    const maxMonth = settings.examPreparationMaxPerMonth || 7;

    const allExams = await Examination.find({ userId });
    let totalSemesterDates = 0;
    let monthDatesCount = 0;
    const targetMonth = date.slice(0, 7);

    for (const e of allExams) {
      if (e.preparationDates) {
        for (const p of e.preparationDates) {
          totalSemesterDates++;
          if (p.date.slice(0, 7) === targetMonth) {
            monthDatesCount++;
          }
          if (p.date === date) {
            return res
              .status(400)
              .json({
                success: false,
                error: `Date ${date} is already scheduled as an exam preparation day.`,
              });
          }
        }
      }
    }

    if (totalSemesterDates >= maxSemester) {
      return res.status(400).json({
        success: false,
        error: `Semester exam preparation allowance exhausted (${totalSemesterDates}/${maxSemester} days used).`,
      });
    }

    if (monthDatesCount >= maxMonth) {
      return res.status(400).json({
        success: false,
        error: `Monthly preparation day limit reached for ${targetMonth} (${monthDatesCount}/${maxMonth} days used). Maximum 7 preparation days allowed per calendar month.`,
      });
    }

    exam.preparationDates.push({
      date,
      templateOverride: templateOverride || "holiday",
      notes: notes || `Preparation for ${exam.subjectName}`,
    });
    await exam.save();

    await ScheduleException.findOneAndUpdate(
      { userId, date },
      {
        $set: {
          exceptionType: "exam_leave",
          templateOverride: templateOverride || "holiday",
          notes:
            notes || `Exam Prep Leave: ${exam.subjectName} (${exam.examType})`,
          updatedAt: new Date(),
        },
      },
      { upsert: true, new: true },
    );

    return res.status(201).json({
      success: true,
      message: `Exam preparation day scheduled for ${date} with ${templateOverride} timetable template.`,
      exam,
    });
  } catch (err) {
    next(err);
  }
}

export async function removeExamPrepDate(req, res, next) {
  try {
    const { id, date } = req.params;
    const userId = req.user.id;

    const exam = await Examination.findOne({ _id: id, userId });
    if (!exam) {
      return res
        .status(404)
        .json({ success: false, error: "Examination not found." });
    }

    exam.preparationDates = (exam.preparationDates || []).filter(
      (p) => p.date !== date,
    );
    await exam.save();

    await ScheduleException.deleteOne({
      userId,
      date,
      exceptionType: "exam_leave",
    });

    return res.json({
      success: true,
      message: `Exam preparation date ${date} removed.`,
    });
  } catch (err) {
    next(err);
  }
}
