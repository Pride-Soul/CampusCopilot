# CampusCopilot 技术契约 SPEC v1.1

> 本文件是 4 人并行开发的唯一契约。TRAE 生成任何代码前必须先读本文件。
> 只有 A（平台核心）可以修改本文件；修改后版本号 +0.1，并在群里通知。

## 1. 项目一句话

CampusCopilot 是插件化的个人生活主页：每个功能是一份声明式 JSON 插件；后端负责加载插件、保存数据、执行动作、广播实时状态；前端把插件 JSON 渲染成 Material 3 Expressive 卡片，在电脑、手机、手表三种视图中实时同步；AI 可以读取所有插件数据、调用插件动作，并用一句话生成新插件 JSON。

**硬约束**

- 只使用第 2 节列出的依赖，**禁止安装任何新包**。
- 插件只能是 JSON，**禁止 `eval`、`new Function`、动态执行插件里的任何字符串**。
- 每个目录只有一个负责人（第 3 节），只修改自己负责的文件。
- 所有面向用户的文字使用简体中文。
- 任何接口出错都返回 `{ ok: false, error: "中文说明" }`，服务器进程不能因为单个请求或单个坏插件崩溃。

---

## 2. 技术栈与工程配置

### 2.1 `package.json`（唯一依赖清单，版本已实测可用）

```json
{
  "name": "campus-copilot",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "concurrently -n server,web -c blue,green \"npm:dev:server\" \"npm:dev:web\"",
    "dev:server": "tsx watch --clear-screen=false server/index.ts",
    "dev:web": "vite web --host",
    "ai:try": "tsx server/ai/playground.ts"
  },
  "dependencies": {
    "dotenv": "^16.4.7",
    "express": "^4.21.2",
    "material-symbols": "^0.31.0",
    "openai": "^4.104.0",
    "qrcode.react": "^4.2.0",
    "react": "^19.1.0",
    "react-dom": "^19.1.0"
  },
  "devDependencies": {
    "@tailwindcss/vite": "^4.1.0",
    "@types/express": "^4.17.21",
    "@types/node": "^22.0.0",
    "@types/react": "^19.1.0",
    "@types/react-dom": "^19.1.0",
    "@vitejs/plugin-react": "^4.4.1",
    "concurrently": "^9.1.2",
    "tailwindcss": "^4.1.0",
    "tsx": "^4.19.3",
    "typescript": "^5.8.3",
    "vite": "^6.3.5"
  }
}
```

- 后端固定 **Express 4**（不要写 Express 5 的语法）。
- Tailwind 是 **v4**：没有 `tailwind.config.js`、没有 PostCSS 配置，CSS 入口只写 `@import "tailwindcss";`。**禁止** `@tailwind base;` 这类 v3 写法。
- 图标使用 npm 包 `material-symbols`：`@import "material-symbols/rounded.css";`，用法 `<span className="material-symbols-rounded">water_drop</span>`。**禁止**引用 Google Fonts。

### 2.2 其他配置文件

`web/vite.config.ts`

```ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: { '/api': { target: 'http://localhost:3001', changeOrigin: true } },
  },
});
```

`web/src/index.css`（前两行固定）

```css
@import "tailwindcss";
@import "material-symbols/rounded.css";
@import "./styles/m3-theme.css";
```

`tsconfig.json`

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "jsx": "react-jsx",
    "strict": false,
    "skipLibCheck": true,
    "esModuleInterop": true,
    "resolveJsonModule": true,
    "noEmit": true
  },
  "include": ["server", "web/src", "shared"]
}
```

`.env.example`

```text
AI_BASE_URL=https://api.deepseek.com
AI_API_KEY=sk-在这里填写
AI_MODEL=在这里填写非推理模型名
AI_JSON_MODE=true
DEFAULT_PRESET=minimal-life
PORT=3001
```

`.gitignore`

```text
node_modules/
.env
server/data/store.json
plugins/generated/
dist/
.DS_Store
```

### 2.3 运行方式

- `npm run dev`：后端 `http://localhost:3001`，前端 `http://localhost:5173`（局域网 `http://<本机IP>:5173`）。
- 前端通过 Vite 代理访问 `/api/*`，前端代码里**只写相对路径** `/api/...`，不写 `localhost:3001`。
- 后端第一行 `import 'dotenv/config';`。

---

## 3. 目录与负责人

| 路径 | 负责人 | 说明 |
| :--- | :--- | :--- |
| `package.json` `tsconfig.json` `.gitignore` `.env.example` `SPEC.md` `shared/` | A | 契约与工程配置 |
| `server/index.ts` `server/registry.ts` `server/store.ts` `server/mutation.ts` `server/bus.ts` | A | 平台核心 |
| `server/ai/**` | D | AI 链路与提示词 |
| `web/index.html` `web/vite.config.ts` `web/src/api/client.ts` | A 创建，B 维护 | |
| `web/src/**`（除下面两项） | B | 前端底座、主题、渲染引擎、看板 |
| `web/src/ai/**` `web/src/devices/**` | D | AI 抽屉、手表、扫码、手机快捷栏 |
| `plugins/*.json` `presets/*.json` | C | 只写 JSON |
| `docs/**` | D（`docs/slides/` 归 C） | 文档、路演 |

**骨架桩**：A 在骨架阶段创建以下文件的最小可运行版本（只有正确的导出名和「待实现」占位），之后归 D 填充：

- `server/ai/router.ts`：默认导出一个 Express Router，`POST /chat` 与 `POST /generate-plugin` 暂时返回 `{ ok: false, error: "AI 功能开发中" }`。
- `web/src/ai/AiCopilotDrawer.tsx`、`web/src/devices/WatchView.tsx`、`web/src/devices/MobileSyncModal.tsx`、`web/src/devices/MobileQuickBar.tsx`：按第 11.4 节的 props 导出组件，渲染占位文字。

---

## 4. 共享类型 `shared/types.ts`

前后端都以此为准。前端只能用 `import type` 引用。

```ts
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
  dependsOn?: string[];          // 依赖的 provider id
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
  version: number;                                  // 每次变更 +1
  data: Record<string, Record<string, any>>;        // pluginId → 数据
  layout: { presetId: string | null; cards: string[] };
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
```

---

## 5. 插件 JSON 规范

### 5.1 文件与命名

- 内置插件：`plugins/<id>.plugin.json`；依赖包：`plugins/<id>.provider.json`；AI 生成：`plugins/generated/<id>.plugin.json`。
- `id` 必须与文件名前缀一致，只能用小写字母、数字、短横线。
- `initialData` 既是初始数据，也是数据结构说明。**数组里需要被勾选/定位的元素必须带字符串 `id`**。
- Provider 没有 `views`，可以没有 `actions`；它的数据供依赖它的插件在模板里以 `<providerId>.<字段>` 读取。

### 5.2 模板 `{{path}}`

- 渲染一个插件时的上下文 = 该插件自己的数据（顶层字段）+ 每个依赖 provider 的数据（以 provider id 为键）。
- `path` 用 `.` 分隔，支持数组下标和 `.length`：`{{todayMl}}`、`{{items.length}}`、`{{hzau-core.gpa}}`、`{{hzau-core.todayCourses.0.title}}`。
- 字符串**整串**就是一个 `{{x}}` 时返回原始值（数字、数组）；否则做字符串替换。找不到的值显示为 `—`。
- `list.source`、`chart.source` 写的是**路径本身**，不带花括号：`"source": "hzau-core.todayCourses"`。

### 5.3 动作参数与表达式

执行动作时，先用 `ActionDef.params` 的 `default` 补齐缺省参数，再按 `type` 转换（`number` → `Number()`）。mutation 里的字符串值支持以下表达式（**必须是整个字符串**，不支持拼接）：

| 表达式 | 结果 |
| :--- | :--- |
| `$params.<名>` | 本次调用的参数 |
| `$now` | 当前时间 `HH:mm` |
| `$today` | 当前日期 `YYYY-MM-DD` |
| `$pick.<数组字段>` | 从本插件数据的该数组里随机取一个元素 |
| `$data.<字段>` | 本插件当前数据的字段值（读取的是本次 `set` / `increment` 执行之后的值） |
| 其他字符串、数字、布尔 | 原样写入 |

### 5.4 声明式 mutation（4 种原子操作，按此顺序执行）

1. `set`：`{ "字段": 值 }` → 覆盖写入。
2. `increment`：`{ "字段": 数值 }` → `原值(缺省0) + 数值`，结果保留两位小数（`Math.round(x*100)/100`）。非数字时报错。
3. `append`：`{ "数组字段": { 元素模板 } }` → 逐个解析元素模板中的值后追加到数组末尾；元素没有 `id` 时自动生成字符串 id；数组最多保留 200 条。
4. `toggleItem`：`{ "数组字段": "布尔字段名" }` → 找到 `item.id === String(params.id)` 的元素，翻转其布尔字段；找不到时报错。

一个动作执行成功后：

- `state.version + 1`，写入 `server/data/store.json`。
- 记一条活动：`kind: 'action'`，`text: "<插件名> · <动作 label>"`，`source` 为调用方设备。
- 若有 `emits`：所有 `subscriptions` 中 `event` 相同的插件各记一条 `kind: 'notify'` 活动，文字为其 `notify`；若有 `suggestAction`，附带 `{ pluginId, action, label }`。
- 每条新活动广播 SSE `toast`，最后广播一次 SSE `state`。

### 5.5 六种 UI 积木（`views.card.blocks`）

| type | 必填 | 可选 | 渲染 |
| :--- | :--- | :--- | :--- |
| `metric` | `label` `value` | `sub` `icon` | 小标签 + 超大数字/文字 + 副标题，均支持模板 |
| `progress` | `current` `max` | `label` | 胶囊进度条，右侧显示百分比，超过 100% 封顶 |
| `list` | `source` | `titleField` `subField` `badgeField` `doneField` `itemAction` `limit`(默认5) `reverse` `emptyText` | 列表。元素是字符串时直接显示；`doneField` 为真时显示勾选态 + 删除线；有 `itemAction` 时点击元素调用该动作并传 `{ id: item.id }` |
| `form` | `action` `fields` | `submitLabel` | 行内表单；`number` 字段转数字；第一个字段为空时不提交；提交后清空 |
| `chart` | `source` `xField` `yField` | `chartType`(`bar`默认/`line`) `limit`(默认7) | 纯 SVG 小图，不使用任何图表库 |
| `action_button` | `action` `label` | `params` `variant`(`filled`默认/`tonal`) | 胶囊按钮，调用动作；**连续多个按钮横向排成一行** |

卡片尺寸 `size`：`1x1`、`2x1`（默认）、`2x2`。

---

## 6. 示例插件（C 照此格式编写其余插件；AI 生成提示词也引用这些示例）

### 6.1 Provider：`plugins/hzau-core.provider.json`

示例数据为占位，C 需替换为真实的华农课程、教学楼、食堂名称。

```json
{
  "id": "hzau-core",
  "version": "1.0.0",
  "type": "provider",
  "name": "华中农业大学数据底座",
  "description": "提供华农课表、成绩、通知数据，供上层校园插件依赖调用。当前为与真实字段结构一致的模拟数据",
  "icon": "school",
  "initialData": {
    "student": { "name": "华农同学", "major": "计算机科学与技术", "grade": "2024 级" },
    "gpa": 3.82,
    "totalCredits": 68,
    "todayCourses": [
      { "id": "c1", "title": "概率论与数理统计", "time": "08:00-09:40", "room": "四教 A205", "teacher": "王老师" },
      { "id": "c2", "title": "数据结构", "time": "10:10-11:50", "room": "三教 B102", "teacher": "李老师" },
      { "id": "c3", "title": "生物信息学导论", "time": "14:00-15:40", "room": "四教 A206", "teacher": "张老师" }
    ],
    "grades": [
      { "id": "g1", "course": "高等数学 A", "score": 94, "credit": 5 },
      { "id": "g2", "course": "线性代数", "score": 91, "credit": 3 },
      { "id": "g3", "course": "Python 程序设计", "score": 96, "credit": 3 },
      { "id": "g4", "course": "大学英语", "score": 88, "credit": 2 }
    ],
    "notices": [
      { "id": "n1", "title": "关于期末考试安排的通知", "date": "12-05" }
    ]
  }
}
```

### 6.2 Plugin：`plugins/water-tracker.plugin.json`

```json
{
  "id": "water-tracker",
  "version": "1.0.0",
  "type": "plugin",
  "name": "每日饮水",
  "description": "记录每日饮水量并追踪目标进度",
  "icon": "water_drop",
  "themeColor": "primary",
  "dependsOn": [],
  "initialData": { "targetMl": 2000, "todayMl": 750, "logs": [] },
  "actions": [
    {
      "name": "addWater",
      "label": "喝一杯",
      "description": "给今日饮水量增加指定毫升数，默认 250ml",
      "params": { "amount": { "type": "number", "default": 250, "label": "毫升" } },
      "mutation": {
        "increment": { "todayMl": "$params.amount" },
        "append": { "logs": { "amount": "$params.amount", "time": "$now" } }
      },
      "emits": "water.updated"
    }
  ],
  "subscriptions": [
    { "event": "schedule.class_ended", "notify": "刚下课，记得补充 250ml 水分", "suggestAction": "addWater" }
  ],
  "views": {
    "card": {
      "size": "2x1",
      "blocks": [
        { "type": "metric", "label": "今日已喝", "value": "{{todayMl}} ml", "sub": "目标 {{targetMl}} ml" },
        { "type": "progress", "current": "{{todayMl}}", "max": "{{targetMl}}" },
        { "type": "action_button", "action": "addWater", "label": "+250ml" }
      ]
    },
    "mobile": { "quickAction": "addWater" },
    "wear": { "summary": "{{todayMl}}/{{targetMl}}", "primaryAction": "addWater" }
  }
}
```

### 6.3 Plugin：`plugins/todo.plugin.json`（表单 + 列表 + 勾选）

```json
{
  "id": "todo",
  "version": "1.0.0",
  "type": "plugin",
  "name": "我的待办",
  "description": "记录待办事项，点击可勾选完成",
  "icon": "checklist",
  "themeColor": "secondary",
  "dependsOn": [],
  "initialData": {
    "items": [
      { "id": "t1", "title": "提交概率论作业", "due": "周三", "done": false },
      { "id": "t2", "title": "图书馆还书", "due": "今天", "done": true }
    ]
  },
  "actions": [
    {
      "name": "addTodo",
      "label": "添加待办",
      "description": "新增一条待办，title 为内容，due 为截止时间（如：周五、明天）",
      "params": {
        "title": { "type": "string", "label": "内容" },
        "due": { "type": "string", "default": "今天", "label": "截止" }
      },
      "mutation": { "append": { "items": { "title": "$params.title", "due": "$params.due", "done": false } } }
    },
    {
      "name": "toggleTodo",
      "label": "完成/取消完成",
      "description": "按 id 切换一条待办的完成状态",
      "params": { "id": { "type": "string" } },
      "mutation": { "toggleItem": { "items": "done" } }
    }
  ],
  "views": {
    "card": {
      "size": "2x2",
      "blocks": [
        { "type": "metric", "label": "待办事项", "value": "{{items.length}} 项" },
        { "type": "form", "action": "addTodo", "submitLabel": "添加",
          "fields": [ { "name": "title", "label": "内容", "inputType": "text", "placeholder": "比如：周五交实验报告" } ] },
        { "type": "list", "source": "items", "titleField": "title", "subField": "due",
          "doneField": "done", "itemAction": "toggleTodo", "reverse": true, "limit": 6, "emptyText": "今天没有待办 🎉" }
      ]
    },
    "wear": { "summary": "{{items.length}} 项待办" }
  }
}
```

### 6.4 其余插件要求（C 编写，细节见 `TRAE_PROMPTS.md`）

| id | 要点 |
| :--- | :--- |
| `hzau-schedule` | `dependsOn: ["hzau-core"]`；列表读 `hzau-core.todayCourses`；动作 `endClass`（「模拟下课」）`set` 一个 `lastClassEnd: "$now"` 并 `emits: "schedule.class_ended"` |
| `hzau-grades` | `dependsOn: ["hzau-core"]`；metric 显示 GPA；list + chart(bar) 读 `hzau-core.grades`；无动作；`size: "2x2"` |
| `expense` | 数据 `monthTotal`、`budget`、`records`；动作 `addExpense`（`amount` 数字、`category` 字符串、`note` 字符串），`increment monthTotal` + `append records`（含 `date: "$today"`）；form 的 category 用 select（食堂/超市/交通/学习/娱乐） |
| `canteen-roulette` | 数据 `options`（真实华农食堂/窗口名）、`today`、`history`；动作 `spin`：`set today = "$pick.options"`，`append history { name: "$data.today", time: "$now" }` |

---

## 7. 预设 `presets/*.json`

```json
{ "id": "minimal-life", "name": "极简生活", "description": "只保留喝水和待办", "icon": "spa",
  "plugins": ["water-tracker", "todo"] }
```

```json
{ "id": "hzau-student", "name": "华农学霸日常", "description": "华农课表、成绩绩点、待办、记账与饮水", "icon": "school",
  "plugins": ["hzau-schedule", "hzau-grades", "todo", "expense", "water-tracker", "canteen-roulette"] }
```

预设中引用了不存在的插件时跳过并在 `errors` 中提示，不报错退出。

---

## 8. 视觉规范：Material 3 Expressive（`web/src/styles/m3-theme.css`）

主色取华农绿。所有颜色只通过 CSS 变量使用，组件中不写死色值。

```css
:root {
  --md-primary: #2F6A3F;            --md-on-primary: #FFFFFF;
  --md-primary-container: #B2F1BB;  --md-on-primary-container: #00210B;
  --md-secondary: #506352;          --md-on-secondary: #FFFFFF;
  --md-secondary-container: #D3E8D3; --md-on-secondary-container: #0E1F12;
  --md-tertiary: #3A656F;           --md-on-tertiary: #FFFFFF;
  --md-tertiary-container: #BEEAF6; --md-on-tertiary-container: #001F26;
  --md-error: #BA1A1A;              --md-error-container: #FFDAD6;
  --md-surface: #F6FBF3;
  --md-surface-container-lowest: #FFFFFF;
  --md-surface-container-low: #F0F5ED;
  --md-surface-container: #EAEFE7;
  --md-surface-container-high: #E4EAE1;
  --md-surface-container-highest: #DFE4DC;
  --md-on-surface: #171D18;         --md-on-surface-variant: #414941;
  --md-outline: #717970;            --md-outline-variant: #C0C9BE;
  --md-inverse-surface: #2C322D;    --md-inverse-on-surface: #EDF2EA;

  --md-radius-card: 28px;   --md-radius-inner: 16px;   --md-radius-full: 999px;
  --md-spring: cubic-bezier(0.34, 1.56, 0.64, 1);      /* 回弹 */
  --md-emphasized: cubic-bezier(0.2, 0, 0, 1);
  --md-font: "MiSans", "HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
}
```

- **卡片**：背景 `--md-surface-container-low`，圆角 28px，内边距 20px，无描边；悬停上移 2px 并加轻微阴影。卡片头部 = 圆形图标底（按 `themeColor` 取对应 `*-container` 色）+ 插件名 + 右上角移除按钮（悬停出现）。
- **数字**：metric 的 value 用 40–48px、700 字重、`font-variant-numeric: tabular-nums`。
- **按钮**：胶囊形；`filled` 用 primary，`tonal` 用 secondary-container；按下 `scale(0.96)`，用 `--md-spring` 300ms 回弹。
- **进度条**：高 12px 胶囊，轨道 `--md-surface-container-highest`，填充 primary，宽度变化用 `--md-spring` 动画。
- **新卡片出现**：从 `scale(0.85)`、透明度 0 弹到 1（500ms `--md-spring`），并加 3 秒 primary 色外发光。
- **AI 生成的插件**：卡片头部显示「✨ AI 生成」小标签，主题色强制为 tertiary。
- **Toast**：屏幕底部居中的 inverse-surface 胶囊，左侧为来源设备图标：💻 pc、📱 mobile、⌚ watch、✨ ai、🔔 notify；4 秒后消失；有 `suggestAction` 时右侧显示一个按钮。
- **页面背景**：`--md-surface`。

---

## 9. 后端接口

### 9.1 REST

所有响应为 JSON。失败统一 HTTP 400 + `{ ok: false, error }`。

| 方法 | 路径 | 请求体 | 响应 |
| :--- | :--- | :--- | :--- |
| GET | `/api/health` | — | `{ ok: true }` |
| GET | `/api/plugins` | — | `PluginsPayload` |
| GET | `/api/state` | — | `AppState` |
| POST | `/api/plugins/:id/actions/:action` | `{ params?: {}, source?: Device }` | `{ ok: true, state: AppState }` |
| POST | `/api/layout` | `{ presetId }` 或 `{ cards: string[] }`，可带 `source` | `{ ok: true, state }` |
| POST | `/api/reset` | — | `{ ok: true, state }`。删除 `plugins/generated/*.json`，重载插件，按 `initialData` 重建全部数据，布局回到 `DEFAULT_PRESET` |
| GET | `/api/lan` | — | `{ urls: ["http://192.168.x.x:5173", ...] }`，列出所有非内部 IPv4 |
| POST | `/api/ai/chat` | `{ message, history?: {role,content}[], source? }` | `ChatResponse`（第 10 节） |
| POST | `/api/ai/generate-plugin` | `{ prompt, source? }` | `GenerateResponse`（第 10 节） |

### 9.2 SSE：`GET /api/events?device=pc|mobile|watch`

- 响应头：`Content-Type: text/event-stream`、`Cache-Control: no-cache`、`Connection: keep-alive`，并立即 `flushHeaders()`。
- 连接建立后立即依次发送 `plugins`、`state`、`presence`。
- 每 15 秒发送一行注释 `: ping` 保活。
- 事件名与数据：

| event | data |
| :--- | :--- |
| `state` | 完整 `AppState` |
| `plugins` | 完整 `PluginsPayload`（插件增删改、重置时） |
| `toast` | 一条 `ActivityItem` |
| `presence` | `Presence`（有设备连接或断开时） |

格式：`event: state\ndata: <JSON>\n\n`。

### 9.3 服务端模块的导出函数（A 实现，D 调用）

```ts
// server/registry.ts
export function loadAll(): void;                              // 扫描 plugins/、plugins/generated/、presets/
export function getPluginsPayload(): PluginsPayload;
export function getPlugin(id: string): PluginDef | undefined; // 含 provider
export function validatePlugin(def: unknown): string[];       // 空数组 = 合法；中文错误信息

// server/store.ts
export function getState(): AppState;
export function runAction(pluginId: string, actionName: string,
  params?: Record<string, unknown>, source?: Device): AppState;  // 失败抛出 Error(中文)
export function setLayout(input: { presetId?: string; cards?: string[] }, source?: Device): AppState;
export function resetAll(): AppState;
export function installGeneratedPlugin(def: PluginDef): PluginDef;
// ↑ 设置 author:'ai'；id 重复时自动加 -2/-3；写入 plugins/generated/<id>.plugin.json；
//   重载注册表；初始化该插件数据；追加到 layout.cards；
//   记活动「✨ AI 新插件「<name>」已上线」；广播 plugins、toast、state；返回最终定义

// server/mutation.ts（纯函数，便于单独测试）
export function applyMutation(data: Record<string, any>, mutation: Mutation,
  params: Record<string, unknown>): Record<string, any>;

// server/bus.ts
export function sseHandler(req, res): void;
export function broadcast(event: 'state' | 'plugins' | 'toast' | 'presence', payload: unknown): void;
```

### 9.4 健壮性要求

- `server/index.ts` 用**动态导入**加载 AI 模块，失败时其余功能照常：

```ts
try {
  const ai = await import('./ai/router');
  app.use('/api/ai', ai.default);
} catch (e) {
  console.error('[AI 模块加载失败，其余功能正常运行]', e);
  app.use('/api/ai', (_req, res) => res.status(503).json({ ok: false, error: 'AI 模块暂不可用' }));
}
```

- 坏的插件 JSON（解析失败或校验失败）不加载，原因写入 `errors`，不影响其他插件。
- 用 `fs.watch` 监听 `plugins/` 与 `presets/`，变化后 300ms 防抖重载，并为新插件补齐数据（不覆盖已有数据），广播 `plugins` 与 `state`。
- `store.json` 不存在或损坏时，按 `initialData` 重建。
- 启动时确保 `server/data/` 和 `plugins/generated/` 目录存在。

### 9.5 `validatePlugin` 校验规则

1. 必须是对象；`id` 符合 `^[a-z0-9]+(-[a-z0-9]+)*$`；`type` 为 `plugin` 或 `provider`；`name`、`description` 为非空字符串；`initialData` 为对象。
2. `dependsOn` 中每个 id 必须是已加载的 provider。
3. 每个 action：`name` 唯一且为英文字母开头；`label` 非空；`mutation` 只含 4 种操作；`increment` 的目标字段在 `initialData` 中不存在或为数字；`append` / `toggleItem` 的目标字段在 `initialData` 中为数组。
4. `type: 'plugin'` 必须有 `views.card.blocks`（1–6 个），每个 block 的 `type` 属于 6 种之一且必填字段齐全。
5. block 中引用的 `action`、`itemAction`，以及 `views.mobile.quickAction`、`views.wear.primaryAction`，都必须是本插件已定义的动作。
6. `list` / `chart` 的 `source` 路径在本插件数据或依赖 provider 数据中能找到数组。

错误信息示例：`"views.card.blocks[2]：action \"addWatr\" 未在 actions 中定义"`。

---

## 10. AI 链路规范（`server/ai/`，D 负责）

### 10.1 模型调用 `llm.ts`

```ts
export async function callLLM(
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[],
  opts?: { json?: boolean; temperature?: number; maxTokens?: number; timeoutMs?: number }
): Promise<string>;
```

- 使用 `openai` SDK：`new OpenAI({ baseURL: AI_BASE_URL, apiKey: AI_API_KEY, timeout, maxRetries: 1 })`，模型 `AI_MODEL`。
- `opts.json` 为真且 `AI_JSON_MODE !== 'false'` 时传 `response_format: { type: 'json_object' }`；若接口报错不支持，自动去掉该参数重试一次。
- 控制台打印每次调用耗时。

### 10.2 `extractJson.ts`

```ts
export function extractJson(text: string): any;   // 失败抛出 Error
```

依次尝试：去掉 ```` ``` ```` 代码块标记 → 截取第一个 `{` 到最后一个 `}` → `JSON.parse` → 失败时删除尾随逗号（`,\s*([}\]])` → `$1`）再解析。

### 10.3 跨插件对话 `POST /api/ai/chat`

1. 系统提示词 = `prompts/chat.md` + 「当前看板上的插件及可用动作」+「当前数据摘要」+ 当前日期时间。
   - 插件清单只包含 `layout.cards` 中的插件，每个写：id、名称、每个动作的 name / label / description / params。
   - 数据摘要：看板插件及其依赖 provider 的数据，数组只保留最后 8 条，总长度不超过 6000 字符。
2. 带上最近 6 条 `history`。
3. 要求模型**只输出**：

```json
{ "reply": "给用户的简短中文回复", "calls": [ { "plugin": "expense", "action": "addExpense", "params": { "amount": 15, "category": "食堂", "note": "午饭" } } ] }
```

4. 校验每个调用的插件和动作存在，最多执行 5 个，依次 `runAction(plugin, action, params, 'ai')`，收集 `AiCallResult`（`label` = `插件名 · 动作label`）。
5. 模型输出无法解析为 JSON 时，把原文（截断 300 字）作为 `reply`，`calls` 为空。超时或出错返回 `{ ok: false, reply: '', calls: [], error }`。

### 10.4 一句话生成插件 `POST /api/ai/generate-plugin`

1. 系统提示词 = `prompts/generate.md`（包含第 5 节规范要点、第 6.2 和 6.3 节两个完整示例、图标白名单、输出规则）。用户消息 = `用户需求：<prompt>`。
2. 最多尝试 2 次：`callLLM(json, temperature 0.4, maxTokens 2500, timeout 60000)` → `extractJson` → `normalize` → `validatePlugin`。
   - 校验失败时，把模型上次输出作为 assistant 消息，再追加 user 消息：「上次输出有以下问题：<错误列表>。请只输出修正后的完整 JSON。」
3. `normalize`：`type: 'plugin'`、`version: '1.0.0'`、`author: 'ai'`、`dependsOn: []`；id 转小写短横线（为空时用 `ai-plugin`）；`icon` 不在白名单则改为 `widgets`；`themeColor` 改为 `tertiary`；`size` 非法时改为 `2x1`；缺 `views.wear` 时用 `{ summary: name }`。
4. 成功：`installGeneratedPlugin(def)`，返回 `{ ok: true, plugin, attempts, ms }`。
5. 失败：返回 `{ ok: false, error: 'AI 生成的插件未通过安全校验', details: 错误列表, attempts }`。**不得**把现有模板冒充为 AI 生成结果；前端如实提示并可推荐现有插件。

### 10.5 图标白名单（生成插件只能用这些）

```text
water_drop local_drink restaurant lunch_dining local_cafe menu_book auto_stories translate school
local_library fitness_center directions_run directions_walk self_improvement sports_basketball
bedtime alarm timer schedule event calendar_month checklist task_alt edit_note lightbulb
savings payments account_balance_wallet shopping_cart music_note mood favorite psychology
eco spa pets medication monitor_heart wb_sunny emoji_events star cake casino groups code widgets
```

### 10.6 命令行试跑 `playground.ts`

`npm run ai:try -- "做一个背单词打卡插件"`：调用生成链路的前 3 步（不落盘），打印耗时、尝试次数、校验结果和最终 JSON。用于不启动服务器时打磨提示词。`validatePlugin` 直接从 `server/registry.ts` 导入（需先 `loadAll()` 以便识别 provider）。

---

## 11. 前端规范

### 11.1 视图判定（`web/src/api/client.ts` 导出 `DEVICE`）

- URL 含 `?view=watch` → `watch`：只渲染全屏 `WatchView`。
- URL 含 `?view=mobile`，或屏幕宽度 < 768px → `mobile`：单列看板 + `MobileQuickBar` + 右下角 AI 浮动按钮。
- 其他 → `pc`：顶栏 + 网格看板 + 右下角手表预览（`WatchView mode="mini"`）。

### 11.2 `web/src/api/client.ts`

```ts
export const DEVICE: 'pc' | 'mobile' | 'watch';

export function LiveProvider(props: { children: React.ReactNode }): JSX.Element;
export function useLive(): {
  plugins: PluginsPayload | null;
  state: AppState | null;
  presence: Presence;
  connected: boolean;               // SSE 已连接
  toasts: ActivityItem[];           // 当前显示中的提示（最多 3 条，4 秒自动移除）
  dismissToast(id: string): void;
};

export function runAction(pluginId: string, action: string, params?: Record<string, unknown>): Promise<AppState>;
export function setPreset(presetId: string): Promise<AppState>;
export function setCards(cards: string[]): Promise<AppState>;
export function resetDemo(): Promise<AppState>;
export function aiChat(message: string, history: { role: string; content: string }[]): Promise<ChatResponse>;
export function aiGenerate(prompt: string): Promise<GenerateResponse>;
export function getLanUrls(): Promise<string[]>;
```

- 所有请求自动带 `source: DEVICE`。
- `LiveProvider`：首次 `GET /api/plugins` + `GET /api/state`；然后 `new EventSource('/api/events?device=' + DEVICE)` 监听 4 种事件；收到 `state` 时只接受 `version` 不小于当前的数据。
- **降级**：SSE 断开超过 5 秒时，每 2 秒轮询 `GET /api/state`，SSE 恢复后停止轮询。

### 11.3 `web/src/engine/`（B 负责）

```ts
// template.ts
export function getPath(ctx: unknown, path: string): unknown;
export function resolveValue(tpl: unknown, ctx: Record<string, unknown>): unknown;  // 第 5.2 节规则
export function resolveText(tpl: unknown, ctx: Record<string, unknown>): string;
export function buildContext(plugin: PluginDef, state: AppState): Record<string, unknown>;

// PluginRenderer.tsx
export function PluginRenderer(props: { plugin: PluginDef; isNew?: boolean }): JSX.Element;
```

### 11.4 D 的组件（骨架桩阶段即按此导出）

```ts
// web/src/ai/AiCopilotDrawer.tsx
export default function AiCopilotDrawer(props: { open: boolean; onClose: () => void }): JSX.Element;

// web/src/devices/WatchView.tsx
export default function WatchView(props: { mode: 'full' | 'mini' }): JSX.Element;

// web/src/devices/MobileSyncModal.tsx
export default function MobileSyncModal(props: { open: boolean; onClose: () => void }): JSX.Element;

// web/src/devices/MobileQuickBar.tsx
export default function MobileQuickBar(): JSX.Element;
```

B 在 `App.tsx` 中用 `React.lazy(() => import(...))` + `<Suspense>` + `ErrorBoundary` 挂载这 4 个组件，任何一个出错只显示「该模块暂不可用」。

- **AiCopilotDrawer**：电脑端为右侧 420px 抽屉，手机端全屏。两个标签页：
  - 「对话」：消息气泡；AI 回复下方显示执行结果小标签（✅/❌ + label）；顶部 3 个示例提示词快捷按钮。
  - 「造插件」：输入框 + 生成按钮；等待时每 3 秒轮换进度文字：理解需求 → 设计数据结构 → 搭建界面积木 → 安全校验 → 挂载到所有设备；成功显示「已上线：<名称>」；失败显示原因，并列出未在看板上的现有插件供一键添加。
- **WatchView**：黑色圆形表盘（`full` 时直径 `min(92vmin, 420px)` 居中；`mini` 时 200px 固定在电脑页面右下角，带「Wear OS 预览」标签，可折叠）。逐个显示看板上带 `views.wear` 的插件：图标、名称、`summary`（模板解析）、圆形主按钮（`primaryAction`）；左右点击或滑动切换；底部圆点指示。收到 `toast` 时在表盘上显示 3 秒，`full` 模式调用 `navigator.vibrate?.(200)`。
- **MobileSyncModal**：调用 `getLanUrls()`，用 `qrcode.react` 的 `QRCodeSVG` 显示二维码；提供「手机视图」和「手表视图（`?view=watch`）」两个二维码切换；多个 IP 时可点选。
- **MobileQuickBar**：手机底部固定栏，横向滚动，列出看板插件的 `views.mobile.quickAction`（图标 + 动作 label），点击直接执行。

### 11.5 看板与顶栏（B 负责）

- 顶栏：Logo「CampusCopilot」+ 预设分段按钮 + 「添加卡片」+ 「手机扫码」+ 「AI Copilot」+ 在线状态（绿色圆点 +「3 台设备在线 💻📱⌚」，数量来自 `presence`）+ 隐藏的「重置演示数据」（长按 Logo 2 秒或 URL 带 `?admin`）。
- 网格：宽度 ≥ 1200px 4 列，≥ 768px 2 列，手机 1 列（忽略 size）。`2x1` 占 2 列，`2x2` 占 2 列 2 行。
- 卡片顺序 = `state.layout.cards`；不存在的 id 跳过。
- 「添加卡片」弹出底部面板，列出不在看板上的插件；卡片右上角 ✕ 移除。
- `state.layout.cards` 新出现的 id 以 `isNew` 渲染（弹出 + 发光动效）。
- 插件渲染出错时，该卡片显示「插件加载失败」和错误信息，不影响其他卡片。
