# LifeOS 技术契约 SPEC v1.3

> v1.3（按设计稿修订）：配色改为应用图标的绿 + 琥珀；前端改为 3 个页面（今日生活 / Copilot / 插件）+ 账号面板；手机小组件 2 列；`AiCopilotDrawer`、`MobileQuickBar` 拆分/取消；手表只保留课表、Copilot、提醒 3 页。

> v1.2（参考实现实测后修订）：学校数据改为可替换的「学校包」能力 `campus`；端口变量改名 `API_PORT`；SSE 心跳改为具名 `ping` 事件 + 前端看门狗；`version` 改为从时间戳起步；新增语音转写代理与学校数据导入接口。

> 本文件是 4 人并行开发的唯一契约。TRAE 生成任何代码前必须先读本文件。
> 只有 A（平台核心）可以修改本文件；修改后版本号 +0.1，并在群里通知。

## 1. 项目一句话

LifeOS 是插件化的个人生活主页：每个功能是一份声明式 JSON 插件；后端负责加载插件、保存数据、执行动作、广播实时状态；前端把插件 JSON 渲染成 Material 3 Expressive 卡片，在电脑、手机、手表三种视图中实时同步；AI 可以读取所有插件数据、调用插件动作，并用一句话生成新插件 JSON。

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
  "name": "lifeos-hackathon",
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
    strictPort: true,   // 端口被占时直接报错，不要悄悄换成 5174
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
DEFAULT_SCHOOL=hzau-core
API_PORT=3001
VOICE_ASR_URL=由客户提供的语音转写地址
# DEMO_NOW=2026-12-07T09:20   # 可选：彩排时固定「现在」，让课表/考试倒计时稳定
```

> 后端端口变量**必须叫 `API_PORT`，不能叫 `PORT`**：很多预览工具/托管环境会自动注入 `PORT=5173`，后端会抢走前端端口。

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

| 路径                                                                                                              | 负责人                   | 说明                              |
|:--------------------------------------------------------------------------------------------------------------- |:--------------------- |:------------------------------- |
| `package.json` `tsconfig.json` `.gitignore` `.env.example` `SPEC.md` `shared/`                                  | A                     | 契约与工程配置                         |
| `server/index.ts` `server/registry.ts` `server/store.ts` `server/mutation.ts` `server/bus.ts` `server/voice.ts` | A                     | 平台核心                            |
| `server/campus/**`                                                                                              | A（C 提供字段需求）           | 学校包适配器：由校历和原始数据计算实时字段           |
| `server/ai/**`                                                                                                  | D                     | AI 链路与提示词                       |
| `web/index.html` `web/vite.config.ts` `web/src/api/client.ts`                                                   | A 创建，B 维护             |                                 |
| `web/src/**`（除下面两项）                                                                                             | B                     | 前端底座、主题、渲染引擎、看板                 |
| `web/src/ai/**` `web/src/devices/**`                                                                            | D                     | Copilot 页 / 面板、造插件卡、问问输入条、手表、扫码 |
| `plugins/*.json` `presets/*.json`                                                                               | C                     | 只写 JSON                         |
| `docs/**`                                                                                                       | D（`docs/slides/` 归 C） | 文档、路演                           |

**骨架桩**：A 在骨架阶段创建以下文件的最小可运行版本（只有正确的导出名和「待实现」占位），之后归 D 填充：

- `server/ai/router.ts`：默认导出一个 Express Router，`POST /chat` 与 `POST /generate-plugin` 暂时返回 `{ ok: false, error: "AI 功能开发中" }`。
- `web/src/ai/CopilotPanel.tsx`、`web/src/ai/PluginGenerator.tsx`、`web/src/ai/AskBar.tsx`、`web/src/devices/WatchView.tsx`、`web/src/devices/MobileSyncModal.tsx`：按第 11.4 节的 props 导出组件，渲染占位文字。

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
```

---

## 5. 插件 JSON 规范

### 5.1 文件与命名

- 内置插件：`plugins/<id>.plugin.json`；依赖包：`plugins/<id>.provider.json`；AI 生成：`plugins/generated/<id>.plugin.json`。
- `id` 必须与文件名前缀一致，只能用小写字母、数字、短横线。
- `initialData` 既是初始数据，也是数据结构说明。**数组里需要被勾选/定位的元素必须带字符串 `id`**。
- Provider 没有 `views`，可以没有 `actions`；它的数据供依赖它的插件在模板里读取。
- **能力绑定**：provider 用 `provides: "campus"` 声明自己提供的能力；插件写 `dependsOn: ["campus"]`，模板里用 `{{campus.字段}}`。当前用哪个 provider 由 `state.layout.bindings.campus` 决定，换学校 = `POST /api/layout { bindings: { campus: "<另一所学校的 id>" } }`，插件一行不改。

### 5.2 模板 `{{path}}`

- 渲染一个插件时的上下文 = 该插件自己的数据（顶层字段）+ 每个依赖的数据（以 `dependsOn` 里写的名字为键；写能力名时取 `bindings` 指向的 provider）。
- `path` 用 `.` 分隔，支持数组下标和 `.length`：`{{todayMl}}`、`{{items.length}}`、`{{campus.gpa}}`、`{{campus.todayCourses.0.title}}`。
- 字符串**整串**就是一个 `{{x}}` 时返回原始值（数字、数组）；否则做字符串替换。找不到的值显示为 `—`。
- `list.source`、`chart.source` 写的是**路径本身**，不带花括号：`"source": "campus.todayCourses"`。

### 5.3 动作参数与表达式

执行动作时，先用 `ActionDef.params` 的 `default` 补齐缺省参数，再按 `type` 转换（`number` → `Number()`）。mutation 里的字符串值支持以下表达式（**必须是整个字符串**，不支持拼接）：

| 表达式            | 结果                                             |
|:-------------- |:---------------------------------------------- |
| `$params.<名>`  | 本次调用的参数                                        |
| `$now`         | 当前时间 `HH:mm`                                   |
| `$today`       | 当前日期 `YYYY-MM-DD`                              |
| `$nowMs`       | 当前时间戳（毫秒，用于倒计时起点）                              |
| `$pick.<数组字段>` | 从本插件数据的该数组里随机取一个元素                             |
| `$data.<字段>`   | 本插件当前数据的字段值（读取的是本次 `set` / `increment` 执行之后的值） |
| 其他字符串、数字、布尔    | 原样写入                                           |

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

### 5.5 七种 UI 积木（`views.card.blocks`）

| type            | 必填                         | 可选                                                                                               | 渲染                                                                                                       |
|:--------------- |:-------------------------- |:------------------------------------------------------------------------------------------------ |:-------------------------------------------------------------------------------------------------------- |
| `metric`        | `label` `value`            | `sub` `icon`                                                                                     | 小标签 + 超大数字/文字 + 副标题，均支持模板                                                                                |
| `countdown`     | `minutes`                  | `startedAt` `running` `label` `doneText`                                                         | 大号倒计时。`minutes` 为总分钟数；`running` 为真且 `startedAt` 为毫秒时间戳时按剩余时间实时递减，归零显示 `doneText`（默认「时间到」）；未运行且未开始时显示完整时长 |
| `progress`      | `current` `max`            | `label`                                                                                          | 胶囊进度条，右侧显示百分比，超过 100% 封顶                                                                                 |
| `list`          | `source`                   | `titleField` `subField` `badgeField` `doneField` `itemAction` `limit`(默认5) `reverse` `emptyText` | 列表。元素是字符串时直接显示；`doneField` 为真时显示勾选态 + 删除线；有 `itemAction` 时点击元素调用该动作并传 `{ id: item.id }`                  |
| `form`          | `action` `fields`          | `submitLabel`                                                                                    | 行内表单；`number` 字段转数字；第一个字段为空时不提交；提交后清空                                                                    |
| `chart`         | `source` `xField` `yField` | `chartType`(`bar`默认/`line`) `limit`(默认7)                                                         | 纯 SVG 小图，不使用任何图表库                                                                                        |
| `action_button` | `action` `label`           | `params` `variant`(`filled`默认/`tonal`)                                                           | 胶囊按钮，调用动作；**连续多个按钮横向排成一行**                                                                               |

卡片尺寸 `size`：`1x1`、`2x1`（默认）、`2x2`。

---

## 6. 示例插件（C 照此格式编写其余插件；AI 生成提示词也引用这些示例）

### 6.1 学校包（Provider）：`plugins/hzau-core.provider.json`

**一所学校 = 一个可载入的学校包**。只用 5 类数据：**校历、课表、成绩、考试、体育**。字段与「日在狮山」客户端一致；学生个人数据（课表/成绩/考试/体育）**可以做模拟统一身份认证登录**，学校包自带同结构的演示数据，真实数据由学生本人在官方页面登录后通过 `POST /api/providers/:id/import` 导入。

```json
{
  "id": "hzau-core", "version": "1.0.0", "type": "provider",
  "provides": "campus", "adapter": "campus",
  "name": "华中农业大学",
  "description": "华农学校数据包：课表、成绩、考试、体育、校历。个人数据由学生本人导入，当前为同结构演示数据",
  "icon": "school",
  "initialData": {
    "calendar": { "termLabel": "2026–2027 学年 第 1 学期", "teachingStart": "2026-08-31", "weeks": 20,
                  "source": "https://bksy.hzau.edu.cn/info/1120/12624.htm" },
    "periods": [["08:00","08:45"], ["08:55","09:40"], ["10:00","10:45"], ["10:55","11:40"],
                ["14:30","15:15"], ["15:25","16:10"], ["16:30","17:15"], ["17:25","18:10"],
                ["19:00","19:45"], ["19:50","20:35"], ["20:40","21:25"], ["21:30","22:15"]],
    "courses": [
      { "id": "c1", "name": "概率论与数理统计", "room": "四教 A205", "teacher": "王老师",
        "day": 1, "start": 1, "length": 2, "weeks": [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16],
        "credit": 3, "assessment": "考试" }
    ],
    "scores": [ { "id": "s1", "name": "高等数学 A（上）", "value": "94", "credit": 5, "gpa": 4.4, "category": "必修" } ],
    "exams":  [ { "id": "e1", "course": "概率论与数理统计", "name": "期末考试",
                  "time": "2027-01-05 09:00-11:00", "room": "四教 A205", "seat": "18" } ],
    "sports": { "courses": [ { "id": "p1", "year": "2026-2027", "semester": 1, "course": "体育（羽毛球）",
                               "termScore": "", "termGrade": "待录入",
                               "items": [ { "name": "专项技能", "result": "正手高远球 18 个", "score": "88" } ] } ],
                "running": { "count": 18, "target": 30 } }
  }
}
```

字段约定：`day` 1–7（周一=1）；`start`/`length` 是节次；`weeks` 为上课周（空数组=每周）；`gpa` 缺失的成绩不计入绩点（不当 0）；`exams.time` 格式 `YYYY-MM-DD HH:mm-HH:mm`，时间未定时写 `"时间待公布"`。演示数据写 8–10 门课、6–8 门成绩、3–4 场考试，**周一到周五每天至少一节**，否则演示当天可能是空的。

**适配器 `server/campus/derive.ts`（A 实现）**：`getState()` 返回 provider 数据时，按 `adapter` 名调用 `deriveCampus(data, now)`，把下表字段合并进去（原始字段保留）。插件只读这些派生字段，不自己算日期。

| 派生字段                                                                      | 含义                                                                                                               |
|:------------------------------------------------------------------------- |:---------------------------------------------------------------------------------------------------------------- |
| `week` `weekLabel` `dateLabel`                                            | 由 `teachingStart` 算出的教学周；`"第 14 周 · 周六"`；假期显示 `"假期中 · 周X"`                                                       |
| `courseDayLabel` `todayCourses` `todayCount` `nextCourseText`             | 今天还有没上完的课就显示今天，否则显示**下一个有课的日子**（`明天`/`周一`…）；元素 `{ id, title, time, room, teacher, status }`，status 为 已结束/进行中/未开始 |
| `gpa` `totalCredits`                                                      | 学分加权绩点（两位小数）；总学分                                                                                                 |
| `upcomingExams` `examCount` `nextExamText`                                | 未结束的考试按时间排序，带 `countdown`：`还有 N 天`/`今天`/`进行中`/`时间待公布`                                                            |
| `sportsCourse` `sportsScore` `sportsItems` `runningCount` `runningTarget` | 最近一门体育课、总评（`termScore` 或 `termGrade`）、各项目；环湖跑次数/目标                                                               |

- 派生字段随时间变化：后端每 60 秒比较一次，有变化就广播 `state`。
- 第二所学校（如 `demo-univ-core.provider.json`，名称「示例大学」）用同样 schema，即可证明「换学校只换数据包」。
- 彩排时设置 `DEMO_NOW` 固定时间；路演若在周日，课表卡会显示「周一的课」，这是正确行为。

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

校园插件一律 `dependsOn: ["campus"]`，只读第 6.1 节的派生字段，**id 以 `campus-` 开头，不写学校名**（换学校时插件不变）。

| id                 | 要点                                                                                                                                                                                                                                     |
|:------------------ |:-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `campus-schedule`  | metric `"{{campus.courseDayLabel}}的课 · {{campus.weekLabel}}"` / `"{{campus.todayCount}} 节"`；list 读 `campus.todayCourses`（badge 为 room）；动作 `endClass`（「模拟下课」）`set lastClassEnd: "$now"` 并 `emits: "schedule.class_ended"`；`size: "2x2"` |
| `campus-exams`     | metric `"{{campus.examCount}} 场"`，sub `"最近：{{campus.nextExamText}}"`；list 读 `campus.upcomingExams`（title=course、sub=time、badge=countdown）；无动作                                                                                          |
| `campus-grades`    | metric 显示 `campus.gpa`，sub `"已修 {{campus.totalCredits}} 学分"`；chart(bar) 与 list 读 `campus.scores`（xField name、yField value）；无动作；`size: "2x2"`                                                                                           |
| `campus-sports`    | metric `campus.sportsScore`（label 为 sportsCourse）；progress `runningCount/runningTarget`；list 读 `campus.sportsItems`                                                                                                                    |
| `expense`          | 数据 `monthTotal`、`budget`、`records`；动作 `addExpense`（`amount` 数字、`category` 字符串、`note` 字符串），`increment monthTotal` + `append records`（含 `date: "$today"`）；form 的 category 用 select（食堂/超市/交通/学习/娱乐）                                       |
| `canteen-roulette` | 数据 `options`（食堂/窗口名，**不确定是否真实存在就用通用名**，如「一食堂 · 热干面」）、`today`、`history`；动作 `spin`：`set today = "$pick.options"`，`append history { name: "$data.today", time: "$now" }`                                                                  |

---

## 7. 预设 `presets/*.json`

```json
{ "id": "minimal-life", "name": "极简生活", "description": "只保留喝水和待办", "icon": "spa",
  "plugins": ["water-tracker", "todo"] }
```

```json
{ "id": "hzau-student", "name": "华农学霸日常", "description": "华农课表、成绩绩点、待办、记账与饮水", "icon": "school",
  "plugins": ["campus-schedule", "campus-exams", "campus-grades", "campus-sports", "todo", "expense", "water-tracker", "canteen-roulette"] }
```

预设中引用了不存在的插件时跳过并在 `errors` 中提示，不报错退出。

---

## 8. 视觉规范：Material 3 Expressive（`web/src/styles/m3-theme.css`）

**设计稿是准绳**：[Campus Copilot 界面设计](https://claude.ai/artifact/WZwkChu2f3L2mkCZU5QzVH)（6 个画面：手机今日生活 / Copilot / 插件 / 账号与设置、平板电脑 Web、Wear OS 手表）。现场只使用设计稿的**截图**和本节文字，不复制设计稿的源码。

配色取自应用图标：深绿主色、薄荷绿容器色、图标箭头的琥珀色作 AI 强调色。所有颜色只通过 CSS 变量使用，组件中不写死色值。

```css
:root {
  --md-primary: #24624F;            --md-on-primary: #FFFFFF;
  --md-primary-container: #B7EED6;  --md-on-primary-container: #002117;
  --md-secondary: #3F6656;          --md-on-secondary: #FFFFFF;
  --md-secondary-container: #D3EDE1; --md-on-secondary-container: #0B3A2C;
  --md-tertiary: #8A5A00;           --md-on-tertiary: #FFFFFF;      /* AI 与「考试」等强调 */
  --md-tertiary-container: #FFDDB0; --md-on-tertiary-container: #2C1800;
  --md-error: #BA1A1A;              --md-error-container: #FFDAD6;
  --md-warning-container: #FFDDB0;  --md-on-warning-container: #2C1800;  /* 离线提示 */
  --md-surface: #F5FAF6;
  --md-surface-container-lowest: #FFFFFF;
  --md-surface-container-low: #EFF5F1;
  --md-surface-container: #E9EFEB;
  --md-surface-container-high: #E3EAE5;
  --md-surface-container-highest: #DDE4DF;
  --md-on-surface: #171D1A;         --md-on-surface-variant: #3F4945;
  --md-outline: #6F7975;            --md-outline-variant: #BFC9C3;
  --md-inverse-surface: #2C322F;    --md-inverse-on-surface: #ECF2EE;

  --md-radius-hero: 32px;  --md-radius-card: 28px;  --md-radius-inner: 16px;  --md-radius-full: 999px;
  --md-spring: cubic-bezier(0.34, 1.56, 0.64, 1);      /* 回弹 */
  --md-emphasized: cubic-bezier(0.2, 0, 0, 1);
  --md-font: "MiSans", "HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
}
```

字体用系统中文字体（上面的 `--md-font`），**不要引用 Google Fonts**（国内经常加载失败）。

- **大标题**：页面标题（日期「12月6日 周日」、「插件」）30px / 900 字重；下面一行 14px `on-surface-variant`（「第 14 周 · 华中农业大学」，来自 `campus.weekLabel`）。
- **主卡（今日课程）**：`primary-container` 底、圆角 32px、内边距 20px；课程行是浅一级的圆角 16px 小条（时间加粗 · 课程名 · 教室）。
- **小组件卡**：`surface-container-lowest`（白）底、圆角 28px、内边距 16px、无描边；头部 = 18px 图标 + 13px 插件名；数字 26–30px / 900 字重，单位 13px。`themeColor: tertiary` 的卡用 `tertiary-container` 底，并把左下角圆角改成 8px（Expressive 的不对称形状）。
- **按钮**：胶囊形；`filled` 用 primary，`tonal` 用 secondary-container；按下 `scale(0.96)`，用 `--md-spring` 300ms 回弹。触控区域不小于 44px。
- **进度条**：高 8px 胶囊，轨道 `surface-container-highest`，填充 primary（tertiary 卡用 tertiary）。
- **导航**：手机底部导航栏高 80px，`surface-container` 底；选中项是 64×32 的 `primary-container` 胶囊 + 实心图标 + 700 字重标签。宽屏左侧导航栏宽 96px，样式相同。
- **同步胶囊**（头像左边）：在线 = `secondary-container` 底 + `cloud_done` 图标 +「已同步 · N」（N = 在线设备数）；断线 = `warning-container` 底 + `cloud_off` +「离线 · 已缓存」。
- **Copilot 标志**：琥珀色 + 薄荷色两层「不规则圆」（`border-radius` 四角不同），思考时缓慢旋转变形（`@keyframes` 3 秒一圈），下方三个跳动小点 +「正在思考」。
- **对话气泡**：用户 = primary 底白字，圆角 24px（右下 6px）；AI = 白底（左下 6px）；执行结果用 `secondary-container` 小胶囊「✓ 插件名 · 动作」，失败用 `error-container`「✕ …」。
- **新卡片出现**：从 `scale(0.85)`、透明度 0 弹到 1（500ms `--md-spring`），并加 3 秒 primary 色外发光。
- **AI 生成的插件**：卡片头部显示琥珀色「AI」小标签，主题色强制为 tertiary。
- **Toast**：底部导航上方居中的 inverse-surface 胶囊，左侧为来源设备图标（Material Symbols：`computer` / `smartphone` / `watch` / `auto_awesome` / `notifications`）；4 秒后消失；有 `suggestAction` 时右侧显示一个按钮。
- **手表**：纯黑圆形表盘，顶部时间 + 绿色同步小圆点；主按钮用 `#7DDBB5` 底深色字（黑底上更醒目）。
- **页面背景**：`--md-surface`。

---

## 9. 后端接口

### 9.1 REST

所有响应为 JSON。失败统一 HTTP 400 + `{ ok: false, error }`。

| 方法   | 路径                                 | 请求体                                                                                            | 响应                                                                                                    |
|:---- |:---------------------------------- |:---------------------------------------------------------------------------------------------- |:----------------------------------------------------------------------------------------------------- |
| GET  | `/api/health`                      | —                                                                                              | `{ ok: true }`                                                                                        |
| GET  | `/api/plugins`                     | —                                                                                              | `PluginsPayload`                                                                                      |
| GET  | `/api/state`                       | —                                                                                              | `AppState`                                                                                            |
| POST | `/api/plugins/:id/actions/:action` | `{ params?: {}, source?: Device }`                                                             | `{ ok: true, state: AppState }`                                                                       |
| POST | `/api/layout`                      | `{ presetId }`、`{ cards: string[] }` 或 `{ bindings: { campus: "<provider id>" } }`，可带 `source` | `{ ok: true, state }`；bindings 指向的 provider 必须 `provides` 该能力                                         |
| POST | `/api/providers/:id/import`        | `{ data: { courses?, scores?, exams?, sports?, calendar?, periods? } }`                        | `{ ok: true, state }`；只允许覆盖 `initialData` 里已有的顶层字段，其他字段报错                                             |
| POST | `/api/voice/asr`                   | `{ audio: base64, format: "wav" }`                                                             | `{ ok: true, text }`；后端转发到 `VOICE_ASR_URL`（请求体 `{audio, format}` → `{text}`），20 秒超时，音频上限 4MB          |
| POST | `/api/reset`                       | —                                                                                              | `{ ok: true, state }`。删除 `plugins/generated/*.json`，重载插件，按 `initialData` 重建全部数据，布局回到 `DEFAULT_PRESET` |
| GET  | `/api/lan`                         | —                                                                                              | `{ urls: ["http://192.168.x.x:5173", ...] }`，列出所有非内部 IPv4                                             |
| POST | `/api/ai/chat`                     | `{ message, history?: {role,content}[], source?, stream? }`                                    | `ChatResponse`（第 10 节）；`stream: true` 时改为 SSE（10.3.1）                                                 |
| POST | `/api/ai/generate-plugin`          | `{ prompt, source?, stream? }`                                                                 | `GenerateResponse`（第 10 节）；`stream: true` 时改为 SSE（10.4）                                               |
| GET  | `/api/ai/status`                   | —                                                                                              | `{ ok: true, configured: boolean, model: string }`（只返回模型名，**绝不返回 API Key**；D 实现，P1）                   |

### 9.2 SSE：`GET /api/events?device=pc|mobile|watch`

- 响应头：`Content-Type: text/event-stream`、`Cache-Control: no-cache`、`Connection: keep-alive`，并立即 `flushHeaders()`。
- 连接建立后立即依次发送 `plugins`、`state`、`presence`。
- **每 10 秒发送具名事件 `event: ping`**（不是注释行）。原因：后端重启后，经过 Vite 代理的旧连接可能「看起来连着但永远收不到数据」，前端要靠 ping 判断连接已死（见第 11.2 节看门狗）。
- 事件名与数据：

| event      | data                           |
|:---------- |:------------------------------ |
| `state`    | 完整 `AppState`                  |
| `plugins`  | 完整 `PluginsPayload`（插件增删改、重置时） |
| `toast`    | 一条 `ActivityItem`              |
| `presence` | `Presence`（有设备连接或断开时）          |
| `ping`     | 时间戳（每 10 秒）                    |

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
export function setLayout(input: { presetId?: string; cards?: string[]; bindings?: Record<string, string> }, source?: Device): AppState;
export function importProviderData(providerId: string, patch: Record<string, unknown>, source?: Device): AppState;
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
export function broadcast(event: 'state' | 'plugins' | 'toast' | 'presence' | 'ping', payload: unknown): void;

// server/campus/index.ts
export function withDerived(def: PluginDef | undefined, data: Record<string, any>, now: Date): Record<string, any>;

// server/voice.ts
export function transcribe(audio: string, format: string): Promise<string>;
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
2. `dependsOn` 中每一项必须是某个已加载 provider 的 `provides` 能力名，或已加载的 provider id。
3. 每个 action：`name` 唯一且为英文字母开头；`label` 非空；`mutation` 只含 4 种操作；`increment` 的目标字段在 `initialData` 中不存在或为数字；`append` / `toggleItem` 的目标字段在 `initialData` 中为数组。
4. `type: 'plugin'` 必须有 `views.card.blocks`（1–6 个），每个 block 的 `type` 属于已支持的积木类型之一且必填字段齐全。
5. block 中引用的 `action`、`itemAction`，以及 `views.mobile.quickAction`、`views.wear.primaryAction`，都必须是本插件已定义的动作。
6. `list` / `chart` 的 `source` 路径在本插件数据或依赖数据（**含适配器派生字段**，如 `campus.todayCourses`）中能找到数组。

错误信息示例：`"views.card.blocks[2]：action \"addWatr\" 未在 actions 中定义"`。

---

## 10. AI 链路规范（`server/ai/`，D 负责）

### 10.1 模型调用 `llm.ts`

```ts
export async function callLLM(
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[],
  opts?: { json?: boolean; temperature?: number; maxTokens?: number; timeoutMs?: number }
): Promise<string>;

// 流式版本：按增量片段产出文本，JSON 模式降级逻辑与 callLLM 一致
export async function* callLLMStream(
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[],
  opts?: { json?: boolean; temperature?: number; maxTokens?: number; timeoutMs?: number }
): AsyncGenerator<string>;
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
   - 数据摘要：看板插件的数据 + 依赖数据（用 `getState()` 里**已含派生字段**的数据，以 `campus` 这样的依赖名为键，模型才能回答「明天几点上课」「离考试还有几天」），数组只保留前 8 条，总长度不超过 6000 字符。
   - 只允许调用**看板上**插件的动作；provider 没有动作。
2. 带上最近 6 条 `history`。
3. 要求模型**只输出**：

```json
{ "reply": "给用户的简短中文回复", "calls": [ { "plugin": "expense", "action": "addExpense", "params": { "amount": 15, "category": "食堂", "note": "午饭" } } ] }
```

4. 校验每个调用的插件和动作存在，最多执行 5 个，依次 `runAction(plugin, action, params, 'ai')`，收集 `AiCallResult`（`label` = `插件名 · 动作label`）。
5. 模型输出无法解析为 JSON 时，把原文（截断 300 字）作为 `reply`，`calls` 为空。超时或出错返回 `{ ok: false, reply: '', calls: [], error }`。

#### 10.3.1 流式返回（可选）

请求体带 `stream: true` 时，响应改为 `text/event-stream; charset=utf-8`，逐条发送 `event: <name>\ndata: <JSON>\n\n`。不带 `stream` 时仍返回上面的完整 `ChatResponse`。

| event    | data                           | 说明                                        |
|:-------- |:------------------------------ |:----------------------------------------- |
| `delta`  | `{ "text": "新增的回复文字" }`        | 从 JSON 的 `reply` 字段增量解析，只推文字，不推原始 JSON 片段 |
| `status` | `{ "text": "正在执行动作…" }`        | 阶段提示                                      |
| `call`   | `{ "call": AiCallResult }`     | 每执行完一个动作立即推送                              |
| `done`   | `{ "response": ChatResponse }` | 最终完整结果，字段与普通返回一致                          |
| `error`  | `{ "error": "中文说明" }`          | 模型调用失败                                    |

注意：SSE 断开检测必须监听 `res.on('close')`，不能监听 `req.on('close')`——POST 请求体读完后 `req` 会触发 `close`，会被误判为客户端断开。

### 10.4 一句话生成插件 `POST /api/ai/generate-plugin`

1. 系统提示词 = `prompts/generate.md`（包含第 5 节规范要点、第 6.2 和 6.3 节两个完整示例、图标白名单、输出规则）。用户消息 = `用户需求：<prompt>`。
2. 最多尝试 2 次：`callLLMStream(json, temperature 0.4, maxTokens 2500, timeout 60000)` → `extractJson` → `normalize` → `validatePlugin`（非流式调用时由 `generatePlugin` 汇总流式结果返回）。
   - 校验失败时，把模型上次输出作为 assistant 消息，再追加 user 消息：「上次输出有以下问题：<错误列表>。请只输出修正后的完整 JSON。」
   - 请求体带 `stream: true` 时按阶段返回 SSE：`status`（阶段提示）、`progress`（`{chars}` 已接收字符数）、`done`（`{response: GenerateResponse}`）、`error`（`{error}`）；不带时返回完整 `GenerateResponse`。
3. `normalize`：`type: 'plugin'`、`version: '1.0.0'`、`author: 'ai'`、`dependsOn: []`，删除 `provides` / `adapter`（AI 只能生成普通插件）；id 转小写短横线（为空时用 `ai-plugin`）；`icon` 不在白名单则改为 `widgets`；`themeColor` 改为 `tertiary`；`size` 非法时改为 `2x1`；缺 `views.wear` 时用 `{ summary: name }`。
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

### 11.1 视图判定与页面结构（`web/src/api/client.ts` 导出 `DEVICE`）

- URL 含 `?view=watch` → `watch`：只渲染全屏 `WatchView`。
- URL 含 `?view=mobile`，或屏幕宽度 < 768px → `mobile`；其他 → `pc`。
- 应用只有 **3 个页面**，用 URL hash 切换：`#today`（默认，今日生活）、`#copilot`、`#plugins`。头像打开 `AccountSheet`（底部面板 / 宽屏为右上角弹出）。
- **mobile**：顶部标题区 + 页面内容 + 底部导航栏（今日生活 / Copilot / 插件）。今日页在导航栏上方悬浮「问问 Copilot」输入条（`AskBar`）。
- **pc / 平板**：左侧 96px 导航栏（应用图标 + 3 个入口）+ 页面内容；宽度 ≥ 1200px 时右侧常驻 360px 的 Copilot 面板（`CopilotPanel layout="side"`），此时 `#copilot` 等同于聚焦这个面板。右下角保留手表预览（`WatchView mode="mini"`，P1）。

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
export function setSchool(providerId: string): Promise<AppState>;   // POST /api/layout { bindings: { campus } }
export function transcribe(audioBase64: string): Promise<string>;  // POST /api/voice/asr
export function resetDemo(): Promise<AppState>;
export function aiChat(message: string, history: { role: string; content: string }[]): Promise<ChatResponse>;
export function aiGenerate(prompt: string): Promise<GenerateResponse>;
export function getLanUrls(): Promise<string[]>;
```

- 所有请求自动带 `source: DEVICE`。
- `LiveProvider`：首次 `GET /api/plugins` + `GET /api/state`；然后 `new EventSource('/api/events?device=' + DEVICE)` 监听 4 种事件；收到 `state` 时只接受 `version` 不小于当前的数据。
- **看门狗**：任何 SSE 事件（含 `ping`）都刷新「最后收到时间」；超过 25 秒没收到就 `close()` 并重新 `new EventSource`。
- **降级**：SSE 未连接或超过 15 秒没消息时，每 2 秒轮询 `GET /api/state`，SSE 恢复后停止轮询。
- 为什么 `version` 从 `Date.now()` 起步：如果从 1 开始，重置或重启后新状态的 version 比前端记住的小，所有设备都会把新状态当成过期数据丢掉。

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
// web/src/ai/CopilotPanel.tsx   Copilot 页（手机）/ 右侧面板（宽屏）
export default function CopilotPanel(props: { layout: 'page' | 'side'; initialText?: string }): JSX.Element;

// web/src/ai/PluginGenerator.tsx  插件页顶部「让 Copilot 生成你心仪的插件」卡片
export default function PluginGenerator(): JSX.Element;

// web/src/ai/AskBar.tsx           手机今日页底部「问问 Copilot」输入条；提交后跳到 #copilot 并带上文字
export default function AskBar(props: { onSubmit: (text: string) => void }): JSX.Element;

// web/src/devices/WatchView.tsx
export default function WatchView(props: { mode: 'full' | 'mini' }): JSX.Element;

// web/src/devices/MobileSyncModal.tsx
export default function MobileSyncModal(props: { open: boolean; onClose: () => void }): JSX.Element;
```

B 在 `App.tsx` 中用 `React.lazy(() => import(...))` + `<Suspense>` + `ErrorBoundary` 挂载这些组件，任何一个出错只显示「该模块暂不可用」。（v1.2 的 `AiCopilotDrawer`、`MobileQuickBar` 已取消：前者拆成 `CopilotPanel` + `PluginGenerator`，后者由小组件卡上的按钮和 `AskBar` 代替。）

- **CopilotPanel**：顶部 Copilot 标志（思考时播放动画，见第 8 节）；对话气泡与执行结果小胶囊；输入框上方 3 个常用问题（「我明天几点上课？」「离考试还有几天？」「帮我决定中午吃什么」）；输入框 + 麦克风（P2，只在 `navigator.mediaDevices` 存在时显示）+ 发送。对话历史放在组件 state，发送时带最近 6 条。
- **PluginGenerator**：标题「让 Copilot 生成你心仪的插件」+ 输入框 + 「生成」按钮 + 一行说明「只生成声明式配置，经过安全校验后才会上线到所有设备」；等待时每 3 秒轮换进度文字：理解需求 → 设计数据结构 → 搭建界面积木 → 安全校验 → 挂载到所有设备；成功显示「已上线：<名称>」；失败如实显示原因。
- **AskBar**：圆角 28px 的输入条，左侧琥珀色 `auto_awesome` 图标，占位文字「问问 Copilot：帮我记一笔…」，右侧圆形麦克风按钮（手机用 http 访问时浏览器不给录音权限，此按钮只是聚焦输入框，让用户用输入法的语音键）。
- **WatchView**：黑色圆形表盘（`full` 时直径 `min(92vmin, 420px)` 居中；`mini` 时 200px 固定在电脑页面右下角，可折叠）。**只有 3 页**，左右滑动或点击切换，底部圆点指示：
  1. **课表**：`campus.courseDayLabel` +「下一节」开始时间（大字）+ 课程名 + 教室 +「共 N 节课」。
  2. **Copilot**：最近一条 `source === 'ai'` 的活动文字（任何设备上问 AI 都会出现）+「常用」胶囊按钮：看板上第一个有 `views.wear.primaryAction` 的插件的动作（如「喝一杯」），点击直接执行。
  3. **提醒**：最近一条 `kind === 'notify'` 的活动；有 `suggestAction` 时显示主按钮（如「喝一杯」）和「稍后」。
  - 收到新 `toast` 时自动跳到「提醒」页 3 秒，`full` 模式调用 `navigator.vibrate?.(200)`。顶部显示 HH:mm 和同步小圆点（`connected` 为绿，否则琥珀）。
- **MobileSyncModal**：调用 `getLanUrls()`，用 `qrcode.react` 的 `QRCodeSVG` 显示二维码；提供「手机视图」和「手表视图（`?view=watch`）」两个二维码切换；多个 IP 时可点选。

### 11.5 页面外壳、今日页、插件页、账号面板（B 负责）

- **外壳 `AppShell`**：按第 11.1 节渲染底部导航栏或左侧导航栏；切换页面只改 hash。
- **页头 `PageHeader`**：今日页标题 = `campus.dateLabel`（如「12月6日 周日」），副标题 = `campus.weekLabel` + 学校名；插件页标题「插件」。右侧 = 同步胶囊（第 8 节）+ 头像按钮（打开 `AccountSheet`）。没有学校包时副标题省略。
- **今日页 `TodayPage`**：
  - 看板上有 `campus-schedule` 时，它渲染为**主卡**（排在最前、整行宽，第 8 节样式）；其余卡片按 `state.layout.cards` 顺序进入「小组件」网格。
  - 网格：手机 2 列，`1x1` 占 1 列，`2x1`/`2x2` 占 2 列；≥ 768px 4 列，`2x1` 占 2 列，`2x2` 占 2 列 2 行。不存在的 id 跳过。
  - 「小组件」标题右侧「添加」按钮 → 跳到 `#plugins`。
  - `state.layout.cards` 新出现的 id 以 `isNew` 渲染（弹出 + 发光动效）；卡片渲染出错时只该卡显示「插件加载失败」。
  - 「查看课表」按钮：P2（打开本周课表）；P0/P1 不显示。
- **插件页 `PluginsPage`**：从上到下 ①「主页模板」：预设分段按钮（「极简生活」「华农学霸日常」…，调用 `setPreset`，当前预设高亮）；② `<PluginGenerator/>`（D 的组件）；③「学校数据」卡：当前学校名 +「校历 · 课表 · 成绩 · 考试 · 体育」+「更换学校」（有 2 个以上学校包时显示，调用 `setSchool`）；④「已安装 · N」：两列小卡（图标 + 名称 + 右侧状态），在今日页上的显示实心 `check_circle`，点击移出今日页；不在的显示 `add_circle`，点击加入（都用 `setCards`）；AI 生成的插件小卡用 `tertiary-container` 底 +「AI」标签；⑤「推荐」：P2。
- **账号面板 `AccountSheet`**（P1）：手机为底部面板，宽屏为右上角弹出卡片。三块：
  1. 学校账号：当前学校（「更换」）、个人数据（「在学校官方页面登录后导入」，按钮「重新导入」P2）。
  2. 同步与设备：电脑 / 手机 / 手表三行，在线状态来自 `presence`；按钮「扫码连接新设备」打开 `MobileSyncModal`。
  3. AI 模型：`GET /api/ai/status` 返回的模型名和是否已配置；说明「API Key 只保存在电脑端，这里不显示也不能填写」。「测试连接」P2。
- **隐藏的「重置演示数据」**：长按页头标题 2 秒或 URL 带 `?admin`。
- **Toast**：见第 8 节，`ToastHost` 由 B 实现。

---

## 12. 已知坑（参考实现踩过，TRAE 生成代码时容易再犯）

| 现象                                          | 原因                                                 | 正确写法                                                    |
|:------------------------------------------- |:-------------------------------------------------- |:------------------------------------------------------- |
| 前端跑到了 5174，手机扫码打不开                          | 环境注入了 `PORT=5173`，后端占了 5173                        | 后端只读 `API_PORT`；Vite `strictPort: true`                 |
| 重置演示后所有设备不刷新                                | `version` 从 1 重新开始，前端当成旧数据丢弃                       | `version: Date.now()` 起步                                |
| 后端重启后页面显示「已连接」但不再同步                         | 经代理的 SSE 旧连接变成僵尸                                   | 具名 `ping` + 25 秒看门狗重连 + 轮询兜底                            |
| 点麦克风后再点停止报错                                 | `setState(stopFn)` 会把函数当成更新函数执行                    | `setRec(() => stopFn)`                                  |
| `strict: false` 下 `if (!r.ok) r.error` 报类型错 | 关闭严格模式后联合类型不会自动收窄                                  | `(r as Extract<GenerateResponse, { ok: false }>).error` |
| 手机上麦克风按钮无效                                  | 浏览器只在 https 或 localhost 允许录音，手机用 `http://局域网IP` 访问 | 手机端隐藏麦克风按钮，提示用输入法的语音键；电脑端（localhost）可用                  |
| 语音转写要等 3–11 秒                               | 外部转写服务耗时                                           | 录音时显示「正在识别…」，不要阻塞其他操作                                   |
| 周日演示课表显示「周一的课」                              | 今天没课时显示下一个上课日                                      | 正常行为；需要固定画面时用 `DEMO_NOW`                                |
