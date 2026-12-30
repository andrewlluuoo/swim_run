# 泳池机器人跑机计时记录工具 - 需求拆解文档

## 产品概述

- **产品类型**: 测试计时记录工具（工具类应用）
- **场景类型**: <scene_type>prototype-app</scene_type>
- **目标用户**: 星迈创新泳池清洁机器人测试人员（质量评估中心），在泳池边进行跑机测试时使用
- **核心价值**: 替代人工记录，自动计时并实时显示剩余跑机时间，跑机数据可留存、可导出 Excel 统计
- **界面语言**: 中文
- **主题偏好**: 浅色
- **导航模式**: 无导航（单一任务流的工具类应用，一页完成）

---

## 页面结构总览

**页面文件**: `TimerPage.tsx`

| 区域 | 说明 |
|-----|------|
| 顶部计时区 | 当前正在跑机的测试卡片：机器信息 + 大字号已运行时长 + 剩余时长 + 进度条 + 计时控制按钮 |
| 新建测试区 | 快速发起一次跑机测试的表单（机器编号、型号、计划时长、测试人员、备注） |
| 跑机记录列表 | 历史跑机记录表格：机器编号、开始/结束时间、实际时长、状态（进行中/已完成/手动中止）、支持筛选和操作 |

> 三块区域围绕同一份数据（跑机记录）和同一任务流（发起 → 计时 → 完成 → 查看/导出），合并为单页，不拆多页。

---

## 页面布局建议

- **布局模式**: 上下分区 —— 顶部为“进行中的计时器”（视觉焦点，大字号倒计时），中部为快速新建入口，下方为历史记录表格。桌面端上方两区可左右分栏（左：进行中计时，右：新建表单），移动端上下堆叠。
- **视觉重心**: 计时状态 —— 测试人员在泳池边需要一眼看到“还剩多长时间跑完”，剩余时间用最大字号呈现，配进度环/进度条强化剩余感知。
- **结果承载区**: 跑机记录列表即结果承载区；初始态为空状态提示（“暂无跑机记录，先发起新测试”），有数据后默认按开始时间倒序，进行中的记录置顶并带实时刷新。

---

## 数据来源声明

| 数据/操作 | 来源类型 | 实现要求 | mock 兜底 |
|---|---|---|---|
| 跑机记录持久化 | local-persist | localStorage key=`__poolbot_runs`，JSON.parse/stringify + try-catch 异常兜底，页面加载时恢复（含恢复进行中测试的计时基准） | 无 |
| 计时引擎 | demo-mock 之外的前端逻辑 | 纯前端 `Date.now()` 时间戳 + setInterval/requestAnimationFrame 驱动渲染，不依赖任何外部数据 | ✅ 本身为纯计算逻辑 |
| Excel 导出 | import-export | 将记录组装为表格数据（可用 Blob 生成 CSV，或引入 `xlsx` 库生成 .xlsx），`URL.createObjectURL` + `a.click` 触发下载，文件名含导出日期 | 无 |
| 统计汇总 | 前端计算 | 基于已存记录程序化统计（总次数、平均时长、完成率、按机器编号分组汇总），禁止硬编码数值 | 无 |

---

## 功能列表

- **页面/区块**: 泳池机器人跑机计时工具（TimerPage.tsx）
  - **页面目标**: 发起跑机测试 → 实时看到已跑时长与剩余时间 → 测试数据留存并导出 Excel 统计
  - **功能点**:
    - **发起跑机测试**： 填写机器编号（必填）、型号、计划跑机时长（必填，分钟，支持快捷选择常用时长）、测试人员、备注 → 点击“开始跑机”后立即生成一条“进行中”记录并开始计时；同一时间允许多台机器并行跑机（进行中的卡片各自独立计时）
    - **实时计时与剩余时间显示**： 每个进行中的测试卡片显示已运行时长（HH:MM:SS）+ 剩余时长（计划时长 - 已运行，剩余 ≤ 0 时高亮提示“已超时”并转为正计时展示超时时长）+ 进度条/进度环；时间基于开始时间戳计算，页面切回或刷新后计时依然准确
    - **计时控制**（操作型）： 每个进行中卡片提供「暂停/恢复」（暂停期间不累计时长）、「提前结束」（记录实际时长，状态=手动中止）、「完成」（到达或接近计划时长，状态=已完成）；操作后 toast 反馈 + 记录状态即时更新
    - **剩余时间到点提醒**： 剩余时间归零时卡片变色/闪烁提示，并可选播放提示音，帮助测试人员及时捞机
    - **跑机记录列表**： 表格展示全部历史记录（机器编号、型号、测试人员、开始时间、结束时间、计划时长、实际时长、状态、备注），支持按机器编号/状态/日期筛选，默认进行中置顶
    - **删除记录**（操作型）： 行内删除按钮 + Dialog 二次确认 → 从 localStorage 移除 → toast 反馈；触发：记录行操作列；数据契约：记录含 id 字段用于定位
    - **数据统计汇总**： 列表上方 KPI 卡片：累计跑机次数、累计跑机总时长、平均单次时长、完成率（程序化从记录计算）
    - **导出 Excel**： 顶部“导出 Excel”按钮，将当前（含筛选后的）记录导出为 .xlsx/CSV 文件，包含统计汇总行，文件名如 `泳池机器人跑机记录_YYYY-MM-DD.xlsx`

---

## 数据共享配置

单页应用，数据在页面内 state + localStorage 管理，无跨页面共享需求。

```ts
// 跑机测试记录
interface IRunRecord {
  /** 唯一标识 */
  id: string;
  /** 机器编号（必填） */
  machineId: string;
  /** 机器型号（可选） */
  model?: string;
  /** 测试人员 */
  tester?: string;
  /** 计划跑机时长（分钟） */
  plannedMinutes: number;
  /** 开始时间戳 (ms) */
  startedAt: number;
  /** 结束时间戳 (ms)，进行中为 null */
  endedAt: number | null;
  /** 累计暂停时长 (ms)，用于计算实际跑机时长 */
  pausedDurationMs: number;
  /** 状态 */
  status: 'running' | 'paused' | 'completed' | 'aborted';
  /** 备注 */
  remark?: string;
}
```

> **实际时长计算**: `endedAt - startedAt - pausedDurationMs`；进行中的剩余时间 = `plannedMinutes*60000 - (now - startedAt - pausedDurationMs)`。

-------

<scene_type>prototype-app</scene_type>

# UI 设计指南

## 1. 设计推导依据

- **参考意图**: Free Direction —— 无参考材料，从泳池测试场景语义自主建立方向。
- **核心情绪 / 应用类型**: 测试工程师在泳池边记录机器跑机时间——需要“一眼可读的仪表感 + 水下深蓝的沉静”，属于 Tool + 轻量数据记录（app_type 1）。
- **独特记忆点**: 巨型等宽数字倒计时 + 一条随剩余时间收缩的“水面水位条”，把“还剩多久跑完”变成视觉化的排水过程。

## 2. Art Direction

- **方向名**: 泳池仪表台（Poolside Instrument）
- **Design Style**: Swiss Minimalist + Terminal 数字体 —— 测试工具需要秒级读数的确定性，等宽数字与克制网格传达“测量仪器”的精确感，而非消费级 App 的柔软。
- **DNA 参数**: 圆角 subtle（`rounded-md`）/ 阴影 none~subtle / 间距 standard（`gap-4 p-6`）/ 字体方向：无衬线 + 等宽数字 / 装饰手法：水位条、细线分隔、点阵纹理点缀。
- **应用类型**: Tool —— 单屏计时器为主视图 + 记录列表次级视图，纵向流。

## 3. Color System

**色彩关系**: 泳池青蓝主色 + 同色极浅反馈底 + 冷灰白工作台背景 + 深墨文字。
**配色设计理由**: bg 用带轻微冷调的灰白，模拟泳池边瓷砖/仪器台面的中性底；primary 承担“开始计时/运行中”主行动与倒计时数字；记录列表、表格保持中性，运行状态只用青蓝，风险状态（超时）用对齐饱和度的琥珀。
**主色推导**: 泳池水的标准色相落在 190–200°，取清澈泳池青蓝 `hsl(194 85% 42%)` 作为 primary——既是产品语义的直接映射，又在冷白底上有足够对比承载倒计时数字。
**使用比例**: 60% 中性 / 30% 辅助 / 10% primary；倒计时数字、水位条、运行状态徽标用 primary，列表与表格全部中性。

| 角色 | CSS 变量 | Tailwind Class | HSL 值 | 设计说明 |
|---|---|---|---|---|
| bg | `--background` | `bg-background` | hsl(195 20% 97%) | 冷调灰白页面背景 |
| card | `--card` | `bg-card` | hsl(0 0% 100%) | 纯白卡片、计时面板、表格容器 |
| text | `--foreground` | `text-foreground` | hsl(200 30% 12%) | 深墨蓝黑，标题与正文 |
| textMuted | `--muted-foreground` | `text-muted-foreground` | hsl(200 12% 45%) | 记录元信息、占位符、表头 |
| primary | `--primary` | `bg-primary` / `text-primary` | hsl(194 85% 42%) | 开始/暂停按钮、倒计时数字、运行徽标 |
| primaryForeground | `--primary-foreground` | `text-primary-foreground` | hsl(195 60% 98%) | primary 上的文字图标 |
| accent | `--accent` | `bg-accent` | hsl(194 60% 93%) | 行 hover、选中浅底、菜单状态 |
| accentForeground | `--accent-foreground` | `text-accent-foreground` | hsl(195 60% 25%) | accent 上的文字图标 |
| border | `--border` | `border-border` | hsl(195 15% 87%) | 输入框、卡片、表格分隔线 |

**语义色提示**:
- 成功/已完成：`hsl(160 55% 38%)`；三态 bg `hsl(160 55% 94%)` / border `hsl(160 45% 80%)` / text `hsl(160 55% 30%)`。
- 警告/超时：`hsl(36 80% 45%)`；三态 bg `hsl(36 80% 95%)` / border `hsl(36 70% 82%)` / text `hsl(36 80% 35%)`。
- 错误/中止：`hsl(350 65% 48%)`；三态 bg `hsl(350 65% 95%)` / border `hsl(350 55% 84%)` / text `hsl(350 65% 40%)`。
- 三色饱和度均与 primary（85%）保持 ±20% 内、同为中高饱和冷中带暖的仪器语义色，不刺眼不跳色。

## 4. 字体与节奏

- **font-display**: Space Grotesk —— 数字与标题的机械感，与计时工具气质契合。
- **font-body**: Noto Sans SC —— 中文记录、表单、表格的清晰可读。
- **倒计时数字**: 单独用 IBM Plex Mono，`text-6xl md:text-8xl tabular-nums`，秒级跳动不抖动布局。
- **字号**: H1 text-3xl；面板数字 text-6xl~8xl；body text-base；表格/元信息 text-sm。
- **圆角**: 小 —— `rounded-md`，仪器面板感，避免圆润消费风。

## 5. 全局布局契约

- **Reference Layout Use**: 按需求结构推导。
- **Page / Section Order**: ① 计时主面板（当前任务、大数字倒计时、水位条、开始/暂停/结束）② 历史记录列表（批次、机器编号、时长、状态、筛选）③ 导出 Excel 入口与统计摘要条。
- **Standard Content Zone**: Tool 型 `max-w-4xl mx-auto`，计时面板可居中收窄至 `max-w-2xl`。
- **Shell / Frame Alignment**: 同宽对齐——顶栏与内容区共享同一 max-w 节奏。
- **Padding & Rhythm**: `px-4 md:px-6 py-8`，卡片间 `gap-4`，保持 8px 倍数。
- **Full-bleed Zones**: 无；水位条在卡片内全宽，不做页面级全宽元素。
- **Local Narrowing**: 新建任务表单、机器编号输入收窄至 `max-w-lg`。
- **Overflow Strategy**: 历史记录表格在窄屏 `overflow-x-auto`，行数多时列表区独立滚动。
- **Flexibility Boundary**: 允许移动端倒计时降为 text-5xl、卡片 p-4；不允许更改主色、圆角、等宽数字约定。

## 6. 视觉与动效

- **装饰**: 水位条（随剩余时间从满到空收缩的青蓝渐变条）、卡片底部细微水波点阵纹理。
- **阴影/边界**: 轻 —— 边框为主、`shadow-sm` 仅计时面板。
- **动效**: 克制 —— 秒数字用 `tabular-nums` 直接跳变；水位条宽度用 1s linear 过渡；状态切换（运行→完成）徽标做 200ms 淡入；结束计时时水位条淡出 + 成功色徽标淡入一次。

## 7. 组件原则

- 计时按钮三态明确：未开始（primary 开始）/ 运行中（accent 底 + 暂停）/ 已结束（outline 复位）。
- 记录行 hover 用 `bg-accent`，运行中的记录行左侧 2px primary 竖线标记，不只靠颜色——附带“运行中”文字徽标。
- 空状态：无记录时显示仪器风格的虚线框 + “暂无跑机记录”文案，与整体视觉一致。
- 导出按钮为 secondary，成功后 toast 使用成功语义色三态。

## 8. Image Direction

- **Image Role**: 无强制图片需求，优先通过排版、等宽数字和水位条建立视觉记忆点。
- **Image Art Direction**: 无。
- **Image Prompt Keywords**: 无。
- **Image Avoidance**: 避免插入通用泳池照片或卡通机器人插图，会破坏仪器面板的克制气质。

## 9. Anti-patterns

- **Split personality**: 计时页与记录页使用不同的 max-w、圆角或阴影；全站统一 max-w-4xl 与 rounded-md。
- **Phantom tokens**: 编造 `--timer-track` 等未定义变量；水位条用已定义 token 或在主题补齐后再引用。
- **Default SaaS drift**: 回到默认蓝紫按钮；primary 必须是泳池青蓝，绑定产品语义。
- **Invisible interaction**: 记录行、导出按钮只有 hover 没有 focus-visible；键盘操作需 `ring-2 ring-primary`。
- **Mono-hue tyranny**: 表格边框、表头 icon、链接全部刷 primary；列表区域保持中性，primary 只出现在计时面板与主 CTA。
- **Status color drift**: 超时警告用刺眼纯红大色块；警告琥珀与主色饱和度对齐，仅以徽标和行内标记表达。