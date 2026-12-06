export const HZAU_CALENDAR = 'https://bksy.hzau.edu.cn/info/1120/12624.htm';
export const HZAU_PERIODS = [
  ['08:00', '08:45'], ['08:55', '09:40'], ['10:00', '10:45'], ['10:55', '11:40'],
  ['14:30', '15:15'], ['15:25', '16:10'], ['16:30', '17:15'], ['17:25', '18:10'],
  ['19:00', '19:45'], ['19:50', '20:35'], ['20:40', '21:25'], ['21:30', '22:15'],
];

export const HZAU_GUIDES = [
  ['学务办理指南', '选课、学籍、补缓考等办事流程', 'https://bksy.hzau.edu.cn/xsfw/xssw/xwzn.htm'],
  ['校园网与电子邮箱', '无线网、有线网、自助服务与学生邮箱', 'https://center.hzau.edu.cn/info/1018/3371.htm'],
  ['校园卡官方用户手册', '校园卡使用、充值、挂失与补办', 'https://center.hzau.edu.cn/info/1019/1261.htm'],
  ['心理咨询预约', '预约流程与联系方式', 'https://pecc.hzau.edu.cn/info/1081/3241.htm'],
  ['校医院联系方式', '各科室电话与校医院地址', 'https://hospital.hzau.edu.cn/yygk/bgdh.htm'],
  ['环湖跑规定', '2026–2027 第一学期课外锻炼规定', 'https://sport.hzau.edu.cn/info/1102/9728.htm'],
  ['2026 年下半年体质测试', '体育部测试安排', 'https://sport.hzau.edu.cn/info/1102/9998.htm'],
  ['人工智能广场与狮小耘', '华农校内 AI 应用与校园办事助手', 'https://ai.hzau.edu.cn/info/1121/1261.htm'],
];

export function hzauCalendar(year: number, semester: number) {
  const teachingStart = year === 2026 ? { 1: '2026-08-31', 2: '2027-02-22' }[semester] : undefined;
  if (!teachingStart) return undefined;
  return {
    term: { year, semester },
    teachingStart,
    source: HZAU_CALENDAR,
    periods: HZAU_PERIODS.map(([start, end]) => ({ start, end })),
  };
}

export function currentHzauTerm(now = new Date()) {
  const date = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(now);
  const year = Number(date.find(part => part.type === 'year')?.value);
  const month = Number(date.find(part => part.type === 'month')?.value);
  return { year: month >= 8 ? year : year - 1, semester: month >= 2 && month <= 7 ? 2 : 1 };
}
