# LifeOS（CampusCopilot）项目规则（TRAE 自动读取）

> 生成或修改任何文件前，必须先阅读并严格遵守仓库根目录下的 `SPEC.md`。

## 1. 核心硬约束

1. **契约优先**：所有目录结构、类型定义（`shared/types.ts`）、插件 JSON 规范、前后端接口路径、SSE 事件格式与导出函数签名，均以 `SPEC.md` 为唯一标准；不得擅自改名或变更数据结构。
2. **禁止安装新包**：只允许使用 `SPEC.md` 第 2 节列出的 18 个依赖（Express 4、React 19、Vite 6、Tailwind CSS 4、openai 4 等）。**禁止运行 `npm install <新包>`，禁止向 `package.json` 添加或升级依赖**。
3. **禁止动态执行代码**：插件只能是声明式 JSON，**严禁使用 `eval`、`new Function`** 或任何动态执行插件字符串的逻辑。
4. **中文界面与错误处理**：
   - 所有面向用户的提示、标签、报错信息统一使用**简体中文**。
   - 任何后端接口出错都必须返回 `{ ok: false, error: "中文说明" }`，不得让单个请求或单个坏插件 JSON 导致服务器进程崩溃。
5. **禁止擅自运行长驻服务**：**不要自己运行 `npm run dev` 或长期监听端口的服务**（会导致终端卡住），由开发者在自己的终端中手动启动和验证。

## 2. 严格目录隔离（只改自己负责的目录）

每次对话只修改当前任务明确指定的路径，**绝不修改不属于当前角色目录的文件**（若改动列表出现越界文件，必须立刻拒绝或撤回）：

| 角色 | 专属可改目录 / 文件 | 说明 |
| :--- | :--- | :--- |
| **A（平台核心）** | `package.json`、`tsconfig.json`、`.gitignore`、`.env.example`、`SPEC.md`、`PLAN.md`、`TRAE_PROMPTS.md`、`shared/`、`server/index.ts`、`server/registry.ts`、`server/store.ts`、`server/mutation.ts`、`server/bus.ts`（及骨架阶段创建 `web/index.html`、`web/vite.config.ts`、`web/src/api/client.ts` 与 D 的骨架桩） | 唯一依赖与契约负责人 |
| **B（前端底座）** | `web/src/**`（**除 `web/src/ai/**` 与 `web/src/devices/**`**）、`web/index.html`、`web/vite.config.ts`、`web/src/api/client.ts` | 不得擅自修改 `client.ts` 导出签名，不得触碰 `web/src/ai/` 与 `web/src/devices/` |
| **C（插件生态）** | `plugins/*.json`、`presets/*.json`、`docs/slides/**` | **只写 JSON 与 PPT 材料，不修改任何 `.ts`/`.tsx`/`.css` 代码** |
| **D（AI 与跨端联动）** | `server/ai/**`、`web/src/ai/**`、`web/src/devices/**`、`docs/**`（除 `docs/slides/**`） | 不得修改 `server/` 其他文件及 `web/src/` 其他文件 |

共享文件如需修改，只能向对应负责人申请，由负责人统一修改并推送。

## 3. 技术栈防踩坑红线

1. **后端 Express 4**：固定使用 Express 4 语法，不要使用 Express 5 通配路由或特性；`server/index.ts` 第一行必须为 `import 'dotenv/config';`。
2. **Tailwind CSS v4**：使用 `@tailwindcss/vite`，**不要生成 `tailwind.config.js` 或 `postcss.config.js`**；CSS 入口只使用 `@import "tailwindcss";`，**禁止 `@tailwind base;` 等 v3 写法**。
3. **本地图标与字体**：图标使用本地 npm 包 `material-symbols`（`@import "material-symbols/rounded.css";` + `<span className="material-symbols-rounded">...</span>`），**禁止引用 Google Fonts 或任何外部 CDN**。
4. **前端请求路径**：前端通过 Vite 代理访问后端，所有接口调用**只写相对路径 `/api/...`**，不得硬编码 `http://localhost:3001`。
5. **运行时文件隔离**：`store.json` 放在 `server/data/`，AI 生成的插件放在 `plugins/generated/`，**严禁将运行时写入的文件放进 `web/`**（否则会触发 Vite 整页刷新）。
6. **隐私与 Git 安全**：绝不提交 `.env`、`server/data/store.json`、`plugins/generated/`、`node_modules/`。

## 4. 协作与代码质量习惯

- 每次对话聚焦一个小任务，优先最小改动，不重构无关代码。
- 新建或修改文件后，说明具体改了哪些路径以及如何手动验收。
- 不确定字段名、函数签名或颜色 Token 时，先查阅 `SPEC.md` 第 4、8、9、11 节，不要凭猜测编造。
