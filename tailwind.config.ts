import type { Config } from "tailwindcss";
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#E8F5FD", // = cm.cloud
          100: "#D3ECFB",
          200: "#ACDDF7", // = cm.mist（logo 漸層淺藍）
          300: "#82C9EF", // logo 漸層
          400: "#1796DA", // logo 漸層（不可當白底小字，3.28:1）
          500: "#008BD5", // = cm.sky（不可當白底小字 3.71:1；可當邊框/焦點框/圖形）
          600: "#004DA0", // = cm.blue 主色（白字 8.17:1）
          700: "#003D80", // = cm.navy（白字 10.6:1）
          800: "#00336B",
          900: "#002650", // 側邊欄底色
          950: "#001A38",
        },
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
