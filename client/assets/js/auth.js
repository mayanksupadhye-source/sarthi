import { api, clearSessionUserCaches, restoreGuestTheme } from "./api.js";

const RETURN_KEY = "sarthi_post_auth_target";
const AUTH_VERIFIED_KEY = "sarthi_auth_verified_at";
const AUTH_VERIFIED_FP_KEY = "sarthi_auth_verified_fp";
const THEME_DIRTY_KEY = "sarthi_theme_dirty_at";
const AUTH_VERIFY_TTL_MS = 60_000;

export function normalizeTheme(value) {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  if (v === "dark" || v === "night") return "dark";
  if (v === "light") return "light";
  return null;
}

export function syncAccountTheme(settings, requestStartedAt = 0) {
  const serverTheme = normalizeTheme(settings?.theme);
  if (!serverTheme) return;
  try {
    const dirtyAt = Number(sessionStorage.getItem(THEME_DIRTY_KEY) || 0);
    if (requestStartedAt > 0 && dirtyAt >= requestStartedAt) return;
    const currentStored = normalizeTheme(localStorage.getItem("sarthi_theme"));
    const currentDom = ["dark", "night"].includes(
      document.documentElement?.getAttribute("data-theme"),
    )
      ? "dark"
      : "light";
    if (currentStored !== serverTheme) {
      localStorage.setItem("sarthi_theme", serverTheme);
    }
    if (currentDom !== serverTheme && typeof document !== "undefined") {
      if (serverTheme === "dark") {
        document.documentElement.setAttribute("data-theme", "dark");
      } else {
        document.documentElement.removeAttribute("data-theme");
      }
      window.dispatchEvent(
        new CustomEvent("sarthi:themechange", {
          detail: { theme: serverTheme },
        }),
      );
    }
  } catch {}
}

function getTokenFingerprint(token) {
  if (!token) return "";
  return token.length > 16 ? token.slice(-16) : token;
}

function getUserId(user) {
  return String(user?.id || user?._id || "");
}

function markAuthVerified(token, user) {
  try {
    sessionStorage.setItem(AUTH_VERIFIED_KEY, String(Date.now()));
    sessionStorage.setItem(
      AUTH_VERIFIED_FP_KEY,
      `${getUserId(user)}:${getTokenFingerprint(token)}`,
    );
  } catch {}
}

export function getPostAuthTarget() {
  const fallback = new URL("dashboard.html", window.location.href);
  try {
    const saved = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
    if (saved) {
      const target = new URL(saved, window.location.origin);
      const path = target.pathname.toLowerCase();
      if (target.origin === window.location.origin && path.includes("/pages/") && path.endsWith(".html") && !path.endsWith("/intro.html") && !path.endsWith("/login.html")) {
        return `${target.pathname}${target.search}${target.hash}`;
      }
    }
  } catch {}
  return `${fallback.pathname}${fallback.search}${fallback.hash}`;
}

function navigateToIntro() {
  if (!window.location.pathname.endsWith("login.html")) {
    if (window.location.pathname.toLowerCase().includes("/pages/") && !window.location.pathname.toLowerCase().endsWith("/intro.html")) {
      try {
        sessionStorage.setItem(RETURN_KEY, `${window.location.pathname}${window.location.search}${window.location.hash}`);
      } catch {}
    }
    const target = window.location.pathname.includes("/pages/")
      ? "intro.html"
      : "pages/intro.html";
    window.location.replace(target);
  }
}

async function revalidateAuthInBackground(expectedToken, expectedUserId) {
  const requestStartedAt = Date.now();
  try {
    const res = await api.get("/auth/me");
    // Ignore stale response if token changed while in flight
    if (localStorage.getItem("sarthi_token") !== expectedToken) return;
    if (res && res.success && res.user) {
      const serverUserId = getUserId(res.user);
      if (expectedUserId && serverUserId && serverUserId !== expectedUserId) {
        clearSessionUserCaches();
        localStorage.setItem("sarthi_user", JSON.stringify(res.user));
        markAuthVerified(expectedToken, res.user);
        syncAccountTheme(res.settings);
        window.location.reload();
        return;
      }
      localStorage.setItem("sarthi_user", JSON.stringify(res.user));
      markAuthVerified(expectedToken, res.user);
      syncAccountTheme(res.settings, requestStartedAt);
    } else if (res && res.success === false) {
      localStorage.removeItem("sarthi_token");
      localStorage.removeItem("sarthi_user");
      clearSessionUserCaches();
      restoreGuestTheme();
      navigateToIntro();
    }
  } catch {
    // 401 interceptor in api.js handles expired sessions.
  }
}

export async function checkAuth(options = {}) {
  const token = localStorage.getItem("sarthi_token");
  if (!token) {
    clearSessionUserCaches();
    navigateToIntro();
    return null;
  }

  const cachedUser = getCurrentUser();
  const expectedFp = `${getUserId(cachedUser)}:${getTokenFingerprint(token)}`;
  let lastVerifiedAt = 0;
  let lastVerifiedFp = "";
  try {
    lastVerifiedAt = Number(sessionStorage.getItem(AUTH_VERIFIED_KEY) || 0);
    lastVerifiedFp = sessionStorage.getItem(AUTH_VERIFIED_FP_KEY) || "";
  } catch {}

  const fpMatches = Boolean(cachedUser) && lastVerifiedFp === expectedFp;
  const isFresh =
    !options.force &&
    fpMatches &&
    lastVerifiedAt > 0 &&
    Date.now() - lastVerifiedAt < AUTH_VERIFY_TTL_MS;

  if (isFresh) {
    return cachedUser;
  }

  // If the token or user changed since last verification, validate strictly
  // instead of trusting a stale cached user object.
  if (!options.force && cachedUser && fpMatches) {
    revalidateAuthInBackground(token, getUserId(cachedUser));
    return cachedUser;
  }

  const requestStartedAt = Date.now();
  try {
    const res = await api.get("/auth/me");
    if (res && res.success && res.user) {
      const prevUserId = getUserId(cachedUser);
      const nextUserId = getUserId(res.user);
      if (prevUserId && nextUserId && prevUserId !== nextUserId) {
        clearSessionUserCaches();
      }
      localStorage.setItem("sarthi_user", JSON.stringify(res.user));
      markAuthVerified(token, res.user);
      syncAccountTheme(res.settings, requestStartedAt);
      return res.user;
    }
  } catch (err) {
    localStorage.removeItem("sarthi_token");
    localStorage.removeItem("sarthi_user");
    clearSessionUserCaches();
    restoreGuestTheme();
    navigateToIntro();
    return null;
  }
}

export function getCurrentUser() {
  try {
    const u = localStorage.getItem("sarthi_user");
    return u ? JSON.parse(u) : null;
  } catch {
    return null;
  }
}

export async function logoutUser() {
  try {
    await api.post("/auth/logout", {});
  } finally {
    localStorage.removeItem("sarthi_token");
    localStorage.removeItem("sarthi_user");
    clearSessionUserCaches();
    restoreGuestTheme();
    try {
      sessionStorage.removeItem("sarthi_session_active");
      sessionStorage.removeItem("sarthi_intro_done");
    } catch {}
    navigateToIntro();
  }
}
