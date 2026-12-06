import { prepareImport } from '../components/campusImport';
import { hzauCalendar } from './hzau';

type SchoolResult = Record<string, any>;

const labels: Record<string, string> = {
  timetable: '课表', exams: '考试', scores: '成绩', sports: '体育成绩', running: '环湖跑',
};

function parsedWeeks(value: string): number[] {
  const weeks = new Set<number>();
  for (const part of value.replaceAll('（', '(').replaceAll('）', ')').split(/[,，]/)) {
    const match = /^(\d+)(?:-(\d+))?周(?:\(([单双])\))?$/.exec(part.trim());
    if (!match) throw new Error(`无法识别周次 ${part}`);
    const first = Number(match[1]);
    const last = Number(match[2] ?? first);
    if (first < 1 || last < first || last > 60) throw new Error(`周次超出范围 ${part}`);
    for (let week = first; week <= last; week++) {
      if (match[3] === '单' && week % 2 === 0 || match[3] === '双' && week % 2 === 1) continue;
      weeks.add(week);
    }
  }
  if (!weeks.size) throw new Error('课程没有有效周次');
  return [...weeks].sort((first, second) => first - second);
}

function numberOrNull(value: string | undefined): number | null {
  if (!value?.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function timetable(raw: SchoolResult) {
  const courses = raw.blocks.map((row: SchoolResult) => {
    const slot = /^\s*[（(](\d+)-(\d+)节[)）]\s*(.+)$/.exec(row.timeline);
    const name = row.name.trim().replace(/[☆○□△◇]+$/, '').trim();
    if (!slot || !name || Number(slot[1]) < 1 || Number(slot[2]) > 12 ||
        Number(slot[2]) < Number(slot[1]) || !Number.isInteger(row.day) ||
        row.day < 1 || row.day > 7) throw new Error('课程名称、节次或星期未通过核对');
    return {
      ...row, name, startPeriod: Number(slot[1]), endPeriod: Number(slot[2]),
      weeks: parsedWeeks(slot[3]), credit: numberOrNull(row.credit),
    };
  });
  if (!courses.length) throw new Error('没有可导入的固定时间课程');
  const unscheduled = raw.other.flatMap((group: string) => group.split(/[;；]/)
    .map(detail => detail.trim()).filter(Boolean));
  return { ...raw, courses, unscheduled };
}

function academicRows(raw: SchoolResult, year: number, semester: number) {
  const isScore = raw.kind === 'scores';
  if (raw.year !== year || raw.semester !== semester || raw.complete !== true || !raw.rows.length) {
    throw new Error('结果学期不一致或未完整返回');
  }
  for (const row of raw.rows) {
    if (row.xh !== raw.studentId || row[isScore ? 'xnmmc' : 'xnmc'] !== `${year}-${year + 1}` ||
        row.xqmmc !== String(semester) || !row.kcmc.trim()) {
      throw new Error('查询结果包含其他账号、学期或缺少课程名');
    }
  }
  if (isScore) {
    const scores = raw.rows.filter((row: SchoolResult) => row.cjsfzf !== '是')
      .map((row: SchoolResult) => {
        if (!row.cj) throw new Error('学校成绩字段为空');
        return {
          course: row.kcmc, score: row.cj, gpa: numberOrNull(row.jd),
          credit: numberOrNull(row.xf), category: row.kcxzmc,
        };
      });
    if (!scores.length) throw new Error('没有有效成绩');
    return { ...raw, scores };
  }
  const exams = raw.rows.map((row: SchoolResult) => ({
    course: row.kcmc, name: row.ksmc, time: row.kssj, room: row.cdmc, seat: row.zwh,
  }));
  return { ...raw, exams };
}

function sports(raw: SchoolResult) {
  const fitness = /体测|体质|^(立定跳远|引体|仰卧|50米|800|1000|肺活量|坐位体前屈|身高|体重|BMI)/;
  return {
    ...raw,
    courses: raw.courses.map((course: SchoolResult) => ({
      ...course,
      onlyFitness: course.items.length > 0 && course.items.every((item: SchoolResult) => fitness.test(item.name)),
    })),
  };
}

export function prepareHzauSync(
  results: SchoolResult[], year: number, semester: number, current: SchoolResult,
) {
  const accounts = new Set(results.map(item => item.studentId));
  if (accounts.size > 1 || [...accounts].some(account => !/^\d{5,20}$/.test(account ?? ''))) {
    throw new Error('学校页面的登录账号不一致或无法核对，本次数据未导入');
  }

  const documents: SchoolResult[] = [];
  const errors: string[] = [];
  for (const raw of results) {
    try {
      if (raw.kind === 'timetable') {
        if (raw.year !== year || raw.semester !== semester) throw new Error('课表学期与请求不一致');
        const label = `${year}–${year + 1} 学年 第 ${semester} 学期`;
        const calendar = current.calendar?.termLabel === label ? undefined : hzauCalendar(year, semester);
        if (!calendar && current.calendar?.termLabel !== label) throw new Error('请先导入所选学期的校历');
        documents.push(timetable(raw));
        if (calendar) documents.push(calendar);
      } else if (raw.kind === 'scores' || raw.kind === 'exams') {
        documents.push(academicRows(raw, year, semester));
      } else if (raw.kind === 'sports') {
        documents.push(sports(raw));
      } else if (raw.kind === 'running') {
        const selected = raw.terms.filter((term: SchoolResult) =>
          term.year === `${year}-${year + 1}` && term.semester === semester && /^\d+$/.test(term.count));
        if (selected.length !== 1) throw new Error('未找到所选学期的官方次数');
        documents.push({ kind: 'running', terms: selected });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '结果未通过校验';
      errors.push(`${labels[raw.kind] ?? '学校数据'}：${message}`);
    }
  }
  if (!documents.length) return { errors, result: undefined };
  const result = prepareImport(documents.map(doc => ({ label: labels[doc.kind] ?? '校历', text: JSON.stringify(doc) })), current);
  return { errors, result };
}
