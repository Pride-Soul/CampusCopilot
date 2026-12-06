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
}

export interface ActionDef {
  name: string;          // 英文驼峰，如 addWater
  label: string;         // 按钮文字，如「喝一杯」
  description: string;   // 给 AI 看的说明
  params?: Record<string, ParamDef>;
  mutation: Mutation;
  emits?: string;        // 执行成功后发出的事件名，如 schedule.class_ended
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
  | { type: 'progress'; current: string | number; max: string | number; label?: string }
  | { type: 'list'; source: string; titleField?: string; subField?: string; badgeField?: string;
      doneField?: string; itemAction?: string; limit?: number; reverse?: boolean; emptyText?: string }
  | { type: 'form'; action: string; submitLabel?: string;
      fields: { name: string; label: string; inputType: 'text' | 'number' | 'date' | 'select';
                options?: string[]; placeholder?: string }[] }
  | { type: 'chart'; source: string; xField: string; yField: string; chartType?: 'bar' | 'line'; limit?: number }
  | { type: 'action_button'; action: string; label: string; params?: Record<string, unknown>;
      variant?: 'filled' | 'tonal' };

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
  actions?: ActionDef[];
  subscriptions?: Subscription[];
  views?: {
    card?: { size?: '1x1' | '2x1' | '2x2'; blocks: Block[] };
    mobile?: { quickAction?: string };
    wear?: { summary: string; primaryAction?: string };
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

export interface ChatResponse {
  ok: boolean; reply: string; calls: AiCallResult[]; error?: string;
}

export type GenerateResponse =
  | { ok: true; plugin: PluginDef; attempts: number; ms: number }
  | { ok: false; error: string; details?: string[]; attempts: number };
