import { getCurrentUser, logoutUser, normalizeTheme } from "./auth.js";
import { api } from "./api.js";
import {
  escapeHtml,
  formatCourseDisplayTitle,
  getTodayString,
} from "./utils.js";
import { toggleTheme as sarthiToggleTheme } from "./sarthi-fx.js";
import {
  initCapacitorBridge,
  isNativeApp,
  resolveAppRoute,
  syncNativeNotifications,
  syncNativeStatusBar,
} from "./capacitor-bridge.js";

// Give every page that uses this navigation the shared theme
if (!document.querySelector('link[href*="sarthi-theme.css"]')) {
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = new URL("../css/sarthi-theme.css", import.meta.url).href;
  document.head.appendChild(link);
}

// Global application identity configuration (never hardcoded in templates)
export const APP_CONFIG = {
  name: "SARTHI",
  tagline: "Student OS · सारथी",
  version: "2.0.0",
};

const COURSE_NAV_CACHE_TTL = 60_000;
const COURSE_NAV_CHANGE_KEY = "sarthi_courses_last_change";
const TOPBAR_SUMMARY_CACHE_TTL = 30_000;
const FOCUS_ACTIVE_CACHE_TTL = 15_000;
const REMINDERS_CACHE_TTL = 60_000;
const NOTIF_READ_KEY = "sarthi_read_reminders";
const prefetchedNavigationPages = new Set();

function getUserScopedCacheKey(prefix) {
  const user = getCurrentUser();
  const userId = String(user?.id || user?._id || "guest");
  return `${prefix}:${userId}`;
}

/**
 * Returns custom-drawn SVG Flame markup with tier-based glow and color.
 * Tiers: spark (1-2), steady (3-6), strong (7-13), roaring (14-29), blaze (30+)
 */
export function getFlameSvg(tier = "steady", width = 22, height = 26) {
  let primaryColor = "var(--flame-1, #FF5722)";
  let innerColor = "var(--flame-2, #FFD54F)";

  if (tier === "blaze") {
    primaryColor = "#FF7043";
    innerColor = "#FFEE58";
  } else if (tier === "spark") {
    primaryColor = "#F4511E";
    innerColor = "#FFB74D";
  }

  return `
    <svg class="flame-svg flame-${tier}" width="${width}" height="${height}" viewBox="0 0 24 30" fill="none" aria-hidden="true">
      <path d="M12 2C12 2 15 7 15 11C15 13 14 14.5 13 15C13 13 12 11 10 10C10 14 7 16 7 20C7 24 10 27 14 27C18.5 27 21 23.5 21 19C21 12 12 2 12 2Z" style="fill:${primaryColor}"/>
      <path d="M13 18C13 18 14.5 19 14.5 21C14.5 22.5 13.5 24 12 24C10.5 24 9.5 23 9.5 21.5C9.5 19.5 11.5 18 13 18Z" style="fill:${innerColor}"/>
    </svg>
  `;
}

/**
 * Renders the responsive application shell:
 * - Desktop side rail with grouped, purposeful hierarchy
 * - Topbar with persistent streak flame, active timer, theme switcher
 * - Mobile bottom bar with 5 primary touch destinations (>= 44px)
 */
export function renderLayout(activePageKey = "dashboard") {
  // Guard against duplicate sidebar injection when called early + after auth
  if (document.getElementById("appSidebar")) {
    return;
  }

  const user = getCurrentUser() || {
    name: "Student",
    email: "user@sarthi.app",
  };
  document.body.dataset.section = activePageKey;

  // Initialise active theme
  initTheme();

  // 1. Sidebar HTML
  const sidebarHtml = `
    <aside class="app-sidebar" id="appSidebar" aria-label="Primary navigation">
      <div class="sidebar-brand">
        <img class="brand-monogram" src="../assets/logo.png" alt="SARTHI logo">
        <div class="brand-text">
          <span class="brand-title">${APP_CONFIG.name}</span>
          <span class="brand-tagline">${APP_CONFIG.tagline}</span>
        </div>
        <button id="sidebarCollapseToggle" class="sidebar-collapse-toggle" type="button" aria-label="Collapse sidebar" title="Collapse sidebar">‹</button>
      </div>

      <nav class="sidebar-nav">
        <!-- Daily Execution -->
        <div>
          <div class="nav-section-label">Execution</div>
          <ul class="nav-list">
            <li class="nav-item ${activePageKey === "dashboard" ? "active" : ""}">
              <a href="dashboard.html"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v3M4 18h16M7 18a5 5 0 0 1 10 0M5 9l2 2M19 9l-2 2"/></svg> Today</a>
            </li>
            <li class="nav-item ${activePageKey === "tasks" ? "active" : ""}">
              <a href="tasks.html"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11M3 6l1 1 2-2M3 12l1 1 2-2M3 18l1 1 2-2"/></svg> Tasks & Backlog</a>
            </li>
            <li class="nav-item ${activePageKey === "planner" ? "active" : ""}">
              <a href="planner.html"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 1-8 5M12 8a4 4 0 1 1-4 4"/></svg> Adaptive Planner</a>
            </li>
            <li class="nav-item ${activePageKey === "timetable" ? "active" : ""}">
              <a href="timetable.html"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 .1 0M12 7v5l4 2"/></svg> Timetable</a>
            </li>
            <li class="nav-item ${activePageKey === "calendar" ? "active" : ""}">
              <a href="calendar.html"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v15H4zM4 10h16M8 3v5M16 3v5"/></svg> Calendar</a>
            </li>
            <li class="nav-item ${activePageKey === "focus" ? "active" : ""}">
              <a href="focus.html"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 .1 0M12 9a3 3 0 1 0 .1 0"/></svg> Focus Timer</a>
            </li>
          </ul>
        </div>

        <!-- Learning & Skills -->
        <div>
          <div class="nav-section-label">Learning Tracks</div>
          <ul class="nav-list">
            <li class="nav-item ${activePageKey === "courses" ? "active" : ""}">
              <a href="courses.html"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6Q8 3 3 5v14q5-2 9 1 4-3 9-1V5q-5-2-9 1v14"/></svg> Courses Hub</a>
            </li>
            <li class="nav-item ${activePageKey === "explore" ? "active" : ""}">
              <a href="explore.html"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 .1 0M16 8l-2 6-6 2 2-6z"/></svg> Exploration Lab</a>
            </li>
            <li class="nav-item ${activePageKey === "oratory" ? "active" : ""}">
              <a href="oratory.html"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v3"/></svg> Oratory</a>
            </li>
            <li class="nav-course-group" id="activeCourseNavGroup" hidden>
              <span class="nav-course-label">My Courses</span>
              <ul class="nav-list nav-course-list" id="activeCourseNav" aria-label="Active and paused courses"></ul>
            </li>
            <li class="nav-course-group" id="activeExplorationNavGroup" hidden>
              <span class="nav-course-label">My Explorations</span>
              <ul class="nav-list nav-course-list" id="activeExplorationNav" aria-label="Active explorations"></ul>
            </li>
          </ul>
        </div>

        <!-- Academics & Projects -->
        <div>
          <div class="nav-section-label">Academics & Projects</div>
          <ul class="nav-list">
            <li class="nav-item ${activePageKey === "academics" ? "active" : ""}">
              <a href="academics.html"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 9l10-5 10 5-10 5zM6 12v5q6 4 12 0v-5"/></svg> Attendance & Exams</a>
            </li>
            <li class="nav-item ${activePageKey === "hackathons" ? "active" : ""}">
              <a href="hackathons.html"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 22V3h14l-3 5 3 5H5"/></svg> Hackathon Hub</a>
            </li>
          </ul>
        </div>

        <!-- Routines & Identity -->
        <div>
          <div class="nav-section-label">Routines & Mindset</div>
          <ul class="nav-list">
            <li class="nav-item ${activePageKey === "fitness" ? "active" : ""}">
              <a href="fitness.html"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6M7 6v12M17 6v12M20 9v6M7 12h10"/></svg> Gym & Weight (90→73)</a>
            </li>
            <li class="nav-item ${activePageKey === "habits" ? "active" : ""}">
              <a href="habits.html"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 15h16q-2 6-8 6t-8-6M12 3q5 6 0 9-5-3 0-9"/></svg> Night Routine & Habits</a>
            </li>
            <li class="nav-item ${activePageKey === "journal" ? "active" : ""}">
              <a href="journal.html"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h13v18H6zM3 8h5M3 16h5"/></svg> Journal & Notes</a>
            </li>
            <li class="nav-item ${activePageKey === "evidence" ? "active" : ""}">
              <a href="evidence.html"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 21h8M9 21V8l3-5 3 5v13"/></svg> Evidence Locker</a>
            </li>
            <li class="nav-item ${activePageKey === "reset-room" ? "active" : ""}">
              <a href="reset-room.html"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19C4 8 12 4 20 4c0 10-5 17-15 15l7-7"/></svg> Reset Room</a>
            </li>
            <li class="nav-item ${activePageKey === "reading" ? "active" : ""}">
              <a href="reading.html"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4z"/></svg> Business Reading</a>
            </li>
            <li class="nav-item ${activePageKey === "sharemarket" ? "active" : ""}">
              <a href="sharemarket.html"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17l6-6 4 4 8-9M15 6h6v6"/></svg> Share Market</a>
            </li>
            <li class="nav-item ${activePageKey === "expenses" || activePageKey === "rewards" ? "active" : ""}">
              <a href="expenses.html"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18v12H3zM16 12h4M7 10h5"/></svg> Expenses</a>
            </li>
          </ul>
        </div>

        <!-- System -->
        <div>
          <div class="nav-section-label">System</div>
          <ul class="nav-list">
            <li class="nav-item ${activePageKey === "analytics" ? "active" : ""}">
              <a href="analytics.html"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg> Analytics</a>
            </li>
            <li class="nav-item ${activePageKey === "settings" ? "active" : ""}">
              <a href="settings.html"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h2M10 17h10M16 4v6M8 14v6"/></svg> Settings & Voice</a>
            </li>
            <li class="nav-item ${activePageKey === "styleguide" ? "active" : ""}">
              <a href="styleguide.html"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20 20 4M14 4h6v6M4 4l16 16"/></svg> Style Guide</a>
            </li>
          </ul>
        </div>
      </nav>

      <div class="sidebar-footer">
        <div class="user-pill">
          <div class="user-avatar">${(user.name || "S")[0].toUpperCase()}</div>
          <span class="user-name">${user.name || "User"}</span>
        </div>
        <button id="sidebarThemeToggle" class="sidebar-theme" type="button" aria-label="Switch light or dark theme" title="Switch theme">
          <svg class="nav-ic sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3"/></svg>
          <svg class="nav-ic moon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M15 6a7 7 0 1 0 3 10 6 6 0 0 1-3-10"/></svg>
        </button>
        <button id="logoutBtn" class="btn btn-outline btn-sm" title="Sign Out">✕</button>
      </div>
    </aside>
  `;

  // 2. Mobile Bottom Navigation (5 Key Touch Destinations)
  const bottomBarHtml = `
    <nav class="app-bottom-bar" aria-label="Mobile Navigation">
      <a href="dashboard.html" class="bottom-bar-item ${activePageKey === "dashboard" ? "active" : ""}">
        <span class="icon"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v3M4 18h16M7 18a5 5 0 0 1 10 0M5 9l2 2M19 9l-2 2"/></svg></span>
        <span>Today</span>
      </a>
      <a href="tasks.html" class="bottom-bar-item ${activePageKey === "tasks" ? "active" : ""}">
        <span class="icon"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11M3 6l1 1 2-2M3 12l1 1 2-2M3 18l1 1 2-2"/></svg></span>
        <span>Tasks</span>
      </a>
      <a href="focus.html" class="bottom-bar-item ${activePageKey === "focus" ? "active" : ""}">
        <span class="icon"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 .1 0M12 9a3 3 0 1 0 .1 0"/></svg></span>
        <span>Focus</span>
      </a>
      <a href="hackathons.html" class="bottom-bar-item ${activePageKey === "hackathons" ? "active" : ""}">
        <span class="icon"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 22V3h14l-3 5 3 5H5"/></svg></span>
        <span>Hacks</span>
      </a>
      <button class="bottom-bar-item mobile-menu-btn" style="background:transparent; border:none; cursor:pointer;" aria-label="Open Full Menu">
        <span class="icon"><svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></span>
        <span>More</span>
      </button>
    </nav>
  `;

  // Insert sidebar and bottom bar
  const layoutContainer = document.querySelector(".app-layout");
  if (layoutContainer) {
    layoutContainer.insertAdjacentHTML("afterbegin", sidebarHtml);
    document
      .getElementById("appSidebar")
      ?.insertAdjacentHTML(
        "afterend",
        '<button class="sidebar-backdrop" id="sidebarBackdrop" type="button" aria-label="Close navigation" hidden></button>',
      );
    layoutContainer.insertAdjacentHTML("beforeend", bottomBarHtml);
    layoutContainer.insertAdjacentHTML(
      "beforeend",
      `
      <button id="sidebarReopenToggle" class="sidebar-reopen-toggle" type="button" aria-label="Open navigation" title="Open navigation" hidden>
        <span aria-hidden="true">☰</span>
      </button>
    `,
    );

    // The sidebar is rebuilt on every page navigation. Restore its previous
    // scroll position so links near the bottom remain reachable across pages.
    const sidebar = document.getElementById("appSidebar");
    const sidebarBackdrop = document.getElementById("sidebarBackdrop");
    const collapsed =
      localStorage.getItem("sarthi_sidebar_collapsed") === "true";
    const reopenToggle = document.getElementById("sidebarReopenToggle");
    let menuTrigger = null;
    const setMobileNavigationState = (isOpen, restoreFocus = false) => {
      sidebar?.classList.toggle("open", isOpen);
      document.body.classList.toggle("mobile-nav-open", isOpen);
      if (sidebarBackdrop) sidebarBackdrop.hidden = !isOpen;
      const collapseToggle = document.getElementById("sidebarCollapseToggle");
      collapseToggle?.setAttribute("aria-expanded", String(isOpen));
      collapseToggle?.setAttribute("aria-controls", "appSidebar");
      if (collapseToggle && window.matchMedia("(max-width: 768px)").matches) {
        collapseToggle.setAttribute(
          "aria-label",
          isOpen ? "Close navigation" : "Open navigation",
        );
        collapseToggle.title = isOpen ? "Close navigation" : "Open navigation";
        collapseToggle.textContent = isOpen ? "×" : "☰";
      }
      document.querySelectorAll(".mobile-menu-btn").forEach((button) => {
        button.setAttribute("aria-expanded", String(isOpen));
        button.setAttribute("aria-controls", "appSidebar");
      });
      if (isOpen) sidebar?.querySelector(".nav-item a")?.focus();
      else if (restoreFocus) menuTrigger?.focus();
    };
    if (collapsed) {
      document.documentElement.classList.add("sidebar-collapsed");
      document.body.classList.add("sidebar-collapsed");
    } else {
      document.documentElement.classList.remove("sidebar-collapsed");
    }
    const isMobileViewport = () =>
      window.matchMedia("(max-width: 768px)").matches;
    reopenToggle.hidden = !collapsed || isMobileViewport();
    window.addEventListener("resize", () => {
      if (!isMobileViewport() && sidebar?.classList.contains("open")) {
        setMobileNavigationState(false);
      }
      reopenToggle.hidden =
        !document.body.classList.contains("sidebar-collapsed") ||
        isMobileViewport();
    });
    document
      .getElementById("sidebarCollapseToggle")
      ?.addEventListener("click", () => {
        if (window.matchMedia("(max-width: 768px)").matches) {
          setMobileNavigationState(false, true);
          return;
        }
        const next = !document.body.classList.contains("sidebar-collapsed");
        document.documentElement.classList.toggle("sidebar-collapsed", next);
        document.body.classList.toggle("sidebar-collapsed", next);
        localStorage.setItem("sarthi_sidebar_collapsed", String(next));
        reopenToggle.hidden = !next;
        if (next) sidebar?.classList.remove("open");
        const toggle = document.getElementById("sidebarCollapseToggle");
        toggle.setAttribute(
          "aria-label",
          next ? "Expand sidebar" : "Collapse sidebar",
        );
        toggle.title = next ? "Expand sidebar" : "Collapse sidebar";
        toggle.setAttribute("aria-expanded", String(!next));
        toggle.textContent = next ? "›" : "‹";
      });
    const collapseToggle = document.getElementById("sidebarCollapseToggle");
    if (collapseToggle && window.matchMedia("(max-width: 768px)").matches) {
      collapseToggle.setAttribute("aria-label", "Close navigation");
      collapseToggle.title = "Close navigation";
      collapseToggle.textContent = "×";
    }
    if (collapseToggle && collapsed) {
      collapseToggle.setAttribute("aria-label", "Expand sidebar");
      collapseToggle.title = "Expand sidebar";
      collapseToggle.textContent = "›";
    }
    reopenToggle.addEventListener("click", () => {
      document.documentElement.classList.remove("sidebar-collapsed");
      document.body.classList.remove("sidebar-collapsed");
      localStorage.setItem("sarthi_sidebar_collapsed", "false");
      reopenToggle.hidden = true;
      if (window.matchMedia("(max-width: 768px)").matches) {
        menuTrigger = reopenToggle;
        setMobileNavigationState(true);
        return;
      }
      collapseToggle?.setAttribute("aria-label", "Collapse sidebar");
      collapseToggle?.setAttribute("aria-expanded", "true");
      if (collapseToggle) collapseToggle.title = "Collapse sidebar";
      collapseToggle?.focus();
    });
    const sidebarScrollKey = "sarthi-sidebar-scroll-top";
    restoreSidebarScroll();

    document
      .getElementById("sidebarThemeToggle")
      ?.addEventListener("click", toggleTheme);

    // Logout listener
    document.getElementById("logoutBtn")?.addEventListener("click", (e) => {
      e.preventDefault();
      logoutUser();
    });

    // Mobile menu toggle listeners (topbar button and bottom bar "More")
    document.querySelectorAll(".mobile-menu-btn").forEach((btn) => {
      btn.setAttribute("aria-expanded", "false");
      btn.setAttribute("aria-controls", "appSidebar");
      btn.addEventListener("click", () => {
        if (document.body.classList.contains("sidebar-collapsed")) {
          document.documentElement.classList.remove("sidebar-collapsed");
          document.body.classList.remove("sidebar-collapsed");
          localStorage.setItem("sarthi_sidebar_collapsed", "false");
          reopenToggle.hidden = true;
        }
        menuTrigger = btn;
        setMobileNavigationState(!sidebar?.classList.contains("open"));
      });
    });
    sidebarBackdrop?.addEventListener("click", () =>
      setMobileNavigationState(false, true),
    );
    sidebar?.querySelectorAll(".nav-item a").forEach((link) => {
      link.addEventListener("click", () => setMobileNavigationState(false));
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && sidebar?.classList.contains("open")) {
        setMobileNavigationState(false, true);
      }
    });

    initNavigationPrefetch();
    initDynamicCourseNavigation(activePageKey, user);
    window.addEventListener("hashchange", updateDynamicCourseActive);

    document.addEventListener("click", (event) => {
      const link = event.target.closest(".nav-item a");
      if (!link) return;

      try {
        sessionStorage.setItem(
          sidebarScrollKey,
          String(sidebar?.scrollTop || 0),
        );
      } catch {}
    });

    // Ambient Page Wave Backdrop
    const appMain = document.querySelector(".app-main");
    if (appMain && !document.querySelector(".page-wave-backdrop")) {
      const waveBackdrop = `
        <div class="page-wave-backdrop" aria-hidden="true">
          <svg class="sarthi-wave-layer sarthi-wave-layer-1" viewBox="0 0 1200 120" preserveAspectRatio="none">
            <path d="M0,50 C250,90 500,20 750,65 C1000,110 1100,30 1200,60 L1200,120 L0,120 Z"></path>
          </svg>
          <svg class="sarthi-wave-layer sarthi-wave-layer-2" viewBox="0 0 1200 120" preserveAspectRatio="none">
            <path d="M0,65 C200,30 400,85 700,45 C950,15 1100,70 1200,55 L1200,120 L0,120 Z"></path>
          </svg>
        </div>
      `;
      appMain.insertAdjacentHTML("beforeend", waveBackdrop);
    }
  }

  // Setup topbar flame, live focus widget, unified notifications, and native bridge
  initTopbarFlame();
  initLiveFocusBar();
  initTopbarNotifications(user);
  initCapacitorBridge();
}

export function setCourseNavigation(courses) {
  const user = getCurrentUser();
  const cacheKey = `sarthi-course-navigation:${user?.id || user?._id || "guest"}`;
  const normalized = Array.isArray(courses) ? courses : [];
  try {
    sessionStorage.setItem(
      cacheKey,
      JSON.stringify({ savedAt: Date.now(), courses: normalized }),
    );
  } catch {}
  renderDynamicCourseNavigation(normalized);
  restoreSidebarScroll();
}

function restoreSidebarScroll() {
  const sidebarScrollKey = "sarthi-sidebar-scroll-top";
  try {
    const savedScrollTop = Number(sessionStorage.getItem(sidebarScrollKey));
    if (!Number.isFinite(savedScrollTop) || savedScrollTop < 0) return;
    const sidebar = document.getElementById("appSidebar");
    if (!sidebar) return;
    requestAnimationFrame(() => {
      sidebar.scrollTop = savedScrollTop;
      // Dynamic course links may increase the sidebar height after the first frame.
      requestAnimationFrame(() => {
        sidebar.scrollTop = savedScrollTop;
      });
    });
  } catch {}
}

export async function notifyCourseNavigationChanged(courses) {
  let currentCourses = courses;
  // Always ensure we have the full, canonical list of courses from the backend
  if (
    !Array.isArray(currentCourses) ||
    currentCourses.some((c) => c.category === "exploration") === false
  ) {
    try {
      const response = await api.get("/courses");
      currentCourses = response.courses || [];
    } catch {
      currentCourses = Array.isArray(courses) ? courses : [];
    }
  }
  const user = getCurrentUser();
  const userId = String(user?.id || user?._id || "guest");
  const cacheKey = `sarthi-course-navigation:${userId}`;
  const now = Date.now();
  try {
    sessionStorage.setItem(
      cacheKey,
      JSON.stringify({ savedAt: now, courses: currentCourses }),
    );
    localStorage.setItem(COURSE_NAV_CHANGE_KEY, `${userId}:${now}`);
  } catch {}
  setCourseNavigation(currentCourses);
  window.dispatchEvent(
    new CustomEvent("sarthi:courses-updated", {
      detail: { userId, courses: currentCourses },
    }),
  );
}

function initDynamicCourseNavigation(activePageKey, user) {
  const userId = String(user?.id || user?._id || "guest");
  const cacheKey = `sarthi-course-navigation:${userId}`;
  window.addEventListener("sarthi:courses-updated", (event) => {
    if (event.detail?.userId && event.detail.userId !== userId) return;
    if (Array.isArray(event.detail?.courses))
      setCourseNavigation(event.detail.courses);
  });
  window.addEventListener("storage", (event) => {
    if (
      event.key !== COURSE_NAV_CHANGE_KEY ||
      !event.newValue?.startsWith(`${userId}:`)
    )
      return;
    try {
      sessionStorage.removeItem(cacheKey);
    } catch {}
    loadCourseNavigation();
  });

  try {
    const cached = JSON.parse(sessionStorage.getItem(cacheKey) || "null");
    const lastChangeStr = localStorage.getItem(COURSE_NAV_CHANGE_KEY);
    const lastChangeTime = lastChangeStr
      ? Number(lastChangeStr.split(":")[1])
      : 0;
    if (
      cached &&
      (!lastChangeTime || cached.savedAt >= lastChangeTime) &&
      Date.now() - cached.savedAt < COURSE_NAV_CACHE_TTL &&
      Array.isArray(cached.courses)
    ) {
      setCourseNavigation(cached.courses);
      return;
    }
    if (cached && Array.isArray(cached.courses)) {
      // Immediate render to eliminate flicker, then refresh from server
      setCourseNavigation(cached.courses);
    }
  } catch {}
  loadCourseNavigation();
}

async function loadCourseNavigation() {
  try {
    const response = await api.get("/courses");
    if (response.success && Array.isArray(response.courses)) {
      setCourseNavigation(response.courses);
    }
  } catch {
    // Keep the existing static navigation available when offline.
  }
}

function renderDynamicCourseNavigation(courses) {
  const activeCourseList = document.getElementById("activeCourseNav");
  const activeExpList = document.getElementById("activeExplorationNav");
  if (!activeCourseList) return;

  const activeCourseGroup = document.getElementById("activeCourseNavGroup");
  const activeExpGroup = document.getElementById("activeExplorationNavGroup");

  const isExp = (c) =>
    c?.category === "exploration" ||
    c?.slug === "exploration" ||
    c?.slug === "exploration-lab";
  const isOratory = (c) => c?.category === "oratory" || c?.slug === "oratory";
  const isDone = (c) =>
    c?.status === "archived" ||
    (Number(c?.totalLectures) > 0 &&
      Number(c?.completedLectures) >= Number(c?.totalLectures));

  // Only active / in-progress courses appear in the navigation bar. Completed ones disappear.
  const activeCourses = courses.filter(
    (c) => !isExp(c) && !isOratory(c) && !isDone(c) && c?.slug && c?.title,
  );
  const activeExps = courses.filter(
    (c) => isExp(c) && !isOratory(c) && !isDone(c) && c?.slug && c?.title,
  );

  const urlParams = new URLSearchParams(window.location.search);
  const currentSlug = urlParams.get("slug");
  const currentPath = window.location.pathname.split("/").pop();

  const renderCourseItem = (course) => {
    const href = `tracker.html?slug=${encodeURIComponent(course.slug)}`;
    const isActive =
      (currentPath === "tracker.html" || currentPath === "dsa.html") &&
      currentSlug === course.slug;
    const emoji = course.emoji || "📚";
    const title = escapeNavigationText(
      formatCourseDisplayTitle(course.title, course.slug),
    );
    return `<li class="nav-item${isActive ? " active" : ""}"><a href="${href}" title="${title}"${isActive ? ' aria-current="page"' : ""}><span aria-hidden="true">${emoji}</span> ${title}</a></li>`;
  };

  const renderExpItem = (exp) => {
    const href = `tracker.html?slug=${encodeURIComponent(exp.slug)}`;
    const isActive =
      (currentPath === "tracker.html" || currentPath === "explore.html") &&
      currentSlug === exp.slug;
    const emoji = exp.emoji || "🔬";
    const title = escapeNavigationText(
      formatCourseDisplayTitle(exp.title, exp.slug),
    );
    return `<li class="nav-item${isActive ? " active" : ""}"><a href="${href}" title="${title}"${isActive ? ' aria-current="page"' : ""}><span aria-hidden="true">${emoji}</span> ${title}</a></li>`;
  };

  if (activeCourseGroup) activeCourseGroup.hidden = activeCourses.length === 0;
  if (activeExpGroup) activeExpGroup.hidden = activeExps.length === 0;

  activeCourseList.innerHTML = activeCourses.map(renderCourseItem).join("");
  if (activeExpList)
    activeExpList.innerHTML = activeExps.map(renderExpItem).join("");
}

function updateDynamicCourseActive() {
  const urlParams = new URLSearchParams(window.location.search);
  const currentSlug = urlParams.get("slug");
  const currentPath = window.location.pathname.split("/").pop();
  const currentHash = decodeURIComponentSafe(window.location.hash.slice(1));

  document
    .querySelectorAll(
      "#activeCourseNav a, #completedCourseNav a, #activeExplorationNav a, #completedExplorationNav a",
    )
    .forEach((link) => {
      try {
        const linkUrl = new URL(link.href, window.location.origin);
        const linkSlug = linkUrl.searchParams.get("slug");
        const linkPath = linkUrl.pathname.split("/").pop();
        const linkHash = decodeURIComponentSafe(linkUrl.hash.slice(1));

        const isActive =
          (linkSlug && linkSlug === currentSlug && linkPath === currentPath) ||
          (linkHash && linkHash === currentHash);
        link
          .closest(".nav-item")
          ?.classList.toggle("active", Boolean(isActive));
        if (isActive) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
      } catch {
        // Ignore URL parsing errors
      }
    });
}

function escapeNavigationText(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
}

function decodeURIComponentSafe(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function initNavigationPrefetch() {
  if (document.documentElement.dataset.navigationPrefetchReady === "true")
    return;
  document.documentElement.dataset.navigationPrefetchReady = "true";
  const prefetch = (event) => {
    if (
      navigator.connection?.saveData ||
      ["slow-2g", "2g"].includes(navigator.connection?.effectiveType)
    )
      return;
    const anchor = event.target.closest(".nav-item a, .bottom-bar-item[href]");
    if (!anchor) return;
    let target;
    try {
      target = new URL(anchor.href, window.location.href);
    } catch {
      return;
    }
    if (
      target.origin !== window.location.origin ||
      !target.pathname.endsWith(".html") ||
      target.pathname === window.location.pathname
    )
      return;
    const pageUrl = `${target.pathname}${target.search}`;
    if (prefetchedNavigationPages.has(pageUrl)) return;
    prefetchedNavigationPages.add(pageUrl);
    const hint = document.createElement("link");
    hint.rel = "prefetch";
    hint.as = "document";
    hint.href = pageUrl;
    document.head.appendChild(hint);
  };
  document.addEventListener("pointerover", prefetch, true);
  document.addEventListener("focusin", prefetch, true);
}

function renderTopbarFlameState(flameContainer, continuityCard, summary) {
  const streak = summary?.streak || 1;
  let tier = "spark";
  if (streak >= 30) tier = "blaze";
  else if (streak >= 14) tier = "roaring";
  else if (streak >= 7) tier = "strong";
  else if (streak >= 3) tier = "steady";

  flameContainer.innerHTML = `
      <a href="dashboard.html#streak" class="flame-wrapper" title="Current streak: ${streak} days (${tier})" style="text-decoration: none; color: inherit;">
        ${getFlameSvg(tier, 22, 26)}
        <span class="text-num" style="font-family: var(--font-display); font-weight: 800; font-size: 0.9375rem; color: var(--accent-ember);">${streak}</span>
      </a>
    `;

  const total = Number(
    summary?.totalTasks ??
      (Array.isArray(summary?.scheduledTasks)
        ? summary.scheduledTasks.length
        : 0),
  );
  const done = Number(
    summary?.completedTasks ??
      (Array.isArray(summary?.scheduledTasks)
        ? summary.scheduledTasks.filter((task) => task.status === "completed")
            .length
        : 0),
  );
  const progress = total ? Math.round((done / total) * 100) : 0;
  continuityCard?.classList.toggle("is-complete", total > 0 && done === total);
  continuityCard?.style.setProperty("--continuity-progress", `${progress}%`);
  if (continuityCard) {
    continuityCard.querySelector("strong").textContent =
      total && done === total ? "You showed up today" : "Keep showing up";
    continuityCard.querySelector("small").textContent = total
      ? `${done} of ${total} planned actions complete`
      : "One step at a time";
    continuityCard.setAttribute(
      "aria-label",
      total
        ? `${done} of ${total} planned actions complete. Open today’s plan.`
        : "Open today’s plan and take one small step.",
    );
  }
}

/**
 * Initializes the persistent streak flame in the topbar header
 */
async function initTopbarFlame() {
  const topbarRight = document.querySelector(".topbar-right");
  if (!topbarRight) return;

  // Check if flame container already exists
  let flameContainer = document.getElementById("topbarFlameContainer");
  if (!flameContainer) {
    flameContainer = document.createElement("div");
    flameContainer.id = "topbarFlameContainer";
    flameContainer.style.display = "inline-flex";
    flameContainer.style.alignItems = "center";
    topbarRight.insertBefore(flameContainer, topbarRight.firstChild);
  }

  let continuityCard = document.getElementById("topbarContinuityCard");
  if (!continuityCard) {
    topbarRight.insertAdjacentHTML(
      "beforeend",
      `
      <a id="topbarContinuityCard" class="continuity-card" href="dashboard.html" aria-label="Open today's plan and keep your momentum">
        <span class="continuity-orbit" aria-hidden="true"><span>✦</span></span>
        <span class="continuity-copy"><strong>Keep showing up</strong><small>One step at a time</small></span>
        <span class="continuity-meter" aria-hidden="true"><i></i></span>
      </a>
    `,
    );
    continuityCard = document.getElementById("topbarContinuityCard");
  }

  // Paint immediately from user-scoped short-TTL session cache to avoid pop-in
  const cacheKey = getUserScopedCacheKey("sarthi_topbar_summary");
  const hasToken = Boolean(localStorage.getItem("sarthi_token"));
  let hasFreshCache = false;
  if (hasToken) {
    try {
      const cached = JSON.parse(sessionStorage.getItem(cacheKey) || "null");
      if (cached?.data) {
        renderTopbarFlameState(flameContainer, continuityCard, cached.data);
        hasFreshCache =
          Date.now() - (cached.savedAt || 0) < TOPBAR_SUMMARY_CACHE_TTL;
      }
    } catch {}
  }
  if (hasFreshCache) return;

  try {
    const res = await api.get("/planner/topbar-summary");
    if (!res) return;
    const summary = {
      streak: res.streak || 1,
      totalTasks: Number(res.totalTasks || 0),
      completedTasks: Number(res.completedTasks || 0),
    };
    try {
      sessionStorage.setItem(
        cacheKey,
        JSON.stringify({ savedAt: Date.now(), data: summary }),
      );
    } catch {}
    renderTopbarFlameState(flameContainer, continuityCard, summary);
  } catch {
    // Offline / guest fallback: render spark only if nothing was painted from cache
    if (!flameContainer.children.length) {
      flameContainer.innerHTML = `
      <div class="flame-wrapper" title="Streak Flame">
        ${getFlameSvg("spark", 22, 26)}
        <span class="text-num" style="font-family: var(--font-display); font-weight: 800; font-size: 0.9375rem; color: var(--accent-ember);">1</span>
      </div>
    `;
      continuityCard
        ?.querySelector("small")
        ?.replaceChildren(document.createTextNode("One step at a time"));
    }
  }
}

function renderFocusWidget(container, res) {
  if (res?.active && res.session) {
    const s = res.session;
    const statusClass = s.status === "active" ? "running" : "paused";
    const statusIcon = s.status === "active" ? "▶" : "⏸";

    container.innerHTML = `
        <a href="focus.html" class="timer-pill ${statusClass}" title="Active focus session">
          <span>${statusIcon}</span>
          <span>${s.title} (${s.actualMinutes}m)</span>
        </a>
      `;
  } else {
    container.innerHTML = `
        <a href="focus.html" class="btn btn-outline btn-sm">
          <span>⏱ Focus</span>
        </a>
      `;
  }
}

/**
 * Live Focus Session Indicator in topbar
 */
async function initLiveFocusBar() {
  const container = document.getElementById("topbarFocusWidget");
  if (!container) return;

  const cacheKey = getUserScopedCacheKey("sarthi_focus_active");
  const hasToken = Boolean(localStorage.getItem("sarthi_token"));
  let hasFreshCache = false;
  if (hasToken) {
    try {
      const cached = JSON.parse(sessionStorage.getItem(cacheKey) || "null");
      if (cached?.data !== undefined) {
        renderFocusWidget(container, cached.data);
        hasFreshCache =
          Date.now() - (cached.savedAt || 0) < FOCUS_ACTIVE_CACHE_TTL;
      }
    } catch {}
  }
  if (hasFreshCache) return;

  try {
    const res = await api.get("/focus/active");
    if (!res) return;
    try {
      sessionStorage.setItem(
        cacheKey,
        JSON.stringify({ savedAt: Date.now(), data: res }),
      );
    } catch {}
    renderFocusWidget(container, res);
  } catch {
    // Silent ignore for guest / offline
  }
}

function shiftUtcDay(dateStr, deltaDays) {
  const [y, m, d] = String(dateStr).split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function getReadNotifSet() {
  try {
    const raw = localStorage.getItem(getUserScopedCacheKey(NOTIF_READ_KEY));
    const list = JSON.parse(raw || "[]");
    return new Set(Array.isArray(list) ? list : []);
  } catch {
    return new Set();
  }
}

function saveReadNotifSet(set) {
  try {
    const arr = Array.from(set).slice(-120);
    localStorage.setItem(
      getUserScopedCacheKey(NOTIF_READ_KEY),
      JSON.stringify(arr),
    );
  } catch {}
}

function formatNotifTime(isoAt) {
  if (!isoAt) return "";
  const dt = new Date(isoAt);
  if (Number.isNaN(dt.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(dt);
}

function getKindBadge(kind) {
  switch (kind) {
    case "exam":
      return "Exam";
    case "assignment":
      return "Assignment";
    case "hackathon":
      return "Hackathon";
    case "task":
      return "Priority";
    case "timetable":
      return "Timetable";
    case "finance":
      return "Finance";
    case "reward":
      return "Goal";
    default:
      return "Reminder";
  }
}

/**
 * Initializes the unified Topbar Notification Center (/api/reminders/plan)
 * and keeps Android Capacitor local notifications in sync.
 */
async function initTopbarNotifications(user) {
  const topbarRight = document.querySelector(".topbar-right");
  if (!topbarRight) return;

  let notifWrap = document.getElementById("topbarNotifContainer");
  if (!notifWrap) {
    notifWrap = document.createElement("div");
    notifWrap.id = "topbarNotifContainer";
    notifWrap.className = "notif-wrap";
    notifWrap.innerHTML = `
      <button
        id="topbarNotificationsBtn"
        class="notif-btn"
        type="button"
        aria-label="Notifications & Upcoming Deadlines"
        aria-expanded="false"
        aria-controls="sarthiNotifPopover"
        title="Reminders & Notifications"
      >
        <svg class="nav-ic" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8" />
          <path d="M10.3 20a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        <span id="topbarNotifBadge" class="notif-badge" hidden>0</span>
      </button>
      <div
        id="sarthiNotifPopover"
        class="notif-popover"
        role="dialog"
        aria-label="SARTHI Reminders & Alerts"
        hidden
      >
        <div class="notif-popover-header">
          <strong>Alerts & Upcoming Plan</strong>
          <button id="btnMarkAllNotifsRead" type="button" class="btn btn-outline btn-xs">
            Mark read
          </button>
        </div>
        <div id="sarthiNotifList" class="notif-list">
          <div class="notif-empty">Loading schedule reminders...</div>
        </div>
        <div class="notif-footer">
          ${
            isNativeApp()
              ? '<button id="btnEnableNativeNotifs" type="button" class="btn btn-primary btn-xs">Enable Phone Alerts</button>'
              : '<a href="planner.html" class="text-xs" style="color: var(--accent-blue); text-decoration: none;">Manage in Planner →</a>'
          }
          <a href="calendar.html" class="text-xs" style="color: var(--text-muted); text-decoration: none;">Open Calendar</a>
        </div>
      </div>
    `;
    const focusWidget = document.getElementById("topbarFocusWidget");
    if (focusWidget) topbarRight.insertBefore(notifWrap, focusWidget);
    else topbarRight.appendChild(notifWrap);
  }

  const bellBtn = document.getElementById("topbarNotificationsBtn");
  const badgeEl = document.getElementById("topbarNotifBadge");
  const popoverEl = document.getElementById("sarthiNotifPopover");
  const listEl = document.getElementById("sarthiNotifList");
  const markReadBtn = document.getElementById("btnMarkAllNotifsRead");
  const enableNativeBtn = document.getElementById("btnEnableNativeNotifs");

  let currentReminders = [];

  const renderNotifications = (reminders) => {
    currentReminders = Array.isArray(reminders) ? reminders : [];
    const readSet = getReadNotifSet();
    const sorted = [...currentReminders].sort(
      (a, b) => new Date(a.at).getTime() - new Date(b.at).getTime(),
    );
    const unreadCount = sorted.filter((r) => !readSet.has(r.key || r.id)).length;

    if (badgeEl) {
      badgeEl.hidden = unreadCount === 0;
      badgeEl.textContent = unreadCount > 9 ? "9+" : String(unreadCount);
    }

    if (!listEl) return;
    if (sorted.length === 0) {
      listEl.innerHTML =
        '<div class="notif-empty">All caught up for the next 3 days. Keep showing up.</div>';
      return;
    }

    listEl.innerHTML = sorted
      .slice(0, 20)
      .map((r) => {
        const key = String(r.key || r.id || "");
        const unread = !readSet.has(key);
        const targetRoute = String(r.route || "dashboard.html");
        return `
          <button
            type="button"
            class="notif-item ${unread ? "unread" : ""}"
            data-notif-key="${escapeHtml(key)}"
            data-notif-route="${escapeHtml(targetRoute)}"
          >
            <div class="notif-item-top">
              <span class="badge badge-neutral" style="font-size: 0.65rem;">${escapeHtml(getKindBadge(r.kind))}</span>
              <span class="text-xs text-subtle">${escapeHtml(formatNotifTime(r.at))}</span>
            </div>
            <div class="notif-item-title">${escapeHtml(r.title)}</div>
            <div class="notif-item-body">${escapeHtml(r.body)}</div>
          </button>
        `;
      })
      .join("");

    listEl.querySelectorAll(".notif-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.getAttribute("data-notif-key");
        const route = btn.getAttribute("data-notif-route") || "dashboard.html";
        if (key) {
          const updated = getReadNotifSet();
          updated.add(key);
          saveReadNotifSet(updated);
          btn.classList.remove("unread");
        }
        window.location.href = resolveAppRoute(route);
      });
    });
  };

  if (bellBtn && popoverEl && !bellBtn.dataset.bound) {
    bellBtn.dataset.bound = "true";
    bellBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = popoverEl.hidden;
      popoverEl.hidden = !willOpen;
      bellBtn.setAttribute("aria-expanded", String(willOpen));
    });

    document.addEventListener("click", (e) => {
      if (!popoverEl.hidden && !notifWrap.contains(e.target)) {
        popoverEl.hidden = true;
        bellBtn.setAttribute("aria-expanded", "false");
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !popoverEl.hidden) {
        popoverEl.hidden = true;
        bellBtn.setAttribute("aria-expanded", "false");
        bellBtn.focus();
      }
    });
  }

  if (markReadBtn && !markReadBtn.dataset.bound) {
    markReadBtn.dataset.bound = "true";
    markReadBtn.addEventListener("click", () => {
      const updated = getReadNotifSet();
      currentReminders.forEach((r) => updated.add(String(r.key || r.id || "")));
      saveReadNotifSet(updated);
      renderNotifications(currentReminders);
    });
  }

  if (enableNativeBtn && !enableNativeBtn.dataset.bound) {
    enableNativeBtn.dataset.bound = "true";
    enableNativeBtn.addEventListener("click", async () => {
      const res = await syncNativeNotifications(currentReminders, true);
      if (res.permissionDenied) {
        enableNativeBtn.textContent = "Permission Blocked";
      } else {
        enableNativeBtn.textContent = `Synced (${res.synced || 0})`;
      }
    });
  }

  const hasToken = Boolean(localStorage.getItem("sarthi_token"));
  if (!hasToken && !user) return;

  const cacheKey = getUserScopedCacheKey("sarthi_notif_plan");
  try {
    const cached = JSON.parse(sessionStorage.getItem(cacheKey) || "null");
    if (
      cached?.reminders &&
      Date.now() - (cached.savedAt || 0) < REMINDERS_CACHE_TTL
    ) {
      renderNotifications(cached.reminders);
      syncNativeNotifications(cached.reminders, false);
      return;
    }
  } catch {}

  try {
    const from = getTodayString();
    const to = shiftUtcDay(from, 2);
    const res = await api.get("/reminders/plan", { from, to });
    if (res?.success && Array.isArray(res.reminders)) {
      try {
        sessionStorage.setItem(
          cacheKey,
          JSON.stringify({ savedAt: Date.now(), reminders: res.reminders }),
        );
      } catch {}
      renderNotifications(res.reminders);
      syncNativeNotifications(res.reminders, false);
    } else {
      renderNotifications([]);
    }
  } catch {
    renderNotifications([]);
  }
}

/**
 * Initializes and manages theme state
 * Defaults to the polished light theme with blueprint blue & botanical green accents.
 */
function initTheme() {
  let saved = null;
  try {
    saved = normalizeTheme(localStorage.getItem("sarthi_theme"));
  } catch {}
  if (saved === "dark") {
    document.documentElement.setAttribute("data-theme", "dark");
    syncNativeStatusBar("dark");
  } else {
    document.documentElement.removeAttribute("data-theme");
    syncNativeStatusBar("light");
  }
}

export function toggleTheme() {
  sarthiToggleTheme();
  const next =
    document.documentElement.getAttribute("data-theme") === "dark"
      ? "dark"
      : "light";
  syncNativeStatusBar(next);
}
