export type Device = 'pc' | 'mobile' | 'watch' | 'ai';

export interface ParamDef {
  type: 'number' | 'string' | 'boolean';
  default?: unknown;
  label?: string;
}

export interface Mutation {
  set?: Record<string, unknown>;                     // 字段 → 值或表达式
  increment?: Record<string, number | string>;       // 数字字段 → 增量或表达式（可为负数）
  append?: Record<string, Record<string, unknown>>;  // 数组字段 → 新元素模板
  toggleItem?: Record<string, string>;               // 数组字段 → 要翻转的布尔字段名（按 params.id 定位）
  /** 数组字段 → 要改的字段；默认按 params.id 定位一条，写 "$where": "表达式" 则改所有匹配的条目（表达式里用 item） */
  update?: Record<string, Record<string, unknown>>;
  /** 数组字段 → 要删的条目：true = 按 params.id；字符串/数字 = id（可用表达式）；{ "$where": "item.done" } = 按条件删 */
  remove?: Record<string, unknown>;
}

/** 周期重置：每天 / 每周 / 每月第一次用到时执行一次 mutation（表达式里 period 是刚结束的那个周期） */
export interface ResetDef {
  every: 'day' | 'week' | 'month';
  mutation: Mutation;
}

export interface ActionDef {
  name: string;          // 英文驼峰，如 addWater
  label: string;         // 按钮文字，如「喝一杯」
  description: string;   // 给 AI 看的说明
  params?: Record<string, ParamDef>;
  mutation: Mutation;
  /** 执行前的条件表达式，不成立就不执行，提示 whenFail */
  when?: string;
  whenFail?: string;
  emits?: string;        // 执行成功后发出的事件名，如 schedule.class_ended
}

/**
 * 自动化：满足条件时自动提醒或执行本插件的动作。
 * on 三选一：
 *   - time：每天固定时间（HH:mm），可用 days 限定星期（1=周一 … 7=周日，或 "weekdays" / "weekends"）；
 *   - event：某个事件发生时。每次执行动作都会发出「插件id.动作名」事件（如 expense.addExpense），
 *            动作的 emits 也算；表达式里 event.plugin / event.action / event.params 是事件详情；
 *   - when：条件表达式从不成立变成成立的那一刻（边沿触发，不会反复触发）。
 * once 限制每天/周/月最多触发一次。
 */
export interface TriggerDef {
  on: { time?: string; days?: number[] | 'weekdays' | 'weekends'; event?: string; when?: string };
  /** 推送给所有设备的提醒文字，可用 {{ }} 模板 */
  notify?: string;
  /** 自动执行本插件的动作（只能是本插件的） */
  action?: string;
  params?: Record<string, unknown>;
  /** 提醒里附带一个本插件的快捷动作按钮 */
  suggestAction?: string;
  once?: 'day' | 'week' | 'month';
}

export interface Subscription {
  event: string;          // 订阅的事件名
  notify: string;         // 收到事件时推送给所有设备的提醒文字
  suggestAction?: string; // 提醒里附带一个本插件的快捷动作按钮
}

export type Block =
  | { type: 'metric'; label: string; value: string; sub?: string; icon?: string }
  | { type: 'countdown'; minutes: string | number; startedAt?: string | number;
      running?: string | boolean; label?: string; doneText?: string }
  | { type: 'progress'; current: string | number; max: string | number; label?: string;
      /** bar = 横条（默认）；ring = 环形，紧跟在 metric 后面时与它并排 */
      display?: 'bar' | 'ring' }
  | { type: 'list'; source: string; titleField?: string; subField?: string; badgeField?: string;
      doneField?: string; itemAction?: string; limit?: number; reverse?: boolean; emptyText?: string }
  | { type: 'form'; action: string; submitLabel?: string;
      fields: { name: string; label: string; inputType: 'text' | 'number' | 'date' | 'select';
                options?: string[]; placeholder?: string }[] }
  | { type: 'chart'; source: string; xField: string; yField: string; chartType?: 'bar' | 'line'; limit?: number }
  | { type: 'action_button'; action: string; label: string; params?: Record<string, unknown>;
      variant?: 'filled' | 'tonal' }
  | { type: 'sketch'; action: string; pagesField?: string; currentField?: string;
      imageField?: string; strokesField?: string };

export interface PluginDef {
  id: string;                    // 小写短横线，如 water-tracker
  version: string;
  type: 'plugin' | 'provider';
  name: string;
  description: string;
  icon?: string;                 // Material Symbols 名称
  themeColor?: 'primary' | 'secondary' | 'tertiary';
  author?: 'builtin' | 'ai';     // AI 生成的插件为 'ai'
  dependsOn?: string[];          // 依赖的能力名（如 "campus"）或 provider id
  provides?: string;             // 仅 provider：提供的能力名，如 "campus"
  adapter?: string;              // 仅 provider：服务端适配器名，如 "campus"（第 6.1 节）
  initialData: Record<string, unknown>;
  /** 计算字段：字段名 → 表达式（不加 {{}}），按顺序计算，可引用前面的计算字段；只读，不存盘 */
  computed?: Record<string, string>;
  /** 周期重置，如每天清零今日饮水 */
  resets?: ResetDef[];
  /** 读取别的插件的数据：别名 → 插件 id，如 { "water": "water-tracker" }；表达式里用 water.todayMl */
  reads?: Record<string, string>;
  /** 自动化规则 */
  triggers?: TriggerDef[];
  actions?: ActionDef[];
  subscriptions?: Subscription[];
  views?: {
    card?: { size?: '1x1' | '2x1' | '2x2'; blocks: Block[] };
    mobile?: { quickAction?: string };
    wear?: { summary: string; primaryAction?: string; composeAction?: string };
  };
}

export interface Preset {
  id: string;
  name: string;
  description: string;
  icon?: string;
  plugins: string[];
}

export interface ActivityItem {
  id: string;
  time: string;                          // HH:mm:ss
  kind: 'action' | 'notify' | 'system';
  source: Device | 'system';
  text: string;
  pluginId?: string;
  suggestAction?: { pluginId: string; action: string; label: string };
}

export interface AppState {
  version: number;                                  // 新建时 = Date.now()，之后每次变更 +1（重置/重启后也不会变小）
  data: Record<string, Record<string, any>>;        // pluginId → 数据（provider 数据已合并适配器算出的字段）
  layout: { presetId: string | null; cards: string[]; bindings: Record<string, string> };  // bindings: 能力名 → 当前 provider id，如 { campus: "hzau-core" }
  activity: ActivityItem[];                          // 最新在最后，最多 30 条
}

export interface Presence { total: number; pc: number; mobile: number; watch: number }

export interface PluginsPayload {
  plugins: PluginDef[];        // type === 'plugin'
  providers: PluginDef[];      // type === 'provider'
  presets: Preset[];
  errors: { file: string; errors: string[] }[];   // 加载失败的文件及中文原因
}

export interface AiCallResult {
  plugin: string; action: string; params: Record<string, unknown>;
  ok: boolean; label?: string; error?: string;
}

/** Copilot 思考模式：快速给结论 / 默认 / 多想一步（可配单独的推理模型） */
export type ThinkMode = 'fast' | 'balanced' | 'deep';

export interface ChatResponse {
  ok: boolean; reply: string; calls: AiCallResult[]; error?: string;
  /** 实际使用的思考模式与耗时，前端用来展示 */
  mode?: ThinkMode; ms?: number;
}

export type GenerateResponse =
  | { ok: true; plugin: PluginDef; attempts: number; ms: number }
  | { ok: false; error: string; details?: string[]; attempts: number };
