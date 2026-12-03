export type NavItem = {
  href: string;
  label: string;
  icon: string;
  /** 僅 ADMIN 可見 */
  adminOnly?: boolean;
  /** 處長或管理者可見（階段設定等） */
  headOnly?: boolean;
  /** 主管／管理者可見（價格書等） */
  seesAllOnly?: boolean;
};

export type NavGroup = {
  id: string;
  label: string;
  items: NavItem[];
  /** 視覺較輕的底部區塊；項目仍依各自權限過濾 */
  muted?: boolean;
};

export const NAV_GROUPS: NavGroup[] = [
  {
    id: "daily",
    label: "日常工作",
    items: [
      { href: "/dashboard", label: "總覽", icon: "LayoutDashboard" },
      { href: "/opportunities", label: "商機看板", icon: "Target" },
      { href: "/quotes", label: "報價與訂單", icon: "Receipt" },
      { href: "/visits", label: "客戶拜訪", icon: "ListTodo" },
    ],
  },
  {
    id: "masters",
    label: "客戶與價格",
    items: [
      { href: "/customers", label: "客戶管理", icon: "Building2" },
      { href: "/distributors", label: "代理商管理", icon: "Network" },
      { href: "/products", label: "產品型號", icon: "Cpu" },
      { href: "/pricing", label: "價格書與特價", icon: "BadgeDollarSign", seesAllOnly: true },
      { href: "/admin/erp-quotes", label: "ERP 報價單", icon: "FileText", seesAllOnly: true },
    ],
  },
  {
    id: "review",
    label: "代理商審核",
    items: [
      { href: "/registrations", label: "客戶報備審核", icon: "ClipboardCheck" },
      { href: "/distributor-orders", label: "代理商訂單審核", icon: "ShoppingCart" },
      { href: "/registrations#opening", label: "期初異動審核", icon: "Truck" },
    ],
  },
  {
    id: "reports",
    label: "報表與匯入",
    items: [
      { href: "/forecast", label: "預估營收", icon: "TrendingUp" },
      { href: "/reports", label: "業績報表", icon: "BarChart3" },
      { href: "/weekly-report", label: "業務週報", icon: "FileText" },
      { href: "/documents", label: "文件中心", icon: "FolderOpen" },
      { href: "/import", label: "匯入中心", icon: "Upload" },
    ],
  },
  {
    id: "admin",
    label: "系統管理",
    muted: true,
    items: [
      { href: "/admin/users", label: "使用者管理", icon: "Users", adminOnly: true },
      { href: "/admin/stages", label: "階段設定", icon: "GitBranch", headOnly: true },
      { href: "/admin/targets", label: "年度目標", icon: "Flag", adminOnly: true },
      { href: "/admin/audit", label: "稽核紀錄", icon: "ShieldCheck", adminOnly: true },
      { href: "/admin/system", label: "上線檢查", icon: "ServerCog", adminOnly: true },
      { href: "/admin/demo-data", label: "範例資料", icon: "Database", adminOnly: true },
    ],
  },
];
