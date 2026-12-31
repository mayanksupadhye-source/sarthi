import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import http from "node:http";

import { extractToken } from "../server/middleware/auth.js";
import { app } from "../server/app.js";
import { generateReminderPlan } from "../server/services/reminderPlanEngine.js";
import { Setting } from "../server/models/Setting.js";
import { UserProfile } from "../server/models/UserProfile.js";
import { ScheduleTemplate } from "../server/models/ScheduleTemplate.js";
import { TimetableActivation } from "../server/models/TimetableActivation.js";
import { ScheduleException } from "../server/models/ScheduleException.js";
import { Task } from "../server/models/Task.js";
import { Assignment } from "../server/models/Assignment.js";
import { Hackathon } from "../server/models/Hackathon.js";
import { Examination } from "../server/models/Examination.js";
import { Reward } from "../server/models/Reward.js";

const ROOT = process.cwd();

test("auth.extractToken prefers Authorization Bearer token over stale cookie", () => {
  const req = {
    headers: { authorization: "Bearer fresh_token_123" },
    cookies: { sarthi_token: "stale_cookie_abc" },
  };
  assert.equal(extractToken(req), "fresh_token_123");

  const cookieOnlyReq = {
    headers: {},
    cookies: { sarthi_token: "cookie_xyz" },
  };
  assert.equal(extractToken(cookieOnlyReq), "cookie_xyz");
  assert.equal(extractToken({ headers: {}, cookies: {} }), null);
});

test("CORS configuration includes X-Operation-Id idempotency header and comma-separated origins", () => {
  const appSrc = fs.readFileSync(path.join(ROOT, "server/app.js"), "utf8");
  assert.match(appSrc, /X-Operation-Id/);
  assert.match(appSrc, /config\.clientOrigin\)\.split\(['"]?,['"]?\)/);
  assert.match(appSrc, /capacitor:\/\/localhost/);
});

test("Auth logout clears cookie with secure/sameSite production options", () => {
  const authCtrl = fs.readFileSync(
    path.join(ROOT, "server/controllers/authController.js"),
    "utf8",
  );
  assert.match(authCtrl, /clearCookie\(["']sarthi_token["']/);
  assert.match(authCtrl, /sameSite:\s*["']lax["']/);
  assert.match(authCtrl, /config\.nodeEnv\s*===\s*["']production["']/);
});

test("Backend sync triggers invoke AllocationService.replanFrom on task, course, availability, replan, and exam changes", () => {
  const plannerCtrl = fs.readFileSync(
    path.join(ROOT, "server/controllers/plannerController.js"),
    "utf8",
  );
  const taskCtrl = fs.readFileSync(
    path.join(ROOT, "server/controllers/taskController.js"),
    "utf8",
  );
  const courseCtrl = fs.readFileSync(
    path.join(ROOT, "server/controllers/courseController.js"),
    "utf8",
  );
  const academicCtrl = fs.readFileSync(
    path.join(ROOT, "server/controllers/academicController.js"),
    "utf8",
  );

  assert.match(plannerCtrl, /confirmReplan[\s\S]*AllocationService\.replanFrom/);
  assert.match(plannerCtrl, /recordAvailability[\s\S]*AllocationService\.replanFrom/);
  assert.match(plannerCtrl, /status:\s*\{\s*\$ne:\s*["']cancelled["']\s*\}/);
  assert.match(plannerCtrl, /tracker\.html\?slug=/);

  assert.match(taskCtrl, /deleteTask[\s\S]*CurriculumActivity\.updateMany/);
  assert.match(taskCtrl, /deleteTask[\s\S]*AllocationService\.replanFrom/);

  assert.match(courseCtrl, /commitCsvImport[\s\S]*syncCourseFromActivities/);
  assert.match(courseCtrl, /AllocationService\.replanFrom/);

  assert.match(academicCtrl, /createExamination[\s\S]*AllocationService\.replanFrom/);
  assert.match(academicCtrl, /updateExamination[\s\S]*AllocationService\.replanFrom/);
  assert.match(academicCtrl, /deleteExamination[\s\S]*AllocationService\.replanFrom/);
  assert.match(academicCtrl, /toggleExamMode[\s\S]*AllocationService\.replanFrom/);
});

test("Reminder engine supports custom active timetables and assignment reminderDaysBefore offsets", () => {
  const engineSrc = fs.readFileSync(
    path.join(ROOT, "server/services/reminderPlanEngine.js"),
    "utf8",
  );
  assert.match(engineSrc, /TimetableActivation/);
  assert.match(engineSrc, /t\.isActive/);
  assert.match(engineSrc, /reminderDaysBefore/);
  assert.match(engineSrc, /assignment-\$\{asg\._id/);
  assert.match(engineSrc, /academics\.html/);
  assert.match(engineSrc, /daysOfWeek/);
});

test("Client API URL resolution handles Express, Live Server, Vercel, and Native Capacitor WebView safely", () => {
  let apiSrc = fs.readFileSync(
    path.join(ROOT, "client/assets/js/api.js"),
    "utf8",
  );
  // Strip ES export keywords to evaluate URL resolver logic in isolated VM contexts
  const evalCode = apiSrc
    .replace(/import\s+\{[^}]+\}\s+from\s+["'][^"']+["'];?/g, "")
    .replace(/export\s+function\s+/g, "function ")
    .replace(/export\s+async\s+function\s+/g, "async function ")
    .replace(/export\s+const\s+/g, "const ");

  const runScenario = (windowObj, storage = {}) => {
    const context = {
      window: windowObj,
      document: { querySelector: () => null },
      localStorage: {
        getItem: (k) => (k in storage ? storage[k] : null),
        setItem: (k, v) => {
          storage[k] = String(v);
        },
        removeItem: (k) => delete storage[k],
      },
      URL,
      Headers,
      console,
    };
    vm.createContext(context);
    vm.runInContext(
      `${evalCode}\nthis.__out = { native: isNativeCapacitor(), base: getApiBaseUrl(), resolved: resolveApiUrl('/planner/today') };`,
      context,
    );
    return context.__out;
  };

  const expressLocal = runScenario({
    location: { protocol: "http:", hostname: "localhost", port: "5000" },
  });
  assert.equal(expressLocal.native, false);
  assert.equal(expressLocal.base, "");
  assert.equal(expressLocal.resolved, "/api/planner/today");

  const liveServer = runScenario({
    location: { protocol: "http:", hostname: "127.0.0.1", port: "5500" },
  });
  assert.equal(liveServer.base, "http://localhost:5000");
  assert.equal(liveServer.resolved, "http://localhost:5000/api/planner/today");

  const vercelProd = runScenario({
    location: { protocol: "https:", hostname: "sarthi-app.vercel.app", port: "" },
  });
  assert.equal(vercelProd.base, "");
  assert.equal(vercelProd.resolved, "/api/planner/today");

  const capacitorUnconfigured = runScenario({
    location: { protocol: "https:", hostname: "localhost", port: "" },
    Capacitor: { isNativePlatform: () => true },
  });
  assert.equal(capacitorUnconfigured.native, true);
  assert.equal(capacitorUnconfigured.base, "");

  const capacitorConfigured = runScenario(
    {
      location: { protocol: "capacitor:", hostname: "localhost", port: "" },
      Capacitor: { isNativePlatform: () => true },
    },
    { sarthi_api_url: "https://sarthi-api.onrender.com/" },
  );
  assert.equal(capacitorConfigured.native, true);
  assert.equal(capacitorConfigured.base, "https://sarthi-api.onrender.com");
  assert.equal(
    capacitorConfigured.resolved,
    "https://sarthi-api.onrender.com/api/planner/today",
  );
});

test("All HTML pages include viewport-fit=cover and zero direct localhost:5000 / raw API fetch calls", () => {
  const htmlFiles = [
    path.join(ROOT, "client/index.html"),
    ...fs
      .readdirSync(path.join(ROOT, "client/pages"))
      .filter((f) => f.endsWith(".html"))
      .map((f) => path.join(ROOT, "client/pages", f)),
  ];

  for (const file of htmlFiles) {
    const html = fs.readFileSync(file, "utf8");
    assert.match(
      html,
      /viewport-fit=cover/,
      `${path.basename(file)} should declare viewport-fit=cover for Android safe-area support`,
    );
    assert.equal(
      html.includes("localhost:5000"),
      false,
      `${path.basename(file)} must not hardcode localhost:5000`,
    );
    assert.equal(
      /fetch\s*\(\s*["'`]\/api\//.test(html),
      false,
      `${path.basename(file)} must use api.js / apiFetchRaw instead of raw fetch("/api/...")`,
    );
  }
});

test("Calendar dark-mode tokens, views, and Planner Slack Day allowance match backend rules", () => {
  const cal = fs.readFileSync(
    path.join(ROOT, "client/pages/calendar.html"),
    "utf8",
  );
  assert.equal(cal.includes("#fffbeb"), false);
  assert.match(cal, /data-cal-view="month"/);
  assert.match(cal, /data-cal-view="week"/);
  assert.match(cal, /data-cal-view="day"/);
  assert.match(cal, /escapeHtml\(/);

  const planner = fs.readFileSync(
    path.join(ROOT, "client/pages/planner.html"),
    "utf8",
  );
  assert.equal(planner.includes("Monthly Allowance: 4 Days"), false);
  assert.match(planner, /Monthly Allowance: 3 Days/);
  assert.match(planner, /btnDeclareSlackNow/);
  assert.match(planner, /recoveryLedgerCard/);
});

test("Express app serves /healthz and /api/healthz cleanly and declares CORS X-Operation-Id", async () => {
  const server = await new Promise((resolve) => {
    const s = http.createServer(app).listen(0, "127.0.0.1", () => resolve(s));
  });
  try {
    const { port } = server.address();
    const res1 = await fetch(`http://127.0.0.1:${port}/healthz`);
    assert.equal(res1.status, 200);
    const body1 = await res1.json();
    assert.equal(body1.status, "ok");

    const res2 = await fetch(`http://127.0.0.1:${port}/api/healthz`);
    assert.equal(res2.status, 200);
    const body2 = await res2.json();
    assert.equal(body2.status, "ok");

    const corsRes = await fetch(`http://127.0.0.1:${port}/api/healthz`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://localhost",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "Authorization, X-Operation-Id",
      },
    });
    assert.equal(corsRes.status, 204);
    assert.equal(
      corsRes.headers.get("access-control-allow-origin"),
      "https://localhost",
    );
    assert.match(
      corsRes.headers.get("access-control-allow-headers") || "",
      /X-Operation-Id/i,
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("generateReminderPlan produces deterministic timetable, task, and assignment reminders", async () => {
  const originals = {
    settingFindOne: Setting.findOne,
    profileFindOne: UserProfile.findOne,
    templateFind: ScheduleTemplate.find,
    activationFind: TimetableActivation.find,
    exceptionFind: ScheduleException.find,
    taskFind: Task.find,
    assignmentFind: Assignment.find,
    hackathonFind: Hackathon.find,
    examFind: Examination.find,
    rewardFind: Reward.find,
  };

  const makeChain = (value) => ({
    select: () => ({ lean: async () => value }),
    sort: () => ({ lean: async () => value }),
    lean: async () => value,
  });

  try {
    Setting.findOne = () => makeChain({ notificationsEnabled: true, sleepWindowStart: "23:30", sleepWindowEnd: "05:00" });
    UserProfile.findOne = () => makeChain(null);
    ScheduleTemplate.find = (query) => {
      if (query?.dayType === "saturday") return makeChain([]);
      return makeChain([
        {
          _id: "tmpl-custom",
          dayType: "custom-dsa",
          slug: "dsa-sprint",
          isActive: true,
          days: ["sun"],
          blocks: [
            { startTime: "09:00", durationMinutes: 90, label: "DSA Binary Search", category: "study", priority: "P1", daysOfWeek: ["sun"], completed: false },
            { startTime: "11:00", durationMinutes: 60, label: "Lunch Break", category: "rest", priority: "P4", daysOfWeek: ["sun"], completed: false },
            { startTime: "14:00", durationMinutes: 60, label: "Done Block", category: "study", priority: "P2", daysOfWeek: ["sun"], completed: true },
            { startTime: "16:00", durationMinutes: 60, label: "Monday Only Block", category: "study", priority: "P2", daysOfWeek: ["mon"], completed: false },
          ],
        },
      ]);
    };
    TimetableActivation.find = () => makeChain([]);
    ScheduleException.find = () => makeChain([]);
    Task.find = () => makeChain([
      { _id: "task-1", title: "Submit OS Lab", priority: "P1", status: "pending", scheduledDate: "2026-12-27", remainingMinutes: 45 },
    ]);
    Assignment.find = () => makeChain([
      { _id: "asg-1", title: "DBMS Normalization Sheet", dueDate: "2026-12-30", reminderDaysBefore: [3], status: "pending" },
    ]);
    Hackathon.find = () => makeChain([]);
    Examination.find = () => makeChain([]);
    Reward.find = () => makeChain([]);

    const reminders = await generateReminderPlan({
      userId: "507f1f77bcf86cd799439011",
      from: "2026-12-27",
      to: "2026-12-27",
      now: new Date("2026-12-26T20:00:00.000Z"),
    });

    assert.ok(reminders.some((r) => r.title.includes("Upcoming: DSA Binary Search") && r.route === "pages/timetable.html" && r.channel === "focus"));
    assert.equal(reminders.some((r) => r.title.includes("Lunch Break") || r.title.includes("Done Block") || r.title.includes("Monday Only Block")), false);
    assert.ok(reminders.some((r) => r.title.includes("P1 Target: Submit OS Lab") && r.route === "pages/tasks.html" && r.channel === "deadlines"));
    assert.ok(reminders.some((r) => r.title.includes("Assignment due in 3 days: DBMS Normalization Sheet") && r.route === "pages/academics.html" && r.channel === "deadlines"));
    assert.ok(reminders.every((r) => Number.isInteger(r.id) && r.id > 0 && r.id <= 2147483647));
    assert.equal(new Set(reminders.map((r) => r.key)).size, reminders.length);
  } finally {
    Setting.findOne = originals.settingFindOne;
    UserProfile.findOne = originals.profileFindOne;
    ScheduleTemplate.find = originals.templateFind;
    TimetableActivation.find = originals.activationFind;
    ScheduleException.find = originals.exceptionFind;
    Task.find = originals.taskFind;
    Assignment.find = originals.assignmentFind;
    Hackathon.find = originals.hackathonFind;
    Examination.find = originals.examFind;
    Reward.find = originals.rewardFind;
  }
});

test("Capacitor native bridge handles channels, permissions, 60-alarm sync, back button, and tap deep-linking", async () => {
  const bridgeSrc = fs
    .readFileSync(path.join(ROOT, "client/assets/js/capacitor-bridge.js"), "utf8")
    .replace(/export\s+async\s+function\s+/g, "async function ")
    .replace(/export\s+function\s+/g, "function ");

  const createdChannels = [];
  const canceledCalls = [];
  const scheduledCalls = [];
  const statusBarCalls = [];
  const listeners = {};
  let navigatedUrl = null;
  const storage = { sarthi_native_notif_ids: JSON.stringify([101, 102]) };
  const sess = {};

  const context = {
    window: {
      location: { protocol: "capacitor:", hostname: "localhost", pathname: "/pages/dashboard.html", set href(v) { navigatedUrl = v; } },
      history: { length: 2, back: () => { listeners.__backCalled = true; } },
      addEventListener: (ev, cb) => { listeners[`win:${ev}`] = cb; },
      Capacitor: {
        isNativePlatform: () => true,
        Plugins: {
          StatusBar: {
            setStyle: async (arg) => statusBarCalls.push({ op: "style", ...arg }),
            setBackgroundColor: async (arg) => statusBarCalls.push({ op: "bg", ...arg }),
          },
          LocalNotifications: {
            checkPermissions: async () => ({ display: "prompt" }),
            requestPermissions: async () => ({ display: "granted" }),
            createChannel: async (ch) => createdChannels.push(ch),
            cancel: async (arg) => canceledCalls.push(arg),
            schedule: async (arg) => scheduledCalls.push(arg),
            addListener: async (ev, cb) => { listeners[`notif:${ev}`] = cb; },
          },
          App: {
            addListener: async (ev, cb) => { listeners[`app:${ev}`] = cb; },
            minimizeApp: () => { listeners.__minimized = true; },
          },
        },
      },
    },
    document: {
      documentElement: { getAttribute: () => "dark" },
      querySelector: () => null,
      getElementById: () => null,
    },
    localStorage: {
      getItem: (k) => (k in storage ? storage[k] : null),
      setItem: (k, v) => { storage[k] = String(v); },
    },
    sessionStorage: {
      setItem: (k, v) => { sess[k] = String(v); },
    },
    Date,
    JSON,
    Number,
    String,
    Array,
    Boolean,
  };

  vm.createContext(context);
  vm.runInContext(
    `${bridgeSrc}\nthis.__api = { initCapacitorBridge, syncNativeNotifications, resolveAppRoute };`,
    context,
  );

  context.__api.initCapacitorBridge();
  await new Promise((r) => setTimeout(r, 10));

  const futureBase = Date.now() + 3600_000;
  const sampleReminders = Array.from({ length: 65 }, (_, i) => ({
    id: 1000 + i,
    key: `rem-${i}`,
    title: `Alert ${i}`,
    body: "Body",
    at: new Date(futureBase + i * 60_000).toISOString(),
    channel: i % 2 === 0 ? "deadlines" : "focus",
    route: "pages/academics.html",
  }));

  const syncRes = await context.__api.syncNativeNotifications(sampleReminders, true);
  assert.equal(syncRes.native, true);
  assert.equal(syncRes.synced, 60);
  assert.equal(createdChannels.length, 4);
  assert.deepEqual(canceledCalls[0].notifications.map((n) => n.id), [101, 102]);
  assert.equal(scheduledCalls[0].notifications.length, 60);
  assert.equal(scheduledCalls[0].notifications[0].schedule.allowWhileIdle, true);
  assert.ok(statusBarCalls.some((c) => c.op === "style" && c.style === "DARK"));

  listeners["notif:localNotificationActionPerformed"]({
    notification: { extra: { route: "pages/academics.html" } },
  });
  assert.equal(sess.sarthi_session_active, "1");
  assert.equal(navigatedUrl, "academics.html?fromNotification=1");
});

test("Capacitor Android project is initialized with notification permissions and synced public assets", () => {
  assert.equal(fs.existsSync(path.join(ROOT, "capacitor.config.json")), true);
  const manifest = fs.readFileSync(
    path.join(ROOT, "android/app/src/main/AndroidManifest.xml"),
    "utf8",
  );
  assert.match(manifest, /android\.permission\.INTERNET/);
  assert.match(manifest, /android\.permission\.POST_NOTIFICATIONS/);
  assert.match(manifest, /android\.permission\.SCHEDULE_EXACT_ALARM/);

  const buildGradle = fs.readFileSync(
    path.join(ROOT, "android/app/build.gradle"),
    "utf8",
  );
  assert.match(buildGradle, /applicationId\s+"com\.sarthi\.app"/);

  const syncedBridge = path.join(
    ROOT,
    "android/app/src/main/assets/public/assets/js/capacitor-bridge.js",
  );
  assert.equal(fs.existsSync(syncedBridge), true);
});

test("configure-prod-api.mjs accepts valid HTTPS Render origin in dry-run and rejects localhost/placeholders", async () => {
  const { execFileSync } = await import("node:child_process");
  const scriptPath = path.join(ROOT, "scripts/configure-prod-api.mjs");

  const dryOut = execFileSync(
    process.execPath,
    [scriptPath, "--check", "https://sarthi-api-example.onrender.com/"],
    { encoding: "utf8" },
  );
  assert.match(dryOut, /\[DRY RUN\].*https:\/\/sarthi-api-example\.onrender\.com/);

  assert.throws(() =>
    execFileSync(process.execPath, [scriptPath, "--check", "http://localhost:5000"], {
      stdio: "pipe",
    }),
  );
  assert.throws(() =>
    execFileSync(process.execPath, [scriptPath, "--check", "https://<RENDER_API_URL>"], {
      stdio: "pipe",
    }),
  );
});

test("nav.js removes deleted Guide.html multi-click redirect while keeping partial logging and splash config intact", () => {
  const navSrc = fs.readFileSync(
    path.join(ROOT, "client/assets/js/nav.js"),
    "utf8",
  );
  assert.equal(navSrc.includes("Guide.html"), false);
  assert.equal(navSrc.includes("hiddenGuideKey"), false);

  const dashHtml = fs.readFileSync(
    path.join(ROOT, "client/pages/dashboard.html"),
    "utf8",
  );
  assert.match(dashHtml, /id="partialMinutesInput"[\s\S]*?step="1"/);
  assert.match(dashHtml, /id="actPartialMinutesInput"[\s\S]*?step="1"/);
  assert.match(dashHtml, /data-effort="/);

  const capCfg = JSON.parse(
    fs.readFileSync(path.join(ROOT, "capacitor.config.json"), "utf8"),
  );
  assert.equal(capCfg.plugins?.SplashScreen?.launchAutoHide, true);

  const introHtml = fs.readFileSync(
    path.join(ROOT, "client/pages/intro.html"),
    "utf8",
  );
  assert.match(introHtml, /SplashScreen\?\.hide/);
});
