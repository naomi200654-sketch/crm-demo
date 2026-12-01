import type { Config } from "tailwindcss";
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: { 50: "#eff6ff", 100: "#dbeafe", 500: "#3b82f6", 600: "#2563eb", 700: "#1d4ed8", 900: "#1e3a8a" },
        // 原廠官網色系（取自原廠.com.tw logo.svg 與 layout.css／index.css）：手冊與小驊專用
        cm: {
          blue: "#004DA0", // logo 字標深藍：主色、按鈕底色、重點文字（白字對比 8.2:1）
          navy: "#003D80", // 按鈕 hover（cm-blue 加深，白字對比 10.6:1）
          sky: "#008BD5", // logo 藍：插圖與大面積裝飾、焦點框（不用於小字）
          mist: "#ACDDF7", // logo 漸層淺藍：淺色填色、邊框強調
          cloud: "#E8F5FD", // 由 #ACDDF7 淡化的背景色（深藍字對比 7.4:1）
          sun: "#F7981C", // 官網 CSS 強調橘：樂觀點綴（只配深色字 #303030，對比 5.9:1）
          ink: "#303030", // 官網內文色
          slate: "#354052", // 官網次要深色
          muted: "#717071", // logo 灰：次要文字（白底對比 4.9:1）
          line: "#DFE3E9", // 官網框線色
          bg: "#F1F4F8", // 官網淺灰底
          sunlight: "#FEF3E2", // 由 #F7981C 淡化：小提醒底色
          sunink: "#7A4100", // 由 #F7981C 加深：小提醒文字（對比 7.4:1）
        },
      },
    },
  },
  plugins: [],
};
export default config;
