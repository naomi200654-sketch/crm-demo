export type XiaohuaMood = "happy" | "wave" | "think";

/**
 * 方向 B「音波小精靈」：圓潤水滴造型、頭頂一道陽光橘音波與輕巧小翅膀。
 * 純展示元件（無 client state、無濾鏡/漸層、僅使用原廠官網色系）。
 */
export default function XiaohuaB({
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

      {/* 頭頂一道陽光橘音波（取代光環） */}
      <path
        d="M 34 21 C 38 21, 39 16, 43 16 C 47 16, 48 25, 52 25 C 56 25, 56 13, 60 13 C 64 13, 64 25, 68 25 C 72 25, 73 16, 77 16 C 81 16, 82 21, 86 21"
        fill="none"
        stroke="#F7981C"
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* 背後兩片輕巧小翅膀 */}
      <path
        d="M 30 78 C 19 69, 11 73, 13 80 C 15 86, 23 87, 31 85 Z"
        fill="#008BD5"
      />
      <path
        d="M 90 78 C 101 69, 109 73, 107 80 C 105 86, 97 87, 89 85 Z"
        fill="#008BD5"
      />

      {/* 揮手狀態：舉起的小手與動態弧線 */}
      {mood === "wave" ? (
        <g strokeLinecap="round">
          <path
            d="M 85 73 Q 98 69 105 56"
            fill="none"
            stroke="#008BD5"
            strokeWidth="8.5"
          />
          <path
            d="M 109 49 Q 114 54 112 60"
            fill="none"
            stroke="#F7981C"
            strokeWidth="2.5"
          />
        </g>
      ) : null}

      {/* 圓潤淺藍水滴精靈主體 */}
      <path
        d="M 60 33 C 67 33, 92 56, 92 77 C 92 94, 78 104, 60 104 C 42 104, 28 94, 28 77 C 28 56, 53 33, 60 33 Z"
        fill="#ACDDF7"
        stroke="#008BD5"
        strokeWidth="1.8"
      />

      {/* 雙頰淡淡陽光橘腮紅 */}
      <ellipse cx="40.5" cy="80" rx="3.8" ry="2.2" fill="#F7981C" fillOpacity="0.38" />
      <ellipse cx="79.5" cy="80" rx="3.8" ry="2.2" fill="#F7981C" fillOpacity="0.38" />

      {/* 大眼睛（think 時看向右上方） */}
      {mood === "think" ? (
        <g>
          <circle
            cx="48"
            cy="72"
            r="5.4"
            fill="#ACDDF7"
            stroke="#004DA0"
            strokeWidth="1.7"
          />
          <circle cx="50.1" cy="70.6" r="3.1" fill="#004DA0" />
          <circle cx="51" cy="69.7" r="1" fill="#ACDDF7" />

          <circle
            cx="72"
            cy="72"
            r="5.4"
            fill="#ACDDF7"
            stroke="#004DA0"
            strokeWidth="1.7"
          />
          <circle cx="74.1" cy="70.6" r="3.1" fill="#004DA0" />
          <circle cx="75" cy="69.7" r="1" fill="#ACDDF7" />
        </g>
      ) : (
        <g>
          <circle cx="48" cy="72" r="5.2" fill="#004DA0" />
          <circle cx="46.3" cy="70.1" r="1.9" fill="#ACDDF7" />

          <circle cx="72" cy="72" r="5.2" fill="#004DA0" />
          <circle cx="70.3" cy="70.1" r="1.9" fill="#ACDDF7" />
        </g>
      )}

      {/* 嘴巴（talking 張開橢圓／預設微笑／思考微彎） */}
      {talking ? (
        <ellipse cx="60" cy="82.5" rx="4.4" ry="4.8" fill="#004DA0" />
      ) : mood === "think" ? (
        <path
          d="M 56.5 83 Q 60.5 84.5 64 81.8"
          fill="none"
          stroke="#004DA0"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      ) : (
        <path
          d="M 53.5 80.5 Q 60 87 66.5 80.5"
          fill="none"
          stroke="#004DA0"
          strokeWidth="2.7"
          strokeLinecap="round"
        />
      )}

      {/* think 狀態小問號 */}
      {mood === "think" ? (
        <g>
          <path
            d="M 96 29 C 96 23.5, 105.5 23.5, 105.5 29 C 105.5 32.5, 100.8 33, 100.8 36.5"
            fill="none"
            stroke="#F7981C"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="100.8" cy="42" r="2.1" fill="#F7981C" />
        </g>
      ) : null}
    </svg>
  );
}
