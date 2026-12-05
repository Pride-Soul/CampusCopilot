# CampusCopilot 组员通知与开发环境部署指南

> 适用对象：全体 4 名队员（A / B / C / D）
> 目标：在 **12 月 5 日（今晚）** 完成电脑环境安装、npm 依赖预缓存、仓库拉取、TRAE 规则验证与手机硬件准备；**今晚不写任何项目代码**，所有代码于 **12 月 6 日 14:15** 赛场正式开始后用 TRAE 现场生成。

---

## 零、可直接复制到群里的通知模板

```text
【明天的黑客松 · 今晚环境准备通知】
大家好！明天的项目是 CampusCopilot（插件化个人生活主页），仓库已初始化好文档和规则，请大家今晚花 15 分钟按仓库里的 docs/DEV_SETUP.md 完成环境部署（只装软件 + 缓存依赖 + 拉取文档，今晚不要写项目代码）：

1. 装 4 个软件：Node.js 22 LTS（或 20，勿装 Current）、Git、TRAE 国内版（登录可用）、Chrome。
2. 设置 npm 国内镜像：
   npm config set registry https://registry.npmmirror.com
3. 提前把 18 个项目依赖下载到本机缓存（按指南第 2 节在临时文件夹运行三条命令，最后删掉临时文件夹）。
4. 把仓库 clone 到纯英文短路径（如 D:\CampusCopilot），用 TRAE 打开后问一句「请复述本项目的规则」，确认规则生效。
5. 额外准备：
   - A：确认仓库权限与演示主机
   - B：确认演示主机视频输出接口与转接头
   - C：收集华农真实课程/教学楼/食堂素材 + 老狮山有你等 App 截图
   - D：准备好两家国产模型 API Key 并用 curl 测通
   - 手机：确认两台手机浏览器可用（手表端优先安卓 + Chrome），热点机 5G 流量充足，全部充满电。

完成后在群里回个「环境 OK + 各自额外准备进度」~
```

---

## 一、电脑上要装的软件（今晚每人都装）

| 软件 | 版本要求 | 用途 | 怎么确认装好了 |
| :--- | :--- | :--- | :--- |
| **Node.js** | **22 LTS**（20 LTS 也行） | 运行前后端，自带 npm | 终端运行 `node -v` 显示 `v22.x.x` 或 `v20.x.x` |
| **Git** | 最新版 | 同步代码；Windows 版自带 Git Bash | 终端运行 `git --version` |
| **TRAE 国内版** | 最新版 | 写代码的 AI 编辑器 | 能登录、选到编程模型并正常对话 |
| **Chrome 浏览器** | 最新版 | 演示、移动端模拟、看控制台报错 | 能正常打开网页及 F12 控制台 |

### 安装注意

1. 下载 Node.js 时务必选 **LTS**（长期支持版），**不要选 Current 版本**。
2. 装完 Node 后，打开终端（Windows 可用 PowerShell 或 Git Bash；Mac 用终端）设置国内镜像：

```bash
npm config set registry https://registry.npmmirror.com
```

3. 配置 Git 身份（若之前未配置过）：

```bash
git config --global user.name "你的名字"
git config --global user.email "你的邮箱"
```

4. **不需要装**：Python、数据库、Docker，也**不需要全局安装** `vite`、`tsx` 之类的工具（全部统一装在项目内）。

---

## 二、项目的 npm 依赖清单（共 18 个，已实测可一起安装）

> 版本是故意固定的：Express 4、Vite 6、openai 4 都是 AI 模型最熟悉的写法。如果装成最新版（Express 5、Vite 8 等），TRAE 写出来的代码更容易报错。**明天骨架推上去后，任何人不许私自 `npm install` 新包或升级版本。**

### 运行时依赖（7 个）

| 包 | 用途 | 谁用 |
| :--- | :--- | :--- |
| `express@^4.21.2` | 后端 Web 服务 | A |
| `dotenv@^16.4.7` | 读取 `.env` 里的 AI 密钥 | A、D |
| `openai@^4.104.0` | 调用国产模型（OpenAI 兼容接口） | D |
| `react@^19.1.0` | 前端界面 | B、D |
| `react-dom@^19.1.0` | 前端界面 | B、D |
| `qrcode.react@^4.2.0` | 扫码连接弹窗 | D |
| `material-symbols@^0.31.0` | 图标字体（本地加载，不走 Google） | B、D |

### 开发依赖（11 个）

| 包 | 用途 |
| :--- | :--- |
| `vite@^6.3.5` | 前端开发服务器 |
| `@vitejs/plugin-react@^4.4.1` | 让 Vite 支持 React |
| `tailwindcss@^4.1.0` | 样式（Tailwind v4） |
| `@tailwindcss/vite@^4.1.0` | 让 Vite 支持 Tailwind 4 |
| `tsx@^4.19.3` | 直接运行 TypeScript 后端 |
| `typescript@^5.8.3` | 类型检查 |
| `concurrently@^9.1.2` | `npm run dev` 同时启动前后端 |
| `@types/express@^4.17.21` | Express 类型提示 |
| `@types/node@^22.0.0` | Node 类型提示 |
| `@types/react@^19.1.0` | React 类型提示 |
| `@types/react-dom@^19.1.0` | ReactDOM 类型提示 |

---

## 三、今晚提前下载依赖（只存进本机缓存，不写代码）

在桌面或任意位置新建一个**临时文件夹**（例如 `D:\npm-cache-warmup`，注意不要建在项目仓库里），进入该临时文件夹后，在 Mac 终端、Windows PowerShell 或 Git Bash 里**一行一条**依次运行下面三条命令（注意：Windows PowerShell 不支持 `&&`，请一条一条执行）：

```bash
npm install "express@^4.21.2" "dotenv@^16.4.7" "openai@^4.104.0" "react@^19.1.0" "react-dom@^19.1.0" "qrcode.react@^4.2.0" "material-symbols@^0.31.0"
```

```bash
npm install -D "vite@^6.3.5" "@vitejs/plugin-react@^4.4.1" "tailwindcss@^4.1.0" "@tailwindcss/vite@^4.1.0" "tsx@^4.19.3" "typescript@^5.8.3" "concurrently@^9.1.2" "@types/express@^4.17.21" "@types/node@^22.0.0" "@types/react@^19.1.0" "@types/react-dom@^19.1.0"
```

```bash
npx vite --version
```

- 第三条能打印出 `vite/6.x.x` 就说明成功了（实测约 220 个包、耗时约 1 分钟）。
- 验证完成后**直接把这个临时文件夹删掉**，依赖包缓存会保留在你的电脑里。
- 明天 14:35 A 推送项目骨架后，大家拉取代码并运行 `npm install`，就会直接从本机缓存安装，只需几秒钟。

---

## 四、克隆仓库与验证 TRAE 规则

1. **克隆到纯英文、无空格的短路径**（例如 `D:\CampusCopilot` 或 `~/CampusCopilot`，避免中文或空格导致路径报错）：

```bash
git clone <仓库地址> D:\CampusCopilot
```

> 当前仓库远端地址为 `https://github.com/Pride-Soul/CampusCopilot.git`（若比赛前切换为 Gitee 镜像仓库，以群内最新地址为准）。

2. 用 **TRAE 国内版**打开该文件夹，新开一个对话，发送：

```text
请复述本项目的规则
```

3. 确认 TRAE 能准确复述 `.trae/rules/project_rules.md` 中的内容（如目录隔离、禁止安装新包、Express 4 / Tailwind v4 规范等）。

---

## 五、系统与网络避坑（今晚设置好）

- **Windows 防火墙**：在「设置 → 网络和 Internet」里把常用网络设为**专用**；明天第一次运行 Node 弹出防火墙提示时，务必**同时勾选「专用网络」和「公用网络」**（连手机热点时 Windows 常识别为公用网络，不勾选会导致手机连不上电脑）。
- **关闭 VPN / 代理（Clash 等 TUN 模式）**：比赛全程关闭代理软件，否则会劫持网卡导致手机无法访问电脑局域网 IP；所有国产模型 API 均不需要代理。
- **Windows PowerShell 语法**：PowerShell 不支持 `&&` 连接命令，所有命令逐条回车执行，或改用 Git Bash。

---

## 六、手机与硬件准备（今晚确认）

不用在手机上安装任何 App，只要浏览器即可：

- **当「手机端」演示的那台**：系统自带浏览器或 Chrome 都可以。
- **当「手表端」的那台**：**强烈建议使用安卓手机 + Chrome**，因为网页震动 API（`navigator.vibrate`）在 iPhone Safari 上不可用。
- **开热点的那台**：必须是**不参与演示**的独立手机（避免热点机自己无法访问局域网内的电脑），确认 **5G 流量充足**。
- **电量**：全部电脑、3 台手机、充电宝今晚充满电，明天带好插排与电脑电源。

---

## 七、分角色今晚额外准备与明日现场自检

### 分角色今晚清单

| 角色 | 今晚额外任务 |
| :--- | :--- |
| **A（平台核心）** | 确认所有组员已加入仓库且可正常 `pull / push`；确认自己的电脑作为演示主机，性能与电量充足；通读 `SPEC.md` 与 `TRAE_PROMPTS.md` 中的 A0–A5。 |
| **B（前端底座）** | 确认演示主机的视频输出接口（HDMI / Type-C），备好转接头；熟悉 `SPEC.md` 第 8 节 M3 Expressive 视觉规范。 |
| **C（插件生态）** | 收集华农真实素材：本学期常见课程名、教学楼与教室编号、老师称呼、食堂与窗口名、常见校园消费金额；截几张「老狮山有你」等校园 App 界面图留作 PPT 痛点页素材；看懂 `SPEC.md` 第 6.1–6.3 节示例 JSON。 |
| **D（AI 与跨端）** | 注册并充值**至少两家** OpenAI 兼容国产模型平台（如 DeepSeek、阿里云百炼、火山方舟、智谱，各充 10–20 元），选**非推理**对话模型；用下面命令在 **Git Bash**（Windows 勿用 PowerShell 跑 `curl`）或 Mac 终端测通两家并记录耗时： |

```bash
curl https://api.deepseek.com/chat/completions -H "Content-Type: application/json" -H "Authorization: Bearer 你的KEY" -d "{\"model\":\"模型名\",\"messages\":[{\"role\":\"user\",\"content\":\"只输出 JSON：{\\\"ok\\\":true}\"}],\"response_format\":{\"type\":\"json_object\"}}"
```

> 切换平台时替换接口前缀（路径均为 `/chat/completions`）；若返回提示不支持 `response_format`，去掉该字段再试，并记下明天 `.env` 中需配置 `AI_JSON_MODE=false`。`.env` 与密钥严禁提交 Git 或截图发群。

### 明天 13:00–14:15 现场自检（进场后、写代码前）

1. 所有电脑与演示手机连上**专用 5G 热点**，关闭 VPN / 代理。
2. 查各自局域网 IP：Windows 运行 `ipconfig` 看 WLAN IPv4；Mac 运行 `ipconfig getifaddr en0`。
3. D 在现场热点网络下复测一次模型 API，并记录 14:00 公布的评分标准与路演时长。
4. 全员 `git pull` 确保拿到最新文档，用 TRAE 打开仓库，等待 14:15 正式开始。
