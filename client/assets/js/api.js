/**
 * SARTHI — Unified API Client
 */

/**
 * SARTHI — Unified API Client
 * Compatible with Express server (port 5000), VS Code Live Server (port 5500), and static deployments.
 */

const PRODUCTION_API_URL_STORAGE_KEY = "sarthi_api_url";

export function isNativeCapacitor() {
  if (typeof window === "undefined") return false;
  return Boolean(
    window.Capacitor?.isNativePlatform?.() ||
      window.location.protocol === "capacitor:" ||
      (window.location.protocol === "https:" && window.location.hostname === "localhost" && !window.location.port),
  );
}

// Resolve API base URL cleanly across Express (port 5000), local static dev servers, Vercel, and Capacitor Android
export function getApiBaseUrl() {
  if (typeof window === "undefined") return "";

  // 1. Explicit runtime/meta/storage override (primary mechanism for Capacitor & split-origin testing)
  const runtimeOverride =
    window.SARTHI_API_BASE_URL ||
    document.querySelector('meta[name="sarthi-api-base"]')?.getAttribute("content") ||
    localStorage.getItem(PRODUCTION_API_URL_STORAGE_KEY) ||
    "";
  const cleanOverride = String(runtimeOverride || "").trim().replace(/\/+$/, "");
  if (cleanOverride && !cleanOverride.includes("<RENDER_API_URL>")) {
    return cleanOverride;
  }

  // 2. Native Capacitor WebView must NOT call localhost:5000 on mobile device
  if (isNativeCapacitor()) {
    return cleanOverride;
  }

  // 3. Browser local loopback dev server (e.g. Live Server :5500 -> Express :5000)
  const port = window.location.port;
  if (
    window.location.protocol === "http:" &&
    port &&
    port !== "5000" &&
    (window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost")
  ) {
    return "http://localhost:5000";
  }

  return "";
}

export function resolveApiUrl(endpoint) {
  const base = getApiBaseUrl();
  const cleanEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  const apiPath = cleanEndpoint.startsWith("/api")
    ? cleanEndpoint
    : `/api${cleanEndpoint}`;
  return `${base}${apiPath}`;
}

export async function apiFetchRaw(endpoint, options = {}) {
  const url = resolveApiUrl(endpoint);
  const token = typeof localStorage !== "undefined" ? localStorage.getItem("sarthi_token") : null;
  const headers = {
    ...(options.headers || {}),
  };
  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }
  return fetch(url, {
    ...options,
    headers,
    credentials: "include",
  });
}

export function generateOperationId(prefix = "op") {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).substring(2, 9);
  return `${prefix}_${ts}_${rand}`;
}

const inFlightGetRequests = new Map();
const getResponseCache = new Map();
let authCacheEpoch = 0;

function getTokenFingerprint(token) {
  if (!token) return "anon";
  return token.length > 16 ? token.slice(-16) : token;
}

export function clearApiCache() {
  authCacheEpoch += 1;
  getResponseCache.clear();
  inFlightGetRequests.clear();
}

export function restoreGuestTheme() {
  if (typeof localStorage === "undefined") return;
  try {
    const guest = (localStorage.getItem("sarthi_guest_theme") || "")
      .trim()
      .toLowerCase();
    const next = guest === "dark" || guest === "night" ? "dark" : "light";
    localStorage.setItem("sarthi_theme", next);
    if (typeof document !== "undefined") {
      if (next === "dark") {
        document.documentElement?.setAttribute("data-theme", "dark");
      } else {
        document.documentElement?.removeAttribute("data-theme");
      }
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("sarthi:themechange", { detail: { theme: next } }),
      );
    }
  } catch {}
}

export function clearSessionUserCaches() {
  clearApiCache();
  try {
    const keysToRemove = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i);
      if (
        key &&
        (key === "sarthi_auth_verified_at" ||
          key === "sarthi_auth_verified_fp" ||
          key === "sarthi_theme_dirty_at" ||
          key.startsWith("sarthi_topbar_summary") ||
          key.startsWith("sarthi_focus_active") ||
          key.startsWith("sarthi-course-navigation:"))
      ) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((key) => sessionStorage.removeItem(key));
  } catch {}
}

export async function apiRequest(endpoint, options = {}) {
  const url = resolveApiUrl(endpoint);
  const method = (options.method || "GET").toUpperCase();
  const token = localStorage.getItem("sarthi_token");
  const requestEpoch = authCacheEpoch;
  const cacheKey = `${requestEpoch}:${getTokenFingerprint(token)}:${url}`;

  // Invalidate cached GET responses on any mutating request
  if (method !== "GET" && method !== "HEAD") {
    clearApiCache();
  }

  // Optional short-TTL cache & in-flight deduplication for GET requests
  const canDedupe = method === "GET" && !options.signal && !options.noCache;
  if (canDedupe) {
    const cacheTtlMs = options.cacheTtlMs || 0;
    if (cacheTtlMs > 0) {
      const cached = getResponseCache.get(cacheKey);
      if (cached && Date.now() - cached.savedAt < cacheTtlMs) {
        return cached.data;
      }
    }
    if (inFlightGetRequests.has(cacheKey)) {
      return inFlightGetRequests.get(cacheKey);
    }
  }

  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  // If options includes an operationId, send it via x-operation-id header
  if (options.operationId) {
    headers["x-operation-id"] = options.operationId;
  }

  // Bounded timeout (default 25 seconds) using AbortController
  const timeoutMs = options.timeoutMs || 25000;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  const config = {
    ...options,
    method,
    headers,
    signal: options.signal || controller.signal,
    credentials: "include", // sends cookies
  };

  const requestPromise = (async () => {
    try {
      const response = await fetch(url, config);
      clearTimeout(timeoutId);
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        if (
          response.status === 401 &&
          !endpoint.includes("/auth/login") &&
          !endpoint.includes("/auth/register")
        ) {
          if (!window.location.pathname.toLowerCase().endsWith("/login.html") && !window.location.pathname.toLowerCase().endsWith("/intro.html") && window.location.pathname.toLowerCase().includes("/pages/")) {
            try {
              sessionStorage.setItem("sarthi_post_auth_target", `${window.location.pathname}${window.location.search}${window.location.hash}`);
            } catch {}
          }
          localStorage.removeItem("sarthi_token");
          localStorage.removeItem("sarthi_user");
          clearSessionUserCaches();
          restoreGuestTheme();
          if (
            !window.location.pathname.endsWith("login.html") &&
            !window.location.pathname.endsWith("intro.html")
          ) {
            const target = window.location.pathname.includes("/pages/")
              ? "intro.html"
              : "pages/intro.html";
            window.location.replace(target);
          }
          return;
        }
        throw new Error(data.error || `HTTP error ${response.status}`);
      }

      if (
        canDedupe &&
        (options.cacheTtlMs || 0) > 0 &&
        requestEpoch === authCacheEpoch
      ) {
        getResponseCache.set(cacheKey, { savedAt: Date.now(), data });
      }
      return data;
    } catch (err) {
      clearTimeout(timeoutId);
      if (err.name === "AbortError") {
        console.error(`[API Timeout] [${method} ${url}] Request timed out after ${timeoutMs}ms`);
        throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s. Please check your network connection and retry.`);
      }
      console.error(
        `[API Error] [${method} ${url}]:`,
        err.message,
      );
      throw err;
    } finally {
      if (canDedupe) {
        inFlightGetRequests.delete(cacheKey);
      }
    }
  })();

  if (canDedupe) {
    inFlightGetRequests.set(cacheKey, requestPromise);
  }
  return requestPromise;
}

export const api = {
  get: (url, params, options = {}) => {
    const query = params ? "?" + new URLSearchParams(params).toString() : "";
    return apiRequest(`${url}${query}`, { ...options, method: "GET" });
  },
  post: (url, body) =>
    apiRequest(url, { method: "POST", body: JSON.stringify(body) }),
  put: (url, body, options = {}) =>
    apiRequest(url, { ...options, method: "PUT", body: JSON.stringify(body) }),
  delete: (url) => apiRequest(url, { method: "DELETE" }),
};
