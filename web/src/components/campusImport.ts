type Json = Record<string, any>;

export interface ImportText {
  label: string;
  text: string;
}

export interface ImportResult {
  patch: Json;
  summary: string[];
  notices: string[];
  ignored: string[];
}

interface Sources {
  timetable?: Json;
  scores?: Json;
  exams?: Json;
  sports?: Json;
  running?: Json;
  calendar?: Json;
  direct?: Json;
}

const ALLOWED = ['calendar', 'periods', 'courses', 'scores', 'exams', 'sports'];

const isObject = (value: unknown): value is Json =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const pad2 = (value: string | number) => String(value).padStart(2, '0');

function collect(node: unknown, out: Sources): void {
  if (Array.isArray(node)) {
    node.forEach((item) => collect(item, out));
    return;
  }
  if (!isObject(node)) return;
  if (isObject(node.data)) {
    out.direct = node.data;
    return;
  }
  if (node.kind === 'timetable') { out.timetable = node; return; }
  if (node.kind === 'scores') { out.scores = node; return; }
  if (node.kind === 'exams') { out.exams = node; return; }
  if (node.kind === 'sports') { out.sports = node; return; }
  if (node.kind === 'running') { out.running = node; return; }
  if (node.term && Array.isArray(node.periods)) { out.calendar = node; return; }

  const looksDirect =
    !node.kind && !node.term && !node.timetable &&
    (Array.isArray(node.courses) || Array.isArray(node.scores) || Array.isArray(node.exams) ||
      Array.isArray(node.periods) || (isObject(node.sports) && !node.sports.kind) ||
      (isObject(node.calendar) && (node.calendar.teachingStart || node.calendar.termLabel)));
  if (looksDirect) { out.direct = node; return; }

  for (const key of ['timetable', 'scores', 'exams', 'sports', 'running', 'calendar', 'data']) {
    if (node[key] !== undefined) collect(node[key], out);
  }
}

function mergeSources(target: Sources, source: Sources): void {
  for (const key of ['timetable', 'scores', 'exams', 'sports', 'running', 'calendar', 'direct'] as const) {
    if (source[key]) (target as any)[key] = source[key];
  }
}

function examTime(exam: Json): string {
  const raw = String(exam.time || '');
  const matched = raw.match(
    /(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?[^0-9]*(\d{1,2}):(\d{2})\s*[-–—~至到]\s*(\d{1,2}):(\d{2})/,
  );
  if (matched) {
    const [, year, month, day, startHour, startMinute, endHour, endMinute] = matched;
    return `${year}-${pad2(month)}-${pad2(day)} ${pad2(startHour)}:${startMinute}-${pad2(endHour)}:${endMinute}`;
  }
  const start = String(exam.start || '');
  const end = String(exam.end || '');
  if (start.length >= 16 && end.length >= 16) {
    return `${start.slice(0, 10)} ${start.slice(11, 16)}-${end.slice(11, 16)}`;
  }
  return '时间待公布';
}

function calendarPatch(calendar: Json, current: Json): { calendar: Json; periods?: string[][] } {
  const year = Number(calendar.term?.year);
  const semester = Number(calendar.term?.semester);
  const termLabel = Number.isFinite(year) && Number.isFinite(semester)
    ? `${year}–${year + 1} 学年 第 ${semester} 学期`
    : String(calendar.term?.label || current.calendar?.termLabel || '').trim();
  const teachingStart = String(calendar.teachingStart || '').trim();
  if (!teachingStart) throw new Error('校历 JSON 里没有 teachingStart，请先核对官方校历');
  const periods = Array.isArray(calendar.periods)
    ? calendar.periods
      .map((period: Json) => [String(period.start || ''), String(period.end || '')])
      .filter((period: string[]) => period[0] && period[1])
    : [];
  return {
    calendar: {
      termLabel,
      teachingStart,
      weeks: Number(current.calendar?.weeks) || 20,
      source: String(calendar.source || current.calendar?.source || '').trim(),
    },
    periods: periods.length ? periods : undefined,
  };
}

function coursePatch(timetable: Json): { courses: Json[]; unscheduled: number } {
  const rows = Array.isArray(timetable.courses) ? timetable.courses : [];
  if (!rows.length) throw new Error('课表 JSON 里没有 courses');
  const courses = rows.map((course: Json, index: number) => {
    const day = Number(course.day);
    const start = Number(course.startPeriod ?? course.start);
    const endPeriod = Number(course.endPeriod);
    const length = Number(course.length);
    const end = Number.isFinite(endPeriod) ? endPeriod : start + (Number.isFinite(length) ? length : 0) - 1;
    if (!Number.isInteger(day) || day < 1 || day > 7) {
      throw new Error(`第 ${index + 1} 门课缺少有效的星期`);
    }
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) {
      throw new Error(`「${String(course.name || `第 ${index + 1} 门课`)}」缺少有效的节次`);
    }
    return {
      id: `c${index + 1}`,
      name: String(course.name || '').trim(),
      room: String(course.room || '').trim(),
      teacher: String(course.teacher || '').trim(),
      day,
      start,
      length: end - start + 1,
      weeks: Array.isArray(course.weeks)
        ? course.weeks.map(Number).filter((week: number) => Number.isInteger(week) && week > 0)
        : [],
      credit: typeof course.credit === 'number' ? course.credit : null,
      assessment: String(course.assessment || '').trim(),
    };
  }).filter((course: Json) => course.name);
  if (!courses.length) throw new Error('课表里没有有效的课程名');
  return {
    courses,
    unscheduled: Array.isArray(timetable.unscheduled) ? timetable.unscheduled.length : 0,
  };
}

function scorePatch(scores: Json): Json[] {
  const rows = Array.isArray(scores.scores) ? scores.scores : [];
  if (!rows.length) throw new Error('成绩 JSON 里没有 scores');
  const output = rows.map((score: Json, index: number) => ({
    id: `s${index + 1}`,
    name: String(score.course || score.name || '').trim(),
    value: score.score ?? score.value ?? '',
    credit: typeof score.credit === 'number' ? score.credit : null,
    gpa: typeof score.gpa === 'number' ? score.gpa : null,
    category: String(score.category || '').trim(),
  })).filter((score: Json) => score.name);
  if (!output.length) throw new Error('成绩里没有有效的课程名');
  return output;
}

function examPatch(exams: Json): Json[] {
  const rows = Array.isArray(exams.exams) ? exams.exams : [];
  if (!rows.length) throw new Error('考试 JSON 里没有 exams');
  const output = rows.map((exam: Json, index: number) => ({
    id: `e${index + 1}`,
    course: String(exam.course || '').trim(),
    name: String(exam.name || '考试').trim(),
    time: examTime(exam),
    room: String(exam.room || '').trim(),
    seat: String(exam.seat || '').trim(),
  })).filter((exam: Json) => exam.course);
  if (!output.length) throw new Error('考试里没有有效的课程名');
  return output;
}

function sportsPatch(sports: Json): Json[] {
  const rows = Array.isArray(sports.courses) ? sports.courses : [];
  if (!rows.length) throw new Error('体育 JSON 里没有 courses');
  const output = rows.map((course: Json, index: number) => ({
    id: `p${index + 1}`,
    year: String(course.year || '').trim(),
    semester: Number(course.semester) || 1,
    course: String(course.course || '').trim(),
    termScore: course.onlyFitness ? '' : String(course.termScore ?? course.actualScore ?? '').trim(),
    termGrade: course.onlyFitness ? '仅体测折算分' : String(course.termGrade ?? course.actualGrade ?? '').trim(),
    items: Array.isArray(course.items)
      ? course.items.map((item: Json) => ({
        name: String(item.name || '').trim(),
        result: String(item.result || '').trim(),
        score: String(item.score || '').trim(),
      }))
      : [],
  })).filter((course: Json) => course.course);
  if (!output.length) throw new Error('体育里没有有效的课程名');
  return output;
}

function startYear(value: unknown): number {
  return Number(String(value || '').split('-')[0]);
}

function runningCount(running: Json | undefined, timetable: Json | undefined): number | null {
  const terms = running && Array.isArray(running.terms) ? running.terms : [];
  if (!terms.length) return null;
  const year = Number(timetable?.year);
  const semester = Number(timetable?.semester);
  const exact = terms.find((term: Json) => startYear(term.year) === year && Number(term.semester) === semester);
  const latest = terms.slice().sort((a: Json, b: Json) =>
    startYear(b.year) - startYear(a.year) || (Number(b.semester) || 0) - (Number(a.semester) || 0))[0];
  const value = Number((exact || latest)?.count);
  return Number.isFinite(value) ? value : null;
}

function describe(patch: Json): string[] {
  const parts: string[] = [];
  if (Array.isArray(patch.courses) && patch.courses.length) parts.push(`课表 ${patch.courses.length} 门`);
  if (Array.isArray(patch.scores) && patch.scores.length) parts.push(`成绩 ${patch.scores.length} 门`);
  if (Array.isArray(patch.exams) && patch.exams.length) parts.push(`考试 ${patch.exams.length} 场`);
  if (Array.isArray(patch.sports?.courses) && patch.sports.courses.length) {
    parts.push(`体育 ${patch.sports.courses.length} 门`);
  }
  if (patch.sports?.running) parts.push(`环湖跑 ${Number(patch.sports.running.count) || 0} 次`);
  if (patch.calendar) parts.push('校历已更新');
  return parts;
}

function directPatch(data: Json): Json {
  const unknown = Object.keys(data).filter((key) => !ALLOWED.includes(key));
  if (unknown.length) throw new Error(`不支持导入字段：${unknown.join('、')}`);
  const patch: Json = {};
  for (const key of ALLOWED) {
    if (data[key] !== undefined) patch[key] = data[key];
  }
  for (const key of ['courses', 'scores', 'exams']) {
    if (patch[key] !== undefined && (!Array.isArray(patch[key]) || !patch[key].length)) {
      throw new Error(`${key} 不能为空数组`);
    }
  }
  if (patch.calendar !== undefined && !isObject(patch.calendar)) throw new Error('calendar 必须是对象');
  if (patch.periods !== undefined && !Array.isArray(patch.periods)) throw new Error('periods 必须是数组');
  if (patch.sports !== undefined) {
    if (!isObject(patch.sports) || !Array.isArray(patch.sports.courses) || !patch.sports.courses.length) {
      throw new Error('sports.courses 不能为空数组');
    }
  }
  if (!Object.keys(patch).length) throw new Error('JSON 里没有可导入的字段');
  return patch;
}

function buildPatch(sources: Sources, current: Json): { patch: Json; summary: string[]; notices: string[] } {
  if (sources.direct) {
    const patch = directPatch(sources.direct);
    return { patch, summary: describe(patch), notices: [] };
  }

  const patch: Json = {};
  const notices: string[] = [];

  if (sources.calendar) {
    const result = calendarPatch(sources.calendar, current);
    patch.calendar = result.calendar;
    if (result.periods) patch.periods = result.periods;
  }
  if (sources.timetable) {
    const result = coursePatch(sources.timetable);
    patch.courses = result.courses;
    if (result.unscheduled) notices.push(`${result.unscheduled} 门无固定时间课程未导入`);
  }
  if (sources.scores) patch.scores = scorePatch(sources.scores);
  if (sources.exams) patch.exams = examPatch(sources.exams);
  if (sources.sports || sources.running) {
    const currentSports = isObject(current.sports) ? current.sports : {};
    const courses = sources.sports
      ? sportsPatch(sources.sports)
      : (Array.isArray(currentSports.courses) ? currentSports.courses : []);
    const fromJson = runningCount(sources.running, sources.timetable);
    const currentRunning = isObject(currentSports.running) ? currentSports.running : {};
    patch.sports = {
      courses,
      running: {
        count: fromJson !== null ? fromJson : Number(currentRunning.count) || 0,
        target: Number(currentRunning.target) || 30,
      },
    };
    if (sources.sports && !sources.running) notices.push('未提供南湖跑数据，沿用当前次数');
    if (sources.running && !sources.sports) notices.push('未提供体育成绩，沿用当前课程');
  }
  if (!Object.keys(patch).length) throw new Error('没有识别到可导入的数据');
  const summary: string[] = [];
  if (sources.calendar) summary.push('校历已更新');
  if (sources.timetable) summary.push(`课表 ${patch.courses.length} 门`);
  if (sources.scores) summary.push(`成绩 ${patch.scores.length} 门`);
  if (sources.exams) summary.push(`考试 ${patch.exams.length} 场`);
  if (sources.sports) summary.push(`体育 ${patch.sports.courses.length} 门`);
  if (sources.running) summary.push(`环湖跑 ${patch.sports.running.count} 次`);
  return { patch, summary, notices };
}

export function prepareImport(texts: ImportText[], current: Json): ImportResult {
  const sources: Sources = {};
  const ignored: string[] = [];
  for (const item of texts) {
    if (!item.text.trim()) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(item.text);
    } catch {
      throw new Error(`${item.label} 不是合法 JSON`);
    }
    const one: Sources = {};
    collect(parsed, one);
    if (one.direct || one.timetable || one.scores || one.exams || one.sports || one.running || one.calendar) {
      mergeSources(sources, one);
    } else {
      ignored.push(item.label);
    }
  }
  if (!sources.direct && !sources.timetable && !sources.scores && !sources.exams &&
      !sources.sports && !sources.running && !sources.calendar) {
    throw new Error('没有识别到课表/成绩/考试/体育/校历数据，请使用 normalize.py 输出的 JSON');
  }
  return { ...buildPatch(sources, current), ignored };
}
