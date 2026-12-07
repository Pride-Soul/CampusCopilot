/**
 * 预览数据（SPEC 6.1–6.3 的示例插件 + 一份可直接渲染的假 state）。
 * 后端未就绪时由 preview.ts 用它驱动界面；学校包的派生字段（教学周、今日课程、绩点等）
 * 这里直接写好，因为预览模式没有服务端适配器。
 */
import type { AppState, PluginDef, Preset } from '../../../shared/types';

const hzauData = {
  calendar: { termLabel: '2026–2027 学年 第 1 学期', teachingStart: '2026-08-31', weeks: 20 },
  week: 14,
  weekLabel: '第 14 周 · 周日',
  dateLabel: '12月6日 周日',
  courseDayLabel: '明天 · 周一',
  todayCount: 3,
  nextCourseText: '概率论与数理统计 08:00',
  todayCourses: [
    { id: 'c1', title: '概率论与数理统计', time: '08:00-09:40', room: '四教 A205', teacher: '王老师', status: '未开始' },
    { id: 'c2', title: '数据结构', time: '10:00-11:40', room: '三教 B102', teacher: '李老师', status: '未开始' },
    { id: 'c3', title: '生物化学导论', time: '14:30-16:10', room: '四教 A206', teacher: '张老师', status: '未开始' },
  ],
  gpa: 4.21,
  totalCredits: 86,
  scores: [
    { id: 's1', name: '高等数学 A', value: 94, credit: 5, gpa: 4.4 },
    { id: 's2', name: '线性代数', value: 88, credit: 3, gpa: 3.8 },
    { id: 's3', name: '数据结构', value: 91, credit: 4, gpa: 4.1 },
    { id: 's4', name: '大学英语', value: 85, credit: 3, gpa: 3.6 },
  ],
  exams: [{ id: 'e1', course: '概率论与数理统计', name: '期末考试', time: '2027-01-05 09:00-11:00', room: '四教 A205', seat: '18' }],
  upcomingExams: [
    { id: 'e1', course: '概率论与数理统计', name: '期末考试', time: '2027-01-05 09:00-11:00', room: '四教 A205', countdown: '还有 30 天' },
    { id: 'e2', course: '数据结构', name: '期末考试', time: '2027-01-08 14:30-16:30', room: '三教 B102', countdown: '还有 33 天' },
  ],
  examCount: 2,
  nextExamText: '概率论与数理统计 · 还有 30 天',
  sportsCourse: '体育（羽毛球）',
  sportsScore: '88',
  sportsItems: [
    { id: 'p1', name: '专项技能', result: '正手高远球 18 个', score: '88' },
    { id: 'p2', name: '体能测试', result: '1000 米 3′45″', score: '85' },
  ],
  runningCount: 18,
  runningTarget: 30,
};

const demoData = {
  ...structuredClone(hzauData),
  todayCount: 2,
  nextCourseText: '微积分（二） 09:00',
  todayCourses: [
    { id: 'd1', title: '微积分（二）', time: '09:00-10:40', room: '理教 201', teacher: '陈老师', status: '未开始' },
    { id: 'd2', title: '程序设计基础', time: '14:00-15:40', room: '计算中心 305', teacher: '刘老师', status: '未开始' },
  ],
  gpa: 3.87,
  totalCredits: 78,
  scores: [
    { id: 't1', name: '微积分（一）', value: 90, credit: 4, gpa: 4.0 },
    { id: 't2', name: '程序设计基础', value: 86, credit: 3, gpa: 3.7 },
    { id: 't3', name: '离散数学', value: 82, credit: 3, gpa: 3.3 },
  ],
  upcomingExams: [{ id: 'x1', course: '微积分（二）', name: '期末考试', time: '2027-01-06 09:00-11:00', room: '理教 201', countdown: '还有 31 天' }],
  examCount: 1,
  nextExamText: '微积分（二） · 还有 31 天',
  sportsCourse: '体育（游泳）',
  sportsScore: '92',
};

export const FIXTURE_PROVIDERS: PluginDef[] = [
  {
    id: 'hzau-core', version: '1.0.0', type: 'provider', provides: 'campus', adapter: 'campus',
    name: '华中农业大学', description: '华农学校数据包：课表、成绩、考试、体育、校历', icon: 'school',
    initialData: hzauData,
  },
  {
    id: 'demo-univ-core', version: '1.0.0', type: 'provider', provides: 'campus', adapter: 'campus',
    name: '示例大学', description: '结构与华农一致的示例学校包，用于演示「换学校只换数据包」', icon: 'account_balance',
    initialData: demoData,
  },
];

export const FIXTURE_PLUGINS: PluginDef[] = [
  {
    id: 'campus-schedule', version: '1.0.0', type: 'plugin', name: '今日课程',
    description: '按校历显示今天或下一个上课日的课程', icon: 'calendar_month', themeColor: 'primary',
    dependsOn: ['campus'], initialData: { lastClassEnd: '' },
    actions: [
      {
        name: 'endClass', label: '模拟下课', description: '把最后一节课标记为刚下课，并通知其他插件',
        mutation: { set: { lastClassEnd: '$now' } }, emits: 'schedule.class_ended',
      },
    ],
    views: {
      card: {
        size: '2x2',
        blocks: [
          { type: 'metric', label: '今日课程', value: '{{campus.courseDayLabel}}的课', sub: '{{campus.weekLabel}} · 共 {{campus.todayCount}} 节' },
          { type: 'list', source: 'campus.todayCourses', titleField: 'title', subField: 'time', badgeField: 'room', limit: 4 },
          { type: 'action_button', action: 'endClass', label: '模拟下课', variant: 'tonal' },
        ],
      },
      wear: { summary: '{{campus.nextCourseText}}' },
    },
  },
  {
    id: 'campus-exams', version: '1.0.0', type: 'plugin', name: '考试安排',
    description: '未结束的考试与倒计时', icon: 'event', themeColor: 'tertiary',
    dependsOn: ['campus'], initialData: {},
    views: {
      card: {
        size: '2x1',
        blocks: [
          { type: 'metric', label: '考试安排', value: '{{campus.examCount}} 场', sub: '最近：{{campus.nextExamText}}' },
          { type: 'list', source: 'campus.upcomingExams', titleField: 'course', subField: 'time', badgeField: 'countdown', limit: 2 },
        ],
      },
      wear: { summary: '{{campus.examCount}} 场考试' },
    },
  },
  {
    id: 'campus-grades', version: '1.0.0', type: 'plugin', name: '学校绩点',
    description: '学分加权绩点与成绩分布', icon: 'school', themeColor: 'secondary',
    dependsOn: ['campus'], initialData: {},
    views: {
      card: {
        size: '2x2',
        blocks: [
          { type: 'metric', label: '学校绩点', value: '{{campus.gpa}}', sub: '已修 {{campus.totalCredits}} 学分' },
          { type: 'chart', source: 'campus.scores', xField: 'name', yField: 'value', chartType: 'bar', limit: 5 },
          { type: 'list', source: 'campus.scores', titleField: 'name', subField: 'credit', badgeField: 'value', limit: 3 },
        ],
      },
    },
  },
  {
    id: 'campus-sports', version: '1.0.0', type: 'plugin', name: '环湖跑',
    description: '体育课成绩与环湖跑次数', icon: 'directions_run', themeColor: 'secondary',
    dependsOn: ['campus'], initialData: {},
    views: {
      card: {
        size: '2x1',
        blocks: [
          { type: 'metric', label: '{{campus.sportsCourse}}', value: '{{campus.runningCount}}', sub: '目标 {{campus.runningTarget}} 次 · 总评 {{campus.sportsScore}}' },
          { type: 'progress', current: '{{campus.runningCount}}', max: '{{campus.runningTarget}}', label: '环湖跑' },
        ],
      },
    },
  },
  {
    id: 'todo', version: '1.0.0', type: 'plugin', name: '我的待办',
    description: '记录待办事项，点击可勾选完成', icon: 'checklist', themeColor: 'secondary',
    dependsOn: [],
    initialData: {
      items: [
        { id: 't1', title: '提交概率论作业', due: '周三', done: false },
        { id: 't2', title: '图书馆还书', due: '今天', done: true },
      ],
    },
    actions: [
      {
        name: 'addTodo', label: '添加待办', description: '新增一条待办，title 为内容，due 为截止时间',
        params: { title: { type: 'string', label: '内容' }, due: { type: 'string', default: '今天', label: '截止' } },
        mutation: { append: { items: { title: '$params.title', due: '$params.due', done: false } } },
      },
      {
        name: 'toggleTodo', label: '完成/取消完成', description: '按 id 切换一条待办的完成状态',
        params: { id: { type: 'string' } },
        mutation: { toggleItem: { items: 'done' } },
      },
    ],
    views: {
      card: {
        size: '2x2',
        blocks: [
          { type: 'metric', label: '待办事项', value: '{{items.length}} 项' },
          {
            type: 'form', action: 'addTodo', submitLabel: '添加',
            fields: [{ name: 'title', label: '内容', inputType: 'text', placeholder: '比如：周五交实验报告' }],
          },
          {
            type: 'list', source: 'items', titleField: 'title', subField: 'due', doneField: 'done',
            itemAction: 'toggleTodo', reverse: true, limit: 6, emptyText: '今天没有待办 🎉',
          },
        ],
      },
      wear: { summary: '{{items.length}} 项待办' },
    },
  },
  {
    id: 'expense', version: '1.0.0', type: 'plugin', name: '校园记账',
    description: '记录日常开销并追踪本月预算', icon: 'payments', themeColor: 'primary',
    dependsOn: [],
    initialData: {
      monthTotal: 15, budget: 800,
      records: [{ id: 'r1', amount: 15, category: '食堂', note: '午饭', date: '2026-12-06' }],
    },
    actions: [
      {
        name: 'addExpense', label: '记一笔', description: '记录一笔开销，amount 为金额，category 为分类',
        params: {
          amount: { type: 'number', label: '金额' },
          category: { type: 'string', default: '食堂', label: '分类' },
          note: { type: 'string', default: '', label: '备注' },
        },
        mutation: {
          increment: { monthTotal: '$params.amount' },
          append: { records: { amount: '$params.amount', category: '$params.category', note: '$params.note', date: '$today' } },
        },
      },
    ],
    views: {
      card: {
        size: '2x2',
        blocks: [
          { type: 'metric', label: '校园记账', value: '¥{{monthTotal}}', sub: '本月预算 ¥{{budget}}' },
          { type: 'progress', current: '{{monthTotal}}', max: '{{budget}}' },
          {
            type: 'form', action: 'addExpense', submitLabel: '记一笔',
            fields: [
              { name: 'amount', label: '金额', inputType: 'number', placeholder: '15' },
              { name: 'category', label: '分类', inputType: 'select', options: ['食堂', '超市', '交通', '学习', '娱乐'] },
            ],
          },
          { type: 'list', source: 'records', titleField: 'note', subField: 'category', badgeField: 'amount', reverse: true, limit: 3, emptyText: '本月还没有记账' },
        ],
      },
      wear: { summary: '¥{{monthTotal}}' },
    },
  },
  {
    id: 'water-tracker', version: '1.0.0', type: 'plugin', name: '每日饮水',
    description: '记录每日饮水量并追踪目标进度', icon: 'water_drop', themeColor: 'primary',
    dependsOn: [],
    initialData: { targetMl: 2000, todayMl: 750, logs: [] },
    actions: [
      {
        name: 'addWater', label: '喝一杯', description: '给今日饮水量增加指定毫升数，默认 250ml',
        params: { amount: { type: 'number', default: 250, label: '毫升' } },
        mutation: {
          increment: { todayMl: '$params.amount' },
          append: { logs: { amount: '$params.amount', time: '$now' } },
        },
        emits: 'water.updated',
      },
    ],
    subscriptions: [
      { event: 'schedule.class_ended', notify: '刚下课，记得补充 250ml 水分', suggestAction: 'addWater' },
    ],
    views: {
      card: {
        size: '2x1',
        blocks: [
          { type: 'metric', label: '今日已喝', value: '{{todayMl}} ml', sub: '目标 {{targetMl}} ml' },
          { type: 'progress', current: '{{todayMl}}', max: '{{targetMl}}' },
          { type: 'action_button', action: 'addWater', label: '+250ml' },
        ],
      },
      mobile: { quickAction: 'addWater' },
      wear: { summary: '{{todayMl}}/{{targetMl}}', primaryAction: 'addWater' },
    },
  },
];

export const FIXTURE_PRESETS: Preset[] = [
  { id: 'minimal-life', name: '极简生活', description: '只保留喝水和待办', icon: 'spa', plugins: ['water-tracker', 'todo'] },
  {
    id: 'hzau-student', name: '华农学霸日常', description: '华农课表、成绩绩点、待办、记账与饮水', icon: 'school',
    plugins: ['campus-schedule', 'campus-exams', 'campus-grades', 'campus-sports', 'todo', 'expense', 'water-tracker'],
  },
];

export function buildFixtureState(): AppState {
  const data: AppState['data'] = {};
  for (const p of [...FIXTURE_PROVIDERS, ...FIXTURE_PLUGINS]) data[p.id] = structuredClone(p.initialData);
  return {
    version: Date.now(),
    data,
    // 默认「华农学霸日常」，和服务端 DEFAULT_PRESET、手机 App 一致
    layout: {
      presetId: 'hzau-student',
      cards: FIXTURE_PRESETS.find((p) => p.id === 'hzau-student')!.plugins,
      bindings: { campus: 'hzau-core' },
    },
    activity: [{ id: 'a0', time: '09:00:00', kind: 'system', source: 'system', text: '预览数据已就绪（未连接后端）' }],
  };
}
