import {
  AlertTriangle,
  BadgePercent,
  BarChart2,
  BookOpen,
  Bot,
  Briefcase,
  Building2,
  Calendar,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  DollarSign,
  Eye,
  FileCheck,
  FileSignature,
  FileText,
  Globe,
  Home,
  LayoutDashboard,
  LayoutTemplate,
  ListChecks,
  Mail,
  Megaphone,
  MessageSquare,
  Receipt,
  Repeat,
  Settings,
  Share2,
  ShieldCheck,
  Ticket,
  Trash2,
  User,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  Wallet,
  Zap,
} from "lucide-react";

// The admin menu. Each page keeps its own address and permission key (Settings → staff permissions).
// "tabs" joins related pages: one menu entry, with tabs across the top of the page.
// newTab pages are separate dashboards with their own sign-in.
export const fullMenuGroups = [
  {
    label: "Home",
    groupIcon: <LayoutDashboard size={14} />,
    items: [
      { name: "Dashboard", path: "/admin", key: "dashboard", icon: <LayoutDashboard size={20} /> },
      { name: "Analytics", path: "/admin/analytics", key: "analytics", icon: <Globe size={20} /> },
      {
        name: "Tasks", path: "/admin/tasks", key: "tasks", icon: <ClipboardList size={20} />,
        tabs: [
          { name: "Tasks", path: "/admin/tasks", key: "tasks" },
          { name: "To-do list", path: "/admin/todo", key: "todo" },
        ],
      },
    ],
  },
  {
    label: "Bookings",
    groupIcon: <Calendar size={14} />,
    items: [
      { name: "Today", path: "/admin/today", key: "bookings", icon: <Zap size={20} /> },
      { name: "Bookings", path: "/admin/bookings", key: "bookings", icon: <Calendar size={20} /> },
      { name: "Calendar", path: "/admin/calendar", key: "calendar", icon: <CalendarDays size={20} /> },
      {
        name: "Regular Cleans", path: "/admin/subscriptions", key: "subscriptions", icon: <Repeat size={20} />,
        tabs: [
          { name: "Regular cleans", path: "/admin/subscriptions", key: "subscriptions" },
          { name: "Recurring", path: "/admin/recurring", key: "recurring" },
        ],
      },
      {
        name: "Quotes", path: "/admin/quotes", key: "quotes", icon: <FileText size={20} />,
        tabs: [
          { name: "New quote", path: "/admin/quotes", key: "quotes", exact: true },
          { name: "Quote history", path: "/admin/quotes/history", key: "quotes" },
        ],
      },
      { name: "Job Tracker", path: "/admin/jobs", key: "jobs", icon: <ClipboardList size={20} /> },
      { name: "Company Jobs", path: "/admin/company-jobs", key: "company-jobs", icon: <UserCog size={20} /> },
    ],
  },
  {
    label: "Schedule",
    groupIcon: <CalendarRange size={14} />,
    items: [
      { name: "Rota", path: "/admin/rota", key: "rota", icon: <CalendarRange size={20} /> },
      { name: "Assign Jobs", path: "/admin/assign-jobs", key: "assign-jobs", icon: <UserCheck size={20} /> },
      { name: "Job Visibility", path: "/admin/job-visibility", key: "job-visibility", icon: <Eye size={20} /> },
      { name: "Staffing Forecast", path: "/admin/staffing", key: "staffing", icon: <CalendarClock size={20} /> },
      { name: "Checklist", path: "/admin/checklist", key: "checklist", icon: <ListChecks size={20} /> },
    ],
  },
  {
    label: "Customers",
    groupIcon: <User size={14} />,
    items: [
      { name: "Customers", path: "/admin/customers", key: "customers", icon: <User size={20} /> },
      {
        name: "Leads", path: "/admin/leads", key: "leads", icon: <UserPlus size={20} />,
        tabs: [
          { name: "Leads", path: "/admin/leads", key: "leads" },
          { name: "Pipeline", path: "/admin/pipeline", key: "pipeline" },
        ],
      },
      { name: "Complaints", path: "/admin/complaints", key: "complaints", icon: <AlertTriangle size={20} /> },
      { name: "Contracts", path: "/admin/contracts", key: "contracts", icon: <FileCheck size={20} /> },
      { name: "Commercial Hub", path: "/admin/commercial", key: "commercial", icon: <Building2 size={20} /> },
    ],
  },
  {
    label: "Team",
    groupIcon: <Users size={14} />,
    items: [
      {
        name: "Staff", path: "/admin/workers", key: "workers", icon: <Briefcase size={20} />,
        tabs: [
          { name: "Staff", path: "/admin/workers", key: "workers" },
          { name: "Live map", path: "/admin/live-map", key: "workers" },
        ],
      },
      {
        name: "Applicants", path: "/admin/applicants", key: "applicants", icon: <Users size={20} />,
        tabs: [
          { name: "Applicants", path: "/admin/applicants", key: "applicants" },
          { name: "Interview questions", path: "/admin/interview-questions", key: "applicants" },
        ],
      },
      { name: "Worker Performance", path: "/admin/worker-performance", key: "worker-performance", icon: <BarChart2 size={20} /> },
      { name: "Staff Pay", path: "/admin/staff-pay", key: "staff-pay", icon: <DollarSign size={20} /> },
      { name: "Send Guides", path: "/admin/guide-distribution", key: "guide-distribution", icon: <BookOpen size={20} /> },
    ],
  },
  {
    label: "Finance",
    groupIcon: <DollarSign size={14} />,
    items: [
      { name: "Invoice", path: "/admin/invoice-builder", key: "invoice-builder", icon: <FileSignature size={20} /> },
      { name: "Payment Link", path: "/admin/generate-links", key: "generate-links", icon: <CreditCard size={20} /> },
      { name: "Payment Approvals", path: "/admin/payments", key: "payments", icon: <CheckCircle2 size={20} /> },
      { name: "Disbursement", path: "/admin/withdrawals", key: "withdrawals", icon: <Wallet size={20} /> },
      { name: "Expense Tracker", path: "/admin/expenses", key: "expenses", icon: <Receipt size={20} /> },
      { name: "Commission", path: "/admin/commission", key: "commission", icon: <BadgePercent size={20} /> },
    ],
  },
  {
    label: "Marketing",
    groupIcon: <Megaphone size={14} />,
    items: [
      { name: "Campaigns", path: "/admin/campaigns", key: "campaigns", icon: <Megaphone size={20} /> },
      { name: "Cold Email", path: "/admin/cold-email", key: "cold-email", icon: <Mail size={20} /> },
      {
        name: "Automations", path: "/admin/automations", key: "automations", icon: <Zap size={20} />,
        tabs: [
          { name: "Automations", path: "/admin/automations", key: "automations" },
          { name: "SMS", path: "/admin/sms-automation", key: "sms-automation" },
        ],
      },
      { name: "Coupons", path: "/admin/coupons", key: "coupons", icon: <Ticket size={20} /> },
      { name: "Referrals", path: "/admin/referrals", key: "referrals", icon: <Share2 size={20} /> },
      { name: "Blog", path: "/admin/blog", key: "blog", icon: <BookOpen size={20} /> },
      { name: "Social Media", path: "/social", key: "social", icon: <Share2 size={20} />, newTab: true },
      { name: "Website Content", path: "/admin/content-editors", key: "settings", icon: <Globe size={20} /> },
      { name: "Content Admin", path: "/content-admin", key: "content-admin", icon: <LayoutTemplate size={20} />, newTab: true },
    ],
  },
  {
    label: "Messages",
    groupIcon: <MessageSquare size={14} />,
    items: [
      { name: "AI Receptionist", path: "/admin/ai", key: "ai-receptionist", icon: <Bot size={20} /> },
      { name: "Chat Support", path: "/admin/chat", key: "chat", icon: <MessageSquare size={20} /> },
      { name: "Email History", path: "/admin/email-history", key: "email-history", icon: <Mail size={20} /> },
      { name: "App updates", path: "/admin/app-updates", key: "app-updates", icon: <Megaphone size={20} /> },
    ],
  },
  {
    label: "Settings",
    groupIcon: <Settings size={14} />,
    items: [
      {
        name: "Services & prices", path: "/admin/services", key: "services", icon: <ShieldCheck size={20} />,
        tabs: [
          { name: "Services", path: "/admin/services", key: "services" },
          { name: "Price list", path: "/admin/pricelist", key: "pricelist" },
        ],
      },
      {
        name: "Property reports", path: "/admin/property-report", key: "property-report", icon: <Home size={20} />,
        tabs: [
          { name: "Property report", path: "/admin/property-report", key: "property-report" },
          { name: "Property condition", path: "/admin/domestic", key: "Property-condition" },
        ],
      },
      { name: "Organization Chart", path: "/admin/org-chart", key: "org-chart", icon: <Building2 size={20} /> },
      { name: "Bin", path: "/admin/bin", key: "bin", icon: <Trash2 size={20} /> },
      { name: "Settings", path: "/admin/settings", key: "settings", icon: <Settings size={20} /> },
    ],
  },
];
