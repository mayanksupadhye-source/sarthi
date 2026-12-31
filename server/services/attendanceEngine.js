/**
 * SARTHI — Academic Attendance & Risk Engine
 * 
 * Transparent, deterministic calculations for theory & practical attendance.
 * No hardcoded policies; uses configurable institutional & target thresholds.
 */

export class AttendanceEngine {
  /**
   * Calculate current percentage.
   */
  static calculatePercentage(attended, total) {
    if (!total || total <= 0) return null;
    return Math.round(((attended || 0) / total) * 100 * 10) / 10;
  }

  /**
   * Calculate classes required to reach target OR classes that can be safely missed.
   * 
   * @param {number} attended - Number of attended sessions
   * @param {number} total - Total sessions held so far
   * @param {number} targetPercent - Desired target percentage (e.g. 75 or 80)
   * @returns {Object} { currentPercent, targetPercent, status, classesNeededToTarget, safeBunksAllowed }
   */
  static calculateAttendanceStatus(attended, total, targetPercent = 75) {
    const currentPercent = AttendanceEngine.calculatePercentage(attended, total);

    if (total === 0) {
      return {
        attended: 0,
        total: 0,
        currentPercent: null,
        targetPercent,
        status: 'on_track',
        classesNeededToTarget: 0,
        safeBunksAllowed: 0,
        recoveryPossible: true,
        summary: 'No classes conducted yet; percentage is undefined until a session is recorded.'
      };
    }

    const P = targetPercent;
    const A = attended;
    const T = total;

    if (currentPercent < P) {
      // Need more classes without missing:
      // (A + C) / (T + C) >= P / 100
      // 100*A + 100*C >= P*T + P*C
      // (100 - P)*C >= P*T - 100*A
      // C >= (P*T - 100*A) / (100 - P)
      const denominator = 100 - P;
      const numerator = (P * T) - (100 * A);
      const needed = denominator > 0 ? Math.ceil(numerator / denominator) : null;
      
      const isCritical = currentPercent < (P - 10);

      return {
        attended: A,
        total: T,
        currentPercent,
        targetPercent: P,
        status: isCritical ? 'critical_shortage' : 'shortage',
        classesNeededToTarget: needed === null ? null : Math.max(0, needed),
        safeBunksAllowed: 0,
        recoveryPossible: needed !== null,
        summary: needed === null ? `Attendance is ${currentPercent}%. Recovery to a 100% target is impossible while any absence remains.` : `Attendance is ${currentPercent}%. Attend the next ${needed} consecutive class(es) to reach ${P}%.`
      };
    } else {
      // Can safely miss without dropping below P%:
      // A / (T + S) >= P / 100
      // 100*A >= P*T + P*S
      // P*S <= 100*A - P*T
      // S <= (100*A - P*T) / P
      const safe = P > 0 ? Math.floor(((100 * A) - (P * T)) / P) : 0;

      return {
        attended: A,
        total: T,
        currentPercent,
        targetPercent: P,
        status: 'on_track',
        classesNeededToTarget: 0,
        safeBunksAllowed: Math.max(0, safe),
        recoveryPossible: true,
        summary: `Attendance is ${currentPercent}%. You can safely miss ${safe} class(es) while staying above ${P}%.`
      };
    }
  }

  /**
   * Forecast future attendance given a projection of upcoming classes.
   */
  static forecastFutureAttendance({ currentAttended, currentTotal, futureClasses, assumedAttendanceRate = 0.9 }) {
    const plannedAttended = Math.round(futureClasses * assumedAttendanceRate);
    const newTotal = currentTotal + futureClasses;
    const newAttended = currentAttended + plannedAttended;
    const projectedPercent = AttendanceEngine.calculatePercentage(newAttended, newTotal);

    return {
      futureClasses,
      assumedAttendanceRate: Math.round(assumedAttendanceRate * 100),
      projectedAttended: newAttended,
      projectedTotal: newTotal,
      projectedPercent
    };
  }

  /**
   * Returns lowercase 3-letter weekday code ('mon'..'sun') for a YYYY-MM-DD date string
   * without local timezone drift.
   */
  static getDayCode(dateStr) {
    const [y, m, d] = String(dateStr).split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][dow];
  }

  /**
   * Enumerates consecutive YYYY-MM-DD date strings inclusive.
   */
  static enumerateDates(startDate, endDate) {
    if (!startDate || !endDate || startDate > endDate) return [];
    const [sy, sm, sd] = startDate.split('-').map(Number);
    const [ey, em, ed] = endDate.split('-').map(Number);
    const cur = new Date(Date.UTC(sy, sm - 1, sd));
    const end = new Date(Date.UTC(ey, em - 1, ed));
    const out = [];
    while (cur <= end && out.length < 400) {
      out.push(cur.toISOString().slice(0, 10));
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    return out;
  }

  static timeToMinutes(hhmm = '00:00') {
    const [h, m] = String(hhmm).split(':').map(Number);
    return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
  }

  /**
   * Resolves the applicable AcademicTimetable version for a given YYYY-MM-DD date.
   */
  static resolveTimetableForDate(timetables = [], dateStr) {
    if (!Array.isArray(timetables) || timetables.length === 0) return null;
    const candidates = timetables.filter((t) => {
      if (!t || !t.effectiveFrom) return false;
      if (t.effectiveFrom > dateStr) return false;
      if (t.effectiveTo && t.effectiveTo < dateStr) return false;
      return true;
    });
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => {
      if (a.effectiveFrom !== b.effectiveFrom) return b.effectiveFrom.localeCompare(a.effectiveFrom);
      return (b.version || 1) - (a.version || 1);
    });
    return candidates[0];
  }

  /**
   * Returns ordered periods for a specific day code from a timetable.
   */
  static getPeriodsForDay(timetable, dayCode) {
    if (!timetable) return [];
    if (timetable.useDaySpecificPeriods && timetable.dayPeriods && Array.isArray(timetable.dayPeriods[dayCode]) && timetable.dayPeriods[dayCode].length > 0) {
      return [...timetable.dayPeriods[dayCode]].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || AttendanceEngine.timeToMinutes(a.startTime) - AttendanceEngine.timeToMinutes(b.startTime));
    }
    return [...(timetable.periods || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || AttendanceEngine.timeToMinutes(a.startTime) - AttendanceEngine.timeToMinutes(b.startTime));
  }

  /**
   * Validates and merges consecutive periods on a given day into ONE practical (or activity) slot.
   * Mutates a cloned slots array and returns it cleanly.
   */
  static mergeConsecutivePeriods(timetable, { day, periodIds, subjectId = null, slotType = 'practical', label = '', room = '' }) {
    const periods = AttendanceEngine.getPeriodsForDay(timetable, day).filter((p) => !p.isBreak);
    if (!Array.isArray(periodIds) || periodIds.length < 2) {
      throw new Error('Select at least 2 consecutive lecture periods to merge.');
    }
    const idSet = new Set(periodIds);
    const matched = periods
      .map((p, idx) => ({ p, idx }))
      .filter(({ p }) => idSet.has(p.periodId));

    if (matched.length !== idSet.size) {
      throw new Error('One or more selected periods do not exist on this day.');
    }
    for (let i = 1; i < matched.length; i++) {
      if (matched[i].idx !== matched[i - 1].idx + 1) {
        throw new Error('Only consecutive lecture periods can be merged.');
      }
    }

    const orderedIds = matched.map(({ p }) => p.periodId);
    const startTime = matched[0].p.startTime;
    const endTime = matched[matched.length - 1].p.endTime;

    const existingSlots = Array.isArray(timetable.slots) ? timetable.slots : [];
    const remaining = existingSlots.filter((s) => {
      if (s.day !== day) return true;
      return !(s.periodIds || []).some((pid) => idSet.has(pid));
    });

    const newSlot = {
      slotId: `${day}-merged-${orderedIds.join('-')}`,
      day,
      periodIds: orderedIds,
      isMerged: true,
      spanCount: orderedIds.length,
      startTime,
      endTime,
      slotType: slotType === 'activity' ? 'activity' : 'practical',
      subjectId: subjectId || null,
      label: label || 'Practical Lab',
      room: room || '',
      countsAsOneSession: true,
    };

    return [...remaining, newSlot];
  }

  /**
   * Splits a merged slot back into individual period slots without losing day structure.
   */
  static unmergeSlot(timetable, slotId) {
    const existingSlots = Array.isArray(timetable.slots) ? timetable.slots : [];
    const target = existingSlots.find((s) => s.slotId === slotId);
    if (!target) {
      throw new Error('Slot not found.');
    }
    const dayPeriods = AttendanceEngine.getPeriodsForDay(timetable, target.day);
    const periodMap = new Map(dayPeriods.map((p) => [p.periodId, p]));
    const remaining = existingSlots.filter((s) => s.slotId !== slotId);
    const restored = (target.periodIds || []).map((pid) => {
      const p = periodMap.get(pid);
      return {
        slotId: `${target.day}-${pid}`,
        day: target.day,
        periodIds: [pid],
        isMerged: false,
        spanCount: 1,
        startTime: p?.startTime || target.startTime,
        endTime: p?.endTime || target.endTime,
        slotType: 'free',
        subjectId: null,
        label: '',
        room: '',
        countsAsOneSession: true,
      };
    });
    return [...remaining, ...restored];
  }

  /**
   * Generates all real scheduled academic sessions across [startDate, endDate]
   * using versioned timetables, Sat/Sun activeDays, ScheduleExceptions, and merged practicals.
   */
  static generateScheduledSessionsForRange({
    timetables = [],
    exceptions = [],
    subjectsById = new Map(),
    startDate,
    endDate,
  }) {
    const dates = AttendanceEngine.enumerateDates(startDate, endDate);
    const exceptionMap = new Map((exceptions || []).map((e) => [e.date, e]));
    const sessions = [];

    for (const date of dates) {
      const exc = exceptionMap.get(date);
      if (exc && ['college_holiday', 'exam_leave'].includes(exc.exceptionType)) {
        continue;
      }

      const timetable = AttendanceEngine.resolveTimetableForDate(timetables, date);
      if (!timetable) continue;

      const dayCode = AttendanceEngine.getDayCode(date);
      const isActiveDay = (timetable.activeDays || []).includes(dayCode);
      const isExtraClass = exc && exc.exceptionType === 'extra_classes';
      if (!isActiveDay && !isExtraClass) continue;

      const daySlots = (timetable.slots || [])
        .filter((s) => s.day === dayCode && (s.slotType === 'theory' || s.slotType === 'practical') && s.subjectId)
        .sort((a, b) => AttendanceEngine.timeToMinutes(a.startTime) - AttendanceEngine.timeToMinutes(b.startTime));

      for (const s of daySlots) {
        const subId = String(s.subjectId);
        const subj = subjectsById instanceof Map ? subjectsById.get(subId) : subjectsById[subId];
        if (!subj) continue;
        const durationMinutes = Math.max(
          0,
          AttendanceEngine.timeToMinutes(s.endTime) - AttendanceEngine.timeToMinutes(s.startTime),
        );
        sessions.push({
          date,
          day: dayCode,
          timetableId: String(timetable._id || timetable.id || ''),
          timetableVersion: timetable.version || 1,
          timetableName: timetable.name || 'College Timetable',
          slotId: s.slotId,
          slotKey: `${timetable._id || 'tt'}:${s.slotId}`,
          subjectId: subId,
          subjectName: subj.name,
          subjectCode: subj.code || '',
          type: s.slotType, // 'theory' | 'practical'
          periodIds: s.periodIds || [],
          isMerged: Boolean(s.isMerged),
          spanCount: s.spanCount || (s.periodIds ? s.periodIds.length : 1) || 1,
          startTime: s.startTime,
          endTime: s.endTime,
          durationMinutes,
          room: s.room || subj.room || '',
          countsAsOneSession: true,
        });
      }
    }

    return sessions;
  }

  /**
   * Computes explicitly labeled combined Theory + Practical attendance status.
   */
  static calculateCombinedStatus(subject, targetPercent = 75) {
    const attended = (subject.attendedTheorySessions || 0) + (subject.attendedPracticalSessions || 0);
    const total = (subject.totalTheorySessions || 0) + (subject.totalPracticalSessions || 0);
    return {
      ...AttendanceEngine.calculateAttendanceStatus(attended, total, targetPercent),
      label: 'Combined (Theory + Practical)',
    };
  }

  /**
   * Adds approaching-threshold warning metadata on top of calculateAttendanceStatus.
   */
  static calculateEnhancedStatus(attended, total, targetPercent = 75) {
    const base = AttendanceEngine.calculateAttendanceStatus(attended, total, targetPercent);
    let riskLevel = 'safe';
    if (total === 0) {
      riskLevel = 'undefined';
    } else if (base.status === 'critical_shortage') {
      riskLevel = 'critical';
    } else if (base.status === 'shortage') {
      riskLevel = 'shortage';
    } else if (base.currentPercent < targetPercent + 5) {
      riskLevel = 'approaching';
    }
    return {
      ...base,
      riskLevel,
      isApproachingThreshold: riskLevel === 'approaching',
    };
  }

  /**
   * Builds Bulk Attendance preview grouped by (subjectId, type).
   * Strictly excludes already-marked records so bulk entry NEVER double-counts.
   */
  static buildBulkPreview({ scheduledSessions = [], existingRecords = [], subjectsById = new Map() }) {
    const recordedByKey = new Set();
    const recordedStats = new Map();

    for (const r of existingRecords) {
      const subId = String(r.subjectId?._id || r.subjectId);
      const exactKey = `${subId}|${r.date}|${r.type}|${r.slotKey || 'manual'}`;
      const fallbackKey = `${subId}|${r.date}|${r.type}`;
      recordedByKey.add(exactKey);
      recordedByKey.add(fallbackKey);

      const groupKey = `${subId}|${r.type}`;
      if (!recordedStats.has(groupKey)) {
        recordedStats.set(groupKey, { present: 0, absent: 0, cancelled: 0, exempted: 0 });
      }
      const st = recordedStats.get(groupKey);
      if (st[r.status] !== undefined) st[r.status] += 1;
    }

    const groups = new Map();
    for (const sess of scheduledSessions) {
      const groupKey = `${sess.subjectId}|${sess.type}`;
      if (!groups.has(groupKey)) {
        const subj = subjectsById instanceof Map ? subjectsById.get(sess.subjectId) : subjectsById[sess.subjectId];
        groups.set(groupKey, {
          key: groupKey,
          subjectId: sess.subjectId,
          subjectName: sess.subjectName || subj?.name || 'Subject',
          subjectCode: sess.subjectCode || subj?.code || '',
          type: sess.type,
          scheduledCount: 0,
          alreadyPresent: 0,
          alreadyAbsent: 0,
          alreadyCancelled: 0,
          alreadyExempted: 0,
          pendingSessions: [],
        });
      }
      const g = groups.get(groupKey);
      g.scheduledCount += 1;

      const exactKey = `${sess.subjectId}|${sess.date}|${sess.type}|${sess.slotKey}`;
      const fallbackKey = `${sess.subjectId}|${sess.date}|${sess.type}`;
      const matchedRecord = existingRecords.find((r) => {
        const rSub = String(r.subjectId?._id || r.subjectId);
        return (
          rSub === sess.subjectId &&
          r.date === sess.date &&
          r.type === sess.type &&
          (r.slotKey === sess.slotKey || !r.slotKey || r.slotKey === 'manual')
        );
      });

      if (matchedRecord) {
        if (matchedRecord.status === 'present') g.alreadyPresent += 1;
        else if (matchedRecord.status === 'absent') g.alreadyAbsent += 1;
        else if (matchedRecord.status === 'cancelled') g.alreadyCancelled += 1;
        else if (matchedRecord.status === 'exempted') g.alreadyExempted += 1;
      } else if (!recordedByKey.has(exactKey) && !recordedByKey.has(fallbackKey)) {
        g.pendingSessions.push(sess);
      }
    }

    return Array.from(groups.values()).map((g) => ({
      ...g,
      alreadyRecordedCount: g.alreadyPresent + g.alreadyAbsent + g.alreadyCancelled + g.alreadyExempted,
      pendingCount: g.pendingSessions.length,
    }));
  }

  /**
   * Transparently allocates aggregate counts across remaining pending sessions chronologically.
   */
  static allocateBulkUpdates({ pendingSessions = [], attended = 0, absent = 0, cancelled = 0 }) {
    const p = Math.max(0, Math.floor(Number(attended) || 0));
    const a = Math.max(0, Math.floor(Number(absent) || 0));
    const c = Math.max(0, Math.floor(Number(cancelled) || 0));
    const totalRequested = p + a + c;

    if (totalRequested > pendingSessions.length) {
      throw new Error(
        `Cannot allocate ${totalRequested} sessions when only ${pendingSessions.length} unrecorded session(s) remain.`,
      );
    }

    const sorted = [...pendingSessions].sort((x, y) => {
      if (x.date !== y.date) return x.date.localeCompare(y.date);
      return AttendanceEngine.timeToMinutes(x.startTime) - AttendanceEngine.timeToMinutes(y.startTime);
    });

    const allocated = [];
    for (let i = 0; i < sorted.length && i < totalRequested; i++) {
      let status = 'present';
      if (i < p) status = 'present';
      else if (i < p + a) status = 'absent';
      else status = 'cancelled';
      allocated.push({
        ...sorted[i],
        proposedStatus: status,
        source: 'bulk',
      });
    }
    return allocated;
  }

  /**
   * Calculates total scheduled college class minutes per YYYY-MM-DD date
   * so Slack Days & PlannerEngine never treat college hours as free productive time.
   */
  static getDailyCollegeMinutesByDate({ timetables = [], exceptions = [], startDate, endDate }) {
    const dates = AttendanceEngine.enumerateDates(startDate, endDate);
    const exceptionMap = new Map((exceptions || []).map((e) => [e.date, e]));
    const result = {};

    for (const date of dates) {
      const exc = exceptionMap.get(date);
      if (exc && ['college_holiday', 'exam_leave'].includes(exc.exceptionType)) {
        result[date] = 0;
        continue;
      }
      const tt = AttendanceEngine.resolveTimetableForDate(timetables, date);
      if (!tt) {
        result[date] = 0;
        continue;
      }
      const dayCode = AttendanceEngine.getDayCode(date);
      if (!(tt.activeDays || []).includes(dayCode) && !(exc && exc.exceptionType === 'extra_classes')) {
        result[date] = 0;
        continue;
      }
      const mins = (tt.slots || [])
        .filter((s) => s.day === dayCode && (s.slotType === 'theory' || s.slotType === 'practical'))
        .reduce((sum, s) => {
          return sum + Math.max(0, AttendanceEngine.timeToMinutes(s.endTime) - AttendanceEngine.timeToMinutes(s.startTime));
        }, 0);
      result[date] = mins;
    }

    return result;
  }

  /**
   * Evaluates realistic workload feasibility for Slack Days & Today Command Centre.
   * Never silently reduces task durations; flags time mismatches and gives direct guidance.
   */
  static evaluateWorkloadFeasibility({
    tasks = [],
    collegeMinutesToday = 0,
    dailyProductiveMinutes = 300,
    maxDailyWorkMinutes = 480,
  }) {
    const pendingTasks = (tasks || []).filter((t) => t && t.status !== 'completed' && t.status !== 'cancelled');
    const totalPendingMinutes = pendingTasks.reduce(
      (sum, t) => sum + Math.max(0, Number(t.remainingMinutes ?? t.estimatedMinutes ?? 0)),
      0,
    );
    const realisticAvailableMinutes = Math.max(
      0,
      Math.min(dailyProductiveMinutes, maxDailyWorkMinutes - collegeMinutesToday),
    );
    const deficitMinutes = Math.max(0, totalPendingMinutes - realisticAvailableMinutes);
    const isRealistic = deficitMinutes === 0;

    const priorityRank = { P1: 1, P2: 2, P3: 3, P4: 4 };
    const sorted = [...pendingTasks].sort(
      (a, b) => (priorityRank[a.priority] || 3) - (priorityRank[b.priority] || 3),
    );

    const timeMismatches = pendingTasks
      .filter((t) => {
        const est = Number(t.remainingMinutes ?? t.estimatedMinutes ?? 0);
        return est > realisticAvailableMinutes && realisticAvailableMinutes > 0;
      })
      .map((t) => {
        const est = Number(t.remainingMinutes ?? t.estimatedMinutes ?? 0);
        return {
          taskId: t._id || t.id,
          title: t.title,
          estimatedMinutes: est,
          availableMinutes: realisticAvailableMinutes,
          suggestedMilestoneMinutes: realisticAvailableMinutes,
          remainingAfterMilestone: est - realisticAvailableMinutes,
          message: `"${t.title}" needs ${Math.round((est / 60) * 10) / 10}h, but only ${realisticAvailableMinutes}m is free today after college hours. Plan a focused ${realisticAvailableMinutes}m milestone and carry ${est - realisticAvailableMinutes}m forward.`,
        };
      });

    const recommendations = [];
    if (!isRealistic) {
      recommendations.push(
        `Focus on top priority first: ${sorted.slice(0, 2).map((t) => t.title).join(', ') || 'urgent tasks'}.`,
      );
      recommendations.push(
        `Defer ${Math.ceil(deficitMinutes / 60)}h of lower-priority work to an upcoming lighter day instead of overloading today.`,
      );
      if (collegeMinutesToday > 0) {
        recommendations.push(
          `${Math.round((collegeMinutesToday / 60) * 10) / 10}h of college classes are excluded from productive capacity.`,
        );
      }
      if (timeMismatches.length > 0) {
        recommendations.push('Break oversized tasks into focused milestones rather than pretending the full task fits.');
      }
    }

    return {
      isRealistic,
      totalPendingMinutes,
      totalPendingHours: Math.round((totalPendingMinutes / 60) * 10) / 10,
      collegeMinutesToday,
      collegeHoursToday: Math.round((collegeMinutesToday / 60) * 10) / 10,
      realisticAvailableMinutes,
      realisticAvailableHours: Math.round((realisticAvailableMinutes / 60) * 10) / 10,
      deficitMinutes,
      deficitHours: Math.round((deficitMinutes / 60) * 10) / 10,
      summary: isRealistic
        ? `Workload fits today's realistic capacity (${Math.round((totalPendingMinutes / 60) * 10) / 10}h planned vs ${Math.round((realisticAvailableMinutes / 60) * 10) / 10}h available after ${Math.round((collegeMinutesToday / 60) * 10) / 10}h college).`
        : `You have approximately ${Math.round((totalPendingMinutes / 60) * 10) / 10}h of work remaining, but only ${Math.round((realisticAvailableMinutes / 60) * 10) / 10}h of productive time available today after college hours.`,
      priorityOrder: sorted.map((t) => ({
        taskId: t._id || t.id,
        title: t.title,
        priority: t.priority || 'P2',
        minutes: Number(t.remainingMinutes ?? t.estimatedMinutes ?? 0),
      })),
      timeMismatches,
      recommendations,
    };
  }
}
