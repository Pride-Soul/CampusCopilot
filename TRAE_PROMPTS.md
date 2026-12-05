# TRAE 指令手册（按角色 × 时间段，复制即用）

**使用方法**

1. 每条指令开一个**新对话**，使用智能体模式（能读写文件、运行命令的模式）。
2. 在输入框里先输入 `#`，把 `SPEC.md` 和指令里提到的文件 / 目录加进上下文，再粘贴指令。
3. 指令中的「验收」由你自己动手检查。通过后马上 `git add 自己的目录` → `git commit` → `git push`。
4. 不通过：把**完整报错原文**贴回同一个对话，加一句「只修改 X 文件修复」。同一个问题 3 轮没好 → `git restore` 回退 → 开新对话、把任务拆小再来，或在群里发【阻塞】。

---

## A · 平台核心

### A0 骨架（14:15，目标 20 分钟内推送）

```text
【目标】按 SPEC.md 搭建 CampusCopilot 可运行骨架，让所有成员拉下来就能 npm run dev。
【只新建】
- package.json、tsconfig.json、.env.example、.gitignore：与 SPEC 第 2 节内容完全一致
- shared/types.ts：与 SPEC 第 4 节完全一致
- server/index.ts：import 'dotenv/config'；express.json()；GET /api/health 返回 {ok:true}；按 SPEC 9.4 动态导入 ./ai/router；监听 process.env.PORT||3001 并打印地址
- server/ai/router.ts：骨架桩，见 SPEC 第 3 节
- web/index.html（lang="zh-CN"，标题 CampusCopilot，挂载 /src/main.tsx）、web/vite.config.ts（与 SPEC 2.2 完全一致）
- web/src/main.tsx、web/src/index.css（与 SPEC 2.2 一致）、web/src/styles/m3-theme.css（只写一行注释「由 B 填写」）
- web/src/App.tsx：居中显示「CampusCopilot 骨架」以及 /api/health 的结果
- web/src/api/client.ts：按 SPEC 11.1、11.2 完整实现 DEVICE、LiveProvider、useLive 及全部请求函数（含 SSE 断线 5 秒后 2 秒轮询降级）
- web/src/ai/AiCopilotDrawer.tsx、web/src/devices/WatchView.tsx、web/src/devices/MobileSyncModal.tsx、web/src/devices/MobileQuickBar.tsx：按 SPEC 11.4 的 props 导出默认组件，只渲染「待实现：组件名」
- 空目录占位：plugins/generated/.gitkeep 不要建（它被忽略），建 plugins/.gitkeep、presets/.gitkeep、docs/.gitkeep、server/data/.gitkeep
【契约】SPEC 第 2、3、4、9.4、11.1、11.2、11.4 节
【验收】我执行 npm install 后 npm run dev，浏览器打开 http://localhost:5173 看到「CampusCopilot 骨架」和 {ok:true}
【禁止】不要运行 npm run dev；不要创建 SPEC 未提到的文件；不要实现业务逻辑
```

完成后：

```bash
npm install
```

```bash
npm run dev
```

页面正常后：

```bash
git add -A
```

```bash
git commit -m "chore: 项目骨架"
```

```bash
git tag v0.1-skeleton
```

```bash
git push origin main --tags
```

在群里发：`【完成】骨架已推送，所有人 git pull 然后 npm install 再 npm run dev`。

### A1 插件注册表（14:35）

```text
【目标】实现 server/registry.ts 和 GET /api/plugins。
【只改】server/registry.ts（新建）、server/index.ts
【契约】SPEC 5.1、7、9.3（registry 部分）、9.4（坏插件不崩、fs.watch 先不做）、9.5 全部校验规则
- 扫描 plugins/*.json、plugins/generated/*.json、presets/*.json；启动时确保 plugins/generated/ 目录存在
- 先加载所有 provider，再加载 plugin（dependsOn 校验需要）
- 每个文件 JSON.parse 失败或 validatePlugin 返回错误时，记录到 errors（file 为相对路径），不加载该文件
- 内置插件 author 设为 'builtin'
【验收】C 推送的插件出现在 http://localhost:3001/api/plugins；我把某个插件的 action 名故意写错，errors 里出现中文提示，服务器不崩
【禁止】不要改其他文件，不要装包
```

### A2 数据与动作（15:00）

```text
【目标】实现声明式 mutation 引擎、state 存储、GET /api/state、POST /api/plugins/:id/actions/:action。
【只改】server/mutation.ts、server/store.ts（新建）、server/index.ts
【契约】SPEC 5.3（表达式 $params/$now/$today/$pick/$data）、5.4（执行顺序 set→increment→append→toggleItem、保留两位小数、append 自动 id、最多 200 条）、9.1、9.3（store 与 mutation 部分）
- store.json 路径 server/data/store.json；不存在或损坏时按所有插件和 provider 的 initialData 深拷贝重建，layout 使用 DEFAULT_PRESET（默认 minimal-life）
- 每次变更 version+1 并同步写盘
- runAction：补默认参数、按 ParamDef.type 转换类型、执行 mutation、记 activity（最多 30 条），失败抛中文 Error
- 本步骤暂不做 SSE 广播，留一个 notifyChanged() 空函数位置
【验收】
curl -X POST http://localhost:3001/api/plugins/water-tracker/actions/addWater -H "Content-Type: application/json" -d "{}"
返回 ok:true，store.json 中 todayMl 增加 250；重启服务器后数据仍在
【禁止】不要改 registry.ts 的导出签名
```

### A3 实时同步与事件（15:20）

```text
【目标】实现 server/bus.ts：SSE、在线设备统计、toast 广播、emits→subscriptions 事件分发。
【只改】server/bus.ts（新建）、server/store.ts、server/index.ts
【契约】SPEC 5.4 最后一段（动作成功后的活动与事件）、9.2 全部、9.3（bus 部分）
- GET /api/events?device=pc|mobile|watch：设置响应头、flushHeaders、连接后依次发送 plugins、state、presence；15 秒 ": ping" 保活；断开时移除并广播 presence
- store 中每次变更后：先广播每条新 activity 的 toast，再广播 state
【验收】开两个浏览器标签分别访问 http://localhost:3001/api/events?device=pc 和 ?device=mobile，用 A2 的 curl 调动作，两个标签都实时出现 event: toast 和 event: state；调用 hzau-schedule 的 endClass 后出现饮水提醒 toast
【禁止】不要使用任何压缩中间件
```

### A4 布局、重置、局域网地址、热重载（15:40）

```text
【目标】实现 POST /api/layout、POST /api/reset、GET /api/lan，以及插件目录热重载。
【只改】server/store.ts、server/registry.ts、server/index.ts
【契约】SPEC 9.1（layout/reset/lan 行）、9.4（fs.watch 300ms 防抖，新插件补数据但不覆盖已有数据）
- setLayout：presetId 时 cards = 预设的 plugins 中实际存在的插件；记一条 system 活动「切换到「预设名」」
- resetAll：删除 plugins/generated/*.json → 重新 loadAll → 重建 state → 广播 plugins、state，toast「演示数据已重置」
- GET /api/lan：os.networkInterfaces() 中所有非 internal 的 IPv4，拼成 http://IP:5173
【验收】curl 切换预设后 state.layout.cards 改变；C 修改任一插件 JSON 保存后，SSE 标签里收到新的 plugins 事件；reset 后数据回到初始值
```

### A5 安装 AI 生成的插件（16:00，与 D 结对）

```text
【目标】在 server/store.ts 中实现 installGeneratedPlugin，供 D 的 server/ai/generate.ts 调用。
【只改】server/store.ts、server/registry.ts
【契约】SPEC 9.3 中 installGeneratedPlugin 的注释说明（author:'ai'、id 去重加 -2/-3、写入 plugins/generated、重载、初始化数据、加入 layout.cards、记活动、广播）
- 注意：写文件会触发 fs.watch，要避免重复广播或覆盖刚初始化的数据
【验收】我用 node 脚本或临时路由传入 SPEC 6.2 的 water-tracker（改 id 为 test-water），页面上自动多出一张卡片，plugins/generated/ 下出现文件；调用 /api/reset 后它被删除
```

### A 常用自测命令（Mac 终端 / Windows 用 Git Bash）

```bash
curl http://localhost:3001/api/plugins
```

```bash
curl -X POST http://localhost:3001/api/layout -H "Content-Type: application/json" -d "{\"presetId\":\"hzau-student\"}"
```

```bash
curl -X POST http://localhost:3001/api/plugins/hzau-schedule/actions/endClass -H "Content-Type: application/json" -d "{\"source\":\"mobile\"}"
```

```bash
curl -N http://localhost:3001/api/events?device=pc
```

```bash
curl -X POST http://localhost:3001/api/reset
```

---

## B · 前端底座

### B0 主题（14:15，骨架推送前就可以开始）

```text
【目标】编写 Material 3 Expressive 主题文件。
【只新建】web/src/styles/m3-theme.css（如果骨架已经创建了空文件，就覆盖它）
【契约】SPEC 第 8 节全部 Token 与视觉规则
- 除 :root 变量外，提供这些工具类：.m3-card、.m3-card-header、.m3-icon-chip（配合 data-color=primary|secondary|tertiary）、.m3-btn-filled、.m3-btn-tonal、.m3-chip、.m3-press（按下回弹）、.m3-progress / .m3-progress-fill
- 关键帧动画：m3-pop（新卡片弹出）、m3-glow（3 秒外发光）、m3-toast-in
- body 使用 --md-font 与 --md-surface 背景
【验收】文件可被 index.css 引入，页面背景变为浅绿灰色
【禁止】不要引入外部字体和 CDN
```

### B1 模板引擎 + 前三个积木（14:35）

```text
【目标】实现模板解析和 metric、progress、action_button 三个积木，用假数据渲染饮水卡片。
【只新建】web/src/engine/template.ts、web/src/engine/fixtures.ts、web/src/engine/blocks/Metric.tsx、Progress.tsx、ActionButton.tsx；临时修改 web/src/App.tsx 展示
【契约】SPEC 5.2（整串返回原值、.length、数组下标、找不到显示 —）、5.5、11.3
- fixtures.ts 导出 SPEC 6.1、6.2、6.3 三个示例插件和一份对应的假 AppState
- 积木 props 统一为 { block, ctx, onAction(action, params) }
【验收】页面上显示「今日已喝 750 ml」、进度条 38%、+250ml 按钮（点击先 console.log）
```

### B2 列表、表单、渲染器、看板（15:00）

```text
【目标】实现 list、form 积木，PluginRenderer 和 DashboardGrid。
【只新建/修改】web/src/engine/blocks/List.tsx、Form.tsx、web/src/engine/PluginRenderer.tsx、web/src/components/DashboardGrid.tsx、web/src/components/ErrorBoundary.tsx、web/src/App.tsx
【契约】SPEC 5.5（list 的 doneField/itemAction/reverse/limit/emptyText；form 的数字转换和提交后清空；连续 action_button 横排）、8（卡片样式）、11.3、11.5（网格列数与 size 规则）
- PluginRenderer：卡片头部（图标底色按 themeColor、名称、AI 生成标签、移除按钮位置）+ 依次渲染 blocks；未知 block type 显示灰色提示而不是报错；每张卡片包在 ErrorBoundary 里
- 暂时用 fixtures 数据
【验收】看到饮水卡和待办卡；待办表单能输入；宽屏 4 列，窗口缩窄到手机宽度变 1 列
```

### B3 接入实时数据（15:30）

```text
【目标】把看板从假数据切换到真实接口和实时同步，并完成三种视图的 App 外壳。
【只修改】web/src/App.tsx、web/src/main.tsx、web/src/engine/PluginRenderer.tsx、web/src/components/DashboardGrid.tsx
【契约】SPEC 11.1、11.2、11.4（用 React.lazy + Suspense + ErrorBoundary 挂载 D 的 4 个组件）、11.5（卡片顺序、isNew）
- main.tsx 用 LiveProvider 包住 App
- 按钮、表单、列表点击都调用 client.ts 的 runAction
- DEVICE==='watch' 只渲染 <WatchView mode="full"/>；mobile 渲染单列看板 + <MobileQuickBar/>；pc 渲染顶栏占位 + 网格 + <WatchView mode="mini"/>
【验收】开两个浏览器窗口，在一个里点 +250ml，另一个 1 秒内同步；手机访问 http://电脑IP:5173 显示单列
【禁止】不要修改 client.ts 的导出签名；不要改 web/src/ai 和 web/src/devices 里的文件
```

### B4 顶栏与交互（16:00）

```text
【目标】完成顶栏、预设切换、添加/移除卡片、Toast、重置入口。
【只新建/修改】web/src/components/TopBar.tsx、PresetSwitcher.tsx、AddCardSheet.tsx、ToastHost.tsx、web/src/App.tsx
【契约】SPEC 8（Toast 样式与来源图标）、11.5（顶栏内容、在线设备数、隐藏重置入口）
- 顶栏「手机扫码」打开 <MobileSyncModal/>，「AI Copilot」打开 <AiCopilotDrawer/>
- Toast 有 suggestAction 时显示按钮，点击执行该动作
- 手机端顶栏精简为 Logo + 预设下拉 + 在线状态
【验收】电脑点预设，手机同步切换；手机点按钮，电脑弹出「📱 ……」Toast；顶栏显示在线设备数
```

### B5 图表与动效（17:00）

```text
【目标】实现 chart 积木和亮点动效。
【只新建/修改】web/src/engine/blocks/Chart.tsx、web/src/engine/PluginRenderer.tsx、web/src/components/DashboardGrid.tsx、web/src/styles/m3-theme.css
【契约】SPEC 5.5（chart 纯 SVG、bar/line、limit）、8（新卡片弹出与发光、AI 生成标签、按压回弹、进度条动画）
- 记录上一次的 layout.cards，新出现的 id 传 isNew=true
【验收】成绩卡显示柱状图；通过 /api/layout 新加一张卡片时有弹出和发光效果
```

### B6 投影检查（17:45）

```text
【目标】在 1280×720 和 1920×1080 下优化排版。
【只修改】web/src 下 B 负责的文件
- 不允许出现横向滚动条；卡片内文字不溢出（长文本省略号）；metric 数字在 1280 宽度下不换行
- 手机端（375 宽）检查快捷栏不遮挡最后一张卡片
【验收】Chrome 开发者工具切换这几种尺寸截图发群
```

---

## C · 插件生态

> C 只写 JSON，不碰任何代码文件。每完成一个文件就提交推送一次。

### C1 先放三个示例（14:35，5 分钟内推送，A 要用来测试）

```text
【目标】把 SPEC 第 6.1、6.2、6.3 节的三个 JSON 原样保存为文件。
【只新建】plugins/hzau-core.provider.json、plugins/water-tracker.plugin.json、plugins/todo.plugin.json
【验收】三个文件内容与 SPEC 完全一致，是合法 JSON
【禁止】不要修改任何内容，不要创建其他文件
```

推送后在群里发：`【完成】三个示例插件已推送`。

### C2 华农数据底座（14:45）

```text
【目标】把 hzau-core 的模拟数据改得更真实、更丰富。
【只修改】plugins/hzau-core.provider.json
【要求】
- 字段名和结构保持不变（student、gpa、totalCredits、todayCourses、grades、notices），每个数组元素都有字符串 id
- todayCourses 4 节课，grades 8 门课，notices 3 条
- 使用这些真实信息：（C 在这里填写：本学期真实课程名、教学楼和教室、老师称呼、通知标题）
- gpa 与 grades 大致对应
【验收】JSON 合法；http://localhost:3001/api/plugins 的 errors 里没有它
```

### C3 课表插件（15:00）

```text
【目标】编写华农今日课表插件。
【只新建】plugins/hzau-schedule.plugin.json
【契约】SPEC 5、6.2（格式参考）、6.4 中 hzau-schedule 一行
- id: hzau-schedule，dependsOn: ["hzau-core"]，icon: calendar_month，themeColor: primary，size: 2x2
- initialData: { "lastClassEnd": "" }
- 动作 endClass，label「模拟下课」，description「模拟当前课程结束，通知其他插件」，mutation: set lastClassEnd 为 "$now"，emits: "schedule.class_ended"
- blocks：metric（label「今日课程」，value「{{hzau-core.todayCourses.length}} 节」，sub「第一节：{{hzau-core.todayCourses.0.title}}」）；list（source「hzau-core.todayCourses」，titleField title，subField time，badgeField room）；action_button（endClass，「模拟下课」，variant tonal）
- views.mobile.quickAction: endClass；views.wear: summary「{{hzau-core.todayCourses.length}} 节课」，primaryAction endClass
【验收】JSON 合法；errors 里没有它
```

### C4 成绩插件（15:10）

```text
【目标】编写华农成绩绩点插件。
【只新建】plugins/hzau-grades.plugin.json
【契约】SPEC 5、6.4 中 hzau-grades 一行
- id: hzau-grades，dependsOn: ["hzau-core"]，icon: emoji_events，themeColor: tertiary，size: 2x2，initialData: {}，actions: []
- blocks：metric（label「当前绩点」，value「{{hzau-core.gpa}}」，sub「已修 {{hzau-core.totalCredits}} 学分」）；chart（source hzau-core.grades，xField course，yField score，chartType bar）；list（source hzau-core.grades，titleField course，subField credit，badgeField score，limit 4）
- views.wear: summary「GPA {{hzau-core.gpa}}」
【验收】JSON 合法；errors 里没有它
```

### C5 记账插件（15:20）

```text
【目标】编写校园记账插件。
【只新建】plugins/expense.plugin.json
【契约】SPEC 5、6.2、6.3（格式参考）、6.4 中 expense 一行
- id: expense，icon: account_balance_wallet，themeColor: secondary，size: 2x2
- initialData：monthTotal 数字（与 records 金额之和一致）、budget 1500、records 数组 5 条（每条 id、amount、category、note、date、time，使用真实的华农食堂和消费场景）
- 动作 addExpense：params amount（number，默认 15）、category（string，默认「食堂」）、note（string，默认「」）；mutation: increment monthTotal 为 "$params.amount"，append records { amount, category, note 取参数, date "$today", time "$now" }；description 写清楚给 AI 看：「记一笔支出，amount 为金额（元），category 为 食堂/超市/交通/学习/娱乐 之一，note 为备注」
- blocks：metric（「本月支出」「¥{{monthTotal}}」sub「预算 ¥{{budget}}」）；progress（current {{monthTotal}}，max {{budget}}）；form（action addExpense，字段 amount number「金额」、category select「分类」options 五项、note text「备注」，submitLabel「记一笔」）；list（source records，titleField note，subField category，badgeField amount，reverse true，limit 3）
- views.mobile.quickAction: addExpense；views.wear: summary「本月 ¥{{monthTotal}}」，primaryAction addExpense
【验收】JSON 合法；errors 里没有它
```

### C6 两套预设（15:30）

```text
【目标】编写两套主页预设。
【只新建】presets/minimal-life.json、presets/hzau-student.json
【契约】SPEC 第 7 节，内容与 SPEC 一致
【验收】JSON 合法；页面顶栏能看到两个预设（canteen-roulette 17:00 才写，在此之前 errors 里提示它不存在是正常的）
```

### C7 修校验错误（随时）

```text
【目标】修复插件校验错误。
【只修改】plugins/ 下出错的那个文件
以下是 http://localhost:3001/api/plugins 返回的 errors：
（把 errors 原文粘贴在这里）
请对照 SPEC 第 5、9.5 节逐条修复，不要改动没有报错的部分。
```

> 改了 `initialData` 之后页面数据没变？那是因为旧数据存在 `store.json` 里。长按页面左上角 Logo 2 秒（或访问带 `?admin` 的地址）点「重置演示数据」。

### C8 趣味插件：华农食堂今天吃什么（17:00）

```text
【目标】编写食堂转盘插件。
【只新建】plugins/canteen-roulette.plugin.json
【契约】SPEC 5.3（$pick、$data）、6.4 中 canteen-roulette 一行
- id: canteen-roulette，name「今天吃什么」，icon: casino，themeColor: tertiary，size: 2x1
- initialData：options 为 10 个真实华农食堂窗口 / 美食（C 在这里填写），today「还没想好」，history []
- 动作 spin，label「帮我选」，description「随机决定今天吃什么」，mutation: set today 为 "$pick.options"，append history { name: "$data.today", time: "$now" }
- blocks：metric（label「今天就吃」，value「{{today}}」）；action_button（spin，「转一下 🎲」）；list（source history，titleField name，subField time，reverse true，limit 3）
- views.mobile.quickAction: spin；views.wear: summary「{{today}}」，primaryAction spin
【验收】点「转一下」随机出现一家；errors 里没有它
```

### C9 表盘字数检查（17:20）

```text
【目标】检查所有插件的手表摘要不会撑爆表盘。
【只修改】plugins/*.plugin.json 中的 views.wear.summary
- 把模板里的变量按 initialData 的值代入后估算长度，超过 12 个汉字（或 20 个英文数字字符）的缩短
- 列出每个插件代入后的结果给我看
```

### C10 PPT 文案（17:30）

```text
【目标】写出路演 PPT 每一页的文案。
【只新建】docs/slides/outline.md
【参考】PLAN.md 第 8.3 节大纲、第 3.1 节四大理念、SPEC.md 第 1 节
- 每页：标题（≤12 字）、3 条以内要点（每条 ≤20 字）、建议配图
- 第 8 页「我们如何用 TRAE 开发」留出填写：对话总数、AI 生成代码占比、4 人分工
- 风格：简洁、大字、少字
```

然后用 PowerPoint / WPS / Keynote 按文案做 PPT：主色用 `#2F6A3F`，卡片色 `#B2F1BB` / `#D3E8D3` / `#BEEAF6`，大圆角矩形。18:15 封版后截图替换占位图。

---

## D · AI 与跨端联动

### D0 提示词初稿（14:15，只写文本）

新建 `server/ai/prompts/chat.md`，内容先用下面的初稿：

```markdown
你是 CampusCopilot 的生活助手，运行在一个插件化的个人生活主页里。
你能看到用户看板上每个插件的数据，并可以调用插件的动作帮用户完成操作。

## 输出格式
只输出一个 JSON 对象，不要输出任何其他文字，不要使用代码块：
{"reply": "给用户的回复", "calls": [{"plugin": "插件id", "action": "动作name", "params": {}}]}

## 规则
1. reply 用简体中文，口语化，不超过 60 字。执行了操作就简要说明做了什么。
2. 只能调用下方「可用动作」里列出的插件和动作；参数名必须与动作的 params 一致；数字参数使用数字类型。
3. 一句话里有多个要求时，按顺序放入多个 calls，最多 5 个。
4. 只是提问、不需要修改数据时，calls 为 []，根据「当前数据」回答。
5. 勾选或完成某条待办时，params.id 必须使用当前数据里该条目的 id。
6. 现有动作无法完成的要求，calls 为 []，在 reply 里说明，并建议用户用「造插件」创建新插件。
7. 不要编造数据里没有的信息。

## 示例
用户：中午在食堂花了15，提醒我周五交实验报告
输出：{"reply":"已记下食堂午饭 15 元，并添加了周五交实验报告的待办。","calls":[{"plugin":"expense","action":"addExpense","params":{"amount":15,"category":"食堂","note":"午饭"}},{"plugin":"todo","action":"addTodo","params":{"title":"交实验报告","due":"周五"}}]}
```

新建 `server/ai/prompts/generate.md`，用 TRAE 生成：

```text
【目标】写 CampusCopilot「一句话生成插件」的系统提示词。
【只新建】server/ai/prompts/generate.md
【内容要求】
1. 角色：你是 CampusCopilot 插件生成器，根据用户一句话需求生成一个声明式插件 JSON，插件只能由 JSON 描述，不能包含代码。
2. 输出：只输出一个 JSON 对象，不要解释，不要代码块。
3. 把 SPEC 第 4 节 PluginDef / ActionDef / Block 的字段说明、第 5.3 节表达式、第 5.4 节 4 种 mutation、第 5.5 节 6 种积木，改写成简洁的中文说明（不要贴 TypeScript 代码）。
4. 设计要求：
   - id 英文小写短横线；name 中文不超过 8 字；description 一句话
   - initialData 给出合理初始值；数组初始放 0–2 条示例，每个元素带字符串 id
   - 动作 1–4 个，每个都有给 AI 看的清晰 description；有参数的写好 default
   - 卡片 blocks 3–5 个，至少包含一个 action_button 或 form；模板里引用的字段必须在 initialData 中存在
   - 有目标数值的用 metric + progress；记录型的用 form + list；有历史数值的可加 chart
   - views.wear.summary 不超过 12 个字；primaryAction 和 views.mobile.quickAction 选最常用、不需要填参数的动作
   - 不要写 dependsOn 和 subscriptions
5. 图标白名单：原样复制 SPEC 10.5 节，要求只能从中选择。
6. 示例：原样附上 SPEC 6.2 和 6.3 两个完整 JSON，分别标注「示例 1：目标进度型」「示例 2：记录列表型」。
【禁止】不要改其他文件
```

### D1 模型调用与命令行试跑（14:35）

```text
【目标】实现模型调用、JSON 提取和命令行试跑脚本，在不启动服务器的情况下生成插件 JSON。
【只新建】server/ai/llm.ts、server/ai/extractJson.ts、server/ai/generate.ts、server/ai/playground.ts
【契约】SPEC 10.1、10.2、10.4（第 1–3 步和 normalize）、10.6
- generate.ts 导出 async function generatePlugin(prompt: string, opts?: { install?: boolean })，本步骤 install 先不实现
- generate.ts 用 fs 读取 server/ai/prompts/generate.md 作为系统提示词（路径用 import.meta.url 计算）
- validatePlugin 用动态 import('../registry') 获取；如果导入失败，只检查能否解析为 JSON，并打印「registry 未就绪，跳过校验」
- playground.ts：读取命令行参数作为需求，打印耗时、尝试次数、校验错误、最终 JSON
【验收】npm run ai:try -- "做一个背单词打卡插件，每天目标50个" 打印出合法 JSON，耗时 30 秒以内
【禁止】不要改 server/ai 以外的文件；不要运行 npm run dev
```

> 模型慢或报错先查 `.env`：`AI_BASE_URL`、`AI_API_KEY`、`AI_MODEL` 是否正确，模型是否是非推理模型。

### D2 跨插件对话（15:15）

```text
【目标】实现跨插件对话链路，并能在命令行试跑。
【只新建/修改】server/ai/chat.ts、server/ai/playground.ts
【契约】SPEC 10.3 全部、9.3（从 ../registry 导入 loadAll、getPluginsPayload、getPlugin；从 ../store 导入 getState、runAction）
- chat.ts 导出 async function chat(message: string, history: {role:string;content:string}[]): Promise<ChatResponse>
- 系统提示词：读取 prompts/chat.md，再拼接「## 可用动作」（只含 layout.cards 中的插件）和「## 当前数据」（看板插件 + 其依赖 provider，数组只保留最后 8 条，总长 ≤ 6000 字符）和当前日期时间
- 执行 calls 前校验插件与动作存在，最多 5 个，逐个 try/catch
- playground.ts 增加 --chat 参数：npm run ai:try -- --chat "中午食堂花了15"，先 loadAll()，打印 reply 和 calls 执行结果
【验收】npm run ai:try -- --chat "中午在食堂花了15块，提醒我周五交实验报告" 返回 2 个成功的 calls（需要当前预设是 hzau-student）
```

### D3 接入服务器（16:00，与 A 结对）

```text
【目标】把两条 AI 链路接入服务器路由。
【只修改】server/ai/router.ts、server/ai/generate.ts
【契约】SPEC 9.1（ai 两行）、10.3、10.4（第 4、5 步）、9.3（installGeneratedPlugin）
- router.ts：POST /chat 调 chat()；POST /generate-plugin 调 generatePlugin(prompt, { install: true })
- 每个路由整体 try/catch，出错返回 { ok:false, error }，绝不抛到 Express 外
- generate 成功时调用 installGeneratedPlugin，返回 { ok:true, plugin, attempts, ms }
【验收】
curl -X POST http://localhost:3001/api/ai/chat -H "Content-Type: application/json" -d "{\"message\":\"帮我记一杯水\"}"
返回 reply 且页面上饮水数字变化；
curl -X POST http://localhost:3001/api/ai/generate-plugin -H "Content-Type: application/json" -d "{\"prompt\":\"做一个跑步记录插件\"}"
页面自动多出一张卡片
```

### D4 AI 抽屉（16:20）

```text
【目标】实现 AI Copilot 抽屉。
【只修改】web/src/ai/AiCopilotDrawer.tsx（可在 web/src/ai/ 下新建子组件）
【契约】SPEC 8（颜色与圆角）、11.2（aiChat、aiGenerate、setCards、useLive、DEVICE）、11.4（AiCopilotDrawer 的全部行为描述）
- 对话历史保存在组件 state 中，发送时带最近 6 条
- 示例按钮：「中午在食堂花了15块，提醒我周五交实验报告」「我今天喝了多少水？」「帮我决定中午吃什么」
- 造插件示例按钮：「做一个背单词打卡插件，每天目标50个」「做一个跑步记录插件，统计本周里程」
- 发送中禁用按钮，显示加载动画
【验收】电脑上打开抽屉，发送示例消息，看到回复和执行结果标签，对应卡片数据变化；手机上抽屉全屏显示
【禁止】不要修改 web/src/ai 以外的文件
```

### D5 手表视图（17:00）

```text
【目标】实现 Wear OS 风格的圆形手表视图。
【只修改】web/src/devices/WatchView.tsx（可在 web/src/devices/ 下新建子组件）
【契约】SPEC 11.4 中 WatchView 的全部描述；从 web/src/engine/template.ts 导入 buildContext、resolveText；从 client.ts 导入 useLive、runAction
- 表盘：纯黑圆形，内容区留出圆边安全距离；顶部显示当前时间 HH:mm；中间图标 + 插件名（小字）+ summary（大字，白色）；下方圆形主按钮（primary 色，显示动作 label）
- full 模式：页面背景纯黑，表盘居中
- mini 模式：固定在右下角，带「Wear OS 预览」标签，点击标签可折叠
- 新 toast 到达时在表盘中央覆盖显示 3 秒
【验收】第二台手机打开 http://电脑IP:5173/?view=watch 显示圆形表盘，点主按钮后电脑卡片同步；电脑页面右下角有缩小版表盘
```

### D6 扫码与手机快捷栏（17:30）

```text
【目标】实现扫码连接弹窗和手机底部快捷栏。
【只修改】web/src/devices/MobileSyncModal.tsx、web/src/devices/MobileQuickBar.tsx
【契约】SPEC 11.4 中这两个组件的描述；qrcode.react 使用 import { QRCodeSVG } from 'qrcode.react'
- 弹窗：两个标签「手机视图」「手表视图」，二维码 220px，下面显示网址文字；多个 IP 时显示为可点击的芯片
- 快捷栏：玻璃质感底栏，横向滚动的胶囊按钮（图标 + 动作 label），点击执行并有按压回弹
【验收】手机扫码打开页面；手机底部快捷栏点「喝一杯」电脑同步
```

### D7 路演材料（17:45 起，穿插进行）

```text
【目标】写路演逐字稿、问答准备和 AI 测试记录。
【只新建】docs/demo-script.md、docs/qa.md、docs/ai-prompts-test.md
【参考】PLAN.md 第 0、8 节
- demo-script.md：3 分钟版逐字稿（按 PLAN 8.2 表格的时间轴，每段写出完整台词 + 操作口令 + 谁操作），再附 2 分钟压缩版；包含等待 AI 生成时的 15 秒「安全性」讲解台词
- qa.md：PLAN 8.4 的每个问题写 3–4 句口语化回答，再补充 5 个可能的追问
- ai-prompts-test.md：表格列：提示词 / 类型（对话或生成）/ 第1次 / 第2次 / 第3次（成功与否 + 耗时）/ 备注；先列出下方 10 条测试提示词，结果由我填写
```

**测试提示词（D 每条跑 3 次，填进 `docs/ai-prompts-test.md`）**

| 类型 | 提示词 |
| :--- | :--- |
| 对话 | 中午在食堂花了 15 块，再提醒我周五交实验报告 |
| 对话 | 我今天喝了多少水？还差多少？帮我再记一杯 |
| 对话 | 我的绩点是多少？哪门课分最高？ |
| 对话 | 帮我决定中午吃什么 |
| 对话 | 把「提交概率论作业」标记为完成 |
| 生成 | 做一个背单词打卡插件，每天目标 50 个，点一下加 10 个 |
| 生成 | 做一个跑步记录插件，记录每次跑了几公里，显示累计里程 |
| 生成 | 做一个睡眠记录插件，记录每晚睡了几个小时 |
| 生成 | 做一个考研复习进度插件，一共 12 章，点一下完成一章 |
| 生成 | 做一个心情日记插件，可以选今天的心情并写一句话 |

路演只使用 **3 次全部成功且耗时最短** 的对话 1 条 + 生成 1 条。

---

## 通用急救指令（任何人可用）

**页面白屏**

```text
页面白屏。浏览器控制台（F12 → Console）报错如下：
（粘贴完整报错）
请只修改我负责的文件 （填写文件路径） 修复，不要修改其他文件。先告诉我原因，再修改。
```

**TRAE 改了不该改的文件**

```text
你修改了不属于我负责的文件 （文件名）。请撤销对它的修改，只保留对 （我的文件） 的修改。以后只修改我指定的文件。
```

**AI 写的代码和 SPEC 不一致**

```text
你的实现与 SPEC.md 第 X 节不一致：（说明哪里不一致）。请严格按 SPEC 的函数名、字段名、接口路径修改，不要自行改名。
```
