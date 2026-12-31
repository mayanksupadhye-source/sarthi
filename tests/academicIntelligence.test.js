import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import { AcademicSubject } from "../server/models/AcademicSubject.js";
import { AcademicTimetable } from "../server/models/AcademicTimetable.js";
import { AttendanceRecord } from "../server/models/AttendanceRecord.js";
import { AttendanceEngine } from "../server/services/attendanceEngine.js";
import academicRoutes from "../server/routes/academicRoutes.js";

const BASE_PERIODS = [
  { periodId: "p1", label: "Lecture 1", startTime: "09:00", endTime: "10:00", isBreak: false, order: 1 },
  { periodId: "p2", label: "Lecture 2", startTime: "10:00", endTime: "11:00", isBreak: false, order: 2 },
  { periodId: "b1", label: "Break", startTime: "11:00", endTime: "11:15", isBreak: true, order: 3 },
  { periodId: "p3", label: "Lecture 3", startTime: "11:15", endTime: "12:15", isBreak: false, order: 4 },
  { periodId: "p4", label: "Lecture 4", startTime: "12:15", endTime: "13:15", isBreak: false, order: 5 },
];

test("1. Subject registry supports optional code, theory, practical, both & active flag", () => {
  const s1 = new AcademicSubject({ userId: "507f1f77bcf86cd799439011", name: "Data Structures", type: "both" });
  assert.equal(s1.code, "");
  assert.equal(s1.type, "both");
  assert.equal(s1.isActive, true);
  assert.equal(s1.targetAttendancePercent, 75);

  const s2 = new AcademicSubject({ userId: "507f1f77bcf86cd799439011", name: "Physics Lab", type: "practical" });
  assert.equal(s2.type, "practical");
});

test("2. Timetable versioning respects effectiveFrom/effectiveTo without rewriting history", () => {
  const v1 = { _id: "tt1", name: "Jan Early", version: 1, effectiveFrom: "2026-01-01", effectiveTo: "2026-01-15", activeDays: ["mon", "tue", "wed", "thu", "fri"] };
  const v2 = { _id: "tt2", name: "Jan Late", version: 2, effectiveFrom: "2026-01-16", effectiveTo: null, activeDays: ["mon", "tue", "wed", "thu", "fri", "sat"] };

  assert.equal(AttendanceEngine.resolveTimetableForDate([v1, v2], "2026-01-10")._id, "tt1");
  assert.equal(AttendanceEngine.resolveTimetableForDate([v1, v2], "2026-01-15")._id, "tt1");
  assert.equal(AttendanceEngine.resolveTimetableForDate([v1, v2], "2026-01-16")._id, "tt2");
  assert.equal(AttendanceEngine.resolveTimetableForDate([v1, v2], "2026-02-01")._id, "tt2");
  assert.equal(AttendanceEngine.resolveTimetableForDate([v1, v2], "2025-12-31"), null);
});

test("3. Merge consecutive periods into ONE practical session, reject non-consecutive, and unmerge cleanly", () => {
  const tt = {
    periods: BASE_PERIODS,
    slots: [
      { slotId: "mon-p3", day: "mon", periodIds: ["p3"], isMerged: false, spanCount: 1, startTime: "11:15", endTime: "12:15", slotType: "theory", subjectId: "sub1" },
      { slotId: "mon-p4", day: "mon", periodIds: ["p4"], isMerged: false, spanCount: 1, startTime: "12:15", endTime: "13:15", slotType: "theory", subjectId: "sub1" },
    ],
  };

  // Non-consecutive must fail
  assert.throws(() => {
    AttendanceEngine.mergeConsecutivePeriods(tt, { day: "mon", periodIds: ["p1", "p4"], subjectId: "sub1" });
  }, /consecutive/i);

  // Consecutive merge succeeds as 1 continuous practical session
  const merged = AttendanceEngine.mergeConsecutivePeriods(tt, {
    day: "mon",
    periodIds: ["p3", "p4"],
    subjectId: "sub1",
    slotType: "practical",
    label: "DSA Lab",
  });
  assert.equal(merged.length, 1);
  assert.equal(merged[0].isMerged, true);
  assert.equal(merged[0].spanCount, 2);
  assert.equal(merged[0].startTime, "11:15");
  assert.equal(merged[0].endTime, "13:15");
  assert.equal(merged[0].countsAsOneSession, true);

  // Unmerge restores 2 individual slots
  const restored = AttendanceEngine.unmergeSlot({ ...tt, slots: merged }, merged[0].slotId);
  assert.equal(restored.length, 2);
  assert.equal(restored[0].isMerged, false);
  assert.equal(restored[1].isMerged, false);
});

test("4. Scheduled sessions respect Sat/Sun activeDays, holidays, extra classes & count merged practical as 1 session", () => {
  const subjectsById = new Map([
    ["sub1", { _id: "sub1", name: "Data Structures", code: "CS201" }],
  ]);
  const timetables = [
    {
      _id: "tt1",
      version: 1,
      effectiveFrom: "2026-01-01",
      effectiveTo: null,
      activeDays: ["mon", "sat", "sun"],
      periods: BASE_PERIODS,
      slots: [
        { slotId: "mon-p1", day: "mon", periodIds: ["p1"], isMerged: false, spanCount: 1, startTime: "09:00", endTime: "10:00", slotType: "theory", subjectId: "sub1" },
        { slotId: "mon-merged-p3-p4", day: "mon", periodIds: ["p3", "p4"], isMerged: true, spanCount: 2, startTime: "11:15", endTime: "13:15", slotType: "practical", subjectId: "sub1" },
        { slotId: "sat-p1", day: "sat", periodIds: ["p1"], isMerged: false, spanCount: 1, startTime: "09:00", endTime: "10:00", slotType: "theory", subjectId: "sub1" },
        { slotId: "sun-p1", day: "sun", periodIds: ["p1"], isMerged: false, spanCount: 1, startTime: "09:00", endTime: "10:00", slotType: "theory", subjectId: "sub1" },
      ],
    },
  ];
  // 2026-01-03 Sat, 2026-01-04 Sun (holiday), 2026-01-05 Mon
  const exceptions = [{ date: "2026-01-04", exceptionType: "college_holiday" }];
  const sessions = AttendanceEngine.generateScheduledSessionsForRange({
    timetables,
    exceptions,
    subjectsById,
    startDate: "2026-01-03",
    endDate: "2026-01-05",
  });

  // Sat (1) + Sun (holiday=0) + Mon (1 theory + 1 merged practical) = 3 sessions total
  assert.equal(sessions.length, 3);
  const monPrac = sessions.find((s) => s.date === "2026-01-05" && s.type === "practical");
  assert.ok(monPrac);
  assert.equal(monPrac.spanCount, 2);
  assert.equal(monPrac.durationMinutes, 120);
});

test("5. Bulk attendance strictly excludes already-marked sessions and allocates chronologically without double-counting", () => {
  const scheduled = [
    { date: "2026-01-05", subjectId: "sub1", subjectName: "DSA", type: "theory", slotKey: "tt1:s1", startTime: "09:00" },
    { date: "2026-01-06", subjectId: "sub1", subjectName: "DSA", type: "theory", slotKey: "tt1:s1", startTime: "09:00" },
    { date: "2026-01-07", subjectId: "sub1", subjectName: "DSA", type: "theory", slotKey: "tt1:s1", startTime: "09:00" },
    { date: "2026-01-08", subjectId: "sub1", subjectName: "DSA", type: "theory", slotKey: "tt1:s1", startTime: "09:00" },
  ];
  const existing = [
    { subjectId: "sub1", date: "2026-01-05", type: "theory", slotKey: "tt1:s1", status: "present" },
    { subjectId: "sub1", date: "2026-01-06", type: "theory", slotKey: "tt1:s1", status: "absent" },
  ];

  const preview = AttendanceEngine.buildBulkPreview({ scheduledSessions: scheduled, existingRecords: existing });
  assert.equal(preview.length, 1);
  assert.equal(preview[0].scheduledCount, 4);
  assert.equal(preview[0].alreadyRecordedCount, 2);
  assert.equal(preview[0].pendingCount, 2);

  // Reject over-allocation
  assert.throws(() => {
    AttendanceEngine.allocateBulkUpdates({ pendingSessions: preview[0].pendingSessions, attended: 2, absent: 1, cancelled: 0 });
  }, /only 2/i);

  // Allocate remaining 2 cleanly
  const alloc = AttendanceEngine.allocateBulkUpdates({ pendingSessions: preview[0].pendingSessions, attended: 1, absent: 1, cancelled: 0 });
  assert.equal(alloc.length, 2);
  assert.equal(alloc[0].date, "2026-01-07");
  assert.equal(alloc[0].proposedStatus, "present");
  assert.equal(alloc[1].date, "2026-01-08");
  assert.equal(alloc[1].proposedStatus, "absent");
  assert.equal(alloc[0].source, "bulk");
});

test("6. Enhanced attendance intelligence & combined labeled view", () => {
  const approaching = AttendanceEngine.calculateEnhancedStatus(78, 100, 75);
  assert.equal(approaching.riskLevel, "approaching");
  assert.equal(approaching.isApproachingThreshold, true);

  const combined = AttendanceEngine.calculateCombinedStatus(
    { attendedTheorySessions: 8, totalTheorySessions: 10, attendedPracticalSessions: 4, totalPracticalSessions: 5 },
    75,
  );
  assert.equal(combined.currentPercent, 80);
  assert.match(combined.label, /Combined/i);
});

test("7. Slack Days workload feasibility excludes college hours and flags time mismatches", () => {
  const result = AttendanceEngine.evaluateWorkloadFeasibility({
    tasks: [
      { _id: "t1", title: "OS Report", priority: "P1", remainingMinutes: 180 },
      { _id: "t2", title: "DBMS Assignment", priority: "P2", remainingMinutes: 120 },
    ],
    collegeMinutesToday: 240, // 4h college
    dailyProductiveMinutes: 300,
    maxDailyWorkMinutes: 480, // 480 - 240 = 240m (4h) realistic
  });

  assert.equal(result.isRealistic, false);
  assert.equal(result.collegeHoursToday, 4);
  assert.equal(result.realisticAvailableMinutes, 240);
  assert.equal(result.deficitMinutes, 60);
  assert.equal(result.priorityOrder[0].title, "OS Report");
  assert.ok(result.summary.includes("5h"));
  assert.ok(result.summary.includes("4h"));
});

test("8. Auth guard on new academic endpoints & UI integration without new nav item", async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/academic", academicRoutes);
  const server = app.listen(0);
  const port = server.address().port;
  try {
    for (const [method, url] of [
      ["GET", `/api/academic/timetables`],
      ["GET", `/api/academic/attendance/today`],
      ["POST", `/api/academic/attendance/bulk/preview`],
      ["PUT", `/api/academic/settings`],
    ]) {
      const resp = await fetch(`http://127.0.0.1:${port}${url}`, { method, headers: { "Content-Type": "application/json" } });
      assert.equal(resp.status, 401, `${method} ${url} should require auth`);
    }
  } finally {
    server.close();
  }

  const acadHtml = fs.readFileSync(path.resolve("client/pages/academics.html"), "utf8");
  assert.ok(acadHtml.includes("acadIntelRoot"));
  assert.ok(acadHtml.includes("Weekly Timetable Builder"));
  assert.ok(acadHtml.includes("Bulk Attendance Update"));
  assert.equal((acadHtml.match(/\.acad-tabs \{/g) || []).length, 1);

  const calHtml = fs.readFileSync(path.resolve("client/pages/calendar.html"), "utf8");
  assert.ok(calHtml.includes("calendarRangeBar"));
  assert.ok(calHtml.includes("calRangeApplyBtn"));

  const dashHtml = fs.readFileSync(path.resolve("client/pages/dashboard.html"), "utf8");
  assert.ok(dashHtml.includes("todayAcademicIntelCard"));

  // Ensure AttendanceRecord supports bulkBatchId and slotKey
  const rec = new AttendanceRecord({
    userId: "507f1f77bcf86cd799439011",
    subjectId: "507f1f77bcf86cd799439012",
    date: "2026-01-05",
    type: "practical",
    slotKey: "tt1:mon-merged-p3-p4",
    source: "bulk",
    bulkBatchId: "bulk_123",
    status: "present",
  });
  assert.equal(rec.source, "bulk");
  assert.equal(rec.slotKey, "tt1:mon-merged-p3-p4");
});
