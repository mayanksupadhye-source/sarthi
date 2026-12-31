/**
 * SARTHI — Reminder Plan Engine
 * Computes deterministic, scheduled reminder items across a 7-14 day rolling window.
 * Single source of truth for device notification scheduling.
 */

import { ScheduleTemplate } from '../models/ScheduleTemplate.js';
import { ScheduleException } from '../models/ScheduleException.js';
import { TimetableActivation } from '../models/TimetableActivation.js';
import { Task } from '../models/Task.js';
import { Hackathon } from '../models/Hackathon.js';
import { Examination } from '../models/Examination.js';
import { Assignment } from '../models/Assignment.js';
import { Reward } from '../models/Reward.js';
import {
  ExpenseCategory,
  MonthlyFinancialPeriod,
  FinancialTransaction,
  PiggyBank,
} from '../models/Finance.js';
import { computeMonthlyFinanceSummary } from './financeEngine.js';
import { Setting } from '../models/Setting.js';
import { UserProfile } from '../models/UserProfile.js';
import { formatTime12 } from '../utils/timeFormat.js';
import { removeJournalHistorySchedule } from './journalScheduleMigration.js';

/**
 * Deterministic 32-bit integer hash from string key.
 * Android LocalNotifications require positive 32-bit integers.
 */
export function hashKeyToId(key) {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const id = Math.abs(hash % 2147483647);
  return id === 0 ? 1 : id;
}

/**
 * Checks whether time "HH:mm" falls inside quiet hours.
 */
export function isQuietTime(timeStr, quietStart = '23:30', quietEnd = '05:00') {
  if (!timeStr) return false;
  if (quietStart > quietEnd) {
    // Overnight: e.g. 23:30 to 05:00
    return timeStr >= quietStart || timeStr <= quietEnd;
  }
  return timeStr >= quietStart && timeStr <= quietEnd;
}

/**
 * Converts a YYYY-MM-DD and HH:mm in Asia/Kolkata (+05:30) to UTC ISO string.
 */
export function kolkataToISO(dateStr, timeStr) {
  const paddedTime = timeStr.length === 5 ? `${timeStr}:00` : timeStr;
  return new Date(`${dateStr}T${paddedTime}.000+05:30`).toISOString();
}

/**
 * Generates an array of YYYY-MM-DD date strings between fromDate and toDate (inclusive).
 */
export function getDateRange(fromStr, toStr) {
  const dates = [];
  const curr = new Date(`${fromStr}T00:00:00.000Z`);
  const end = new Date(`${toStr}T00:00:00.000Z`);

  while (curr <= end) {
    dates.push(curr.toISOString().split('T')[0]);
    curr.setUTCDate(curr.getUTCDate() + 1);
  }
  return dates;
}

/**
 * Generates the full reminder plan for a user within a date window.
 * 
 * @param {Object} options
 * @param {string} options.userId
 * @param {string} [options.from] - YYYY-MM-DD
 * @param {string} [options.to] - YYYY-MM-DD
 * @param {Date} [options.now] - Current reference time for past filtering
 * @returns {Promise<Array>} List of reminder objects
 */
export async function generateReminderPlan({
  userId,
  from,
  to,
  now = new Date()
}) {
  const timezone = 'Asia/Kolkata';
  await removeJournalHistorySchedule(userId);

  // Read user settings & profile for quiet hours and notification preferences
  const [setting, userProfile] = await Promise.all([
    Setting.findOne({ userId }).lean().catch(() => null),
    UserProfile.findOne({ userId }).lean().catch(() => null)
  ]);

  if (setting && setting.notificationsEnabled === false) {
    return [];
  }

  const quietStart = userProfile?.voice?.quietHours?.start || setting?.sleepWindowStart || '23:30';
  const quietEnd = userProfile?.voice?.quietHours?.end || setting?.sleepWindowEnd || '05:00';

  // Default window: today through next 14 days in Asia/Kolkata
  const todayKolkata = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(now);

  const fromDate = from || todayKolkata;
  let toDate = to;
  if (!toDate) {
    const end = new Date(`${fromDate}T00:00:00.000+05:30`);
    end.setDate(end.getDate() + 14);
    toDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(end);
  }

  const dateList = getDateRange(fromDate, toDate);
  const reminders = [];

  // 1. Daily Check-in Briefings (Morning & Evening)
  for (const dateStr of dateList) {
    // Morning briefing at 07:00
    if (!isQuietTime('07:00', quietStart, quietEnd)) {
      const at = kolkataToISO(dateStr, '07:00');
      const key = `checkin-morning-${dateStr}`;
      reminders.push({
        id: hashKeyToId(key),
        key,
        at,
        title: 'Morning Briefing',
        body: 'Review today\'s high-priority tasks and focus commitments.',
        route: 'pages/dashboard.html',
        channel: 'checkin',
        kind: 'checkin'
      });
    }

    // Evening review at 21:30
    if (!isQuietTime('21:30', quietStart, quietEnd)) {
      const at = kolkataToISO(dateStr, '21:30');
      const key = `checkin-evening-${dateStr}`;
      reminders.push({
        id: hashKeyToId(key),
        key,
        at,
        title: 'Evening Review',
        body: 'Log today\'s completed work, check your streak, and close the day.',
        route: 'pages/dashboard.html',
        channel: 'checkin',
        kind: 'checkin'
      });
    }
  }

  // 2. Timetable Blocks (Respecting TimetableActivation, ScheduleException, Active Custom Timetables & Days)
  const [templates, activations, exceptions] = await Promise.all([
    ScheduleTemplate.find({ userId }).lean().catch(() => []),
    TimetableActivation.find({ userId }).sort({ createdAt: -1 }).lean().catch(() => []),
    ScheduleException.find({ userId, date: { $in: dateList } }).lean().catch(() => []),
  ]);

  if (templates && templates.length > 0) {
    const activeCustoms = templates.filter(
      (t) => t.isActive && !['weekday', 'saturday', 'sunday', 'holiday', 'exam'].includes(t.dayType)
    );
    const dowShortList = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

    for (const dateStr of dateList) {
      const [y, mo, da] = dateStr.split('-').map(Number);
      const dayOfWeek = new Date(Date.UTC(y, mo - 1, da)).getUTCDay();
      const dowShort = dowShortList[dayOfWeek];
      const defaultDayType = dayOfWeek === 0 ? 'sunday' : dayOfWeek === 6 ? 'saturday' : 'weekday';

      const activeRange = activations.find((a) => a.startDate <= dateStr && dateStr <= a.endDate);
      const exc = exceptions.find((e) => e.date === dateStr);

      let blocks = [];
      if (exc?.customBlocks?.length) {
        blocks = exc.customBlocks;
      } else {
        const targetType = activeRange?.profileId || exc?.templateOverride || defaultDayType;
        const matchedCustom = !activeRange && !exc
          ? activeCustoms.find((t) => !Array.isArray(t.days) || t.days.length === 0 || t.days.includes(dowShort))
          : null;
        const template =
          matchedCustom ||
          templates.find((t) => t.slug === targetType || t.dayType === targetType) ||
          templates.find((t) => t.isDefault) ||
          templates[0];
        blocks = template?.blocks || [];
      }

      for (const block of blocks) {
        if (block.completed) continue;
        if (['rest', 'flexible', 'breaks'].includes(String(block.category || '').toLowerCase())) continue;
        if (Array.isArray(block.daysOfWeek) && block.daysOfWeek.length > 0 && !block.daysOfWeek.includes(dowShort)) {
          continue;
        }

        // Compute lead time: 10 minutes prior to block start
        const [hStr, mStr] = String(block.startTime || '09:00').split(':');
        let h = parseInt(hStr, 10);
        let m = parseInt(mStr, 10) - 10;
        if (m < 0) {
          m += 60;
          h -= 1;
        }
        if (h < 0) h = 0;
        const leadTimeStr = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;

        if (isQuietTime(leadTimeStr, quietStart, quietEnd)) continue;

        const at = kolkataToISO(dateStr, leadTimeStr);
        const key = `timetable-${dateStr}-${block.startTime}-${(block.label || 'block').toLowerCase().replace(/[^a-z0-9]/g, '-')}`;
        reminders.push({
          id: hashKeyToId(key),
          key,
          at,
          title: `Upcoming: ${block.label}`,
          body: `Scheduled ${block.durationMinutes}m block (${block.priority || 'P2'}) starting at ${formatTime12(block.startTime)}.`,
          route: 'pages/timetable.html',
          channel: 'focus',
          kind: 'timetable'
        });
      }
    }
  }

  // 3. Priority P1 & High P2 Tasks
  const priorityTasks = await Task.find({
    userId,
    priority: { $in: ['P1', 'P2'] },
    status: { $nin: ['completed', 'cancelled'] },
    $or: [
      { scheduledDate: { $in: dateList } },
      { deadline: { $in: dateList } }
    ]
  }).lean().catch(() => []);

  for (const task of priorityTasks) {
    const taskDate = task.scheduledDate || task.deadline;
    if (!taskDate) continue;

    if (!isQuietTime('10:00', quietStart, quietEnd)) {
      const at = kolkataToISO(taskDate, '10:00');
      const key = `task-${(task.priority || 'p2').toLowerCase()}-${task._id.toString()}-${taskDate}`;
      reminders.push({
        id: hashKeyToId(key),
        key,
        at,
        title: `${task.priority || 'P1'} Target: ${task.title}`,
        body: `Commitment scheduled: ${task.remainingMinutes || task.estimatedMinutes || 30}m remaining.`,
        route: 'pages/tasks.html',
        channel: 'deadlines',
        kind: 'focus'
      });
    }
  }

  // 3b. Academic Assignments (with configurable reminderDaysBefore)
  const assignments = await Assignment.find({
    userId,
    status: { $nin: ['completed', 'cancelled'] },
  }).lean().catch(() => []);

  for (const asg of assignments) {
    if (!asg.dueDate) continue;
    const leadDays = Array.isArray(asg.reminderDaysBefore) && asg.reminderDaysBefore.length
      ? [...new Set([0, ...asg.reminderDaysBefore])]
      : [3, 2, 0];

    for (const daysBefore of leadDays) {
      const d = new Date(`${asg.dueDate}T00:00:00.000Z`);
      d.setUTCDate(d.getUTCDate() - Number(daysBefore || 0));
      const remindDate = d.toISOString().slice(0, 10);
      if (!dateList.includes(remindDate) || isQuietTime('09:30', quietStart, quietEnd)) continue;

      const at = kolkataToISO(remindDate, '09:30');
      const key = `assignment-${asg._id.toString()}-${remindDate}-${daysBefore}`;
      const duePhrase = daysBefore === 0 ? 'due today' : `due in ${daysBefore} day${daysBefore === 1 ? '' : 's'}`;
      reminders.push({
        id: hashKeyToId(key),
        key,
        at,
        title: `Assignment ${duePhrase}: ${asg.title}`,
        body: `Academic submission due on ${asg.dueDate}.`,
        route: 'pages/academics.html',
        channel: 'deadlines',
        kind: 'deadline'
      });
    }
  }

  // 4. Hackathon Stages
  const hackathons = await Hackathon.find({ userId }).lean().catch(() => []);
  for (const hack of hackathons) {
    if (['submitted', 'completed'].includes(hack.submissionStatus) || hack.submittedAt || hack.completedAt) continue;
    if (!Array.isArray(hack.stages)) continue;

    const addHackathonReminder = (stage, eventType, date, title, body) => {
      if (!date || !dateList.includes(date) || isQuietTime('11:00', quietStart, quietEnd)) return;
      const at = kolkataToISO(date, '11:00');
      const key = `hackathon-${hack._id}-${stage.key || stage.name}-${eventType}-${date}`;
      reminders.push({
        id: hashKeyToId(key), key, at, title, body,
        route: 'pages/hackathons.html', channel: 'deadlines', kind: 'deadline'
      });
    };

    for (const stage of hack.stages) {
      if (!stage.key && stage.status !== 'completed' && stage.deadline && dateList.includes(stage.deadline)) {
        if (!isQuietTime('11:00', quietStart, quietEnd)) {
          const key = `hackathon-${hack._id}-${(stage.name || 'stage').toLowerCase().replace(/[^a-z0-9]/g, '-')}-${stage.deadline}`;
          reminders.push({
            id: hashKeyToId(key), key, at:kolkataToISO(stage.deadline, '11:00'),
            title:`Hackathon Milestone: ${stage.name}`,
            body:`${hack.title} stage deliverable due today: ${stage.deliverable || stage.name}.`,
            route:'pages/hackathons.html', channel:'deadlines', kind:'deadline'
          });
        }
        continue;
      }
      if (stage.availability !== 'scheduled' || !stage.startDate || !stage.endDate) continue;
      addHackathonReminder(stage, 'start', stage.startDate,
        `${hack.title}: ${stage.name} starts`, `${stage.name} is scheduled to begin today.`);
      const dueInThreeDays = new Date(`${stage.endDate}T00:00:00.000Z`);
      dueInThreeDays.setUTCDate(dueInThreeDays.getUTCDate() - 3);
      const dueSoonDate = dueInThreeDays.toISOString().slice(0, 10);
      addHackathonReminder(stage, 'deadline-soon', dueSoonDate,
        `${hack.title}: ${stage.name} deadline soon`, `${stage.name} is due in three days, on ${stage.endDate}.`);
      if (stage.key !== 'pitch') {
        addHackathonReminder(stage, 'end', stage.endDate,
          `${hack.title}: ${stage.name} ends`, `${stage.name} reaches its scheduled end date today.`);
      }
    }

    for (const days of [7, 3, 1, 0]) {
      const date = new Date(`${hack.endDate}T00:00:00.000Z`);
      date.setUTCDate(date.getUTCDate() - days);
      const reminderDate = date.toISOString().slice(0, 10);
      addHackathonReminder({ key: 'final', name: 'Final submission' }, `final-${days}`, reminderDate,
        `${hack.title}: final submission ${days === 0 ? 'due today' : 'approaching'}`,
        `The final hackathon submission is due ${days === 0 ? 'today' : `in ${days} day${days === 1 ? '' : 's'}`} (${hack.endDate}).`);
    }
  }

  // 5. Examinations
  const exams = await Examination.find({
    userId,
    examDate: { $in: dateList }
  }).lean().catch(() => []);

  for (const exam of exams) {
    const examTime = exam.startTime || '10:00';
    const [ehStr, emStr] = examTime.split(':');
    let eh = parseInt(ehStr, 10) - 1; // 1 hour lead time
    if (eh < 0) eh = 0;
    const leadExamTime = `${String(eh).padStart(2, '0')}:${emStr || '00'}`;

    if (!isQuietTime(leadExamTime, quietStart, quietEnd)) {
      const at = kolkataToISO(exam.examDate, leadExamTime);
      const key = `exam-${exam._id.toString()}-${exam.examDate}`;
      reminders.push({
        id: hashKeyToId(key),
        key,
        at,
        title: `Exam Alert: ${exam.subjectName}`,
        body: `${exam.examType.toUpperCase()} exam begins at ${formatTime12(examTime)}.`,
        route: 'pages/academics.html',
        channel: 'deadlines',
        kind: 'exam'
      });
    }
  }

  // 6. Financial Intelligence, Budget Thresholds, Gym & Piggy Bank Milestones
  const activeMonthKey = todayKolkata.slice(0, 7);
  const [finPeriod, finCats, finTxs, finPiggies] = await Promise.all([
    MonthlyFinancialPeriod.findOne({ userId, monthKey: activeMonthKey }).lean().catch(() => null),
    ExpenseCategory.find({ userId, isArchived: false }).lean().catch(() => []),
    FinancialTransaction.find({ userId, monthKey: activeMonthKey }).lean().catch(() => []),
    PiggyBank.find({ userId }).lean().catch(() => []),
  ]);

  if (finPeriod || finTxs.length > 0 || finPiggies.length > 0) {
    const finSummary = computeMonthlyFinanceSummary({
      monthKey: activeMonthKey,
      period: finPeriod || { monthKey: activeMonthKey, incomeEntries: [], categoryBudgets: [] },
      categories: finCats,
      transactions: finTxs,
      piggyBanks: finPiggies,
      todayKey: todayKolkata,
    });

    const liveAlertAt = (preferredTime) => {
      const scheduled = kolkataToISO(todayKolkata, preferredTime);
      if (new Date(scheduled).getTime() > now.getTime() + 5000) return scheduled;
      return new Date(now.getTime() + 25_000).toISOString();
    };

    const dismissed = new Set(finPeriod?.dismissedWarningKeys || []);

    // 6a. Category 80% / Early-Month / 100% Budget Warnings & Low Balance
    for (const w of finSummary.warnings) {
      if (!['warning', 'exceeded'].includes(w.severity)) continue;
      if (dismissed.has(w.key)) continue;
      const alertTime = liveAlertAt('18:30');
      reminders.push({
        id: hashKeyToId(`fin-${w.key}`),
        key: `fin-${w.key}`,
        at: alertTime,
        title: w.severity === 'exceeded' ? 'Budget Exceeded Alert' : 'Spending Pace Warning',
        body: w.message,
        route: 'pages/expenses.html#monthly',
        channel: 'deadlines',
        kind: 'finance',
      });
    }

    // 6b. Monthly Income Reminder (Days 1-3 if missing)
    if (!finSummary.hasIncome && finSummary.windowState.dayOfMonth <= 3 && !isQuietTime('10:00', quietStart, quietEnd)) {
      const key = `fin-income-${activeMonthKey}-${todayKolkata}`;
      reminders.push({
        id: hashKeyToId(key),
        key,
        at: liveAlertAt('10:00'),
        title: 'Log Monthly Income',
        body: `Record your ${activeMonthKey} allowance in Expenses to activate live daily spending limits.`,
        route: 'pages/expenses.html#income',
        channel: 'checkin',
        kind: 'finance',
      });
    }

    // 6c. Recurring Gym Fee Reminder (after Day 3 if unpaid)
    if (!finSummary.gymFeeStatus?.isPaid && finSummary.windowState.dayOfMonth >= 3 && !isQuietTime('19:00', quietStart, quietEnd)) {
      const feeAmt = Number(finSummary.gymFeeStatus?.amount || 800);
      const key = `fin-gym-${activeMonthKey}-${todayKolkata}`;
      reminders.push({
        id: hashKeyToId(key),
        key,
        at: liveAlertAt('19:00'),
        title: 'Gym Fee Due This Month',
        body: `Gym Membership (₹${feeAmt.toLocaleString('en-IN')}) is unmarked for ${activeMonthKey}.`,
        route: 'pages/expenses.html#gym',
        channel: 'focus',
        kind: 'finance',
      });
    }

    // 6d. Piggy Bank Goal Milestone Unlocked
    for (const pb of finSummary.piggyBanks) {
      if (pb.isLegacyUnassigned || pb.status !== 'completed') continue;
      const key = `fin-piggy-milestone-${String(pb._id || pb.slug)}`;
      reminders.push({
        id: hashKeyToId(key),
        key,
        at: liveAlertAt('20:00'),
        title: `Piggy Bank Goal Reached: ${pb.name}`,
        body: `Saved ₹${Number(pb.currentBalance || 0).toLocaleString('en-IN')} of ₹${Number(pb.targetAmount || 0).toLocaleString('en-IN')}.`,
        route: 'pages/expenses.html#piggybanks',
        channel: 'rewards',
        kind: 'finance',
      });
    }
  }

  // 7. Legacy Unlocked Rewards (fallback compatibility)
  const unlockedRewards = await Reward.find({
    userId,
    isUnlocked: true,
    isRedeemed: false
  }).lean().catch(() => []);

  if (unlockedRewards.length > 0 && dateList.length > 0 && finPiggies.length === 0) {
    const targetDate = dateList[0];
    if (!isQuietTime('20:00', quietStart, quietEnd)) {
      const at = kolkataToISO(targetDate, '20:00');
      for (const reward of unlockedRewards.slice(0, 2)) {
        const key = `reward-${reward._id.toString()}-${targetDate}`;
        reminders.push({
          id: hashKeyToId(key),
          key,
          at,
          title: 'Milestone Unlocked!',
          body: `Saved progress from "${reward.title}" is available in Piggy Banks.`,
          route: 'pages/expenses.html#piggybanks',
          channel: 'rewards',
          kind: 'reward'
        });
      }
    }
  }

  // Filter out any reminders that have already passed in real-time
  const nowMs = now.getTime();
  const futureReminders = reminders.filter(r => new Date(r.at).getTime() > nowMs);

  // Sort chronologically ascending
  futureReminders.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

  // Cap at 60 items as required for Android alarm limits
  return futureReminders.slice(0, 60);
}
