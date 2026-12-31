import { test, describe, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import vm from "node:vm";
import mongoose from "mongoose";

import { app } from "../server/app.js";
import { Setting, normalizeTheme } from "../server/models/Setting.js";
import { User } from "../server/models/User.js";
import {
  getSettings,
  updateSettings,
} from "../server/controllers/settingsController.js";
import { login, getMe } from "../server/controllers/authController.js";
import { AllocationService } from "../server/services/allocationService.js";

function createMockRes() {
  const res = {
    statusCode: 200,
    cookies: [],
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    cookie(name, val, opts) {
      this.cookies.push({ name, val, opts });
    },
    clearCookie() {},
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

describe("SARTHI Theme Persistence — Backend Model & Controllers", () => {
  test("1. Setting schema defaults to light and accepts light/dark enum values", () => {
    const doc = new Setting({ userId: "6735dbd0e9123456789abcde" });
    assert.equal(doc.theme, "light");
    assert.equal(doc.validateSync(), undefined);

    doc.theme = "dark";
    assert.equal(doc.validateSync(), undefined);

    doc.theme = "purple";
    const err = doc.validateSync();
    assert.ok(err?.errors?.theme, "Invalid enum value should fail validation");
  });

  test("2. normalizeTheme handles light, dark, night, and rejects invalid inputs", () => {
    assert.equal(normalizeTheme("dark"), "dark");
    assert.equal(normalizeTheme("NIGHT"), "dark");
    assert.equal(normalizeTheme(" light "), "light");
    assert.equal(normalizeTheme("neon"), null);
    assert.equal(normalizeTheme(null), null);
  });

  test("3. updateSettings({ theme }) saves theme without triggering planner replan", async (t) => {
    let savedQuery = null;
    let savedUpdate = null;
    let savedOpts = null;
    let replanCalled = false;

    t.mock.method(Setting, "findOneAndUpdate", async (q, u, o) => {
      savedQuery = q;
      savedUpdate = u;
      savedOpts = o;
      return { userId: q.userId, theme: u.$set.theme };
    });
    t.mock.method(AllocationService, "replanFrom", async () => {
      replanCalled = true;
    });

    const req = { user: { id: "user-1" }, body: { theme: "NIGHT" } };
    const res = createMockRes();
    await updateSettings(req, res, (e) => {
      throw e;
    });

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.settings.theme, "dark");
    assert.deepEqual(savedQuery, { userId: "user-1" });
    assert.equal(savedUpdate.$set.theme, "dark");
    assert.equal(savedOpts.upsert, true);
    assert.equal(savedOpts.setDefaultsOnInsert, true);
    assert.equal(replanCalled, false);
  });

  test("4. updateSettings rejects invalid theme values with 400 and preserves theme on unrelated updates", async (t) => {
    const reqBad = { user: { id: "user-1" }, body: { theme: "invalid" } };
    const resBad = createMockRes();
    await updateSettings(reqBad, resBad, (e) => {
      throw e;
    });
    assert.equal(resBad.statusCode, 400);
    assert.equal(resBad.body.success, false);

    let capturedSet = null;
    t.mock.method(Setting, "findOneAndUpdate", async (_q, u) => {
      capturedSet = u.$set;
      return { userId: "user-1", timezone: u.$set.timezone, theme: "dark" };
    });
    t.mock.method(AllocationService, "replanFrom", async () => {});

    const reqTz = { user: { id: "user-1" }, body: { timezone: "UTC" } };
    const resTz = createMockRes();
    await updateSettings(reqTz, resTz, (e) => {
      throw e;
    });
    assert.equal(resTz.statusCode, 200);
    assert.equal("theme" in capturedSet, false);
    assert.equal(resTz.body.settings.theme, "dark");
  });

  test("5. login & getMe isolate per-user themes and restore each user's saved theme", async (t) => {
    const themesByUser = {
      "user-a": "dark",
      "user-b": "light",
    };

    t.mock.method(User, "findOne", async ({ email }) => {
      const id = email.startsWith("a@") ? "user-a" : "user-b";
      return {
        _id: id,
        name: id,
        email,
        role: "user",
        comparePassword: async () => true,
        save: async () => {},
      };
    });

    t.mock.method(Setting, "findOne", ({ userId }) => {
      const doc =
        userId === "user-c" ? null : { userId, theme: themesByUser[userId] };
      const chain = {
        select() {
          return chain;
        },
        lean: async () => doc,
      };
      return chain;
    });

    // User A logs in -> dark
    const resA = createMockRes();
    await login(
      { body: { email: "a@test.app", password: "secret" } },
      resA,
      (e) => {
        throw e;
      },
    );
    assert.equal(resA.body.settings.theme, "dark");

    // User B logs in -> light (never affected by User A)
    const resB = createMockRes();
    await login(
      { body: { email: "b@test.app", password: "secret" } },
      resB,
      (e) => {
        throw e;
      },
    );
    assert.equal(resB.body.settings.theme, "light");

    // getMe returns user settings theme (and defaults cleanly when missing)
    t.mock.method(User, "findById", (id) => ({
      select() {
        return {
          lean: async () => ({ _id: id, name: id, email: `${id}@test.app` }),
        };
      },
    }));

    const resMeA = createMockRes();
    await getMe({ user: { id: "user-a" } }, resMeA, (e) => {
      throw e;
    });
    assert.equal(resMeA.body.settings.theme, "dark");

    const resMeC = createMockRes();
    await getMe({ user: { id: "user-c" } }, resMeC, (e) => {
      throw e;
    });
    assert.equal(resMeC.body.settings.theme, "light");
  });

  test("6. getSettings normalizes missing or legacy theme cleanly", async (t) => {
    t.mock.method(Setting, "findOne", async () => ({
      userId: "user-1",
      monthlySlackDayAllowance: 3,
      monthlySlackDaysAllowed: 3,
      startingWeightKg: 90,
      targetWeightKg: 73,
      savingsTargetAmount: 5000,
      theme: undefined,
      isModified: () => false,
    }));

    const res = createMockRes();
    await getSettings({ user: { id: "user-1" } }, res, (e) => {
      throw e;
    });
    assert.equal(res.body.success, true);
    assert.equal(res.body.settings.theme, "light");
  });
});

describe("SARTHI Theme Persistence — Client Synchronization & HTML Audit", () => {
  function setupBrowserEnv() {
    const lsMap = new Map();
    const ssMap = new Map();
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const fetchCalls = [];

    const makeStorage = (m) => ({
      get length() {
        return m.size;
      },
      key(i) {
        return [...m.keys()][i] ?? null;
      },
      getItem(k) {
        return m.has(k) ? m.get(k) : null;
      },
      setItem(k, v) {
        m.set(k, String(v));
      },
      removeItem(k) {
        m.delete(k);
      },
      clear() {
        m.clear();
      },
    });

    const addEv = (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    };
    const remEv = (type, fn) => {
      if (!listeners.has(type)) return;
      listeners.set(
        type,
        listeners.get(type).filter((x) => x !== fn),
      );
    };
    const dispEv = (ev) => {
      const list = listeners.get(ev.type) || [];
      for (const fn of list) fn(ev);
      return true;
    };

    class MockCustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    }

    globalThis.localStorage = makeStorage(lsMap);
    globalThis.sessionStorage = makeStorage(ssMap);
    globalThis.CustomEvent = MockCustomEvent;
    globalThis.addEventListener = addEv;
    globalThis.removeEventListener = remEv;
    globalThis.dispatchEvent = dispEv;
    globalThis.matchMedia = () => ({ matches: false });
    globalThis.innerWidth = 1280;
    globalThis.innerHeight = 800;
    globalThis.requestAnimationFrame = () => 1;
    globalThis.cancelAnimationFrame = () => {};
    globalThis.MutationObserver = class {
      observe() {}
      disconnect() {}
    };
    globalThis.document = {
      hidden: false,
      body: { classList: { contains: () => false } },
      documentElement: {
        setAttribute: (k, v) => attrs.set(k, String(v)),
        getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
        hasAttribute: (k) => attrs.has(k),
        removeAttribute: (k) => attrs.delete(k),
        classList: {
          add: (c) => classes.add(c),
          remove: (c) => classes.delete(c),
          contains: (c) => classes.has(c),
        },
      },
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({
        className: "",
        style: {},
        setAttribute() {},
        getContext: () => ({
          setTransform() {},
          clearRect() {},
          fillRect() {},
          beginPath() {},
          moveTo() {},
          lineTo() {},
          fill() {},
          createRadialGradient: () => ({ addColorStop() {} }),
        }),
        remove() {},
      }),
    };
    globalThis.window = {
      location: {
        origin: "http://localhost:5000",
        pathname: "/pages/dashboard.html",
        port: "5000",
        hostname: "localhost",
        search: "",
        hash: "",
        href: "http://localhost:5000/pages/dashboard.html",
        replace() {},
      },
      addEventListener: addEv,
      removeEventListener: remEv,
      dispatchEvent: dispEv,
    };
    globalThis.fetch = async (url, cfg) => {
      fetchCalls.push({ url, cfg });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          settings: { theme: "dark" },
        }),
      };
    };
    return { lsMap, ssMap, attrs, dispEv, fetchCalls };
  }

  test("7. sarthi-fx toggleTheme & auth sync persist per-user and isolate guest state", async (t) => {
    const savedGlobals = {
      localStorage: globalThis.localStorage,
      sessionStorage: globalThis.sessionStorage,
      CustomEvent: globalThis.CustomEvent,
      addEventListener: globalThis.addEventListener,
      removeEventListener: globalThis.removeEventListener,
      dispatchEvent: globalThis.dispatchEvent,
      matchMedia: globalThis.matchMedia,
      MutationObserver: globalThis.MutationObserver,
      document: globalThis.document,
      window: globalThis.window,
      fetch: globalThis.fetch,
    };
    t.after(() => {
      for (const [k, v] of Object.entries(savedGlobals)) {
        if (v === undefined) delete globalThis[k];
        else globalThis[k] = v;
      }
    });
    const env = setupBrowserEnv();
    const { toggleTheme } = await import("../client/assets/js/sarthi-fx.js");
    const { syncAccountTheme, logoutUser } = await import(
      "../client/assets/js/auth.js"
    );

    // 1. Unauthenticated guest toggles dark -> persisted to both sarthi_theme & sarthi_guest_theme, no server PUT
    toggleTheme();
    assert.equal(env.attrs.get("data-theme"), "dark");
    assert.equal(localStorage.getItem("sarthi_theme"), "dark");
    assert.equal(localStorage.getItem("sarthi_guest_theme"), "dark");
    assert.equal(env.fetchCalls.length, 0);

    // Guest toggles back to light
    toggleTheme();
    assert.equal(env.attrs.has("data-theme"), false);
    assert.equal(localStorage.getItem("sarthi_guest_theme"), "light");

    // 2. Authenticated User A signs in with DB theme="dark" -> overrides local light cleanly
    localStorage.setItem("sarthi_token", "jwt-token-user-a");
    syncAccountTheme({ theme: "dark" });
    assert.equal(env.attrs.get("data-theme"), "dark");
    assert.equal(localStorage.getItem("sarthi_theme"), "dark");
    assert.equal(
      localStorage.getItem("sarthi_guest_theme"),
      "light",
      "Guest theme must stay isolated from account sync",
    );

    // 3. Stale auth/me started BEFORE user toggle cannot revert user toggle
    const staleRequestStart = Date.now() - 1000;
    toggleTheme(); // switches User A to light + fires PUT /api/settings with keepalive: true
    assert.equal(env.attrs.has("data-theme"), false);
    syncAccountTheme({ theme: "dark" }, staleRequestStart);
    assert.equal(
      env.attrs.has("data-theme"),
      false,
      "Stale /auth/me must not overwrite fresh user toggle",
    );

    // Wait microtask for dynamic import("./api.js") + fetch PUT
    await new Promise((r) => setTimeout(r, 25));
    const putCall = env.fetchCalls.find((c) => c.cfg?.method === "PUT");
    assert.ok(putCall, "Authenticated toggle must persist via PUT /api/settings");
    assert.equal(putCall.cfg.keepalive, true);
    assert.deepEqual(JSON.parse(putCall.cfg.body), { theme: "light" });

    // 4. Logout restores guest preference without leaking previous user preference
    localStorage.setItem("sarthi_theme", "dark");
    await logoutUser();
    assert.equal(localStorage.getItem("sarthi_token"), null);
    assert.equal(localStorage.getItem("sarthi_theme"), "light");
    assert.equal(env.attrs.has("data-theme"), false);

    // 5. Back/forward bfcache pageshow restores theme from localStorage
    localStorage.setItem("sarthi_theme", "dark");
    env.dispEv({ type: "pageshow", persisted: true });
    assert.equal(env.attrs.get("data-theme"), "dark");
  });

  test("8. All non-intro HTML pages initialize route-guard before CSS without conflicting defaults", () => {
    const pagesDir = "client/pages";
    const files = fs
      .readdirSync(pagesDir)
      .filter((f) => f.endsWith(".html") && f !== "intro.html")
      .sort();

    for (const f of files) {
      const html = fs.readFileSync(path.join(pagesDir, f), "utf8");
      const guardPos = html.indexOf("route-guard.js");
      const firstCssPos = Math.min(
        html.includes("<link") ? html.indexOf("<link") : 1e9,
        html.includes("<style") ? html.indexOf("<style") : 1e9,
      );
      assert.ok(
        guardPos !== -1 && guardPos < firstCssPos,
        `${f}: route-guard.js must load before stylesheets to prevent theme flicker`,
      );
      assert.equal(
        /prefers-color-scheme/.test(html),
        false,
        `${f}: must not override global app default theme with OS prefers-color-scheme`,
      );
      assert.equal(
        /setAttribute\(\s*["']data-theme["']\s*,\s*["']light["']/.test(html),
        false,
        `${f}: should normalize light mode by removing data-theme consistently`,
      );
    }

    // Also verify route-guard synchronous execution sets/clears data-theme properly
    const guardCode = fs.readFileSync("client/assets/js/route-guard.js", "utf8");
    const attrs = new Map();
    const runGuard = (storedTheme) => {
      vm.runInNewContext(guardCode, {
        localStorage: {
          getItem: (k) =>
            k === "sarthi_theme"
              ? storedTheme
              : k === "sarthi_token"
                ? "tok"
                : null,
        },
        sessionStorage: { getItem: () => "true" },
        document: {
          documentElement: {
            setAttribute: (k, v) => attrs.set(k, v),
            removeAttribute: (k) => attrs.delete(k),
            classList: { add() {} },
          },
        },
        window: {
          location: {
            pathname: "/pages/tasks.html",
            replace() {},
          },
        },
      });
    };

    runGuard("dark");
    assert.equal(attrs.get("data-theme"), "dark");
    runGuard("light");
    assert.equal(attrs.has("data-theme"), false);
  });

  test("9. End-to-end HTTP Express flow: login -> PUT /api/settings -> /api/auth/me -> multi-user isolation", async (t) => {
    const dbUsers = new Map([
      [
        "a@test.app",
        {
          _id: "6735dbd0e9123456789aaa01",
          name: "User A",
          email: "a@test.app",
          role: "user",
          comparePassword: async () => true,
          save: async () => {},
        },
      ],
      [
        "b@test.app",
        {
          _id: "6735dbd0e9123456789bbb02",
          name: "User B",
          email: "b@test.app",
          role: "user",
          comparePassword: async () => true,
          save: async () => {},
        },
      ],
    ]);
    const dbSettings = new Map([
      [
        "6735dbd0e9123456789aaa01",
        {
          userId: "6735dbd0e9123456789aaa01",
          theme: "light",
          monthlySlackDayAllowance: 3,
          monthlySlackDaysAllowed: 3,
          startingWeightKg: 90,
          targetWeightKg: 73,
          savingsTargetAmount: 5000,
          isModified: () => false,
        },
      ],
      [
        "6735dbd0e9123456789bbb02",
        {
          userId: "6735dbd0e9123456789bbb02",
          theme: "light",
          monthlySlackDayAllowance: 3,
          monthlySlackDaysAllowed: 3,
          startingWeightKg: 90,
          targetWeightKg: 73,
          savingsTargetAmount: 5000,
          isModified: () => false,
        },
      ],
    ]);

    t.mock.method(User, "findOne", async ({ email }) => dbUsers.get(email) || null);
    t.mock.method(User, "findById", (id) => ({
      select() {
        return {
          lean: async () =>
            [...dbUsers.values()].find((u) => u._id === String(id)) || null,
        };
      },
    }));
    t.mock.method(Setting, "findOne", ({ userId }) => {
      const doc = dbSettings.get(String(userId)) || null;
      const chain = {
        select() {
          return chain;
        },
        lean: async () => doc,
        then(onFulfilled, onRejected) {
          return Promise.resolve(doc).then(onFulfilled, onRejected);
        },
      };
      return chain;
    });
    t.mock.method(Setting, "findOneAndUpdate", async ({ userId }, { $set }) => {
      const cur = dbSettings.get(String(userId)) || { userId: String(userId) };
      const updated = { ...cur, ...$set };
      dbSettings.set(String(userId), updated);
      return updated;
    });

    const origReadyDesc = Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(mongoose.connection),
      "readyState",
    );
    Object.defineProperty(mongoose.connection, "readyState", {
      configurable: true,
      get: () => 1,
    });
    t.after(() => {
      if (origReadyDesc) {
        delete mongoose.connection.readyState;
      }
    });

    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    try {
      // 1. User A logs in -> starts with light
      const loginA = await fetch(`${base}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "a@test.app", password: "pw" }),
      }).then((r) => r.json());
      assert.equal(loginA.success, true, JSON.stringify(loginA));
      assert.equal(loginA.settings.theme, "light");

      // 2. User A switches to dark via PUT /api/settings
      const putA = await fetch(`${base}/api/settings`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${loginA.token}`,
        },
        body: JSON.stringify({ theme: "dark" }),
      }).then((r) => r.json());
      assert.equal(putA.success, true);
      assert.equal(putA.settings.theme, "dark");

      // 3. Navigating / reopening session fetches GET /api/auth/me -> returns dark for User A
      const meA = await fetch(`${base}/api/auth/me`, {
        headers: { Authorization: `Bearer ${loginA.token}` },
      }).then((r) => r.json());
      assert.equal(meA.settings.theme, "dark");

      // 4. User B logs in -> still gets light (isolated from User A)
      const loginB = await fetch(`${base}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "b@test.app", password: "pw" }),
      }).then((r) => r.json());
      assert.equal(loginB.settings.theme, "light");

      // 5. User A logs out & logs back in -> dark is restored from server
      const reloginA = await fetch(`${base}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "a@test.app", password: "pw" }),
      }).then((r) => r.json());
      assert.equal(reloginA.settings.theme, "dark");

      // 6. User A switches back to light -> /api/settings & /api/auth/me stay synchronized
      await fetch(`${base}/api/settings`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${reloginA.token}`,
        },
        body: JSON.stringify({ theme: "light" }),
      });
      const getSettingsA = await fetch(`${base}/api/settings`, {
        headers: { Authorization: `Bearer ${reloginA.token}` },
      }).then((r) => r.json());
      assert.equal(getSettingsA.settings.theme, "light");
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
