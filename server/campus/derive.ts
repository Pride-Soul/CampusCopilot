const WEEK_CN = ['一', '二', '三', '四', '五', '六', '日'];

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function weekday(date: Date): number {
  const day = date.getDay();
  return day === 0 ? 7 : day;
}

function minutesOf(time: string | undefined): number | null {
  if (!time) return null;
  const matched = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!matched) return null;
  return Number(matched[1]) * 60 + Number(matched[2]);
}

function courseSlot(course: any, periods: string[][]) {
  const start = periods[course.start - 1]?.[0];
  const end = periods[course.start + (course.length || 1) - 2]?.[1];
  return { start, end, startMin: minutesOf(start), endMin: minutesOf(end) };
}

function examCountdown(time: string, now: Date) {
  const matched = typeof time === 'string'
    ? /^(\d{4}-\d{2}-\d{2})\s+(\d{2}):(\d{2})-(\d{2}):(\d{2})$/.exec(time)
    : null;
  if (!matched) {
    return { ended: false, text: '时间待公布', sort: Number.MAX_SAFE_INTEGER };
  }
  const start = new Date(`${matched[1]}T${matched[2]}:${matched[3]}:00`);
  const end = new Date(`${matched[1]}T${matched[4]}:${matched[5]}:00`);
  if (end.getTime() < now.getTime()) return { ended: true, text: '', sort: 0 };
  if (start.getTime() <= now.getTime() && now.getTime() <= end.getTime()) {
    return { ended: false, text: '进行中', sort: start.getTime() };
  }
  const days = Math.round((startOfDay(start).getTime() - startOfDay(now).getTime()) / 86400000);
  return { ended: false, text: days <= 0 ? '今天' : `还有 ${days} 天`, sort: start.getTime() };
}

/**
 * 由校历与原始数据计算插件可读的实时字段（不修改原始数据）。
 * 字段清单见 SPEC 第 6.1 节。
 */
export function deriveCampus(data: Record<string, any>, now: Date): Record<string, any> {
  const calendar = data.calendar || {};
  const periods: string[][] = Array.isArray(data.periods) ? data.periods : [];
  const courses: any[] = Array.isArray(data.courses) ? data.courses : [];
  const scores: any[] = Array.isArray(data.scores) ? data.scores : [];
  const exams: any[] = Array.isArray(data.exams) ? data.exams : [];

  // 教学周与日期
  let week = 0;
  if (typeof calendar.teachingStart === 'string') {
    const start = new Date(`${calendar.teachingStart}T00:00:00`);
    if (!Number.isNaN(start.getTime())) {
      const days = Math.floor((startOfDay(now).getTime() - startOfDay(start).getTime()) / 86400000);
      week = days < 0 ? 0 : Math.floor(days / 7) + 1;
    }
  }
  const totalWeeks = Number(calendar.weeks) || 20;
  const inTerm = week >= 1 && week <= totalWeeks;
  const weekLabel = inTerm ? `第 ${week} 周` : '假期中';
  const dateLabel = `${now.getMonth() + 1}月${now.getDate()}日 周${WEEK_CN[weekday(now) - 1]}`;

  // 课程
  const todayDow = weekday(now);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const onDay = (day: number) => courses.filter((course) => {
    if (course.day !== day) return false;
    const weeks = Array.isArray(course.weeks) ? course.weeks : [];
    return weeks.length === 0 || weeks.includes(week);
  });

  const toCourseItem = (course: any, activeDay: boolean) => {
    const slot = courseSlot(course, periods);
    let status = '未开始';
    if (activeDay && slot.endMin !== null && nowMin > slot.endMin) status = '已结束';
    else if (activeDay && slot.startMin !== null && slot.endMin !== null && nowMin >= slot.startMin) status = '进行中';
    return {
      id: course.id,
      title: course.name,
      time: slot.start && slot.end ? `${slot.start}–${slot.end}` : '',
      room: course.room || '',
      teacher: course.teacher || '',
      status,
    };
  };

  let targetOffset = 0;
  let dayCourses = onDay(todayDow);
  const hasRemaining = dayCourses.some((course) => {
    const slot = courseSlot(course, periods);
    return slot.endMin !== null && nowMin <= slot.endMin;
  });
  if (!hasRemaining) {
    targetOffset = -1;
    for (let offset = 1; offset <= 7; offset += 1) {
      const day = ((todayDow - 1 + offset) % 7) + 1;
      const list = onDay(day);
      if (list.length) {
        targetOffset = offset;
        dayCourses = list;
        break;
      }
    }
    if (targetOffset === -1) dayCourses = [];
  }

  const sorted = dayCourses.slice().sort((a, b) => (a.start || 0) - (b.start || 0));
  const todayCourses = sorted.map((course) => toCourseItem(course, targetOffset === 0));

  let courseDayLabel = '暂无课程';
  if (targetOffset === 0) courseDayLabel = '今天';
  else if (targetOffset === 1) courseDayLabel = '明天';
  else if (targetOffset > 1) courseDayLabel = `周${WEEK_CN[(todayDow - 1 + targetOffset) % 7]}`;

  let nextCourseText = '暂无课程';
  if (targetOffset === 0) {
    const next = sorted.find((course) => {
      const slot = courseSlot(course, periods);
      return slot.startMin !== null && nowMin < slot.startMin;
    }) || sorted.find((course) => {
      const slot = courseSlot(course, periods);
      return slot.endMin !== null && nowMin <= slot.endMin;
    });
    if (next) {
      const slot = courseSlot(next, periods);
      nextCourseText = `${slot.start || ''} ${next.name}`.trim();
    }
  } else if (sorted.length) {
    const slot = courseSlot(sorted[0], periods);
    nextCourseText = `${slot.start || ''} ${sorted[0].name}`.trim();
  }

  // 绩点
  let creditSum = 0;
  let weighted = 0;
  let totalCredits = 0;
  for (const score of scores) {
    const credit = Number(score.credit);
    if (Number.isFinite(credit)) totalCredits += credit;
    if (Number.isFinite(credit) && typeof score.gpa === 'number' && Number.isFinite(score.gpa)) {
      creditSum += credit;
      weighted += score.gpa * credit;
    }
  }
  const gpa = creditSum > 0 ? Math.round((weighted / creditSum) * 100) / 100 : 0;
  totalCredits = Math.round(totalCredits * 100) / 100;

  // 考试
  const upcomingExams: any[] = [];
  for (const exam of exams) {
    const info = examCountdown(exam.time, now);
    if (info.ended) continue;
    upcomingExams.push({ ...exam, countdown: info.text, _sort: info.sort });
  }
  upcomingExams.sort((a, b) => a._sort - b._sort);
  for (const exam of upcomingExams) delete exam._sort;
  const examCount = upcomingExams.length;
  const nextExamText = examCount ? `${upcomingExams[0].course} · ${upcomingExams[0].countdown}` : '暂无考试安排';

  // 体育
  const sports = data.sports || {};
  const sportsCourses: any[] = Array.isArray(sports.courses) ? sports.courses : [];
  const latest = sportsCourses.slice().sort((a, b) => {
    return String(b.year || '').localeCompare(String(a.year || ''))
      || (Number(b.semester) || 0) - (Number(a.semester) || 0);
  })[0];
  const running = sports.running || {};

  return {
    ...data,
    week,
    weekLabel,
    dateLabel,
    courseDayLabel,
    todayCourses,
    todayCount: todayCourses.length,
    nextCourseText,
    gpa,
    totalCredits,
    upcomingExams,
    examCount,
    nextExamText,
    sportsCourse: latest?.course || '—',
    sportsScore: latest?.termScore || latest?.termGrade || '—',
    sportsItems: Array.isArray(latest?.items) ? latest.items : [],
    runningCount: Number(running.count) || 0,
    runningTarget: Number(running.target) || 0,
  };
}
