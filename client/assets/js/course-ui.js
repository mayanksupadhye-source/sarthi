/**
 * SARTHI — Unified Course, Subject & Exploration Lab UI Renderer
 *
 * Ensures every existing and newly created course, subject, learning module,
 * or Exploration Lab renders through the same SARTHI design tokens, Light/Dark
 * themes, P1–P4 priority badges, and accessible card/hierarchy markup.
 */

import { escapeHtml, formatCourseDisplayTitle, formatMinutes, getPriorityBadge } from "./utils.js";

/**
 * Shared HTML card builder for Courses, Subjects, and Exploration Labs.
 */
export function buildCourseOrLabCardHtml(entity, options = {}) {
  const {
    kind = "course", // "course" | "exploration"
    trackerHref = "",
    percent = 0,
    progressSummary = "",
    doneSummary = "",
    rightMeta = "",
    isCompleted = false,
    subtitle = "",
    extraActionButtons = "",
    dataSlugAttr = entity.slug,
  } = options;

  const displayTitle = formatCourseDisplayTitle(entity.title || entity.slug, entity.slug);
  const priority = String(entity.priority || "P2").toUpperCase();
  const priorityBadge = getPriorityBadge(priority);

  const statusBadge = isCompleted
    ? '<span class="badge badge-neutral text-xs gk-status-done" title="Completed and retained in history">✓ Completed</span>'
    : entity.status === "paused"
      ? '<span class="badge badge-warning text-xs">Paused</span>'
      : percent === 100
        ? '<span class="badge badge-success text-xs">✓ Mastered</span>'
        : '<span class="badge badge-success text-xs">Active</span>';

  const cardClass = kind === "exploration" ? "course-card track-card sarthi-entity-card" : "course-card sarthi-entity-card";
  const cardIdAttr = kind === "course" ? `id="course-${escapeHtml(entity.slug)}"` : "";
  const defaultEmoji = kind === "exploration" ? "🔬" : "📚";
  const emoji = escapeHtml(entity.emoji || defaultEmoji);
  const desc = escapeHtml(
    entity.description ||
      (kind === "exploration"
        ? "Self-directed exploration workspace."
        : "Self-directed learning and mastery track."),
  );

  const importBtnClass = kind === "exploration" ? "btn-import-exp" : "btn-import-syllabus";
  const editBtnClass = kind === "exploration" ? "btn-edit-exp" : "btn-edit-course";
  const delBtnClass = kind === "exploration" ? "btn-delete-exp" : "btn-delete-course";

  return `
    <div class="${cardClass}" ${cardIdAttr} data-slug="${escapeHtml(dataSlugAttr)}">
      <div>
        <div class="course-header sarthi-entity-card-header">
          <div style="min-width: 0;">
            <div style="display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap;">
              <h3 class="course-title sarthi-entity-title">
                <a href="${trackerHref}" style="text-decoration: none; color: inherit; display: inline-flex; align-items: center; gap: 6px;">
                  <span>${emoji}</span><span>${escapeHtml(displayTitle)}</span>
                </a>
              </h3>
              ${priorityBadge}
            </div>
            ${subtitle ? `<div class="text-subtle text-xs" style="margin-top: 2px;">${subtitle}</div>` : ""}
          </div>
          <div style="flex-shrink: 0;">${statusBadge}</div>
        </div>

        <p class="course-meta sarthi-entity-desc">${desc}</p>

        <div class="course-stats-row">
          <span>${progressSummary}</span>
          <span>${doneSummary}</span>
        </div>

        <div class="progress-bar" style="margin-bottom: var(--space-2);">
          <div class="progress-fill ${percent === 100 || isCompleted ? "sarthi-progress-fill-success" : "sarthi-progress-fill-accent"}" style="width: ${Math.max(0, Math.min(100, percent))}%;"></div>
        </div>

        ${rightMeta ? `<div class="text-subtle text-xs" style="display: flex; justify-content: space-between;">${rightMeta}</div>` : ""}
      </div>

      <div class="course-actions sarthi-entity-actions">
        <button type="button" class="btn btn-outline btn-sm ${importBtnClass}" data-slug="${escapeHtml(entity.slug)}" data-title="${escapeHtml(displayTitle)}">📥 Import CSV</button>
        <button type="button" class="btn btn-outline btn-sm ${editBtnClass}" data-slug="${escapeHtml(entity.slug)}">⚙ Settings</button>
        <button type="button" class="btn btn-outline btn-sm sarthi-btn-danger-outline ${delBtnClass}" data-slug="${escapeHtml(entity.slug)}" data-title="${escapeHtml(displayTitle)}" title="Delete">🗑 Delete</button>
        ${extraActionButtons}
        <a href="${trackerHref}" class="btn btn-primary btn-sm" style="margin-left: auto; font-weight: 600;">View Tracker →</a>
      </div>
    </div>
  `;
}

/**
 * Shared empty state for new Courses or Exploration Labs before syllabus import.
 */
export function buildEmptyEntityStateHtml(options = {}) {
  const {
    emoji = "📚",
    title = "Your Workspace",
    message = "Your workspace is registered and ready. Import a Universal 3-Level CSV syllabus or configure your settings.",
    primaryBtnId = "btnEmptyImport2",
    primaryBtnLabel = "📥 Import Syllabus CSV",
    secondaryBtnId = "btnEmptySettings",
    secondaryBtnLabel = "⚙ Settings",
  } = options;

  return `
    <div class="card sarthi-entity-card" style="text-align: center; padding: var(--space-8);">
      <div style="font-size: 2.5rem; margin-bottom: var(--space-2);">${escapeHtml(emoji)}</div>
      <h3 style="font-size: 1.125rem; font-weight: 700; color: var(--text-ink); margin-bottom: var(--space-2);">Welcome to ${escapeHtml(title)}!</h3>
      <p class="text-muted text-sm" style="max-width: 480px; margin: 0 auto var(--space-4);">
        ${escapeHtml(message)}
      </p>
      <div style="display: flex; justify-content: center; gap: var(--space-3); flex-wrap: wrap;">
        <button type="button" class="btn btn-primary btn-sm" id="${escapeHtml(primaryBtnId)}">${primaryBtnLabel}</button>
        <button type="button" class="btn btn-outline btn-sm" id="${escapeHtml(secondaryBtnId)}">${secondaryBtnLabel}</button>
      </div>
    </div>
  `;
}

/**
 * Shared Activity Rows builder inside hierarchical trees.
 */
export function buildActivityRowsHtml(acts = [], options = {}) {
  const { courseTitle = "Course", defaultMultiplier = 2 } = options;

  return acts
    .map((act) => {
      const isCompleted =
        act.status === "completed" || (act.isWatched && act.isCodeDone);
      const effort =
        act.totalEffortMinutes ||
        (act.contentDurationMinutes
          ? Math.round(act.contentDurationMinutes * defaultMultiplier)
          : 45);
      const durText = act.contentDurationMinutes
        ? `${act.contentDurationMinutes}m content · ${effort}m effort`
        : `${effort}m effort`;
      const prioBadge = act.priority
        ? `<span class="badge badge-${String(act.priority).toLowerCase()} text-xs" style="margin-right: 4px;">${escapeHtml(act.priority)}</span>`
        : "";

      return `
        <div class="tracker-lecture-row sarthi-activity-row ${isCompleted ? "completed" : ""}" data-act-id="${escapeHtml(act._id)}">
          <div style="display: flex; align-items: center; gap: var(--space-3); flex-grow: 1;">
            <input type="checkbox" class="act-complete-chk" data-id="${escapeHtml(act._id)}" data-num="${escapeHtml(act.activityNumber)}" ${isCompleted ? "checked" : ""} style="width: 17px; height: 17px; cursor: pointer; accent-color: var(--color-success);">
            <div>
              <span class="badge badge-neutral text-xs" style="margin-right: var(--space-2); font-size: 0.75rem;">#${escapeHtml(act.activityNumber)}</span>
              ${prioBadge}
              <strong class="act-title">${escapeHtml(act.title)}</strong>
              ${act.description ? `<div class="text-subtle text-xs" style="margin-top: 1px;">${escapeHtml(act.description)}</div>` : ""}
              <div class="text-subtle text-xs" style="margin-top: 2px;">
                ${durText} ${act.notes ? "· " + escapeHtml(act.notes) : ""}
              </div>
            </div>
          </div>
          <div style="display: flex; align-items: center; gap: var(--space-2); flex-shrink: 0;">
            <select class="form-select confidence-select text-xs" data-id="${escapeHtml(act._id)}" style="padding: 2px 6px; width: 95px;">
              <option value="1" ${act.confidence === 1 ? "selected" : ""}>⭐ Low</option>
              <option value="2" ${act.confidence === 2 ? "selected" : ""}>⭐⭐ Fair</option>
              <option value="3" ${!act.confidence || act.confidence === 3 ? "selected" : ""}>⭐⭐⭐ Good</option>
              <option value="4" ${act.confidence === 4 ? "selected" : ""}>⭐⭐⭐⭐ Strong</option>
              <option value="5" ${act.confidence === 5 ? "selected" : ""}>⭐⭐⭐⭐⭐ Mastered</option>
            </select>
            <a href="focus.html?title=${encodeURIComponent(courseTitle + " — " + act.title)}"
               class="btn btn-outline btn-sm"
               style="padding: 2px 8px; font-size: 0.75rem;"
               title="Focus Sprint">
              🎯 Focus
            </a>
            <span class="badge ${isCompleted ? "badge-success" : "badge-neutral"} text-xs">
              ${isCompleted ? "Done" : "Pending"}
            </span>
          </div>
        </div>
      `;
    })
    .join("");
}

/**
 * Shared 3-Level Curriculum Tree builder used by Tracker and Exploration views.
 */
export function buildHierarchyTreeHtml(hierarchy = [], options = {}) {
  let html = "";
  for (const m of hierarchy) {
    const mTotal = m.totalActivitiesCount || 0;
    const mDone = m.completedActivitiesCount || 0;
    const mPct = mTotal > 0 ? Math.round((mDone / mTotal) * 100) : 0;
    const mDur = m.totalContentMinutes
      ? `${m.totalContentMinutes}m content · ${m.totalEffortMinutes}m effort`
      : `${m.totalEffortMinutes || 0}m effort`;

    html += `
      <div class="cluster-card hierarchy-level-1 sarthi-tree-level-1" data-main-id="${escapeHtml(m.id)}">
        <div class="cluster-header sarthi-tree-header main-header" onclick="toggleNode(this)">
          <div style="flex-grow: 1; padding-right: var(--space-3);">
            <div style="display: flex; align-items: center; gap: var(--space-2);">
              <strong style="font-size: 0.9375rem; color: var(--text-ink);">${String(m.order).padStart(2, "0")}. ${escapeHtml(m.name)}</strong>
            </div>
            ${m.description ? `<div class="text-subtle text-xs" style="margin-top: 2px;">${escapeHtml(m.description)}</div>` : ""}
            <div class="text-subtle text-xs" style="margin-top: 2px; font-variant-numeric: tabular-nums;">
              ${mDur}
            </div>
          </div>
          <div style="display: flex; align-items: center; gap: var(--space-3); flex-shrink: 0;">
            <span class="badge ${mDone === mTotal && mTotal > 0 ? "badge-success" : "badge-neutral"} text-xs">
              ${mDone} / ${mTotal} (${mPct}%)
            </span>
            <span class="tree-chevron">▼</span>
          </div>
        </div>
        <div class="cluster-body" style="display: none;">
    `;

    if (m.hasSubsections && m.subsections && m.subsections.length > 0) {
      for (const s of m.subsections) {
        const sTotal = s.totalActivitiesCount || 0;
        const sDone = s.completedActivitiesCount || 0;
        const sDur = s.totalContentMinutes
          ? `${s.totalContentMinutes}m content · ${s.totalEffortMinutes}m effort`
          : `${s.totalEffortMinutes || 0}m effort`;

        html += `
          <div class="hierarchy-level-2 sarthi-tree-level-2" data-sub-id="${escapeHtml(s.id)}">
            <div class="cluster-header sarthi-tree-header sub-header" onclick="toggleNode(this)">
              <div style="flex-grow: 1; padding-right: var(--space-2);">
                <strong style="color: var(--text-ink);">${String(s.order).padStart(2, "0")}. ${escapeHtml(s.name)}</strong>
                ${s.description ? `<div class="text-subtle text-xs" style="margin-top: 1px;">${escapeHtml(s.description)}</div>` : ""}
                <div class="text-subtle text-xs" style="margin-top: 1px;">${sDur}</div>
              </div>
              <div style="display: flex; align-items: center; gap: var(--space-2); flex-shrink: 0;">
                <span class="badge ${sDone === sTotal && sTotal > 0 ? "badge-success" : "badge-neutral"} text-xs">
                  ${sDone} / ${sTotal}
                </span>
                <span class="tree-chevron">▼</span>
              </div>
            </div>
            <div class="sub-body" style="display: none; padding: var(--space-2);">
        `;

        if (s.hasSubSubsections && s.subSubsections && s.subSubsections.length > 0) {
          for (const ss of s.subSubsections) {
            const ssTotal = ss.totalActivitiesCount || 0;
            const ssDone = ss.completedActivitiesCount || 0;
            const ssDur = ss.totalContentMinutes
              ? `${ss.totalContentMinutes}m content · ${ss.totalEffortMinutes}m effort`
              : `${ss.totalEffortMinutes || 0}m effort`;

            html += `
              <div class="hierarchy-level-3 sarthi-tree-level-3" data-subsub-id="${escapeHtml(ss.id)}">
                <div class="cluster-header sarthi-tree-header subsub-header" onclick="toggleNode(this)">
                  <div style="flex-grow: 1; padding-right: var(--space-2);">
                    <strong style="color: var(--text-ink);">▸ ${escapeHtml(ss.name)}</strong>
                    ${ss.description ? `<div class="text-subtle text-xs" style="margin-top: 1px;">${escapeHtml(ss.description)}</div>` : ""}
                    <div class="text-subtle text-xs" style="margin-top: 1px;">${ssDur}</div>
                  </div>
                  <div style="display: flex; align-items: center; gap: var(--space-2); flex-shrink: 0;">
                    <span class="badge ${ssDone === ssTotal && ssTotal > 0 ? "badge-success" : "badge-neutral"} text-xs">
                      ${ssDone} / ${ssTotal}
                    </span>
                    <span class="tree-chevron">▼</span>
                  </div>
                </div>
                <div class="subsub-body" style="display: none;">
                  ${buildActivityRowsHtml(ss.activities || [], options)}
                </div>
              </div>
            `;
          }
        }

        if (s.directActivities && s.directActivities.length > 0) {
          html += buildActivityRowsHtml(s.directActivities, options);
        }

        html += "</div></div>";
      }
    }

    if (m.directActivities && m.directActivities.length > 0) {
      html += buildActivityRowsHtml(m.directActivities, options);
    }

    html += "</div></div>";
  }
  return html;
}

export { formatMinutes };
