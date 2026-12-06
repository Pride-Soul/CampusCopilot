# LifeOS 项目规则（每次对话自动生效）

1. 本项目的技术契约是根目录 `SPEC.md`。写代码前先按 SPEC 中的类型、函数名、接口路径、字段名执行，不得自行改名或新增接口。
2. 只修改用户在本次对话中指定的文件或目录。如果完成任务必须改动其他文件，先停下来说明原因，不要直接修改。
3. 禁止安装任何新的 npm 包，禁止修改 `package.json`、`tsconfig.json`、`.gitignore`。只能使用 SPEC 第 2 节列出的依赖。
4. 不要运行 `npm run dev`、`npm start` 等长时间运行的命令，开发服务器由用户自己启动。可以运行一次性命令（如 `npx tsx 某文件`、`node -e`）。
5. 后端：Express 4 + TypeScript（ESM，`import` 语法），由 `tsx` 直接运行。不要生成 Express 5 写法，不要生成编译配置。
6. 前端：React 19 + Vite + Tailwind CSS v4。CSS 入口只用 `@import "tailwindcss";`，不要创建 `tailwind.config.js` 或 PostCSS 配置，不要使用 `@tailwind base;`。颜色只使用 `m3-theme.css` 中的 `--md-*` 变量。
7. 图标只用 `material-symbols` npm 包：`<span className="material-symbols-rounded">图标名</span>`。不要引用 Google Fonts 或任何外部 CDN。
8. 前端请求只写相对路径 `/api/...`，不要写 `localhost:3001`。
9. 插件是声明式 JSON，绝不允许 `eval`、`new Function` 或执行插件中的字符串。
10. 所有用户可见文字使用简体中文。所有接口错误返回 `{ ok: false, error: "中文说明" }`，不能让服务器进程崩溃。
11. 代码保持简单直接，一个文件尽量不超过 300 行，不做过度抽象，不写测试框架。
12. 完成后用 3–5 行告诉用户：改了哪些文件、怎么验证、还有什么没做。
13. 后端端口只读 `process.env.API_PORT`（默认 3001），不要读 `PORT`。
14. 学校数据只通过学校包（`provides: "campus"`）提供，插件写 `dependsOn: ["campus"]`、读 `{{campus.字段}}`；插件 JSON 里不写死学校 id，不做日期计算。不要编写任何模拟学校统一身份认证登录、抓取教务系统的代码。
15. `tsconfig` 是 `strict: false`，联合类型不会自动收窄：读取失败分支的字段时用 `Extract<...>` 显式断言。React 的 `setState` 要存函数时写成 `setX(() => fn)`。
