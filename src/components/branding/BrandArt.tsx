/**
 * 品牌视觉元素：泳池清洁机器人线稿插画 + 水波（全部内联 SVG）。
 * 设计语言对齐「泳池仪表台」方向——线稿而非照片/卡通，颜色走主题 CSS 变量
 * （--primary 泳池青蓝 / --accent 浅水色 / --muted-foreground / --card），
 * 保持测试仪器的克制气质，随主题浅色模式渲染。
 */

/** Logo 标识：圆角浅水色底 + 机器人侧视线稿 + 水波（顶栏/登录页/项目选择页） */
export function RobotMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      className={className}
      aria-hidden="true"
      role="img"
    >
      <rect
        x="1"
        y="1"
        width="38"
        height="38"
        rx="10"
        fill="var(--accent)"
      />
      {/* 顶部提手 */}
      <path
        d="M14 15 V11.5 Q14 9.5 16 9.5 H24 Q26 9.5 26 11.5 V15"
        fill="none"
        stroke="var(--primary)"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      {/* 机身 */}
      <rect
        x="9"
        y="15"
        width="22"
        height="11"
        rx="3.5"
        fill="var(--card)"
        stroke="var(--primary)"
        strokeWidth="1.8"
      />
      {/* 驱动轮 */}
      <circle cx="12.5" cy="26.5" r="3" fill="var(--accent)" stroke="var(--primary)" strokeWidth="1.6" />
      <circle cx="27.5" cy="26.5" r="3" fill="var(--accent)" stroke="var(--primary)" strokeWidth="1.6" />
      {/* 水波 */}
      <path
        d="M7 33.5 q1.75 -2.6 3.5 0 t3.5 0 t3.5 0 t3.5 0 t3.5 0 t3.5 0 t3.5 0 t3.5 0"
        fill="none"
        stroke="var(--primary)"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      {/* 气泡 */}
      <circle cx="31" cy="7" r="1.6" fill="none" stroke="var(--primary)" strokeWidth="1" />
      <circle cx="34.5" cy="11" r="1" fill="var(--primary)" opacity="0.8" />
    </svg>
  );
}

/**
 * 泳池场景插画：水面波线 + 瓷砖池底 + 行进中的清洁机器人线稿（登录页品牌面板）。
 */
export function PoolSceneIllustration({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 320 210"
      className={className}
      aria-hidden="true"
      role="img"
    >
      {/* 水体 */}
      <rect x="0" y="0" width="320" height="210" rx="14" fill="var(--accent)" />
      {/* 水面波线（两层错开） */}
      <path
        d="M14 42 q14 -10 28 0 t28 0 t28 0 t28 0 t28 0 t28 0 t28 0 t28 0 t28 0 t28 0"
        fill="none"
        stroke="var(--primary)"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.55"
      />
      <path
        d="M30 52 q14 -8 28 0 t28 0 t28 0 t28 0 t28 0 t28 0 t28 0 t28 0 t28 0"
        fill="none"
        stroke="var(--primary)"
        strokeWidth="1.6"
        strokeLinecap="round"
        opacity="0.25"
      />
      {/* 波光 */}
      <g stroke="var(--primary)" strokeWidth="2.4" strokeLinecap="round" opacity="0.3">
        <path d="M46 68 h18" />
        <path d="M126 80 h24" />
        <path d="M216 68 h14" />
        <path d="M84 92 h12" />
      </g>
      {/* 瓷砖池底 */}
      <g stroke="var(--primary)" opacity="0.18" strokeWidth="1.6">
        <path d="M24 182 h272" />
        <path d="M24 190 h272" />
        <path d="M64 182 v8" />
        <path d="M104 182 v8" />
        <path d="M144 182 v8" />
        <path d="M184 182 v8" />
        <path d="M224 182 v8" />
        <path d="M264 182 v8" />
      </g>
      {/* 行进轨迹 */}
      <path
        d="M34 152 h46"
        stroke="var(--primary)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray="5 6"
        opacity="0.5"
      />
      {/* 机身 */}
      <rect
        x="100"
        y="106"
        width="118"
        height="48"
        rx="12"
        fill="var(--card)"
        stroke="var(--primary)"
        strokeWidth="2"
      />
      {/* 面板细节 */}
      <rect
        x="112"
        y="118"
        width="26"
        height="8"
        rx="3"
        fill="none"
        stroke="var(--primary)"
        strokeWidth="1.5"
        opacity="0.55"
      />
      <circle cx="236" cy="124" r="3" fill="var(--primary)" />
      {/* 顶部提手 */}
      <path
        d="M186 106 V92 q0 -6 6 -6 h16 q6 0 6 6 V106"
        fill="var(--card)"
        stroke="var(--primary)"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {/* 驱动轮 */}
      <circle cx="116" cy="152" r="15" fill="var(--accent)" stroke="var(--primary)" strokeWidth="2" />
      <circle cx="202" cy="152" r="15" fill="var(--accent)" stroke="var(--primary)" strokeWidth="2" />
      {/* 底部滚刷（虚线示意） */}
      <rect
        x="130"
        y="154"
        width="58"
        height="7"
        rx="3.5"
        fill="none"
        stroke="var(--primary)"
        strokeWidth="1.8"
        strokeDasharray="4 3"
        opacity="0.8"
      />
      {/* 尾流气泡 */}
      <g fill="none" stroke="var(--primary)" strokeWidth="1.6" opacity="0.7">
        <circle cx="246" cy="120" r="5" />
        <circle cx="258" cy="108" r="3" />
        <circle cx="251" cy="98" r="2" />
      </g>
    </svg>
  );
}

/** 空状态插画：待命的小机器人 + 水波与行进虚线（跑机记录/机器登记空态） */
export function RobotEmpty({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 150 96"
      className={className}
      aria-hidden="true"
      role="img"
    >
      {/* 水波底线 */}
      <path
        d="M10 68 q5 -6 10 0 t10 0 t10 0 t10 0 t10 0 t10 0 t10 0 t10 0 t10 0 t10 0 t10 0"
        fill="none"
        stroke="var(--primary)"
        strokeWidth="1.8"
        strokeLinecap="round"
        opacity="0.5"
      />
      {/* 行进轨迹 */}
      <path
        d="M16 56 h16"
        stroke="var(--muted-foreground)"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeDasharray="3 4"
        opacity="0.6"
      />
      {/* 机身 */}
      <rect
        x="42"
        y="30"
        width="62"
        height="26"
        rx="8"
        fill="var(--card)"
        stroke="var(--muted-foreground)"
        strokeWidth="1.6"
      />
      {/* 顶部提手 */}
      <path
        d="M84 30 v-6 q0 -4 4 -4 h8 q4 0 4 4 v6"
        fill="none"
        stroke="var(--muted-foreground)"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      {/* 驱动轮 */}
      <circle cx="51" cy="56" r="6" fill="var(--accent)" stroke="var(--muted-foreground)" strokeWidth="1.6" />
      <circle cx="95" cy="56" r="6" fill="var(--accent)" stroke="var(--muted-foreground)" strokeWidth="1.6" />
      {/* 气泡 */}
      <g fill="none" stroke="var(--muted-foreground)" strokeWidth="1.4" opacity="0.7">
        <circle cx="116" cy="30" r="4" />
        <circle cx="124" cy="22" r="2" />
      </g>
    </svg>
  );
}
