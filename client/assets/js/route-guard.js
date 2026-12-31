/* SARTHI Session & Route Guard
 * Enforces the startup sequence:
 * 1. Fresh open of any page (dashboard, login, etc.) -> starts with intro animation
 * 2. Intro animation plays -> continues to login
 * 3. Login validates auth -> points directly to dashboard
 * 4. Once in active session -> all sidebar navigation works seamlessly between pages without re-triggering intro
 */
(() => {
  // Apply saved theme and sidebar state synchronously before first paint
  try {
    const savedTheme = (localStorage.getItem("sarthi_theme") || "")
      .trim()
      .toLowerCase();
    if (savedTheme === "dark" || savedTheme === "night") {
      document.documentElement.setAttribute("data-theme", "dark");
    } else {
      document.documentElement.removeAttribute("data-theme");
    }
    if (localStorage.getItem("sarthi_sidebar_collapsed") === "true") {
      document.documentElement.classList.add("sidebar-collapsed");
    }
  } catch {}

  const path = window.location.pathname.toLowerCase();
  const page = path.split("/").pop().replace(/\.html$/, "");

  // intro.html is the animation showcase; always allow it to render
  if (page === "intro") return;

  const introUrl = path.includes("/pages/") ? "intro.html" : "pages/intro.html";

  // Opening login directly before seeing intro -> start with intro first
  if (page === "login") {
    if (!sessionStorage.getItem("sarthi_intro_done")) {
      window.location.replace(introUrl);
    }
    return;
  }

  // Allow cold-started notification deep links or Capacitor WebView sessions to resume directly if authenticated
  const isCapacitorNative = Boolean(
    window.Capacitor?.isNativePlatform?.() ||
      window.location.protocol === "capacitor:" ||
      /[?&]fromNotification=1(?:&|$)/.test(window.location.search || ""),
  );
  if (isCapacitorNative && localStorage.getItem("sarthi_token")) {
    try {
      sessionStorage.setItem("sarthi_session_active", "1");
    } catch {}
  }

  // Opening dashboard or any app page directly on initial launch -> start with intro
  if (!sessionStorage.getItem("sarthi_session_active")) {
    window.location.replace(introUrl);
    return;
  }

  // Not logged in -> start with intro then login
  if (!localStorage.getItem("sarthi_token")) {
    window.location.replace(introUrl);
    return;
  }
})();
