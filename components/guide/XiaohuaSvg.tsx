export type XiaohuaMood = "happy" | "wave" | "think";

export interface XiaohuaSvgProps {
  size?: number;
  mood?: XiaohuaMood;
  /** 朗讀中：嘴巴張開（搭配外層 .xh-talk 動畫） */
  talking?: boolean;
  className?: string;
  title?: string;
}

/**
 * 小驊 v2（方向 A「圓糰小藍」，Gemini Pro 設計）：圓滾滾的藍色糰子＋白色臉＋迷你耳機。
 * 扁平純色、只用原廠官網色系：#008BD5 / #004DA0 / 白，點綴 #F7981C。
 * 另兩個方向保留在 ./xiaohua-options/（B 音波小精靈、C 小天使耳機頭），可直接替換。
 * 純展示元件：無 <style>、無外部資源、無濾鏡與漸層（符合嚴格 CSP）。
 */
export default function XiaohuaSvg({
  size = 56,
  mood = "happy",
  talking = false,
  className,
  title,
}: XiaohuaSvgProps) {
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

      {/* 迷你耳機頭帶 */}
      <path
        d="M 22.5 59 A 37.5 35 0 0 1 97.5 59"
        fill="none"
        stroke="#004DA0"
        strokeWidth="5.2"
        strokeLinecap="round"
      />

      {/* 左小手（自然垂放） */}
      <ellipse
        cx="25"
        cy="83"
        rx="6"
        ry="4.5"
        transform="rotate(24 25 83)"
        fill="#008BD5"
      />

      {/* 右小手（依 mood 切換姿勢） */}
      {mood === "wave" ? (
        <g strokeLinecap="round">
          <path
            d="M 88 85 Q 100 84 108 77"
            fill="none"
            stroke="#008BD5"
            strokeWidth="9.5"
          />
          <path
            d="M 112 71 Q 116 75 114 80"
            fill="none"
            stroke="#F7981C"
            strokeWidth="2.5"
          />
        </g>
      ) : (
        <ellipse
          cx="95"
          cy="83"
          rx="6"
          ry="4.5"
          transform="rotate(-24 95 83)"
          fill="#008BD5"
        />
      )}

      {/* 圓滾滾藍色糰子主體 */}
      <path
        d="M 60 32 C 82 32, 95 47, 95 68 C 95 88, 82 100, 60 100 C 38 100, 25 88, 25 68 C 25 47, 38 32, 60 32 Z"
        fill="#008BD5"
      />

      {/* 左右迷你耳罩 */}
      <rect x="17" y="49" width="11" height="20" rx="5.5" fill="#004DA0" />
      <rect x="20.5" y="55.5" width="3.2" height="7" rx="1.6" fill="#F7981C" />
      <rect x="92" y="49" width="11" height="20" rx="5.5" fill="#004DA0" />
      <rect x="96.3" y="55.5" width="3.2" height="7" rx="1.6" fill="#F7981C" />

      {/* 白色圓角臉部區塊 */}
      <rect x="35" y="45" width="50" height="34" rx="17" fill="#FFFFFF" />

      {/* 臉頰淡淡陽光橘腮紅 */}
      <ellipse cx="41.5" cy="67" rx="3.4" ry="2" fill="#F7981C" fillOpacity="0.35" />
      <ellipse cx="78.5" cy="67" rx="3.4" ry="2" fill="#F7981C" fillOpacity="0.35" />

      {/* 大眼睛（think 時看向右上方） */}
      {mood === "think" ? (
        <g>
          <circle
            cx="48.5"
            cy="59.5"
            r="5"
            fill="#FFFFFF"
            stroke="#004DA0"
            strokeWidth="1.6"
          />
          <circle cx="50.4" cy="58.2" r="2.9" fill="#004DA0" />
          <circle cx="51.2" cy="57.4" r="0.95" fill="#FFFFFF" />

          <circle
            cx="71.5"
            cy="59.5"
            r="5"
            fill="#FFFFFF"
            stroke="#004DA0"
            strokeWidth="1.6"
          />
          <circle cx="73.4" cy="58.2" r="2.9" fill="#004DA0" />
          <circle cx="74.2" cy="57.4" r="0.95" fill="#FFFFFF" />
        </g>
      ) : (
        <g>
          <circle cx="48.5" cy="59.5" r="4.8" fill="#004DA0" />
          <circle cx="46.9" cy="57.8" r="1.7" fill="#FFFFFF" />

          <circle cx="71.5" cy="59.5" r="4.8" fill="#004DA0" />
          <circle cx="69.9" cy="57.8" r="1.7" fill="#FFFFFF" />
        </g>
      )}

      {/* 嘴巴（talking 張開橢圓／預設微笑／思考微彎） */}
      {talking ? (
        <ellipse cx="60" cy="69.5" rx="4" ry="4.4" fill="#004DA0" />
      ) : mood === "think" ? (
        <path
          d="M 56.5 70 Q 60.5 71.4 63.8 68.8"
          fill="none"
          stroke="#004DA0"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      ) : (
        <path
          d="M 54 67.5 Q 60 73.5 66 67.5"
          fill="none"
          stroke="#004DA0"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      )}

      {/* think 狀態小問號 */}
      {mood === "think" ? (
        <g>
          <path
            d="M 101 21 C 101 15.5, 110.5 15.5, 110.5 21 C 110.5 24.5, 105.8 25, 105.8 28.5"
            fill="none"
            stroke="#F7981C"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="105.8" cy="34" r="2.1" fill="#F7981C" />
        </g>
      ) : null}
    </svg>
  );
}
