/**
 * SARTHI — Academic Intelligence Client Module
 * Powers:
 *  - Today's Attendance & Smart Summary (Asia/Kolkata)
 *  - Subject Registry (Theory / Practical / Both, Edit, Archive/Restore, Threshold)
 *  - Dynamic Weekly Timetable Builder (Mon–Sun incl. Sat/Sun, Periods, Breaks, Merge/Unmerge Practicals, Versions)
 *  - Bulk Attendance Update (7/10/15/20 days or custom, excludes already-marked, transparent chronological preview)
 */
import { api } from "./api.js";
import { getTodayString, formatTime12 } from "./utils.js";
import { showToast } from "./toast.js";

const DAYS = [
  { key: "mon", label: "Mon" },
  { key: "tue", label: "Tue" },
  { key: "wed", label: "Wed" },
  { key: "thu", label: "Thu" },
  { key: "fri", label: "Fri" },
  { key: "sat", label: "Sat" },
  { key: "sun", label: "Sun" },
];

const DEFAULT_PERIODS = [
  { periodId: "p1", label: "Lecture 1", startTime: "09:00", endTime: "10:00", isBreak: false, order: 1 },
  { periodId: "p2", label: "Lecture 2", startTime: "10:00", endTime: "11:00", isBreak: false, order: 2 },
  { periodId: "b1", label: "Short Break", startTime: "11:00", endTime: "11:15", isBreak: true, order: 3 },
  { periodId: "p3", label: "Lecture 3", startTime: "11:15", endTime: "12:15", isBreak: false, order: 4 },
  { periodId: "p4", label: "Lecture 4", startTime: "12:15", endTime: "13:15", isBreak: false, order: 5 },
  { periodId: "b2", label: "Lunch Break", startTime: "13:15", endTime: "14:00", isBreak: true, order: 6 },
  { periodId: "p5", label: "Lecture 5", startTime: "14:00", endTime: "15:00", isBreak: false, order: 7 },
  { periodId: "p6", label: "Lecture 6", startTime: "15:00", endTime: "16:00", isBreak: false, order: 8 },
];

let state = {
  subjects: [],
  timetables: [],
  activeTimetable: null,
  selectedDay: "mon",
  mergeSelection: new Set(),
  bulkPreview: null,
  bulkAllocations: [],
  defaultThreshold: 75,
};

function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (ch) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch],
  );
}

function shiftDateStr(dateStr, delta) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

function todayIST() {
  return getTodayString();
}

export async function initAcademicIntelligence() {
  const root = document.getElementById("acadIntelRoot");
  if (!root) return;

  bindTabs();
  bindControls();
  await Promise.all([loadIntelSubjects(), loadTimetables(), loadTodayAttendance()]);
}

function bindTabs() {
  const btns = document.querySelectorAll("[data-acad-tab]");
  btns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.acadTab;
      btns.forEach((b) => b.classList.toggle("active", b === btn));
      document.querySelectorAll("[data-acad-panel]").forEach((p) => {
        p.classList.toggle("hidden", p.dataset.acadPanel !== target);
      });
      if (target === "today") loadTodayAttendance();
      if (target === "timetable") renderTimetableBuilder();
      if (target === "subjects") renderSubjectRegistry();
    });
  });
}

function bindControls() {
  // Threshold save
  document.getElementById("saveThresholdBtn")?.addEventListener("click", async () => {
    const val = Number(document.getElementById("globalThresholdInput")?.value);
    if (!Number.isFinite(val) || val < 1 || val > 100) {
      return showToast("Enter a valid threshold between 1 and 100.", "error");
    }
    try {
      await api.put("/academic/settings", { defaultAttendanceThreshold: val });
      state.defaultThreshold = val;
      showToast(`Attendance target set to ${val}%.`, "success");
      await Promise.all([loadIntelSubjects(), loadTodayAttendance()]);
      if (window.loadSubjects) window.loadSubjects();
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  // Refresh today attendance
  document.getElementById("todayAttDateInput")?.addEventListener("change", (e) => {
    loadTodayAttendance(e.target.value);
  });

  // New Timetable Version
  document.getElementById("btnNewTimetableVersion")?.addEventListener("click", async () => {
    const name = prompt("Name for the new college timetable version:", "Updated College Timetable");
    if (!name) return;
    const effectiveFrom = prompt("Effective from date (YYYY-MM-DD, Asia/Kolkata):", todayIST());
    if (!effectiveFrom) return;
    const base = state.activeTimetable;
    try {
      const res = await api.post("/academic/timetables", {
        name,
        effectiveFrom,
        activeDays: base?.activeDays || ["mon", "tue", "wed", "thu", "fri"],
        periods: base?.periods?.length ? base.periods : DEFAULT_PERIODS,
        slots: base?.slots || [],
      });
      if (res.success) {
        showToast("New timetable version created. Historical attendance stays intact.", "success");
        await loadTimetables(res.timetable._id);
      }
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  // Save Timetable
  document.getElementById("btnSaveTimetable")?.addEventListener("click", saveActiveTimetable);
  document.getElementById("btnAddPeriod")?.addEventListener("click", addPeriodPrompt);
  document.getElementById("btnMergePeriods")?.addEventListener("click", mergeSelectedPeriods);

  // Version switcher
  document.getElementById("ttVersionSelect")?.addEventListener("change", (e) => {
    const found = state.timetables.find((t) => String(t._id) === e.target.value);
    if (found) {
      state.activeTimetable = structuredClone(found);
      state.mergeSelection.clear();
      renderTimetableBuilder();
    }
  });

  // Bulk date presets
  document.querySelectorAll("[data-bulk-days]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const n = Number(btn.dataset.bulkDays);
      const end = todayIST();
      const start = shiftDateStr(end, -(n - 1));
      document.getElementById("bulkStartDate").value = start;
      document.getElementById("bulkEndDate").value = end;
      runBulkPreview();
    });
  });

  document.getElementById("btnBulkPreview")?.addEventListener("click", runBulkPreview);
  document.getElementById("btnBulkBuildAllocation")?.addEventListener("click", buildBulkAllocationPreview);
  document.getElementById("btnBulkCommit")?.addEventListener("click", commitBulkEntries);

  // Set initial dates
  const today = todayIST();
  const tdInput = document.getElementById("todayAttDateInput");
  if (tdInput && !tdInput.value) tdInput.value = today;
  const bStart = document.getElementById("bulkStartDate");
  const bEnd = document.getElementById("bulkEndDate");
  if (bStart && !bStart.value) bStart.value = shiftDateStr(today, -6);
  if (bEnd && !bEnd.value) bEnd.value = today;
}

async function loadIntelSubjects() {
  try {
    const res = await api.get("/academic/subjects?includeArchived=true");
    if (!res.success) return;
    state.subjects = res.subjects || [];
    state.defaultThreshold = res.defaultAttendanceThreshold || 75;
    const thr = document.getElementById("globalThresholdInput");
    if (thr) thr.value = state.defaultThreshold;
    renderSubjectRegistry();
  } catch (err) {
    console.warn("loadIntelSubjects:", err.message);
  }
}

async function loadTimetables(preferId = null) {
  try {
    const res = await api.get("/academic/timetables");
    if (!res.success) return;
    state.timetables = res.timetables || [];
    const pickId = preferId || res.activeTimetableId;
    const found = state.timetables.find((t) => String(t._id) === String(pickId)) || state.timetables[0];
    state.activeTimetable = found ? structuredClone(found) : null;
    renderTimetableBuilder();
  } catch (err) {
    console.warn("loadTimetables:", err.message);
  }
}

async function loadTodayAttendance(dateOverride = null) {
  const date = dateOverride || document.getElementById("todayAttDateInput")?.value || todayIST();
  const summaryEl = document.getElementById("smartAttSummary");
  const listEl = document.getElementById("todaySessionsList");
  if (!summaryEl || !listEl) return;

  try {
    const res = await api.get(`/academic/attendance/today?date=${encodeURIComponent(date)}`);
    if (!res.success) return;
    const s = res.summary;

    const fmtPct = (v) => (v == null ? "—" : `${v}%`);
    summaryEl.innerHTML = `
      <div class="acad-kpi"><span class="acad-kpi-label">Scheduled</span><strong>${s.scheduledToday}</strong></div>
      <div class="acad-kpi"><span class="acad-kpi-label">Present</span><strong style="color:var(--accent-green,#059669)">${s.presentToday}</strong></div>
      <div class="acad-kpi"><span class="acad-kpi-label">Absent</span><strong style="color:var(--color-danger,#dc2626)">${s.absentToday}</strong></div>
      <div class="acad-kpi"><span class="acad-kpi-label">Pending</span><strong style="color:var(--color-warning,#d97706)">${s.pendingToday}</strong></div>
      <div class="acad-kpi"><span class="acad-kpi-label">Overall</span><strong>${fmtPct(s.overallPercent)}</strong></div>
      <div class="acad-kpi"><span class="acad-kpi-label">Theory</span><strong>${fmtPct(s.theoryPercent)}</strong></div>
      <div class="acad-kpi"><span class="acad-kpi-label">Practical</span><strong>${fmtPct(s.practicalPercent)}</strong></div>
    `;

    if (!res.sessions.length) {
      listEl.innerHTML = `
        <div class="acad-empty">
          <p><strong>No college lectures scheduled for ${esc(date)}.</strong></p>
          <p class="text-subtle text-sm">${
            state.timetables.length === 0
              ? "Set up your Subjects and Weekly Timetable Builder to see daily lectures here."
              : "This day has no active classes (or is marked as a holiday)."
          }</p>
        </div>
      `;
      return;
    }

    listEl.innerHTML = res.sessions
      .map((sess) => {
        const badgeCls = sess.type === "practical" ? "acad-pill-prac" : "acad-pill-theory";
        const spanTag = sess.isMerged ? `<span class="badge badge-neutral">${sess.spanCount} periods merged</span>` : "";
        const srcTag = sess.source === "bulk" ? `<span class="badge badge-neutral">bulk</span>` : "";
        const statusColor =
          sess.status === "present"
            ? "is-present"
            : sess.status === "absent"
              ? "is-absent"
              : sess.status === "cancelled"
                ? "is-cancelled"
                : "is-pending";
        return `
          <div class="acad-session-row ${statusColor}">
            <div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <strong>${esc(sess.subjectName)}</strong>
                <span class="acad-pill ${badgeCls}">${sess.type === "practical" ? "Practical" : "Theory"}</span>
                ${spanTag} ${srcTag}
              </div>
              <div class="text-subtle text-xs" style="margin-top:4px;">
                ${esc(formatTime12(sess.startTime))} – ${esc(formatTime12(sess.endTime))}
                ${sess.room ? ` · Room ${esc(sess.room)}` : ""}
                · ${sess.status === "pending" ? "Not yet marked" : sess.status.toUpperCase()}
              </div>
            </div>
            <div class="acad-quick-btns">
              <button class="btn btn-sm ${sess.status === "present" ? "btn-primary" : "btn-outline"}" data-mark-status="present" data-sess='${esc(JSON.stringify(sess))}'>Present</button>
              <button class="btn btn-sm ${sess.status === "absent" ? "btn-danger" : "btn-outline"}" data-mark-status="absent" data-sess='${esc(JSON.stringify(sess))}'>Absent</button>
              <button class="btn btn-sm ${sess.status === "cancelled" ? "btn-secondary" : "btn-outline"}" data-mark-status="cancelled" data-sess='${esc(JSON.stringify(sess))}'>Cancelled</button>
            </div>
          </div>
        `;
      })
      .join("");

    listEl.querySelectorAll("[data-mark-status]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const sess = JSON.parse(btn.dataset.sess);
        const status = btn.dataset.markStatus;
        try {
          await api.post("/academic/attendance", {
            subjectId: sess.subjectId,
            date: sess.date,
            type: sess.type,
            status,
            slotKey: sess.slotKey,
            timetableId: sess.timetableId,
            timetableVersion: sess.timetableVersion,
            periodIds: sess.periodIds,
            startTime: sess.startTime,
            endTime: sess.endTime,
            source: "daily",
          });
          showToast(`${sess.subjectName} (${sess.type}) marked ${status}.`, "success");
          await Promise.all([loadTodayAttendance(date), loadIntelSubjects()]);
          if (window.loadSubjects) window.loadSubjects();
          if (window.loadAttendanceHistory) window.loadAttendanceHistory();
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });
  } catch (err) {
    listEl.innerHTML = `<p class="text-danger text-sm">${esc(err.message)}</p>`;
  }
}

function renderSubjectRegistry() {
  const el = document.getElementById("subjectRegistryList");
  if (!el) return;
  if (!state.subjects.length) {
    el.innerHTML = `<div class="acad-empty"><p>No subjects registered yet. Click <strong>+ Add Subject</strong> above to register your master subject list — you'll select these directly in your timetable without retyping names.</p></div>`;
    return;
  }

  el.innerHTML = state.subjects
    .map((s) => {
      const archived = Boolean(s.archivedAt);
      const tSt = s.theoryStatus || {};
      const pSt = s.practicalStatus || {};
      const cSt = s.combinedStatus || {};
      const tLabel = tSt.currentPercent == null ? "—" : `${tSt.currentPercent}%`;
      const pLabel = pSt.currentPercent == null ? "—" : `${pSt.currentPercent}%`;
      const typeLabel = s.type === "both" ? "Theory + Practical" : s.type === "practical" ? "Practical Only" : "Theory Only";
      return `
        <div class="acad-sub-reg-card ${archived ? "is-archived" : ""}">
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              ${s.code ? `<span class="badge badge-neutral">${esc(s.code)}</span>` : ""}
              <strong>${esc(s.name)}</strong>
              <span class="acad-pill acad-pill-theory">${typeLabel}</span>
              ${archived ? `<span class="badge badge-neutral">Archived</span>` : ""}
            </div>
            <div class="text-subtle text-xs" style="margin-top:6px;">
              ${s.type !== "practical" ? `Theory: <strong>${tLabel}</strong> (${s.attendedTheorySessions}/${s.totalTheorySessions})` : ""}
              ${s.type === "both" ? " · " : ""}
              ${s.type !== "theory" ? `Practical: <strong>${pLabel}</strong> (${s.attendedPracticalSessions}/${s.totalPracticalSessions})` : ""}
              ${s.type === "both" && cSt.currentPercent != null ? ` · Combined: ${cSt.currentPercent}%` : ""}
              · Target: ${s.targetAttendancePercent || state.defaultThreshold}%
              ${s.derivedWeeklyTheory || s.derivedWeeklyPractical ? ` · Timetable/wk: ${s.derivedWeeklyTheory || 0}T / ${s.derivedWeeklyPractical || 0}P` : ""}
            </div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn btn-outline btn-sm" data-edit-sub="${s._id}">Edit</button>
            ${
              archived
                ? `<button class="btn btn-outline btn-sm" data-restore-sub="${s._id}">Restore</button>`
                : `<button class="btn btn-outline btn-sm" data-archive-sub="${s._id}">Archive</button>`
            }
          </div>
        </div>
      `;
    })
    .join("");

  el.querySelectorAll("[data-edit-sub]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const s = state.subjects.find((x) => String(x._id) === btn.dataset.editSub);
      if (!s) return;
      const newName = prompt("Edit subject name:", s.name);
      if (!newName || !newName.trim()) return;
      const newTarget = prompt("Target attendance % (1–100):", String(s.targetAttendancePercent || 75));
      try {
        await api.put(`/academic/subjects/${s._id}`, {
          name: newName.trim(),
          targetAttendancePercent: Number(newTarget) || s.targetAttendancePercent,
        });
        showToast("Subject updated.", "success");
        await loadIntelSubjects();
        if (window.loadSubjects) window.loadSubjects();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });

  el.querySelectorAll("[data-restore-sub]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await api.put(`/academic/subjects/${btn.dataset.restoreSub}`, { restore: true });
        showToast("Subject restored.", "success");
        await loadIntelSubjects();
        if (window.loadSubjects) window.loadSubjects();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });

  el.querySelectorAll("[data-archive-sub]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Archive this subject? Historical attendance will be preserved.")) return;
      try {
        await api.delete(`/academic/subjects/${btn.dataset.archiveSub}`);
        showToast("Subject archived.", "success");
        await loadIntelSubjects();
        if (window.loadSubjects) window.loadSubjects();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });
}

function renderTimetableBuilder() {
  const host = document.getElementById("ttBuilderHost");
  const verSel = document.getElementById("ttVersionSelect");
  if (!host) return;

  if (verSel) {
    verSel.innerHTML = state.timetables.length
      ? state.timetables
          .map(
            (t) =>
              `<option value="${t._id}" ${String(t._id) === String(state.activeTimetable?._id) ? "selected" : ""}>v${t.version}: ${esc(t.name)} (${t.effectiveFrom}${t.effectiveTo ? " → " + t.effectiveTo : " → onwards"})</option>`,
          )
          .join("")
      : `<option value="">No timetable yet</option>`;
  }

  if (!state.activeTimetable) {
    host.innerHTML = `
      <div class="acad-empty">
        <p><strong>No weekly college timetable created yet.</strong></p>
        <p class="text-subtle text-sm">Create your first version to configure active college days (including Sat/Sun), lecture timings, breaks, and merged practical blocks.</p>
        <button id="btnCreateFirstTT" class="btn btn-primary btn-sm" style="margin-top:12px;">+ Create College Timetable</button>
      </div>
    `;
    document.getElementById("btnCreateFirstTT")?.addEventListener("click", async () => {
      try {
        const res = await api.post("/academic/timetables", {
          name: "Semester Timetable",
          effectiveFrom: todayIST(),
          activeDays: ["mon", "tue", "wed", "thu", "fri"],
          periods: DEFAULT_PERIODS,
          slots: [],
        });
        if (res.success) {
          showToast("Timetable created. Assign your registered subjects below.", "success");
          await loadTimetables(res.timetable._id);
        }
      } catch (err) {
        showToast(err.message, "error");
      }
    });
    return;
  }

  const tt = state.activeTimetable;
  const activeSet = new Set(tt.activeDays || []);
  const dayPeriods = (tt.periods || []).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const activeSubjects = state.subjects.filter((s) => !s.archivedAt);

  const dayTabsHtml = DAYS.map(
    (d) => `
      <button type="button" class="acad-day-chip ${state.selectedDay === d.key ? "is-selected" : ""} ${activeSet.has(d.key) ? "is-active-day" : ""}" data-tt-day="${d.key}">
        ${d.label}
      </button>
    `,
  ).join("");

  const dayChecksHtml = DAYS.map(
    (d) => `
      <label class="acad-check-chip">
        <input type="checkbox" data-toggle-day="${d.key}" ${activeSet.has(d.key) ? "checked" : ""} />
        <span>${d.label}</span>
      </label>
    `,
  ).join("");

  // Build rows for selected day (mobile-friendly single-day editor + clear merged spanning)
  const daySlots = (tt.slots || []).filter((s) => s.day === state.selectedDay);
  const coveredPeriodIds = new Set();
  const rows = [];

  for (const p of dayPeriods) {
    if (coveredPeriodIds.has(p.periodId)) continue;
    const mergedSlot = daySlots.find((s) => s.isMerged && (s.periodIds || []).includes(p.periodId));
    if (mergedSlot) {
      mergedSlot.periodIds.forEach((pid) => coveredPeriodIds.add(pid));
      const subId = mergedSlot.subjectId?._id || mergedSlot.subjectId || "";
      const subj = activeSubjects.find((x) => String(x._id) === String(subId));
      rows.push(`
        <div class="acad-tt-row is-merged">
          <div class="acad-tt-time">
            <strong>${esc(mergedSlot.label || "Merged Practical")}</strong>
            <div class="text-xs text-subtle">${formatTime12(mergedSlot.startTime)} – ${formatTime12(mergedSlot.endTime)} · ${mergedSlot.spanCount} periods (1 session)</div>
          </div>
          <div class="acad-tt-assign">
            <span class="acad-pill acad-pill-prac">Practical (Merged)</span>
            <strong>${subj ? esc(subj.name) : "Unassigned"}</strong>
          </div>
          <button type="button" class="btn btn-outline btn-sm" data-unmerge-slot="${esc(mergedSlot.slotId)}">Unmerge</button>
        </div>
      `);
      continue;
    }

    if (p.isBreak) {
      rows.push(`
        <div class="acad-tt-row is-break">
          <div class="acad-tt-time">
            <strong>${esc(p.label)}</strong>
            <div class="text-xs text-subtle">${formatTime12(p.startTime)} – ${formatTime12(p.endTime)}</div>
          </div>
          <div class="text-subtle text-sm">Break</div>
          <button type="button" class="btn btn-outline btn-sm" data-del-period="${esc(p.periodId)}">Remove</button>
        </div>
      `);
      continue;
    }

    const slot = daySlots.find((s) => !s.isMerged && (s.periodIds || [])[0] === p.periodId);
    const curSubId = slot?.subjectId?._id || slot?.subjectId || "";
    const curType = slot?.slotType || "free";
    const isChecked = state.mergeSelection.has(p.periodId);

    const optionsHtml = [
      `<option value="free||">— Free Period —</option>`,
      ...activeSubjects.flatMap((s) => {
        const opts = [];
        if (s.type === "theory" || s.type === "both") {
          opts.push(
            `<option value="theory||${s._id}" ${curType === "theory" && String(curSubId) === String(s._id) ? "selected" : ""}>${esc(s.name)} — Theory</option>`,
          );
        }
        if (s.type === "practical" || s.type === "both") {
          opts.push(
            `<option value="practical||${s._id}" ${curType === "practical" && String(curSubId) === String(s._id) ? "selected" : ""}>${esc(s.name)} — Practical</option>`,
          );
        }
        return opts;
      }),
    ].join("");

    rows.push(`
      <div class="acad-tt-row">
        <div style="display:flex;align-items:center;gap:8px;">
          <input type="checkbox" class="acad-merge-chk" data-merge-pid="${esc(p.periodId)}" ${isChecked ? "checked" : ""} title="Select consecutive periods to merge into a Practical" />
          <div class="acad-tt-time">
            <strong>${esc(p.label)}</strong>
            <div class="text-xs text-subtle">${formatTime12(p.startTime)} – ${formatTime12(p.endTime)}</div>
          </div>
        </div>
        <select class="form-select acad-slot-select" data-slot-pid="${esc(p.periodId)}" data-slot-start="${p.startTime}" data-slot-end="${p.endTime}">
          ${optionsHtml}
        </select>
        <button type="button" class="btn btn-outline btn-sm" data-del-period="${esc(p.periodId)}">×</button>
      </div>
    `);
  }

  host.innerHTML = `
    <div style="margin-bottom:12px;">
      <div class="text-xs text-subtle" style="margin-bottom:6px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;">Active College Days (Sat & Sun supported)</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">${dayChecksHtml}</div>
    </div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;">${dayTabsHtml}</div>
    <div class="acad-tt-list">${rows.join("") || '<p class="text-subtle text-sm">No periods yet. Click + Add Period.</p>'}</div>
  `;

  host.querySelectorAll("[data-toggle-day]").forEach((chk) => {
    chk.addEventListener("change", () => {
      const set = new Set(tt.activeDays || []);
      if (chk.checked) set.add(chk.dataset.toggleDay);
      else set.delete(chk.dataset.toggleDay);
      tt.activeDays = Array.from(set);
      renderTimetableBuilder();
    });
  });

  host.querySelectorAll("[data-tt-day]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedDay = btn.dataset.ttDay;
      state.mergeSelection.clear();
      renderTimetableBuilder();
    });
  });

  host.querySelectorAll("[data-merge-pid]").forEach((chk) => {
    chk.addEventListener("change", () => {
      if (chk.checked) state.mergeSelection.add(chk.dataset.mergePid);
      else state.mergeSelection.delete(chk.dataset.mergePid);
    });
  });

  host.querySelectorAll(".acad-slot-select").forEach((sel) => {
    sel.addEventListener("change", () => {
      const [slotType, subjectId] = sel.value.split("||");
      const pid = sel.dataset.slotPid;
      tt.slots = (tt.slots || []).filter(
        (s) => !(s.day === state.selectedDay && !s.isMerged && (s.periodIds || [])[0] === pid),
      );
      if (slotType !== "free" && subjectId) {
        tt.slots.push({
          slotId: `${state.selectedDay}-${pid}`,
          day: state.selectedDay,
          periodIds: [pid],
          isMerged: false,
          spanCount: 1,
          startTime: sel.dataset.slotStart,
          endTime: sel.dataset.slotEnd,
          slotType,
          subjectId,
          label: "",
          room: "",
          countsAsOneSession: true,
        });
      }
    });
  });

  host.querySelectorAll("[data-del-period]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const pid = btn.dataset.delPeriod;
      tt.periods = (tt.periods || []).filter((p) => p.periodId !== pid);
      tt.slots = (tt.slots || []).filter((s) => !(s.periodIds || []).includes(pid));
      renderTimetableBuilder();
    });
  });

  host.querySelectorAll("[data-unmerge-slot]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        const res = await api.post(`/academic/timetables/${tt._id}/unmerge`, {
          slotId: btn.dataset.unmergeSlot,
        });
        if (res.success) {
          showToast("Practical slot unmerged.", "success");
          await loadTimetables(tt._id);
        }
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });
}

async function addPeriodPrompt() {
  if (!state.activeTimetable) return showToast("Create a timetable first.", "error");
  const label = prompt("Period label (e.g. Lecture 7 or Tea Break):", "Lecture 7");
  if (!label) return;
  const startTime = prompt("Start time (HH:mm 24-hour, e.g. 16:00):", "16:00");
  const endTime = prompt("End time (HH:mm 24-hour, e.g. 17:00):", "17:00");
  if (!startTime || !endTime) return;
  const isBreak = /break|lunch/i.test(label);
  const periods = state.activeTimetable.periods || [];
  periods.push({
    periodId: `p_${Date.now()}`,
    label: label.trim(),
    startTime: startTime.trim(),
    endTime: endTime.trim(),
    isBreak,
    order: periods.length + 1,
  });
  state.activeTimetable.periods = periods;
  renderTimetableBuilder();
}

async function mergeSelectedPeriods() {
  const tt = state.activeTimetable;
  if (!tt) return;
  const periodIds = Array.from(state.mergeSelection);
  if (periodIds.length < 2) {
    return showToast("Check at least 2 consecutive lecture periods to merge into a Practical.", "error");
  }
  const activeSubjects = state.subjects.filter((s) => !s.archivedAt);
  if (!activeSubjects.length) return showToast("Register a subject first.", "error");
  const listing = activeSubjects.map((s, i) => `${i + 1}. ${s.name}`).join("\n");
  const pick = Number(prompt(`Pick subject number for this merged Practical:\n${listing}`, "1"));
  const chosen = activeSubjects[pick - 1];
  if (!chosen) return;
  const label = prompt("Label for merged session:", `${chosen.name} Practical Lab`) || `${chosen.name} Lab`;
  try {
    const res = await api.post(`/academic/timetables/${tt._id}/merge`, {
      day: state.selectedDay,
      periodIds,
      subjectId: chosen._id,
      slotType: "practical",
      label,
    });
    if (res.success) {
      state.mergeSelection.clear();
      showToast("Merged into 1 continuous practical session.", "success");
      await loadTimetables(tt._id);
    }
  } catch (err) {
    showToast(err.message, "error");
  }
}

async function saveActiveTimetable() {
  const tt = state.activeTimetable;
  if (!tt) return;
  try {
    const cleanSlots = (tt.slots || []).map((s) => ({
      ...s,
      subjectId: s.subjectId?._id || s.subjectId || null,
    }));
    const res = await api.put(`/academic/timetables/${tt._id}`, {
      activeDays: tt.activeDays,
      periods: tt.periods,
      slots: cleanSlots,
    });
    if (res.success) {
      showToast("Timetable saved. Today's Attendance & Slack Days updated.", "success");
      await Promise.all([loadTimetables(tt._id), loadTodayAttendance()]);
    }
  } catch (err) {
    showToast(err.message, "error");
  }
}

async function runBulkPreview() {
  const startDate = document.getElementById("bulkStartDate")?.value;
  const endDate = document.getElementById("bulkEndDate")?.value;
  const host = document.getElementById("bulkGroupsHost");
  const allocHost = document.getElementById("bulkAllocationHost");
  if (!host) return;
  if (allocHost) allocHost.innerHTML = "";
  state.bulkAllocations = [];
  document.getElementById("btnBulkCommit")?.classList.add("hidden");

  try {
    const res = await api.post("/academic/attendance/bulk/preview", { startDate, endDate });
    if (!res.success) return;
    state.bulkPreview = res;

    if (!res.groups.length) {
      host.innerHTML = `<div class="acad-empty"><p>No scheduled college sessions found between ${esc(startDate)} and ${esc(endDate)}.</p></div>`;
      return;
    }

    host.innerHTML = res.groups
      .map(
        (g, idx) => `
          <div class="acad-bulk-row">
            <div>
              <strong>${esc(g.subjectName)}</strong>
              <span class="acad-pill ${g.type === "practical" ? "acad-pill-prac" : "acad-pill-theory"}">${g.type}</span>
              <div class="text-xs text-subtle" style="margin-top:4px;">
                Scheduled: <strong>${g.scheduledCount}</strong> · Already recorded: <strong>${g.alreadyRecordedCount}</strong> (excluded) · Remaining pending: <strong>${g.pendingCount}</strong>
              </div>
            </div>
            ${
              g.pendingCount === 0
                ? `<span class="badge badge-success">All marked</span>`
                : `<div class="acad-bulk-inputs">
                    <label>Present<input type="number" min="0" max="${g.pendingCount}" value="${g.pendingCount}" class="form-input" data-bulk-idx="${idx}" data-bulk-field="attended" /></label>
                    <label>Absent<input type="number" min="0" max="${g.pendingCount}" value="0" class="form-input" data-bulk-idx="${idx}" data-bulk-field="absent" /></label>
                    <label>Cancelled<input type="number" min="0" max="${g.pendingCount}" value="0" class="form-input" data-bulk-idx="${idx}" data-bulk-field="cancelled" /></label>
                  </div>`
            }
          </div>
        `,
      )
      .join("");
  } catch (err) {
    showToast(err.message, "error");
  }
}

function buildBulkAllocationPreview() {
  if (!state.bulkPreview?.groups?.length) return showToast("Generate a date-range preview first.", "error");
  const allocHost = document.getElementById("bulkAllocationHost");
  const built = [];

  for (let idx = 0; idx < state.bulkPreview.groups.length; idx++) {
    const g = state.bulkPreview.groups[idx];
    if (!g.pendingCount) continue;
    const att = Number(document.querySelector(`[data-bulk-idx="${idx}"][data-bulk-field="attended"]`)?.value || 0);
    const abs = Number(document.querySelector(`[data-bulk-idx="${idx}"][data-bulk-field="absent"]`)?.value || 0);
    const can = Number(document.querySelector(`[data-bulk-idx="${idx}"][data-bulk-field="cancelled"]`)?.value || 0);
    if (att + abs + can > g.pendingCount) {
      return showToast(`${g.subjectName} (${g.type}): total exceeds ${g.pendingCount} pending session(s).`, "error");
    }
    const sorted = [...g.pendingSessions].sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
    const total = att + abs + can;
    for (let i = 0; i < total; i++) {
      let proposedStatus = "present";
      if (i < att) proposedStatus = "present";
      else if (i < att + abs) proposedStatus = "absent";
      else proposedStatus = "cancelled";
      built.push({ ...sorted[i], proposedStatus, source: "bulk" });
    }
  }

  state.bulkAllocations = built;
  if (!built.length) {
    allocHost.innerHTML = `<p class="text-subtle text-sm">No pending sessions selected to allocate.</p>`;
    document.getElementById("btnBulkCommit")?.classList.add("hidden");
    return;
  }

  allocHost.innerHTML = `
    <div style="margin-top:14px;">
      <strong class="text-sm">Transparent Allocation Preview (${built.length} session(s) — marked as <code>bulk</code>)</strong>
      <div class="acad-alloc-list">
        ${built
          .map(
            (item, i) => `
            <div class="acad-alloc-item">
              <span>${esc(item.date)} · ${esc(item.subjectName)} (${item.type}) · ${formatTime12(item.startTime)}</span>
              <select class="form-select" style="width:auto;min-width:120px;" data-alloc-idx="${i}">
                <option value="present" ${item.proposedStatus === "present" ? "selected" : ""}>Present</option>
                <option value="absent" ${item.proposedStatus === "absent" ? "selected" : ""}>Absent</option>
                <option value="cancelled" ${item.proposedStatus === "cancelled" ? "selected" : ""}>Cancelled</option>
              </select>
            </div>`,
          )
          .join("")}
      </div>
    </div>
  `;

  allocHost.querySelectorAll("[data-alloc-idx]").forEach((sel) => {
    sel.addEventListener("change", () => {
      state.bulkAllocations[Number(sel.dataset.allocIdx)].proposedStatus = sel.value;
    });
  });
  document.getElementById("btnBulkCommit")?.classList.remove("hidden");
}

async function commitBulkEntries() {
  if (!state.bulkAllocations.length) return;
  try {
    const res = await api.post("/academic/attendance/bulk/commit", {
      allocations: state.bulkAllocations,
    });
    if (res.success) {
      showToast(`Saved ${res.savedCount} bulk attendance record(s) without double-counting.`, "success");
      state.bulkAllocations = [];
      document.getElementById("btnBulkCommit")?.classList.add("hidden");
      document.getElementById("bulkAllocationHost").innerHTML = "";
      await Promise.all([runBulkPreview(), loadIntelSubjects(), loadTodayAttendance()]);
      if (window.loadSubjects) window.loadSubjects();
      if (window.loadAttendanceHistory) window.loadAttendanceHistory();
    }
  } catch (err) {
    showToast(err.message, "error");
  }
}
