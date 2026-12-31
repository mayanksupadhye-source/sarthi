/**
 * SARTHI — Native Capacitor Android Bridge
 * Handles:
 * 1. Android 13+ notification runtime permissions & notification channels
 * 2. Local notification sync from /api/reminders/plan (60-alarm cap & stale cancellation)
 * 3. Notification tap deep-link routing (cold start & foreground)
 * 4. Android hardware back-button navigation & theme-aware StatusBar styling
 *
 * Safely no-ops inside normal web browsers (Vercel / localhost).
 */

const NATIVE_SYNC_STORAGE_KEY = "sarthi_native_notif_ids";
let bridgeInitialized = false;

export function isNativeApp() {
  if (typeof window === "undefined") return false;
  return Boolean(
    window.Capacitor?.isNativePlatform?.() ||
      window.location.protocol === "capacitor:",
  );
}

function getPlugins() {
  return window.Capacitor?.Plugins || {};
}

export async function syncNativeStatusBar(theme) {
  if (!isNativeApp()) return;
  try {
    const { StatusBar } = getPlugins();
    if (!StatusBar) return;
    const isDark = theme === "dark";
    await StatusBar.setStyle({ style: isDark ? "DARK" : "LIGHT" });
    if (StatusBar.setBackgroundColor) {
      await StatusBar.setBackgroundColor({
        color: isDark ? "#080d1a" : "#f8fafc",
      });
    }
  } catch {}
}

export async function ensureNativeNotificationPermission() {
  if (!isNativeApp()) return { granted: false, unsupported: true };
  try {
    const { LocalNotifications } = getPlugins();
    if (!LocalNotifications) return { granted: false, unsupported: true };

    const perm = await LocalNotifications.checkPermissions();
    if (perm?.display === "granted") return { granted: true };

    const requested = await LocalNotifications.requestPermissions();
    return { granted: requested?.display === "granted", status: requested?.display };
  } catch (err) {
    return { granted: false, error: err.message };
  }
}

export async function initNativeChannels() {
  if (!isNativeApp()) return;
  try {
    const { LocalNotifications } = getPlugins();
    if (!LocalNotifications?.createChannel) return;

    const channels = [
      { id: "checkin", name: "Daily Briefings & Reviews", importance: 3, description: "Morning and evening SARTHI execution check-ins" },
      { id: "focus", name: "Timetable & Focus Blocks", importance: 4, description: "Upcoming scheduled study and workout blocks" },
      { id: "deadlines", name: "Priority Deadlines & Exams", importance: 5, description: "Critical P1 targets, assignments, exams, and hackathons" },
      { id: "rewards", name: "Milestones & Rewards", importance: 2, description: "Unlocked SARTHI milestones" },
    ];

    for (const ch of channels) {
      await LocalNotifications.createChannel(ch).catch(() => {});
    }
  } catch {}
}

export function resolveAppRoute(route) {
  const clean = String(route || "dashboard.html").replace(/^\/+/, "");
  const inPagesDir = window.location.pathname.toLowerCase().includes("/pages/");
  if (inPagesDir) {
    return clean.startsWith("pages/") ? clean.slice(6) : clean;
  }
  return clean.startsWith("pages/") ? clean : `pages/${clean}`;
}

export async function syncNativeNotifications(reminders = [], requestPermission = false) {
  if (!isNativeApp()) return { synced: 0, native: false };
  const { LocalNotifications } = getPlugins();
  if (!LocalNotifications) return { synced: 0, native: false };

  const perm = requestPermission
    ? await ensureNativeNotificationPermission()
    : await LocalNotifications.checkPermissions().then((p) => ({ granted: p?.display === "granted" })).catch(() => ({ granted: false }));

  if (!perm.granted) {
    return { synced: 0, native: true, permissionDenied: true };
  }

  await initNativeChannels();

  try {
    const prevIds = JSON.parse(localStorage.getItem(NATIVE_SYNC_STORAGE_KEY) || "[]");
    if (Array.isArray(prevIds) && prevIds.length > 0) {
      await LocalNotifications.cancel({
        notifications: prevIds.map((id) => ({ id })),
      }).catch(() => {});
    }
  } catch {}

  const nowMs = Date.now();
  const upcoming = (reminders || [])
    .filter((r) => r && r.id && r.at && new Date(r.at).getTime() > nowMs + 5000)
    .slice(0, 60)
    .map((r) => ({
      id: Number(r.id),
      title: String(r.title || "SARTHI Reminder"),
      body: String(r.body || ""),
      schedule: { at: new Date(r.at), allowWhileIdle: true },
      channelId: ["checkin", "focus", "deadlines", "rewards"].includes(r.channel)
        ? r.channel
        : "focus",
      extra: { route: r.route || "pages/dashboard.html", key: r.key || "" },
    }));

  if (upcoming.length > 0) {
    await LocalNotifications.schedule({ notifications: upcoming });
  }

  try {
    localStorage.setItem(
      NATIVE_SYNC_STORAGE_KEY,
      JSON.stringify(upcoming.map((n) => n.id)),
    );
  } catch {}

  return { synced: upcoming.length, native: true };
}

export function initCapacitorBridge() {
  if (bridgeInitialized || !isNativeApp()) return;
  bridgeInitialized = true;

  const { App, LocalNotifications, SplashScreen } = getPlugins();

  try {
    SplashScreen?.hide?.().catch?.(() => {});
  } catch {}

  // Sync status bar with active Light/Dark theme
  const currentTheme = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
  syncNativeStatusBar(currentTheme);
  window.addEventListener("sarthi:themechange", (e) => {
    syncNativeStatusBar(e.detail?.theme || "light");
  });

  // Handle Android hardware back button
  if (App?.addListener) {
    App.addListener("backButton", () => {
      const openModal = document.querySelector(".modal-backdrop:not(.hidden)");
      if (openModal) {
        openModal.classList.add("hidden");
        return;
      }
      const sidebar = document.getElementById("appSidebar");
      if (sidebar?.classList.contains("open")) {
        document.getElementById("sidebarBackdrop")?.click();
        return;
      }
      const path = window.location.pathname.toLowerCase();
      if (path.endsWith("/dashboard.html") || path.endsWith("/login.html") || path.endsWith("/intro.html")) {
        App.minimizeApp?.();
      } else if (window.history.length > 1) {
        window.history.back();
      } else {
        window.location.href = "dashboard.html";
      }
    }).catch(() => {});
  }

  // Deep link navigation when tapping scheduled notification
  if (LocalNotifications?.addListener) {
    LocalNotifications.addListener("localNotificationActionPerformed", (action) => {
      const route = action?.notification?.extra?.route;
      if (!route) return;
      try {
        sessionStorage.setItem("sarthi_session_active", "1");
      } catch {}
      const target = resolveAppRoute(route);
      const sep = target.includes("?") ? "&" : "?";
      window.location.href = `${target}${sep}fromNotification=1`;
    }).catch(() => {});
  }
}
