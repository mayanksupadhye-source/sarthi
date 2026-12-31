import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  ScheduleTemplate,
  PREDEFINED_TIMETABLE_CATEGORIES,
  VALID_PRIORITIES,
} from "../server/models/ScheduleTemplate.js";
import { Course } from "../server/models/Course.js";
import { CurriculumActivity } from "../server/models/CurriculumActivity.js";
import { Task } from "../server/models/Task.js";
import { PlannerEngine } from "../server/services/plannerEngine.js";
import { CurriculumImporter } from "../server/services/curriculumImporter.js";
import {
  normalizePriority,
  isValidPriorityInput,
  normalizeDaysOfWeek,
  normalizeTags,
  findDayAwareOverlaps,
  filterAndSortBlocks,
} from "../server/services/timetableService.js";
import { getPriorityBadge } from "../client/assets/js/utils.js";
import {
  buildCourseOrLabCardHtml,
  buildHierarchyTreeHtml,
  buildEmptyEntityStateHtml,
} from "../client/assets/js/course-ui.js";
import {
  createTemplate,
  duplicateTemplate,
  activateTemplate,
  deleteTemplate,
  addBlockToTemplate,
} from "../server/controllers/timetableController.js";
import { AllocationService } from "../server/services/allocationService.js";

test("P1-P4 priority system across models, engine, importer, and badges", () => {
  assert.deepEqual(VALID_PRIORITIES, ["P1", "P2", "P3", "P4"]);
  assert.deepEqual(ScheduleTemplate.schema.path("blocks").schema.path("priority").enumValues, ["P1", "P2", "P3", "P4"]);
  assert.deepEqual(Course.schema.path("priority").enumValues, ["P1", "P2", "P3", "P4"]);
  assert.deepEqual(CurriculumActivity.schema.path("priority").enumValues, ["P1", "P2", "P3", "P4"]);
  assert.deepEqual(Task.schema.path("priority").enumValues, ["P1", "P2", "P3", "P4"]);

  assert.equal(normalizePriority("p4"), "P4");
  assert.equal(isValidPriorityInput("P4"), true);
  assert.equal(isValidPriorityInput("P5"), false);

  const ranked = PlannerEngine.rankTasks([
    { title: "Low task", priority: "P4", estimatedMinutes: 15 },
    { title: "Med task", priority: "P3", estimatedMinutes: 15 },
    { title: "High task", priority: "P2", estimatedMinutes: 15 },
    { title: "Critical task", priority: "P1", estimatedMinutes: 15 },
  ]);
  assert.deepEqual(
    ranked.map((t) => t.priority),
    ["P1", "P2", "P3", "P4"],
  );

  // Planner allocation defers P4 cleanly before higher priorities when capacity is tight
  const proposal = PlannerEngine.generateReplanProposal({
    targetDate: "2026-04-01",
    dailyCapacityMinutes: 60,
    maxCatchupMinutes: 0,
    existingScheduledTasks: [
      { _id: "1", title: "Critical", priority: "P1", estimatedMinutes: 30, status: "pending" },
      { _id: "2", title: "Important", priority: "P2", estimatedMinutes: 30, status: "pending" },
      { _id: "4", title: "Optional P4", priority: "P4", estimatedMinutes: 20, status: "pending" },
    ],
    missedOrUnfinishedTasks: [],
  });
  assert.equal(proposal.acceptedTasks.length, 2);
  assert.equal(proposal.deferredTasks.length, 1);
  assert.equal(proposal.deferredTasks[0].priority, "P4");
  assert.match(proposal.deferredTasks[0].deferReason, /P4/);

  // CSV importer accepts P4 rows without warning fallback
  const csv = [
    CurriculumImporter.UNIVERSAL_HEADERS.join(","),
    "sec-1,Foundations,,1,20,20,sub-1,Warmup,,1,20,20,subsub-1,Drill,,1,20,20,1,Optional Reading,,20,20,reading,P4,,,Sample Track,1.0",
  ].join("\n");
  const parsed = CurriculumImporter.parseCsv(csv, 1.0);
  assert.equal(parsed.records[0].priority, "P4");
  assert.equal(parsed.warnings.filter((w) => w.includes("invalid priority")).length, 0);

  // Frontend badge renders P1..P4 using semantic classes
  assert.match(getPriorityBadge("P1"), /badge-p1/);
  assert.match(getPriorityBadge("P2"), /badge-p2/);
  assert.match(getPriorityBadge("P3"), /badge-p3/);
  assert.match(getPriorityBadge("P4"), /badge-p4/);
});

test("Predefined categories, custom categories, day-aware overlaps, and multi-criteria filter+sort", () => {
  assert.ok(PREDEFINED_TIMETABLE_CATEGORIES.length >= 19);

  // Non-overlapping days should NOT report conflict even at same time
  const existingBlocks = [
    {
      blockId: "b-mon",
      label: "DSA Contest Prep",
      startTime: "09:00",
      endTime: "11:00",
      daysOfWeek: ["mon", "wed"],
      priority: "P1",
      category: "dsa-cp",
      blockType: "course",
      tags: ["cp", "graphs"],
      completed: false,
    },
    {
      blockId: "b-tue",
      label: "AI Research Reading",
      startTime: "09:00",
      endTime: "11:00",
      daysOfWeek: ["tue", "thu"],
      priority: "P2",
      category: "ai-ml",
      blockType: "reading",
      tags: ["papers"],
      completed: true,
    },
    {
      blockId: "b-fri-custom",
      label: "Open Source Rust PRs",
      startTime: "18:00",
      endTime: "20:00",
      daysOfWeek: ["fri"],
      priority: "P4",
      category: "System Design Custom",
      blockType: "course",
      tags: ["rust", "oss"],
      completed: false,
    },
  ];

  // Different days at 09:00-11:00 have zero conflicts
  assert.equal(findDayAwareOverlaps(existingBlocks).length, 0);

  // Adding a block on Wednesday 10:00-11:30 overlaps b-mon
  const conflicts = findDayAwareOverlaps(existingBlocks, {
    label: "Conflict Block",
    startTime: "10:00",
    endTime: "11:30",
    daysOfWeek: ["wed"],
  });
  assert.equal(conflicts.length, 1);

  // Multi-criteria combined filtering
  const p1AndCustom = filterAndSortBlocks(existingBlocks, {
    priorities: ["P1", "P4"],
    completion: "incomplete",
    sortBy: "priority",
    sortOrder: "asc",
  });
  assert.deepEqual(
    p1AndCustom.map((b) => b.blockId),
    ["b-mon", "b-fri-custom"],
  );

  // Category + tag + day filter
  const customFiltered = filterAndSortBlocks(existingBlocks, {
    categories: ["System Design Custom"],
    days: ["fri"],
    tags: ["oss"],
  });
  assert.equal(customFiltered.length, 1);
  assert.equal(customFiltered[0].blockId, "b-fri-custom");

  // Time range + completion filter producing empty result safely
  const emptyFiltered = filterAndSortBlocks(existingBlocks, {
    timeStart: "21:00",
    timeEnd: "23:00",
  });
  assert.equal(emptyFiltered.length, 0);

  assert.deepEqual(normalizeDaysOfWeek(["MON", "Wednesday", "mon", "invalid"]), ["mon", "wed"]);
  assert.deepEqual(normalizeTags("dp, Graphs, dp "), ["dp", "Graphs"]);
});

test("ScheduleTemplate supports unlimited independent user timetables without fixed enum restriction", () => {
  assert.equal(ScheduleTemplate.schema.path("dayType").options.enum, undefined);
  assert.equal(ScheduleTemplate.schema.path("blocks").schema.path("category").options.enum, undefined);

  const docA = new ScheduleTemplate({
    userId: "507f1f77bcf86cd799439011",
    dayType: "competitive-programming",
    slug: "competitive-programming",
    title: "Competitive Programming",
    customCategories: ["Virtual Contests"],
    blocks: [
      {
        blockId: "cp-1",
        label: "Codeforces Round Practice",
        startTime: "19:00",
        endTime: "21:00",
        durationMinutes: 120,
        category: "Virtual Contests",
        priority: "P1",
        daysOfWeek: ["mon", "wed", "fri"],
        tags: ["cf", "rating"],
      },
    ],
  });

  const err = docA.validateSync();
  assert.equal(err, undefined);
  assert.equal(docA.blocks[0].priority, "P1");
  assert.equal(docA.blocks[0].category, "Virtual Contests");
});

test("Unified frontend Course & Exploration components use consistent design tokens and P4 support", () => {
  const courseCardHtml = buildCourseOrLabCardHtml(
    { slug: "custom-ml", title: "ML Engineering", emoji: "🤖", priority: "P4", status: "active" },
    { kind: "course", trackerHref: "tracker.html?slug=custom-ml", percent: 25, progressSummary: "1 / 4 (25%)", doneSummary: "30m done" },
  );
  const expCardHtml = buildCourseOrLabCardHtml(
    { slug: "rust-lab", title: "Rust Lab", emoji: "🦀", priority: "P4", status: "active" },
    { kind: "exploration", trackerHref: "tracker.html?slug=rust-lab", percent: 50, progressSummary: "2 of 4", doneSummary: "50%" },
  );

  // Both inherit identical core card architecture and P4 badge class without hardcoded hexes
  assert.match(courseCardHtml, /course-card sarthi-entity-card/);
  assert.match(expCardHtml, /course-card track-card sarthi-entity-card/);
  assert.match(courseCardHtml, /badge-p4/);
  assert.match(expCardHtml, /badge-p4/);
  assert.ok(!/#[0-9a-fA-F]{3,6}/.test(courseCardHtml));
  assert.ok(!/#[0-9a-fA-F]{3,6}/.test(expCardHtml));

  const treeHtml = buildHierarchyTreeHtml([
    {
      id: "m1",
      name: "Core Module",
      order: 1,
      totalActivitiesCount: 1,
      completedActivitiesCount: 0,
      totalContentMinutes: 20,
      totalEffortMinutes: 40,
      hasSubsections: false,
      directActivities: [
        { _id: "act1", activityNumber: 1, title: "Watch Intro", priority: "P4", status: "pending", totalEffortMinutes: 40 },
      ],
    },
  ]);
  assert.match(treeHtml, /sarthi-tree-level-1/);
  assert.match(treeHtml, /badge-p4/);

  const emptyHtml = buildEmptyEntityStateHtml({ title: "New Track" });
  assert.match(emptyHtml, /sarthi-entity-card/);

  // Theme tokens exist for P4 in both light and dark themes
  const varsCss = fs.readFileSync(path.resolve("client/assets/css/variables.css"), "utf8");
  assert.match(varsCss, /--color-p4:/);
  assert.match(varsCss, /--color-p4-bg:/);

  const compCss = fs.readFileSync(path.resolve("client/assets/css/components.css"), "utf8");
  assert.match(compCss, /\.badge-p4\s*\{/);
  assert.match(compCss, /\.sarthi-entity-card\s*\{/);

  // Timetable, Explore, Courses, and Tracker HTML import/include required controls
  const ttHtml = fs.readFileSync(path.resolve("client/pages/timetable.html"), "utf8");
  assert.match(ttHtml, /id="btnNewTimetable"/);
  assert.match(ttHtml, /id="filterPriorityGroup"/);
  assert.match(ttHtml, /data-prio="P4"/);
  assert.match(ttHtml, /value="P4"/);
  assert.match(ttHtml, /id="blockCustomCategoryInput"/);
});

test("Timetable controller CRUD supports unlimited timetables, isolation, duplication, activation, and safe deletion", async () => {
  const store = new Map();
  let seq = 1;
  const oid = (n) => `507f1f77bcf86cd7994390${String(n).padStart(2, "0")}`;

  const wrapDoc = (raw) => ({
    ...raw,
    toObject() {
      return { ...this, blocks: (this.blocks || []).map((b) => ({ ...b })) };
    },
    isModified() {
      return false;
    },
    async save() {
      store.set(String(this._id), this);
      return this;
    },
  });

  const origExists = ScheduleTemplate.exists;
  const origCreate = ScheduleTemplate.create;
  const origFindOne = ScheduleTemplate.findOne;
  const origUpdateMany = ScheduleTemplate.updateMany;
  const origCountDocuments = ScheduleTemplate.countDocuments;
  const origDeleteOne = ScheduleTemplate.deleteOne;
  const origReplan = AllocationService.replanFrom;

  ScheduleTemplate.exists = async (query) => {
    for (const d of store.values()) {
      if (String(d.userId) !== String(query.userId)) continue;
      if (query.$or?.some((cond) => (cond.slug && d.slug === cond.slug) || (cond.dayType && d.dayType === cond.dayType))) {
        return { _id: d._id };
      }
    }
    return null;
  };
  ScheduleTemplate.create = async (data) => {
    const id = oid(seq++);
    const doc = wrapDoc({ ...data, _id: id });
    store.set(id, doc);
    return doc;
  };
  ScheduleTemplate.findOne = async (query) => {
    for (const d of store.values()) {
      if (query.userId && String(d.userId) !== String(query.userId)) continue;
      if (query._id && String(d._id) === String(query._id)) return d;
      if (query.$or?.some((c) => (c.slug && d.slug === c.slug) || (c.dayType && d.dayType === c.dayType))) return d;
    }
    return null;
  };
  ScheduleTemplate.updateMany = async (filter, update) => {
    for (const d of store.values()) {
      if (filter.userId && String(d.userId) !== String(filter.userId)) continue;
      if (filter._id?.$ne && String(d._id) === String(filter._id.$ne)) continue;
      if (update?.$set?.isActive !== undefined) d.isActive = update.$set.isActive;
    }
  };
  ScheduleTemplate.countDocuments = async (filter) =>
    [...store.values()].filter((d) => String(d.userId) === String(filter.userId)).length;
  ScheduleTemplate.deleteOne = async (filter) => {
    const d = store.get(String(filter._id));
    if (d && String(d.userId) === String(filter.userId)) store.delete(String(filter._id));
  };
  AllocationService.replanFrom = async () => ({ skipped: true });

  const makeRes = () => {
    const out = { statusCode: 200, body: null };
    return {
      status(code) {
        out.statusCode = code;
        return this;
      },
      json(payload) {
        out.body = payload;
        return out;
      },
    };
  };

  try {
    const userA = oid(91);
    const userB = oid(92);

    const res1 = makeRes();
    const out1 = await createTemplate(
      { user: { id: userA }, body: { title: "DSA Preparation", days: ["mon", "wed", "fri"] } },
      res1,
      (e) => { throw e; },
    );
    assert.equal(out1.statusCode, 201);
    assert.equal(out1.body.template.slug, "dsa-preparation");

    const res2 = makeRes();
    const out2 = await createTemplate(
      { user: { id: userA }, body: { title: "Competitive Programming", days: ["sat", "sun"] } },
      res2,
      (e) => { throw e; },
    );
    assert.equal(out2.statusCode, 201);
    assert.equal(store.size, 2);

    // Add P4 block with custom category & tags
    const blkRes = makeRes();
    const blkOut = await addBlockToTemplate(
      {
        user: { id: userA },
        params: { id: out1.body.template._id },
        body: {
          label: "Upsolve Div2 C/D",
          startTime: "18:00",
          endTime: "19:30",
          priority: "P4",
          category: "Custom Contest Prep",
          daysOfWeek: ["mon"],
          tags: ["codeforces", "math"],
        },
      },
      blkRes,
      (e) => { throw e; },
    );
    assert.equal(blkOut.statusCode, 201);
    assert.equal(blkOut.body.block.priority, "P4");
    assert.equal(blkOut.body.block.category, "Custom Contest Prep");

    // Overlapping slot on Monday rejected cleanly unless allowOverlap: true
    const overlapRes = makeRes();
    const overlapOut = await addBlockToTemplate(
      {
        user: { id: userA },
        params: { id: out1.body.template._id },
        body: {
          label: "Clashing Slot",
          startTime: "18:30",
          endTime: "20:00",
          priority: "P1",
          daysOfWeek: ["mon"],
        },
      },
      overlapRes,
      (e) => { throw e; },
    );
    assert.equal(overlapOut.statusCode, 409);

    // Duplicate independently without affecting original
    const dupRes = makeRes();
    const dupOut = await duplicateTemplate(
      { user: { id: userA }, params: { id: out1.body.template._id }, body: { title: "DSA Sprint Copy" } },
      dupRes,
      (e) => { throw e; },
    );
    assert.equal(dupOut.statusCode, 201);
    assert.notEqual(dupOut.body.template._id, out1.body.template._id);
    assert.equal(dupOut.body.template.blocks.length, 1);
    assert.notEqual(dupOut.body.template.blocks[0].blockId, blkOut.body.block.blockId);

    // Activate & ownership check (userB cannot activate/delete userA's timetable)
    const unauthDel = makeRes();
    const unauthOut = await deleteTemplate(
      { user: { id: userB }, params: { id: out2.body.template._id } },
      unauthDel,
      (e) => { throw e; },
    );
    assert.equal(unauthOut.statusCode, 404);

    const actRes = makeRes();
    const actOut = await activateTemplate(
      { user: { id: userA }, params: { id: out2.body.template._id } },
      actRes,
      (e) => { throw e; },
    );
    assert.equal(actOut.statusCode, 200);
    assert.equal(actOut.body.template.isActive, true);

    // Delete copy only; original & other timetable stay intact
    const delRes = makeRes();
    const delOut = await deleteTemplate(
      { user: { id: userA }, params: { id: dupOut.body.template._id } },
      delRes,
      (e) => { throw e; },
    );
    assert.equal(delOut.statusCode, 200);
    assert.equal(store.size, 2);
  } finally {
    ScheduleTemplate.exists = origExists;
    ScheduleTemplate.create = origCreate;
    ScheduleTemplate.findOne = origFindOne;
    ScheduleTemplate.updateMany = origUpdateMany;
    ScheduleTemplate.countDocuments = origCountDocuments;
    ScheduleTemplate.deleteOne = origDeleteOne;
    AllocationService.replanFrom = origReplan;
  }
});
