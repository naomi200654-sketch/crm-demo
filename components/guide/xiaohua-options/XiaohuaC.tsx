export type XiaohuaMood = "happy" | "wave" | "think";

/**
 * 方向 C「小天使耳機頭」：圓頭＋小身體、極簡耳機、兩片小白翅膀與細細橘色光環。
 * 純展示元件（無 client state、無濾鏡/漸層、僅使用原廠官網色系）。
 */
export default function XiaohuaC({
  size = 56,
  mood = "happy",
  talking = false,
  className,
  title,
}: {
  size?: number;
  mood?: XiaohuaMood;
  talking?: boolean;
  className?: string;
  title?: string;
}) {
  const hasTitle = Boolean(title);

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 120 120"
      width={size}
      height={size}
      className={className}
      role={hasTitle ? "img" : undefined}
      aria-hidden={hasTitle ? undefined : "true"}
    >
      {hasTitle ? <title>{title}</title> : null}

      {/* 頭頂細細陽光橘光環 */}
      <ellipse
        cx="60"
        cy="14"
        rx="15"
        ry="4"
        fill="none"
        stroke="#F7981C"
        strokeWidth="2.8"
      />

      {/* 背後兩片輕巧小白翅膀 */}
      <path
        d="M 44 82 C 33 74, 21 76, 22 84 C 23 90, 33 91, 43 88 Z"
        fill="#FFFFFF"
        stroke="#008BD5"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M 76 82 C 87 74, 99 76, 98 84 C 97 90, 87 91, 77 88 Z"
        fill="#FFFFFF"
        stroke="#008BD5"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />

      {/* 圓潤小身體 */}
      <path
        d="M 44 76 C 41 85, 42 103, 50 106 C 54 108, 66 108, 70 106 C 78 103, 79 85, 76 76 Z"
        fill="#008BD5"
      />

      {/* 左小手（自然垂放） */}
      <path
        d="M 44 86 Q 38 92 40 98"
        fill="none"
        stroke="#008BD5"
        strokeWidth="7.5"
        strokeLinecap="round"
      />

      {/* 右小手（依 mood 切換姿勢） */}
      {mood === "wave" ? (
        <g strokeLinecap="round">
          <path
            d="M 75 86 Q 94 84 105 68"
            fill="none"
            stroke="#008BD5"
            strokeWidth="7.5"
          />
          <path
            d="M 109 61 Q 114 66 112 72"
            fill="none"
            stroke="#F7981C"
            strokeWidth="2.4"
          />
        </g>
      ) : (
        <path
          d="M 76 86 Q 82 92 80 98"
          fill="none"
          stroke="#008BD5"
          strokeWidth="7.5"
          strokeLinecap="round"
        />
      )}

      {/* 極簡耳機頭帶 */}
      <path
        d="M 31 56 A 29 28 0 0 1 89 56"
        fill="none"
        stroke="#008BD5"
        strokeWidth="4.5"
        strokeLinecap="round"
      />

      {/* 圓圓白色頭 */}
      <ellipse
        cx="60"
        cy="56"
        rx="26"
        ry="23"
        fill="#FFFFFF"
        stroke="#008BD5"
        strokeWidth="1.8"
      />

      {/* 極簡左右耳罩 */}
      <rect x="25.5" y="47" width="10" height="19" rx="5" fill="#008BD5" />
      <rect x="29.5" y="53" width="2" height="7" rx="1" fill="#FFFFFF" />
      <rect x="84.5" y="47" width="10" height="19" rx="5" fill="#008BD5" />
      <rect x="88.5" y="53" width="2" height="7" rx="1" fill="#FFFFFF" />

      {/* 雙頰淡淡陽光橘腮紅 */}
      <ellipse cx="42.5" cy="62" rx="3.4" ry="2" fill="#F7981C" fillOpacity="0.32" />
      <ellipse cx="77.5" cy="62" rx="3.4" ry="2" fill="#F7981C" fillOpacity="0.32" />

      {/* 大眼睛（think 時看向右上方） */}
      {mood === "think" ? (
        <g>
          <circle
            cx="49.5"
            cy="54.5"
            r="5"
            fill="#FFFFFF"
            stroke="#004DA0"
            strokeWidth="1.6"
          />
          <circle cx="51.4" cy="53.2" r="2.9" fill="#004DA0" />
          <circle cx="52.2" cy="52.4" r="0.95" fill="#FFFFFF" />

          <circle
            cx="70.5"
            cy="54.5"
            r="5"
            fill="#FFFFFF"
            stroke="#004DA0"
            strokeWidth="1.6"
          />
          <circle cx="72.4" cy="53.2" r="2.9" fill="#004DA0" />
          <circle cx="73.2" cy="52.4" r="0.95" fill="#FFFFFF" />
        </g>
      ) : (
        <g>
          <circle cx="49.5" cy="54.5" r="4.8" fill="#004DA0" />
          <circle cx="47.9" cy="52.8" r="1.7" fill="#FFFFFF" />

          <circle cx="70.5" cy="54.5" r="4.8" fill="#004DA0" />
          <circle cx="68.9" cy="52.8" r="1.7" fill="#FFFFFF" />
        </g>
      )}

      {/* 嘴巴（talking 張開橢圓／預設微笑／思考微彎） */}
      {talking ? (
        <ellipse cx="60" cy="64.5" rx="4" ry="4.4" fill="#004DA0" />
      ) : mood === "think" ? (
        <path
          d="M 56.8 65 Q 60.5 66.4 63.8 63.8"
          fill="none"
          stroke="#004DA0"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      ) : (
        <path
          d="M 54 63 Q 60 69 66 63"
          fill="none"
          stroke="#004DA0"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      )}

      {/* think 狀態小問號 */}
      {mood === "think" ? (
        <g>
          <path
            d="M 97 22 C 97 16.5, 106.5 16.5, 106.5 22 C 106.5 25.5, 101.8 26, 101.8 29.5"
            fill="none"
            stroke="#F7981C"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="101.8" cy="35" r="2.1" fill="#F7981C" />
        </g>
      ) : null}
    </svg>
  );
}
