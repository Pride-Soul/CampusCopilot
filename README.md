# CampusCopilot

> **One Life, Every Device. 一个生活空间，无处不在。**
>
> TRAE on Campus @ 华中农业大学 · AI Coding Hackathon 参赛项目（12 月 6 日 13:00–20:00 · 四教 A205 / A206）

CampusCopilot 是一个**插件化的个人生活主页**：课表、成绩、待办、记账、每日饮水、食堂转盘等每一个功能都是一份声明式 JSON 插件；后端提供统一的运行时、事件总线与状态同步；前端基于 Material 3 Expressive 渲染引擎，在电脑、手机与圆形手表视图之间 1 秒内实时联动；AI 不仅能读取所有插件数据、跨插件调用动作，还能用一句话现场生成并热挂载新插件。

> **赛前仓库说明**：为遵守「0–1 现场开发」赛事规则并保留完整 TRAE 对话记录，**12 月 5 日晚仓库仅初始化文档、开发规范、TRAE 规则与环境指南，不包含项目源码**。所有代码将于 12 月 6 日 14:15 比赛正式开始后，由 4 名成员使用 TRAE 现场并行生成。

---

## 核心理念

- **Everything is a Plugin**：所有能力均为 `plugins/*.json` 声明式插件；华农数据作为可替换的 `hzau-core` Provider 底座，换学校只需替换底座。
- **Everything is Connected**：统一全局 `state` 与 `emits → subscriptions` 事件总线（如「模拟下课」自动触发饮水提醒），跨插件协同工作。
- **Create with AI**：一句话需求 → 模型输出插件 JSON → 安全校验与自动重试 → 热挂载到所有设备端，不执行任何动态代码。
- **One Life, Every Device**：同一套 Web 应用支持电脑宽屏看板、手机单列 + 底部快捷栏、以及 `?view=watch` 圆形表盘视图，通过 SSE 实时同步并显示设备来源与在线设备数。

---

## 技术栈（版本已锁定，禁止擅自升级或增删包）

仓库采用**根目录单 `package.json`**，共 18 个已实测兼容的依赖（运行时 7 个 + 开发依赖 11 个）：

| 层级 | 选型与固定版本 | 说明 |
| :--- | :--- | :--- |
| **运行环境** | Node.js `22 LTS`（`20 LTS` 亦可） | 自带 npm，建议配置国内镜像 `npmmirror` |
| **后端服务** | `express@^4.21.2` + `tsx@^4.19.3` + `dotenv@^16.4.7` | 固定 Express 4；直接运行 TS；JSON 持久化于 `server/data/store.json` |
| **AI 能力** | `openai@^4.104.0` | OpenAI 兼容接口（DeepSeek / 百炼 / 方舟 / 智谱等），非推理模型 |
| **前端界面** | `react@^19.1.0` + `react-dom@^19.1.0` + `vite@^6.3.5` | React 19 + Vite 6 + `@vitejs/plugin-react@^4.4.1` |
| **样式与图标** | `tailwindcss@^4.1.0` + `@tailwindcss/vite@^4.1.0` + `material-symbols@^0.31.0` | Tailwind v4（无 `tailwind.config.js`）；本地图标字体，不依赖 Google Fonts |
| **跨端与并发** | `qrcode.react@^4.2.0` + `concurrently@^9.1.2` + `typescript@^5.8.3` | 局域网扫码弹窗；`npm run dev` 同时启动前后端 |

---

## 团队分工与目录所有权

采用**目录物理隔离 + 契约先行**，4 人直接向 `main` 提交各自专属目录，互不冲突：

| 成员 | 角色 | 职责概述 | 专属目录 / 文件 |
| :--- | :--- | :--- | :--- |
| **A** | 平台核心 · 集成负责人 | 搭骨架、插件注册与校验、声明式 mutation、SSE 与事件总线、演示主机 | `package.json`、`tsconfig.json`、`SPEC.md`、`shared/`、`server/`（除 `server/ai/`） |
| **B** | 前端底座 · 视觉 | M3 Expressive 主题、模板引擎、6 种 UI 积木、看板、预设切换、手机适配 | `web/`（除 `web/src/ai/`、`web/src/devices/`） |
| **C** | 插件生态 · PPT | 华农 Provider 底座、全套插件与预设 JSON、华农真实 Mock 数据、路演 PPT | `plugins/*.json`、`presets/*.json`、`docs/slides/` |
| **D** | AI 与跨端联动 · 路演 | AI 提示词与对话/造插件链路、AI 抽屉、手表表盘、扫码弹窗、手机快捷栏、路演稿 | `server/ai/`、`web/src/ai/`、`web/src/devices/`、`docs/`（除 `docs/slides/`） |

---

## 快速开始

### 1. 赛前准备（今晚完成）

请所有成员按 [开发环境部署与团队通知指南](docs/DEV_SETUP.md) 完成：
1. 安装 **Node.js 22 LTS**、**Git**、**TRAE 国内版**、**Chrome**，设置 `npmmirror` 镜像。
2. 在临时文件夹提前缓存 18 个 npm 依赖（明天 `npm install` 可直接秒装）。
3. 克隆本仓库到**纯英文短路径**（如 `D:\CampusCopilot`），用 TRAE 打开确认 `.trae/rules/project_rules.md` 已生效。

### 2. 比赛日启动（12 月 6 日 14:35 A 推送骨架后）

```bash
# 1. 拉取最新骨架
git pull origin main

# 2. 从本机缓存极速安装依赖
npm install

# 3. 复制环境变量模板并填写 AI 接口配置（D 与演示主机必须配置，.env 切勿提交）
cp .env.example .env

# 4. 同时启动后端 (:3001) 与前端 (:5173)
npm run dev
```

启动后浏览器访问：
- **电脑看板**：`http://localhost:5173`
- **手机视图**：`http://<本机局域网IP>:5173` 或 `?view=mobile`
- **手表视图**：`http://<本机局域网IP>:5173/?view=watch`
- **AI 命令行试跑（D）**：`npm run ai:try -- "做一个背单词打卡插件"`

---

## 仓库文档索引

| 文档 | 用途 |
| :--- | :--- |
| [PLAN.md](PLAN.md) | 黑客松作战手册 v2：分工、分钟级时间线、检查点、熔断规则、路演与风控预案 |
| [SPEC.md](SPEC.md) | 技术契约 SPEC v1.1：依赖清单、共享类型、插件 JSON 规范、M3 视觉、REST/SSE 与 AI 接口 |
| [TRAE_PROMPTS.md](TRAE_PROMPTS.md) | 分角色 × 分时段 TRAE 复制即用指令手册与排错急救指令 |
| [.trae/rules/project_rules.md](.trae/rules/project_rules.md) | TRAE 自动读取的项目硬规则（目录隔离、禁止装新包、技术栈红线） |
| [docs/DEV_SETUP.md](docs/DEV_SETUP.md) | 给全员的开发环境部署指南、依赖缓存步骤与群通知模板 |

### 华农学校包同步

1. 在桌面 Chrome 打开 `chrome://extensions`，启用开发者模式，选择「加载已解压的扩展程序」，选中本仓库的 `extension/hzau` 文件夹。
2. 启动 CampusCopilot。在「插件 → 学校数据」选中华中农业大学，选择学年和学期，再点击 Chrome 工具栏的「CampusCopilot 华农同步」图标。
3. 扩展会打开教育教学门户和健康云。首次使用或会话失效时，请分别在这些官方标签页完成登录。保留原来的 CampusCopilot 插件页，已通过校验的查询结果会自动保存到当前实例。页面会显示每项的同步结果。真实数据请仅同步到自己的 CampusCopilot 实例。

学校包同时提供官方校历、作息和攻略入口。自动匹配的教学起始日期来自华农 2026–2027 学年校历。其他学期可以在导入课表前先导入对应校历。


#### Android 手机与 Wear OS

在仓库运行 `npm ci` 安装前端构建依赖。进入 `android/`，执行 `./gradlew :phone:assembleDebug :wear:assembleDebug`，分别生成手机和手表 APK。手机构建会打包内置插件和网页资源。

手机安装后直接进入本机看板。待办、记账、饮水等内置插件数据保存在本机，重启后保留。进入「插件 → 学校数据」，可直接查看已保存的华农数据、校历和校园攻略。读取新的个人学校数据时，需要联网并在校方页面登录。

要同步到 Wear OS，先让手表连接运行最新版代码的 CampusCopilot 服务，再在手机顶部点「数据同步」，填入同一个服务地址并同步。同步交换两端共有插件的数据。两端修改了同一项时会保留各自的数据，并在手机显示冲突的插件。手机版的本机界面可在服务未连接时继续使用。

手表有两种连接方式，在手表的「连接设置」里选：

- **Wi-Fi 直连**：手机扫码、自动查找或手动输入电脑地址。
- **经手机连接（蓝牙）**：手表不用连 Wi-Fi。先完成系统的手表配对，手机装好 App 并在「数据同步」里填过电脑地址，再在手表点「经手机连接」。请求由手机转给电脑，手机要能访问电脑。手表每 3 秒刷新一次，电脑页头的在线设备数不计手表。

蓝牙方式要求手机和手表两个包的包名（`com.campuscopilot.phone`）和签名一致。装过旧版手表 App（`com.campuscopilot.wear`）的需要先卸载。默认编译用 Google 通信库 20.0.1；国行设备连不上时，两端一起改用兼容版（在 `android/` 下执行）：

```bash
./gradlew -PwearChina=true -Pandroid.enableJetifier=true :wear:assembleDebug :phone:assembleDebug
```
