import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, ArrowDownLeft, ArrowUpRight, BadgeCheck, Bell, CalendarDays, Check,
  CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CircleHelp,
  Clock3, Download, FileSpreadsheet, FileText, Filter, Home, Info, KeyRound, LayoutDashboard,
  LogOut, Menu, MessageCircle, MoreHorizontal, Pencil, Plus, Save, Search, Settings2, ShieldCheck,
  Paperclip, Trash2, UserRound, UsersRound, WalletCards, X,
} from 'lucide-react';
import AuthScreen from './auth/AuthScreen.jsx';
import DeleteConfirmation from './DeleteConfirmation.jsx';
import { getApiUrl } from './apiUrl.js';
import { buildMaintenanceWhatsAppMessage } from './maintenanceWhatsAppMessage.js';
import { buildPhaseMaintenanceOverview, getCurrentFinancialQuarter, isMaintenanceNotApplicable, isMovedInOwner } from './phaseMaintenanceOverview.js';
import EvidenceUploader, { EvidenceCount } from './EvidenceUploader.jsx';
import { formatAuditDateTime, sortByLatestActivity } from '../shared/audit.js';
import { EVIDENCE_MODULES, EVIDENCE_TYPES } from '../shared/evidenceModules.js';
import { EXPENSE_TYPES } from '../shared/expenseTypes.js';

const API_URL = getApiUrl(window.location.hostname, import.meta.env.VITE_API_URL);
const AUTH_STORAGE_KEY = 'ssn-treasury-session-v1';
const CURRENCY = import.meta.env.VITE_CURRENCY || 'INR';
const DATABASE_GOOGLE_SHEET_URL = import.meta.env.VITE_DATABASE_GOOGLE_SHEET_URL || 'https://docs.google.com/spreadsheets/';
const QUARTERLY_MAINTENANCE_AMOUNT = 1500;
const PLOT_TYPES = ['Movedin', 'UnderConstruction', 'Movedout'];
const QUARTERS = ['Q1', 'Q2', 'Q3', 'Q4'];
const STATUSES = ['Pending', 'Pending Approval', 'Approved', 'Rejected', 'Paid', 'NA'];
const STORE_KEY = 'ledgerline-treasury-v1';
const ADMIN_WORKSPACE_ROLES = ['admin', 'executive_member'];

function hasAdminWorkspaceAccess(role) {
  return ADMIN_WORKSPACE_ROLES.includes(role);
}

const SEED = {
  owners: [
    { id: 'OWN-1042', name: 'Arun Mehta', email: 'arun.mehta@example.com', phone: '+91 98765 41021', bank: 'HDFC Bank', account: '•••• 4821', status: 'Active' },
    { id: 'OWN-1043', name: 'Priya Nair', email: 'priya.nair@example.com', phone: '+91 98765 41022', bank: 'ICICI Bank', account: '•••• 7913', status: 'Active' },
    { id: 'OWN-1044', name: 'Dev Shah', email: 'dev.shah@example.com', phone: '+91 98765 41023', bank: 'Axis Bank', account: '•••• 1608', status: 'Active' },
    { id: 'OWN-1045', name: 'Mira Kapoor', email: 'mira.kapoor@example.com', phone: '+91 98765 41024', bank: 'SBI', account: '•••• 9334', status: 'Active' },
    { id: 'OWN-1046', name: 'Rohan Iyer', email: 'rohan.iyer@example.com', phone: '+91 98765 41025', bank: 'Kotak Mahindra', account: '•••• 2057', status: 'Active' },
  ],
  expenses: [
    { id: 'EXP-24081', ownerId: 'OWN-1042', owner: 'Arun Mehta', category: 'Travel & lodging', description: 'Site visit · Pune', amount: 24800, submittedAt: '2026-10-28', dueDate: '2026-11-12', status: 'Pending' },
    { id: 'EXP-24080', ownerId: 'OWN-1043', owner: 'Priya Nair', category: 'Office supplies', description: 'Printer and paper stock', amount: 12450, submittedAt: '2026-10-27', dueDate: '2026-11-10', status: 'Pending' },
    { id: 'EXP-24079', ownerId: 'OWN-1044', owner: 'Dev Shah', category: 'Repairs & maintenance', description: 'Electrical repair · Block B', amount: 38600, submittedAt: '2026-10-25', dueDate: '2026-11-08', status: 'Approved' },
    { id: 'EXP-24078', ownerId: 'OWN-1045', owner: 'Mira Kapoor', category: 'Professional fees', description: 'Quarterly audit support', amount: 52000, submittedAt: '2026-10-24', dueDate: '2026-11-06', status: 'Paid' },
    { id: 'EXP-24077', ownerId: 'OWN-1046', owner: 'Rohan Iyer', category: 'Utilities', description: 'Generator fuel · October', amount: 18900, submittedAt: '2026-10-22', dueDate: '2026-11-05', status: 'Paid' },
    { id: 'EXP-24076', ownerId: 'OWN-1042', owner: 'Arun Mehta', category: 'Travel & lodging', description: 'Board meeting · Mumbai', amount: 15600, submittedAt: '2026-10-20', dueDate: '2026-11-03', status: 'Rejected' },
  ],
  payments: [
    { id: 'PAY-18031', ownerId: 'OWN-1045', owner: 'Mira Kapoor', amount: 52000, date: '2026-10-30', method: 'Bank transfer', reference: 'NEFT-90412' },
    { id: 'PAY-18030', ownerId: 'OWN-1046', owner: 'Rohan Iyer', amount: 18900, date: '2026-10-29', method: 'UPI', reference: 'UPI-712804' },
    { id: 'PAY-18029', ownerId: 'OWN-1043', amount: 36000, date: '2026-10-25', method: 'Bank transfer', reference: 'NEFT-90176' },
  ],
};

const DASHBOARD_NAV_ITEM = { id: 'dashboard', label: 'Dashboard', page: 'dashboard', icon: LayoutDashboard };
const ADMIN_NAV_GROUPS = [
  {
    id: 'owner-management', label: 'Owner Management', icon: UsersRound, items: [
      { id: 'owner-directory', label: 'Owner Directory', page: 'owners', icon: UsersRound },
      { id: 'add-owner', label: 'Add Owner', action: 'add-owner', icon: Plus },
      { id: 'import-owners', label: 'Import Owners', action: 'import-owners', icon: FileSpreadsheet },
    ],
  },
  {
    id: 'maintenance', label: 'Maintenance Management', icon: WalletCards, count: 'maintenance', items: [
      { id: 'maintenance-collection', label: 'Maintenance Collection', page: 'owners-maintenance', view: 'All', icon: WalletCards },
      { id: 'pending-payments', label: 'Pending Payments', page: 'owners-maintenance', view: 'Pending', count: 'pendingMaintenance', icon: Clock3 },
      { id: 'payment-verification', label: 'Payment Verification', page: 'owners-maintenance', view: 'Pending Approval', count: 'verification', icon: BadgeCheck },
      { id: 'payment-history', label: 'Payment History', page: 'owners-maintenance', view: 'Paid', icon: CheckCircle2 },
      { id: 'send-reminders', label: 'Send Reminders', page: 'owners-maintenance', view: 'Reminders', icon: MessageCircle },
      { id: 'income-records-admin', label: 'Income Management', page: 'income', icon: WalletCards },
    ],
  },
  {
    id: 'expenses', label: 'Expense Management', icon: FileText, count: 'expenses', items: [
      { id: 'new-expense-request', label: 'New Expense Request', action: 'new-expense', icon: Plus },
      { id: 'expense-requests', label: 'Expense Requests', page: 'expenses', view: 'All requests', icon: FileText },
      { id: 'pending-approvals', label: 'Pending Approvals', page: 'expenses', view: 'Pending', count: 'pendingExpenses', icon: Clock3 },
      { id: 'approved-expenses', label: 'Approved Expenses', page: 'expenses', view: 'Approved', icon: BadgeCheck },
      { id: 'expense-payments', label: 'Expense Payments', page: 'expenses', view: 'Paid', icon: CheckCircle2 },
    ],
  },
  {
    id: 'financial-reports', label: 'Financial Reports', icon: CalendarDays, items: [
      { id: 'income-expenses', label: 'Income & Expenses', page: 'reports', view: 'All quarters', icon: WalletCards },
      { id: 'quarterly-summary', label: 'Quarterly Summary', page: 'reports', view: 'Quarterly Summary', icon: CalendarDays },
      { id: 'annual-summary', label: 'Annual Summary', page: 'reports', view: 'All quarters', icon: CalendarDays },
      { id: 'outstanding-dues', label: 'Outstanding Dues', page: 'owners-maintenance', view: 'Outstanding', icon: Clock3 },
      { id: 'balance-statement', label: 'Balance Statement', page: 'reports', view: 'All quarters', icon: FileText },
    ],
  },
  {
    id: 'settings', label: 'Settings', icon: Settings2, items: [
      { id: 'financial-year', label: 'Financial Year', page: 'quarterly', icon: CalendarDays },
      { id: 'maintenance-configuration', label: 'Maintenance Configuration', page: 'quarterly', icon: Settings2 },
      { id: 'user-role-management', label: 'User & Role Management', page: 'owners', icon: ShieldCheck },
      { id: 'bank-balance', label: 'Bank Balance', page: 'bank-balance', icon: WalletCards },
    ],
  },
];
const OWNER_NAV_ITEMS = [
  { id: 'my-dashboard', label: 'My Dashboard', page: 'my-dashboard', icon: Home },
  { id: 'my-maintenance', label: 'My Maintenance', page: 'my-maintenance', view: 'All', count: 'ownerPending', icon: WalletCards },
  { id: 'submit-payment', label: 'Submit Payment', page: 'my-maintenance', view: 'Pending', count: 'ownerPending', icon: Plus },
  { id: 'my-payment-history', label: 'My Payment History', page: 'my-maintenance', view: 'Paid', icon: CheckCircle2 },
  { id: 'my-receipts', label: 'My Receipts', page: 'my-maintenance', view: 'Receipts', icon: FileText },
  { id: 'my-profile', label: 'My Profile', page: 'my-profile', icon: UserRound },
  { id: 'guided-tour', label: 'Help & Guided Tour', action: 'guided-tour', icon: CircleHelp },
];
const PENDING_PAYMENT_TOUR_STEPS = [
  { title: 'My Maintenance', target: 'nav', description: 'This menu opens your quarterly maintenance records. Select it to view dues, submit payment information, and check payment statuses.' },
  { title: 'Select a pending quarter', target: 'pending-payment', description: 'Select a quarter marked Pending, or Rejected if you need to resubmit. The row shows the maintenance amount, paid amount, and remaining balance.' },
  { title: 'Review the amount and payment details', target: 'payment-summary', description: 'Confirm the financial year, quarter, plot number, maintenance amount, and current status before submitting payment information.' },
  { title: 'Find the screenshot upload option', target: 'payment-upload', description: 'Use this control to attach a receipt or screenshot. Accepted file types and size limits are shown in the form.' },
  { title: 'Choose your receipt or screenshot', target: 'payment-upload', description: 'Select the payment receipt or screenshot from your device. Treasury will review the evidence.' },
  { title: 'Enter required payment details', target: 'payment-details', description: 'Enter the payment date, amount paid, and payment method. Transaction reference and remarks are optional.' },
  { title: 'Submit payment details', target: 'payment-submit', description: 'When the required details and evidence are ready, select Submit Evidence to send them to Treasury for approval.' },
  { title: 'Awaiting Approval', target: 'payment-status', description: 'After submission, the payment status changes to Pending Approval while Treasury reviews your receipt.' },
  { title: 'Paid after Treasury verification', target: 'payment-status', description: 'Once Treasury verifies the payment, the status changes to Paid. You can then find the completed payment and receipt in your payment history.' },
];
const ADMIN_WORKSPACE_TOUR_STEPS = [
  { title: 'Workspace switcher', target: 'workspace-switcher', description: 'Use this dropdown to move between Admin Workspace and your personal My Account without signing out.' },
  { title: 'Choose a workspace', target: 'workspace-options', description: 'Select My Account to see only your personal dashboard, maintenance, payment history, receipts, and profile.' },
  { title: 'Personal navigation', target: 'account-nav', description: 'These links are for your own account. My Dashboard and My Maintenance show only records linked to your Owner profile.' },
  { title: 'Quick workspace switch', target: 'workspace-quick-switch', description: 'Use this shortcut at the bottom of the sidebar to return to Admin Workspace.' },
  { title: 'Administrative navigation', target: 'admin-nav', description: 'Administrative menus are available here. Open a section to access its existing management pages and actions.' },
  { title: 'Collapse the sidebar', target: 'sidebar-toggle', description: 'Collapse or expand the sidebar on desktop. On mobile, use the menu button to open or close navigation.' },
  { title: 'Workspace breadcrumb', target: 'workspace-breadcrumb', description: 'The header identifies your selected workspace and current page.' },
];
const ADMIN_ONLY_WORKSPACE_TOUR_STEPS = [
  { title: 'Admin Workspace', target: 'workspace-static', description: 'This account has access to the Admin Workspace. Workspace switching is available only when an Admin also has a linked Owner profile.' },
  { title: 'Administrative navigation', target: 'admin-nav', description: 'Use these menus to manage owners, maintenance, expenses, reports, settings, and the workbook.' },
  { title: 'Collapse the sidebar', target: 'sidebar-toggle', description: 'Collapse or expand the sidebar on desktop. On mobile, use the menu button to open or close navigation.' },
  { title: 'Workspace breadcrumb', target: 'workspace-breadcrumb', description: 'The header identifies your current workspace and page.' },
];
const OWNER_WORKSPACE_TOUR_STEPS = [
  { title: 'My Account', target: 'workspace-static', description: 'Your account opens in My Account. Administrative menus and workspace switching are available only to authorized Admin accounts.' },
  { title: 'Personal navigation', target: 'account-nav', description: 'Use these links for your dashboard, maintenance, payment history, receipts, profile, and guided tours.' },
  { title: 'My Dashboard', target: 'my-dashboard-page', description: 'Your dashboard summarizes only your own maintenance charges, payments, and profile.' },
  { title: 'Collapse the sidebar', target: 'sidebar-toggle', description: 'Collapse or expand the sidebar on desktop. On mobile, use the menu button to open or close navigation.' },
  { title: 'Workspace breadcrumb', target: 'workspace-breadcrumb', description: 'The header identifies your current workspace and page.' },
];

function readLocal() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY));
    return saved?.owners ? saved : SEED;
  } catch {
    return SEED;
  }
}

function financialYear(date = new Date()) {
  const year = date.getFullYear();
  return date.getMonth() >= 3 ? `${year}-${String(year + 1).slice(-2)}` : `${year - 1}-${String(year).slice(-2)}`;
}

function financialYearOptions(date = new Date()) {
  const current = financialYear(date);
  const startYear = Number(current.slice(0, 4));
  return Array.from({ length: 11 }, (_, index) => {
    const year = startYear - 5 + index;
    return `${year}-${String(year + 1).slice(-2)}`;
  });
}

function FinancialYearSelect({ value, onChange, label = 'Financial year', className = 'select-compact' }) {
  return <label className="financial-year-control"><span>{label}</span><select className={className} value={value} onChange={(event) => onChange(event.target.value)}>{financialYearOptions().map((item) => <option key={item} value={item}>FY {item}</option>)}</select></label>;
}

function recordMatchesFinancialYear(record, selectedFinancialYear) {
  if (!record) return false;
  if (String(record.financialYear || '').trim() === selectedFinancialYear) return true;
  const title = String(record.title || '');
  if (title.includes(selectedFinancialYear)) return true;
  return inFinancialYear(record.createdDate || record.date || record.paymentDate, selectedFinancialYear);
}

function inFinancialYear(value, selectedFinancialYear) {
  if (!value) return false;
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return false;
  const startYear = Number(selectedFinancialYear.slice(0, 4));
  const endYear = startYear + 1;
  const start = new Date(startYear, 3, 1);
  const end = new Date(endYear, 3, 1);
  return date >= start && date < end;
}

function inCurrentFinancialYear(value) {
  return Boolean(value) && financialYear(new Date(`${value}T00:00:00`)) === financialYear();
}

function quarterFor(value) {
  const month = new Date(`${value}T00:00:00`).getMonth();
  return `Q${Math.floor(((month + 9) % 12) / 3) + 1}`;
}

function money(value) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: CURRENCY, maximumFractionDigits: 0 }).format(Number(value) || 0);
}

function moneyWithCents(value) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: CURRENCY,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);
}

function isMaintenanceCollected(item) {
  return ['Approved', 'Paid'].includes(item.status);
}

function shortDate(value) {
  if (!value) return '—';
  const dateValue = /^\d{4}-\d{2}-\d{2}$/.test(String(value))
    ? `${value}T00:00:00+05:30`
    : value;
  return new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(dateValue));
}

function AuditDetails({ record }) {
  const createdDate = record?.createdDate || record?.submittedAt;
  const modifiedDate = record?.modifiedDate || record?.lastUpdatedDateTime;
  const modifiedBy = record?.modifiedBy || record?.updatedBy;
  return <span className="audit-details">
    <small>Created Date &amp; Time: {formatAuditDateTime(createdDate)} · {record?.createdBy || '—'}</small>
    <small>Last Modified Date &amp; Time: {formatAuditDateTime(modifiedDate)} · {modifiedBy || '—'}</small>
  </span>;
}

function makeId(prefix, rows) {
  const max = rows.reduce((value, row) => Math.max(value, Number(row.id?.match(/\d+$/)?.[0]) || 0), 0);
  return `${prefix}-${max + 1}`;
}

async function request(action, payload = {}) {
  const session = JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || 'null');
  if (!session?.access_token) throw new Error('Your session has expired. Sign in again.');
  const response = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ action, ...payload }),
  });
  const result = await response.json();
  if (!response.ok || result.error) throw new Error(result.error || `Treasury API returned ${response.status}`);
  return result;
}

function readSession() {
  try {
    return JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || 'null');
  } catch {
    return null;
  }
}

function App() {
  const [session, setSession] = useState(readSession);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState('');

  useEffect(() => {
    if (!session?.access_token) {
      setAuthLoading(false);
      return undefined;
    }
    let active = true;
    fetch(`${API_URL}/auth/session`, { headers: { Authorization: `Bearer ${session.access_token}` } })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Your session is no longer valid.');
        if (active) {
          const verifiedSession = { ...session, user: result.user };
          localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(verifiedSession));
          setSession(verifiedSession);
        }
      })
      .catch(() => {
        if (active) {
          localStorage.removeItem(AUTH_STORAGE_KEY);
          setSession(null);
          setAuthError('Your saved session is no longer valid. Sign in again.');
        }
      })
      .finally(() => { if (active) setAuthLoading(false); });
    return () => {
      active = false;
    };
  }, []);

  const role = session?.user?.role;

  useEffect(() => {
    if (!session || ['owner', 'admin', 'executive_member'].includes(role)) return;
    setAuthError('This account has no assigned role. Contact your administrator.');
    localStorage.removeItem(AUTH_STORAGE_KEY);
    setSession(null);
  }, [session, role]);

  if (authLoading) return <div className="auth-loading"><span className="auth-brand-mark"><i /><i /><i /><i /></span><span>Verifying secure session</span></div>;
  if (!session || !['owner', 'admin', 'executive_member'].includes(role)) {
    return <AuthScreen initialError={authError} onAuthenticated={(nextSession) => { localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(nextSession)); setAuthError(''); setSession(nextSession); }} />;
  }
  return <TreasuryApp role={role} user={session.user} onSignOut={(message = '') => {
    if (typeof message === 'string' && message) setAuthError(message);
    localStorage.removeItem(AUTH_STORAGE_KEY);
    setSession(null);
  }} />;
}

function TreasuryApp({ role, user, onSignOut }) {
  const workspaceStorageKey = `ssn-treasury-workspace-v1:${user.id}`;
  const workspaceTourStorageKey = `ssn-treasury-workspace-tour-v1:${user.id}`;
  const initialWorkspace = role === 'owner' || (role === 'admin' && localStorage.getItem(workspaceStorageKey) === 'my-account') ? 'my-account' : 'admin';
  const isExecutiveMember = role === 'executive_member';
  const canAccessAdminWorkspace = hasAdminWorkspaceAccess(role);
  const [workspace, setWorkspace] = useState(initialWorkspace);
  const [data, setData] = useState(() => API_URL ? { owners: [], adminAccounts: [], expenses: [], payments: [], maintenance: [] } : readLocal());
  const [dataLoading, setDataLoading] = useState(Boolean(API_URL));
  const [dataLoaded, setDataLoaded] = useState(!API_URL);
  const [dataFinancialYear, setDataFinancialYear] = useState('');
  const [dataLoadError, setDataLoadError] = useState('');
  const [dataRefreshKey, setDataRefreshKey] = useState(0);
  const movedInOwners = useMemo(() => (data.owners || []).filter((owner) => owner.role !== 'Executive Member' && isMovedInOwner(owner)), [data.owners]);
  const movedInOwnerIds = useMemo(() => new Set(movedInOwners.map((owner) => String(owner.id ?? owner.ownerId))), [movedInOwners]);
  const movedInMaintenance = useMemo(() => (data.maintenance || []).filter((item) => movedInOwnerIds.has(String(item.ownerId))), [data.maintenance, movedInOwnerIds]);
  const movedInPayments = useMemo(() => (data.payments || []).filter((item) => movedInOwnerIds.has(String(item.ownerId))), [data.payments, movedInOwnerIds]);
  const movedInData = useMemo(() => ({ ...data, owners: movedInOwners, maintenance: movedInMaintenance, payments: movedInPayments }), [data, movedInOwners, movedInMaintenance, movedInPayments]);
  const [page, setPage] = useState(initialWorkspace === 'my-account' ? 'my-dashboard' : 'dashboard');
  const [navigationView, setNavigationView] = useState('All');
  const [activeNavItem, setActiveNavItem] = useState(initialWorkspace === 'my-account' ? 'my-dashboard' : 'dashboard');
  const [openNavGroups, setOpenNavGroups] = useState(() => new Set());
  const [modal, setModal] = useState('');
  const [deleteRequest, setDeleteRequest] = useState(null);
  const [deleteConfirmationError, setDeleteConfirmationError] = useState('');
  const [selectedMaintenancePhase, setSelectedMaintenancePhase] = useState('');
  const [selectedMaintenanceOwnerId, setSelectedMaintenanceOwnerId] = useState('');
  const [editingMaintenance, setEditingMaintenance] = useState(null);
  const [maintenanceStatusDraft, setMaintenanceStatusDraft] = useState('');
  const [pendingPaymentTourStep, setPendingPaymentTourStep] = useState(-1);
  const [pendingPaymentTourPaymentId, setPendingPaymentTourPaymentId] = useState('');
  const [workspaceTourStep, setWorkspaceTourStep] = useState(-1);
  const [guidedTourPickerOpen, setGuidedTourPickerOpen] = useState(false);
  const [myMaintenancePayments, setMyMaintenancePayments] = useState(() => data.maintenance || []);
  const [myMaintenanceLoading, setMyMaintenanceLoading] = useState(['owner', 'admin'].includes(role) && Boolean(API_URL));
  const [quarter, setQuarter] = useState('All quarters');
  const [selectedFinancialYear, setSelectedFinancialYear] = useState(() => localStorage.getItem('ssn-treasury-financial-year') || financialYear());
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [selectedExpense, setSelectedExpense] = useState(null);
  const [editingExpense, setEditingExpense] = useState(null);
  const [expenseTypeSelection, setExpenseTypeSelection] = useState('');
  const [selectedOwner, setSelectedOwner] = useState(null);
  const [editingOwner, setEditingOwner] = useState(null);
  const [ownerRoleSelection, setOwnerRoleSelection] = useState('Member');
  const [periodMenu, setPeriodMenu] = useState(false);
  const [bankBalance, setBankBalance] = useState(null);
  const [bankBalanceLoading, setBankBalanceLoading] = useState(canAccessAdminWorkspace);
  const [bankBalanceLoadError, setBankBalanceLoadError] = useState('');
  const [myProfile, setMyProfile] = useState(null);
  const [myProfileLoading, setMyProfileLoading] = useState(true);
  const [myProfileError, setMyProfileError] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const importRef = useRef(null);
  const profileMenuRef = useRef(null);
  const workspaceMenuRef = useRef(null);
  const expenseEvidenceRef = useRef(null);
  const ownerEvidenceRef = useRef(null);
  const maintenanceEvidenceRef = useRef(null);
  const demoMode = !API_URL;
  const driveMode = Boolean(API_URL && DATABASE_GOOGLE_SHEET_URL);
  const displayName = myProfile?.name || user.user_metadata?.full_name || user.user_metadata?.name || user.phone || 'Treasury user';
  const initials = displayName.split(/[\s@+.-]+/).filter(Boolean).map((part) => part[0]).slice(0, 2).join('').toUpperCase();
  const hasLinkedOwnerProfile = Boolean(myProfile && String(myProfile.id) === String(user.id));
  const canSwitchWorkspace = role === 'admin' && hasLinkedOwnerProfile;
  const isMyAccountWorkspace = role === 'owner' || workspace === 'my-account';
  const workspaceName = isMyAccountWorkspace ? 'My Account' : 'Admin Workspace';
  const workspaceTourSteps = canAccessAdminWorkspace
    ? canSwitchWorkspace ? ADMIN_WORKSPACE_TOUR_STEPS : ADMIN_ONLY_WORKSPACE_TOUR_STEPS
    : OWNER_WORKSPACE_TOUR_STEPS;
  const workspaceTourTarget = workspaceTourSteps[workspaceTourStep]?.target;
  const workspaceTourNeedsSidebar = ['workspace-switcher', 'workspace-options', 'workspace-static', 'admin-nav', 'account-nav', 'workspace-quick-switch'].includes(workspaceTourTarget);
  const pendingMaintenanceCount = movedInMaintenance.filter((item) => item.status === 'Pending').length;
  const verificationCount = movedInMaintenance.filter((item) => item.status === 'Pending Approval').length;
  const ownerPendingCount = myMaintenancePayments.filter((item) => movedInOwnerIds.has(String(item.ownerId)) && String(item.ownerId) === String(user.id) && ['Pending', 'Rejected'].includes(item.status)).length;

  useEffect(() => {
    if (modal === 'owner') setOwnerRoleSelection(editingOwner?.role === 'Executive Member' ? 'Executive Member' : 'Member');
  }, [modal, editingOwner]);

  useEffect(() => {
    if (workspaceTourStep < 0 || !window.matchMedia('(max-width: 820px)').matches) return;
    setMobileNav(workspaceTourNeedsSidebar);
  }, [workspaceTourStep, workspaceTourNeedsSidebar]);

  useEffect(() => {
    localStorage.setItem('ssn-treasury-financial-year', selectedFinancialYear);
  }, [selectedFinancialYear]);

  useEffect(() => {
    let active = true;
    setMyProfileLoading(true);
    setMyProfileError('');
    if (!API_URL) {
      const owner = data.owners.find((item) => String(item.id) === String(user.id)) || null;
      setMyProfile(owner);
      setMyProfileLoading(false);
      return () => { active = false; };
    }
    request('getMyProfile').then((result) => {
      if (active) setMyProfile(result.owner);
    }).catch((error) => {
      if (active) setMyProfileError(error.message || 'Your profile could not be loaded.');
    }).finally(() => {
      if (active) setMyProfileLoading(false);
    });
    return () => { active = false; };
  }, [user.id, dataRefreshKey]);

  useEffect(() => {
    if (!API_URL) return undefined;
    let active = true;
    setDataLoading(true);
    setDataLoadError('');
    request('bootstrap', { financialYear: selectedFinancialYear }).then((result) => {
      if (active) {
        setData(result.data);
        setDataLoaded(true);
        setDataFinancialYear(selectedFinancialYear);
      }
    }).catch((error) => {
      if (!active) return;
      if (/owner account|owner details row|owner id link|owner record/i.test(error.message)) {
        onSignOut('Your Owner account is not linked to an Owner Details record. Contact an administrator.');
      } else if (/session is invalid|session has expired/i.test(error.message)) {
        onSignOut('Your session expired. Sign in again.');
      } else {
        setDataLoadError(error.message || 'The treasury workbook could not be loaded.');
        setNotice(`Could not load the Excel workbook: ${error.message}`);
      }
    }).finally(() => {
      if (active) setDataLoading(false);
    });
    return () => { active = false; };
  }, [selectedFinancialYear, dataRefreshKey]);

  useEffect(() => {
    if (!['owner', 'admin'].includes(role) || !API_URL) {
      setMyMaintenanceLoading(false);
      return undefined;
    }
    let active = true;
    setMyMaintenanceLoading(true);
    request('getMyMaintenance').then((result) => {
      if (active) setMyMaintenancePayments(result.maintenance || []);
    }).catch((error) => {
      if (active) setNotice(`Could not load your maintenance records: ${error.message}`);
    }).finally(() => {
      if (active) setMyMaintenanceLoading(false);
    });
    return () => { active = false; };
  }, [role, dataRefreshKey]);

  useEffect(() => {
    if (!canAccessAdminWorkspace) {
      setBankBalanceLoading(false);
      return undefined;
    }
    let active = true;
    setBankBalanceLoading(true);
    setBankBalanceLoadError('');
    request('getBankBalance').then((result) => {
      if (active) {
        setBankBalance(result.bankBalance);
        setBankBalanceLoadError('');
      }
    }).catch((error) => {
      if (active) setBankBalanceLoadError(error.message || 'Bank balance could not be loaded.');
    }).finally(() => {
      if (active) setBankBalanceLoading(false);
    });
    return () => { active = false; };
  }, [role, dataRefreshKey]);

  useEffect(() => {
    if (demoMode) localStorage.setItem(STORE_KEY, JSON.stringify(data));
  }, [data, demoMode]);

  useEffect(() => {
    if (!notice) return undefined;
    const timeout = window.setTimeout(() => setNotice(''), 4200);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useEffect(() => {
    if (role !== 'admin' || myProfileLoading || hasLinkedOwnerProfile || workspace !== 'my-account') return;
    setWorkspace('admin');
    localStorage.setItem(workspaceStorageKey, 'admin');
    setPage('dashboard');
    setActiveNavItem('dashboard');
  }, [role, myProfileLoading, hasLinkedOwnerProfile, workspace, workspaceStorageKey]);

  useEffect(() => {
    if (role !== 'admin' || myProfileLoading || (!canSwitchWorkspace && workspace !== 'admin')) return;
    if (localStorage.getItem(workspaceTourStorageKey)) return;
    localStorage.setItem(workspaceTourStorageKey, 'started');
    setGuidedTourPickerOpen(false);
    setWorkspaceTourStep(0);
  }, [role, myProfileLoading, canSwitchWorkspace, workspace, workspaceTourStorageKey]);

  useEffect(() => {
    if (!isMyAccountWorkspace || page !== 'my-maintenance') return;
    const tourKey = `ssn-treasury-pending-payment-tour-v1:${user.id}`;
    if (localStorage.getItem(tourKey)) return;
    localStorage.setItem(tourKey, 'started');
    setPendingPaymentTourStep(0);
    setPendingPaymentTourPaymentId('');
    if (window.matchMedia('(max-width: 900px)').matches) setMobileNav(true);
  }, [isMyAccountWorkspace, page, user.id]);

  useEffect(() => {
    if (isMyAccountWorkspace && pendingPaymentTourStep === 1 && editingMaintenance) {
      setPendingPaymentTourStep(2);
    }
  }, [isMyAccountWorkspace, pendingPaymentTourStep, editingMaintenance]);

  useEffect(() => {
    if (!profileMenuOpen) return undefined;
    const closeOnOutsideClick = (event) => {
      if (!profileMenuRef.current?.contains(event.target)) setProfileMenuOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setProfileMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [profileMenuOpen]);

  useEffect(() => {
    if (!workspaceMenuOpen) return undefined;
    const closeOnOutsideClick = (event) => {
      if (!workspaceMenuRef.current?.contains(event.target)) setWorkspaceMenuOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setWorkspaceMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [workspaceMenuOpen]);

  const pendingCount = data.expenses.filter((item) => item.status === 'Pending').length;
  const filteredExpenses = useMemo(() => data.expenses.filter((expense) => {
    const text = `${expense.id} ${expense.expenseType} ${expense.expenseTypeDetails || ''} ${expense.paymentNumber || ''} ${expense.title} ${expense.description} ${expense.comment} ${expense.owner} ${expense.requestedBy} ${expense.approvedBy} ${expense.financialYear || ''}`.toLowerCase();
    return text.includes(query.toLowerCase()) && (!expense.financialYear || expense.financialYear === selectedFinancialYear);
  }), [data.expenses, query, selectedFinancialYear]);
  const directoryUsers = data.owners;
  const filteredOwners = useMemo(() => directoryUsers.filter((owner) => `${owner.username || ''} ${owner.name || ''} ${owner.role || 'Member'} ${owner.email || ''} ${owner.id || ''} ${owner.phone || ''} ${owner.secondaryPhone || ''} ${owner.secondaryEmail || ''} ${owner.phase || ''} ${owner.plotNumber || ''} ${owner.address || ''}`.toLowerCase().includes(query.toLowerCase())), [directoryUsers, query]);
  const filteredPayments = useMemo(() => data.payments.filter((payment) => `${payment.id} ${payment.owner || ''} ${payment.reference || ''}`.toLowerCase().includes(query.toLowerCase())), [data.payments, query]);

  const notify = (message) => setNotice(message);

  async function saveBankBalance(value) {
    const result = await request('updateBankBalance', { bankBalance: value });
    setBankBalance(result.bankBalance);
    setBankBalanceLoadError('');
    return result.bankBalance;
  }

  function selectWorkspace(target) {
    if (target === 'my-account' && role === 'admin' && !hasLinkedOwnerProfile) {
      notify('My Account is available only when this Admin account has a linked Owner profile.');
      return;
    }
    if (target === 'admin' && role !== 'admin') {
      notify('This account does not have access to the Admin Workspace.');
      return;
    }
    if (workspaceTourStep === 1) setWorkspaceTourStep(target === 'my-account' ? 2 : 4);
    if (workspaceTourStep === 3 && target === 'admin') setWorkspaceTourStep(4);
    setWorkspace(target);
    if (role === 'admin') localStorage.setItem(workspaceStorageKey, target);
    setPage(target === 'admin' ? 'dashboard' : 'my-dashboard');
    setNavigationView('All');
    setActiveNavItem(target === 'admin' ? 'dashboard' : 'my-dashboard');
    setOpenNavGroups(new Set());
    setWorkspaceMenuOpen(false);
    setMobileNav(false);
    setProfileMenuOpen(false);
    setPendingPaymentTourStep(-1);
    setModal('');
    setEditingMaintenance(null);
    setEditingOwner(null);
    setEditingExpense(null);
    setSelectedOwner(null);
    setSelectedExpense(null);
  }

  function navigateToPage(target) {
    const personalRoutes = ['my-dashboard', 'my-maintenance', 'my-payment-history', 'my-receipts', 'my-profile'];
    const adminRoutes = ['dashboard', 'owners', 'expenses', 'income', 'owners-maintenance', 'payments', 'quarterly', 'reports', 'bank-balance'];
    const isPersonalRoute = personalRoutes.includes(target);
    if (role === 'owner' && !isPersonalRoute) {
      notify('This page is available only in the Admin Workspace.');
      return;
    }
    if (role === 'admin' && isPersonalRoute && !canSwitchWorkspace) {
      notify('My Account is available only when this Admin account has a linked Owner profile.');
      return;
    }
    if (role === 'admin' && isPersonalRoute && !isMyAccountWorkspace) selectWorkspace('my-account');
    if (role === 'admin' && adminRoutes.includes(target) && isMyAccountWorkspace) {
      notify('Switch to Admin Workspace to open this page.');
      return;
    }
    const defaultItems = {
      dashboard: 'dashboard',
      owners: 'owner-directory',
      expenses: 'expense-requests',
      income: 'income-records-admin',
      'my-dashboard': 'my-dashboard',
      'my-maintenance': 'my-maintenance',
      'owners-maintenance': 'maintenance-collection',
      quarterly: 'financial-year',
      reports: 'income-expenses',
      'bank-balance': 'bank-balance',
      'my-profile': 'my-profile',
    };
    const targetPage = ['my-payment-history', 'my-receipts'].includes(target) ? 'my-maintenance' : target;
    setPage(targetPage);
    setNavigationView(target === 'my-payment-history' ? 'Paid' : target === 'my-receipts' ? 'Receipts' : 'All');
    const activeItem = defaultItems[target] || target;
    setActiveNavItem(activeItem);
    if (role === 'admin' && !isMyAccountWorkspace) {
      const activeGroup = ADMIN_NAV_GROUPS.find((group) => group.items.some((item) => item.id === activeItem));
      if (activeGroup) setOpenNavGroups(new Set([activeGroup.id]));
    }
    setMobileNav(false);
    setProfileMenuOpen(false);
  }

  function navigateToMenuItem(item) {
    setMobileNav(false);
    setProfileMenuOpen(false);
    setWorkspaceMenuOpen(false);
    const activeWorkspaceItems = isMyAccountWorkspace
      ? OWNER_NAV_ITEMS
      : [DASHBOARD_NAV_ITEM, ...ADMIN_NAV_GROUPS.flatMap((group) => group.items)]
        .filter((navItem) => !isExecutiveMember || !['add-owner', 'import-owners', 'new-expense'].includes(navItem.action));
    if (!activeWorkspaceItems.some((navItem) => navItem.id === item.id)) {
      notify('This menu is not available in the selected workspace.');
      return;
    }
    if (item.action === 'guided-tour') {
      setWorkspaceMenuOpen(false);
      setGuidedTourPickerOpen(true);
      setWorkspaceTourStep(-1);
      setPendingPaymentTourStep(-1);
      setActiveNavItem(item.id);
      return;
    }
    if (item.action === 'add-owner') {
      setPage('owners');
      setActiveNavItem(item.id);
      setEditingOwner(null);
      setSelectedOwner(null);
      setModal('owner');
      return;
    }
    if (item.action === 'import-owners') {
      setPage('owners');
      setActiveNavItem(item.id);
      window.setTimeout(() => importRef.current?.click(), 0);
      return;
    }
    if (item.action === 'new-expense') {
      setPage('expenses');
      setNavigationView('All requests');
      setActiveNavItem(item.id);
      openExpenseEditor();
      return;
    }
    setPage(item.page);
    setNavigationView(item.view || 'All');
    setActiveNavItem(item.id);
  }

  function launchWorkspaceTour() {
    setGuidedTourPickerOpen(false);
    setPendingPaymentTourStep(-1);
    setWorkspaceMenuOpen(false);
    setPage('my-dashboard');
    setNavigationView('All');
    setActiveNavItem('my-dashboard');
    setWorkspaceTourStep(0);
  }

  function launchPaymentTour() {
    setGuidedTourPickerOpen(false);
    setWorkspaceTourStep(-1);
    setPage('my-maintenance');
    setNavigationView('All');
    setActiveNavItem('my-maintenance');
    setPendingPaymentTourPaymentId('');
    setPendingPaymentTourStep(0);
  }

  function toggleWorkspaceMenu() {
    setWorkspaceMenuOpen((open) => !open);
    if (workspaceTourStep === 0) setWorkspaceTourStep(1);
  }

  function navigateWorkspaceTourStep(index) {
    if (index < 0 || index >= workspaceTourSteps.length) {
      setWorkspaceMenuOpen(false);
      setWorkspaceTourStep(-1);
      return;
    }
    if (canSwitchWorkspace && workspaceTourStep === 0 && index === 1) {
      setWorkspaceMenuOpen(true);
      setWorkspaceTourStep(1);
      return;
    }
    if (canSwitchWorkspace && workspaceTourStep === 1 && index === 2) {
      selectWorkspace('my-account');
      setWorkspaceTourStep(2);
      return;
    }
    if (canSwitchWorkspace && workspaceTourStep === 2 && index === 1) {
      selectWorkspace('admin');
      setWorkspaceMenuOpen(true);
      setWorkspaceTourStep(1);
      return;
    }
    if (canSwitchWorkspace && workspaceTourStep === 3 && index === 4) {
      selectWorkspace('admin');
      setWorkspaceTourStep(4);
      return;
    }
    if (canSwitchWorkspace && workspaceTourStep === 4 && index === 3) {
      selectWorkspace('my-account');
      setWorkspaceTourStep(3);
      return;
    }
    if (workspaceTourStep === 1 && index === 0) setWorkspaceMenuOpen(false);
    setWorkspaceTourStep(index);
  }

  function navigatePendingPaymentTourStep(index) {
    if (index < 0 || index >= PENDING_PAYMENT_TOUR_STEPS.length) {
      setPendingPaymentTourStep(-1);
      return;
    }
    if (pendingPaymentTourStep === 6 && index === 7 && editingMaintenance) return;
    if (index === 2 && !editingMaintenance) {
      const pendingPayment = myMaintenancePayments.find((payment) => String(payment.ownerId) === String(user.id) && ['Pending', 'Rejected'].includes(payment.status));
      if (!pendingPayment) {
        notify('There are no pending maintenance quarters available to submit.');
        return;
      }
      openMaintenanceEditor(pendingPayment);
    }
    if (index !== 0) setMobileNav(false);
    else if (window.matchMedia('(max-width: 900px)').matches) setMobileNav(true);
    if (index === 1 && editingMaintenance) {
      setEditingMaintenance(null);
    }
    setPendingPaymentTourStep(index);
  }

  function toggleNavGroup(groupId) {
    if (sidebarCollapsed) setSidebarCollapsed(false);
    setOpenNavGroups((current) => {
      return current.has(groupId) ? new Set() : new Set([groupId]);
    });
  }

  function menuCount(countType) {
    const counts = {
      maintenance: pendingMaintenanceCount + verificationCount,
      pendingMaintenance: pendingMaintenanceCount,
      verification: verificationCount,
      expenses: pendingCount,
      pendingExpenses: pendingCount,
      ownerPending: ownerPendingCount,
    };
    return counts[countType] || 0;
  }

  function openExpenseEditor(expense = null) {
    setEditingExpense(expense);
    setExpenseTypeSelection(expense?.expenseType || '');
    setModal('expense');
  }

  async function saveMyProfile(profile) {
    setProfileSaving(true);
    try {
      const result = API_URL
        ? await request('updateMyProfile', { owner: profile })
        : { owner: { ...myProfile, ...profile } };
      const updatedOwner = result.owner;
      setMyProfile(updatedOwner);
      setMyProfileError('');
      const ownerId = String(updatedOwner.id || updatedOwner.ownerId || user.id);
      const updatePaymentOwnerName = (payment) => String(payment.ownerId) === ownerId
        ? { ...payment, ownerName: updatedOwner.name, owner: updatedOwner.name }
        : payment;
      setData((current) => ({
        ...current,
        owners: current.owners.map((owner) => String(owner.id) === ownerId ? { ...owner, ...updatedOwner } : owner),
        maintenance: (current.maintenance || []).map(updatePaymentOwnerName),
        payments: (current.payments || []).map(updatePaymentOwnerName),
      }));
      setMyMaintenancePayments((current) => current.map(updatePaymentOwnerName));
      return updatedOwner;
    } finally {
      setProfileSaving(false);
    }
  }

  async function changeMyPassword(passwordDetails) {
    if (!API_URL) throw new Error('Password changes require a connected API server.');
    setPasswordSaving(true);
    try {
      return await request('changeMyPassword', passwordDetails);
    } finally {
      setPasswordSaving(false);
    }
  }

  async function saveRecord(action, payload, update, afterSave) {
    setBusy(true);
    try {
      const result = demoMode ? null : await request(action, payload);
      setData((current) => update(current, result));
      if (afterSave) await afterSave(result);
      setModal('');
      if (action === 'createExpense' || action === 'updateExpense') {
        setEditingExpense(null);
        setExpenseTypeSelection('');
      }
      notify(demoMode ? 'Saved in this browser.' : 'Saved to the Excel workbook.');
      return result;
    } catch (error) {
      notify(error.message || 'The record could not be saved.');
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function submitExpense(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const ownerId = String(user.id || '');
    const owner = data.owners.find((item) => item.id === ownerId);
    if (!owner) {
      notify('Your account is not linked to an Owner profile.');
      return;
    }
    const expense = {
      ownerId: editingExpense?.ownerId || owner.id, title: form.get('title'), description: form.get('description'),
      comment: form.get('comment'), amount: Number(form.get('amount')), expenseType: form.get('expenseType'),
      expenseTypeDetails: form.get('expenseTypeDetails'), paymentNumber: form.get('paymentNumber'),
      financialYear: form.get('financialYear') || selectedFinancialYear,
    };
    const isEditing = Boolean(editingExpense?.id);
    setBusy(true);
    try {
      const saved = await saveRecord(isEditing ? 'updateExpense' : 'createExpense', {
        ...(isEditing ? { id: editingExpense.id } : {}),
        expense,
      }, (current, result) => {
        const savedExpense = result?.expense || { ...(editingExpense || {}), ...expense };
        return {
          ...current,
          expenses: isEditing
            ? current.expenses.map((item) => item.id === editingExpense.id ? savedExpense : item)
            : [savedExpense, ...current.expenses],
        };
      }, async (result) => {
        const savedExpense = result?.expense || { ...(editingExpense || {}), ...expense };
        if (!demoMode && savedExpense.id) {
          setEditingExpense(savedExpense);
          try {
            await expenseEvidenceRef.current?.uploadPending(savedExpense.id);
          } catch (error) {
            throw new Error(`Request saved, but evidence upload failed: ${error.message}`);
          }
        }
        if (savedExpense.id) setSelectedExpense(savedExpense);
      });
      if (saved?.expense) setSelectedExpense(saved.expense);
    } catch (error) {
      notify(error.message || 'The expense could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  async function submitOwner(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const owner = {
      username: form.get('username'), password: form.get('password'), name: form.get('name'), mobileNumber: form.get('mobileNumber'), email: form.get('email'),
      role: ownerRoleSelection, phase: form.get('phase'), plotNumber: form.get('plotNumber'), address: form.get('address'),
      secondaryMobileNumber: form.get('secondaryMobileNumber'), secondaryEmail: form.get('secondaryEmail'), moveInDate: form.get('moveInDate'),
      plotType: form.get('plotType'),
    };
    const updating = Boolean(editingOwner);
    const { password, ...ownerDetails } = owner;
    const saved = await saveRecord(updating ? 'updateOwner' : 'createOwner', { id: editingOwner?.id, owner }, (current, result) => ({
      ...current,
      owners: updating
        ? current.owners.map((item) => item.id === editingOwner.id ? result?.owner || { ...editingOwner, ...ownerDetails } : item)
        : [result?.owner || ownerDetails, ...current.owners],
    }), async (result) => {
      const savedOwner = result?.owner || { ...(editingOwner || {}), ...ownerDetails };
      if (!demoMode && savedOwner.id) {
        setEditingOwner(savedOwner);
        try {
          await ownerEvidenceRef.current?.uploadPending(savedOwner.id);
        } catch (error) {
          throw new Error(`Owner saved, but evidence upload failed: ${error.message}`);
        }
      }
    });
    if (demoMode || saved) setEditingOwner(null);
  }

  async function updateExpenseStatus(expense, status) {
    const updated = { ...expense, status };
    setSelectedExpense(null);
    setBusy(true);
    try {
      const result = demoMode ? null : await request('updateExpenseStatus', { id: expense.id, status });
      setData((current) => ({ ...current, expenses: current.expenses.map((item) => item.id === expense.id ? result?.expense || updated : item) }));
      notify(demoMode ? `Request ${status.toLowerCase()} in this browser.` : `Request ${status.toLowerCase()}.`);
    } catch (error) {
      setSelectedExpense((current) => current || expense);
      notify(error.message || 'The request could not be updated.');
    } finally {
      setBusy(false);
    }
  }

  async function generateQuarterlyMaintenance(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      const result = await request('generateQuarterlyMaintenance', { ownerId: form.get('ownerId'), phase: form.get('phase'), quarter: form.get('quarter'), financialYear: form.get('financialYear') });
      setData((current) => ({ ...current, maintenance: [...(result.created || []), ...current.maintenance], payments: [...(result.created || []).map((item) => ({ ...item, date: item.createdDate })), ...current.payments] }));
      setModal('');
      notify(`${result.created?.length || 0} maintenance record(s) generated; ${result.skipped || 0} existing record(s) skipped.`);
    } catch (error) {
      notify(error.message || 'Maintenance records could not be generated.');
    } finally {
      setBusy(false);
    }
  }

  async function saveFinancialYear(input) {
    if (role !== 'admin') throw new Error('Administrator access is required.');
    setBusy(true);
    try {
      const result = await request('saveFinancialYear', input);
      const refreshed = await request('bootstrap');
      setData(refreshed.data);
      notify(`Financial year ${result.financialYear.financialYear} saved.`);
    } finally {
      setBusy(false);
    }
  }

  async function generateQuarterlyMaintenanceBulk(input) {
    if (role !== 'admin') throw new Error('Administrator access is required.');
    setBusy(true);
    try {
      const result = await request('generateQuarterlyMaintenance', input);
      const refreshed = await request('bootstrap');
      setData(refreshed.data);
      notify(`${result.created?.length || 0} record(s) generated; ${result.skipped || 0} existing record(s) skipped.`);
    } finally {
      setBusy(false);
    }
  }

  async function updateMaintenanceStatus(payment, status) {
    setBusy(true);
    try {
      const result = await request('updateMaintenanceStatus', { ownerId: payment.ownerId, title: payment.title, quarter: payment.quarter, status });
      setData((current) => {
        const updated = result.payment || { ...payment, status };
        const matchesPayment = (item) => String(item.ownerId) === String(payment.ownerId)
          && item.title === payment.title
          && item.quarter === payment.quarter;
        const updateRecords = (records = []) => records.map((item) => matchesPayment(item) ? { ...item, ...updated } : item);
        const maintenance = updateRecords(current.maintenance);
        const overview = current.overview ? {
          ...current.overview,
          maintenance: updateRecords(current.overview.maintenance),
          payments: updateRecords(current.overview.payments),
        } : current.overview;
        return { ...current, maintenance, payments: updateRecords(current.payments), overview };
      });
      setEditingMaintenance((current) => current && String(current.id) === String(payment.id)
        ? { ...current, ...updated }
        : current);
      notify(`Maintenance status saved: ${status}.`);
      return true;
    } catch (error) {
      notify(error.message || 'Maintenance payment could not be updated.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  function openMaintenanceEditor(payment) {
    setEditingMaintenance(payment);
    setMaintenanceStatusDraft(payment.status);
    if (isMyAccountWorkspace && pendingPaymentTourStep === 1) setPendingPaymentTourPaymentId(payment.id);
  }

  async function submitMaintenanceDetails(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await maintenanceEvidenceRef.current?.uploadPending(editingMaintenance.id);
      const result = await request('updateOwnerMaintenanceDetails', {
        title: editingMaintenance.title,
        quarter: editingMaintenance.quarter,
        paymentDate: form.get('paymentDate'),
        paymentMethod: form.get('paymentMethod'),
        paidAmount: form.get('paidAmount'),
        reference: form.get('reference'),
        remarks: form.get('remarks'),
      });
      setData((current) => {
        const maintenance = current.maintenance.map((item) => item.id === result.payment.id ? result.payment : item);
        return { ...current, maintenance, payments: maintenance };
      });
      setMyMaintenancePayments((current) => current.map((item) => item.id === result.payment.id ? result.payment : item));
      setEditingMaintenance(null);
      if (isMyAccountWorkspace && pendingPaymentTourStep >= 0) setPendingPaymentTourStep(7);
      notify('Payment evidence submitted for Admin approval.');
    } catch (error) {
      notify(error.message || 'Payment details could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  async function submitAdminMaintenanceDetails(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await maintenanceEvidenceRef.current?.uploadPending(editingMaintenance.id);
      const result = await request('updateAdminMaintenanceDetails', {
        ownerId: editingMaintenance.ownerId,
        title: editingMaintenance.title,
        quarter: editingMaintenance.quarter,
        paymentDate: form.get('paymentDate'),
        paymentMethod: form.get('paymentMethod'),
        paidAmount: form.get('paidAmount'),
        reference: form.get('reference'),
        remarks: form.get('remarks'),
      });
      setData((current) => {
        const maintenance = current.maintenance.map((item) => item.id === result.payment.id ? result.payment : item);
        return { ...current, maintenance, payments: maintenance };
      });
      setEditingMaintenance(null);
      notify('Payment details and evidence saved; status changed to Paid.');
    } catch (error) {
      notify(error.message || 'Payment details could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  function deleteRecord(action, payload, details, successMessage) {
    if (busy) return;
    setDeleteConfirmationError('');
    setDeleteRequest({ action, payload, details, successMessage });
  }

  async function confirmDelete() {
    if (!deleteRequest || busy) return;
    const pendingDelete = deleteRequest;
    setBusy(true);
    setDeleteConfirmationError('');
    let deleted = false;
    try {
      const result = await request(pendingDelete.action, pendingDelete.payload);
      deleted = true;
      setDeleteRequest(null);
      setSelectedOwner(null);
      setSelectedExpense(null);
      notify(typeof pendingDelete.successMessage === 'function'
        ? pendingDelete.successMessage(result)
        : pendingDelete.successMessage);
      const refreshed = await request('bootstrap');
      setData(refreshed.data);
    } catch (error) {
      if (deleted) {
        notify(`Record deleted successfully, but the list could not be refreshed: ${error.message}`);
      } else {
        setDeleteConfirmationError(error.message || 'The record could not be deleted.');
      }
    } finally {
      setBusy(false);
    }
  }

  function deleteOwner(owner) {
    return deleteRecord(
      'deleteOwner',
      { id: owner.id },
      [
        { label: 'Record type', value: 'Owner' },
        { label: 'Name', value: owner.name },
        { label: 'Owner ID', value: owner.id },
        { label: 'Phase / Plot', value: `${owner.phase || '—'} / ${owner.plotNumber || '—'}` },
        { label: 'Related records', value: 'Linked expenses and maintenance records will also be deleted.' },
      ],
      (result) => `${owner.name} deleted with ${result.deletedExpenses} expense(s) and ${result.deletedMaintenance} maintenance record(s).`,
    );
  }

  function deleteExpense(expense) {
    return deleteRecord('deleteExpense', { id: expense.id }, [
      { label: 'Record type', value: 'Expense request' },
      { label: 'Title', value: expense.title || expense.description },
      { label: 'Expense ID', value: expense.id },
      { label: 'Requested by', value: expense.owner || expense.requestedBy },
      { label: 'Amount', value: money(expense.amount) },
    ], 'Expense request deleted successfully.');
  }

  function deleteMaintenance(payment) {
    return deleteRecord(
      'deleteMaintenance',
      { ownerId: payment.ownerId, title: payment.title, quarter: payment.quarter },
      [
        { label: 'Record type', value: 'Maintenance payment' },
        { label: 'Owner', value: payment.ownerName || payment.owner },
        { label: 'Financial year', value: payment.financialYear },
        { label: 'Quarter', value: payment.quarter },
        { label: 'Plot', value: payment.plotNumber },
        { label: 'Amount', value: money(payment.paymentAmount ?? payment.amount) },
      ],
      'Maintenance record deleted successfully.',
    );
  }

  function deleteActivity(item) {
    return item.type === 'Expense' ? deleteExpense(item) : deleteMaintenance(item);
  }

  async function importOwners(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const readXlsxFile = (await import('read-excel-file/browser')).default;
      const sheets = await readXlsxFile(file);
      const rows = sheets[0]?.data || [];
      if (!rows.length) throw new Error('The workbook does not contain owner rows.');
      const headers = rows[0]?.map((value) => String(value || '').trim().toLowerCase()) || [];
      const cellText = (row, name) => {
        const index = headers.indexOf(name.toLowerCase());
        return index >= 0 ? String(row[index] || '').trim() : '';
      };
      const imported = rows.slice(1)
        .filter((row) => cellText(row, 'Name') || cellText(row, 'Mobile Number'))
        .map((row) => ({
          username: cellText(row, 'User Name') || cellText(row, 'Username'),
          password: cellText(row, 'Password'),
          name: cellText(row, 'Name'), mobileNumber: cellText(row, 'Mobile Number'), email: cellText(row, 'Email'),
          phase: cellText(row, 'Phase'), plotNumber: cellText(row, 'Plot Number'), address: cellText(row, 'Address'),
          secondaryMobileNumber: cellText(row, 'Secondary Mobile Number'), secondaryEmail: cellText(row, 'Secondary Email'), moveInDate: cellText(row, 'Move-In Date'),
          plotType: cellText(row, 'PlotType') || cellText(row, 'Plot Type'),
        }));
      if (!imported.length) throw new Error('No Owner Details rows were found.');
      const result = await request('importOwners', { owners: imported });
      const created = result.owners || [];
      setData((current) => ({ ...current, owners: [...created, ...current.owners] }));
      notify(`${created.length} owner${created.length === 1 ? '' : 's'} imported to the workbook.`);
    } catch (error) {
      notify(error.message || 'The workbook could not be imported.');
    } finally {
      setBusy(false);
      event.target.value = '';
    }
  }

  async function exportReport() {
    try {
      const writeXlsxFile = (await import('write-excel-file/browser')).default;
      const rows = [
        ...data.expenses.filter((item) => String(item.financialYear || '').trim() === selectedFinancialYear).map((item) => ({ Type: 'Expense', 'Expense ID': item.id, 'Expense Type': item.expenseType, 'Expense Type Details': item.expenseTypeDetails || '', 'Payment Number / UPI ID': item.paymentNumber || '', Title: item.title, Description: item.description, Comment: item.comment, Amount: item.amount, 'Approved By': item.approvedBy, 'Requested By': item.requestedBy, Status: item.status, 'Financial Year': item.financialYear || '' })),
        ...movedInMaintenance.filter((item) => String(item.financialYear || '').trim() === selectedFinancialYear).map((item) => ({ Type: 'Maintenance', 'Owner ID': item.ownerId, 'Owner Name': item.ownerName, Title: item.title, Quarter: item.quarter, 'Plot Number': item.plotNumber, 'Phase Number': item.phaseNumber, 'Payment Amount': item.paymentAmount, Status: item.status, 'Created Date': item.createdDate, 'Created By': item.createdBy, 'Financial Year': item.financialYear || '' })),
      ];
      const columns = ['Type', 'Expense ID', 'Expense Type', 'Owner ID', 'Owner Name', 'Title', 'Description', 'Comment', 'Amount', 'Approved By', 'Requested By', 'Quarter', 'Plot Number', 'Phase Number', 'Payment Amount', 'Status', 'Created Date', 'Created By', 'Financial Year']
        .map((header) => ({ header, cell: (row) => ({ value: row[header] }), width: 22 }));
      await writeXlsxFile(rows, { columns, sheet: 'Treasury activity' }).toFile(`treasury-${selectedFinancialYear}-activity.xlsx`);
      notify('Treasury workbook downloaded.');
    } catch (error) {
      notify(error.message || 'The workbook could not be exported.');
    }
  }

  const allNavItems = [
    DASHBOARD_NAV_ITEM,
    ...ADMIN_NAV_GROUPS.flatMap((group) => group.items),
    ...OWNER_NAV_ITEMS,
  ];
  const currentTitle = allNavItems.find((item) => item.id === activeNavItem)?.label || (isMyAccountWorkspace ? 'My Dashboard' : 'Dashboard');
  const renderNavItem = (item) => {
    const Icon = item.icon;
    const count = item.count ? menuCount(item.count) : 0;
    const isActive = activeNavItem === item.id;
    return <button key={item.id} type="button" className={`nav-item ${isActive ? 'active' : ''}`} title={sidebarCollapsed ? item.label : undefined} data-tour-target={item.id === 'my-maintenance' && isMyAccountWorkspace ? 'nav' : undefined} aria-current={isActive ? 'page' : undefined} onClick={() => navigateToMenuItem(item)}>
      <Icon size={17} strokeWidth={1.8} /><span>{item.label}</span>{count > 0 && <span className="nav-count">{count}</span>}
    </button>;
  };

  return (
    <div className={`app-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
      <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
        <div className="brand-lockup">
          <div className="brand-mark"><span /><span /><span /><span /></div>
          <div><div className="brand-name">SSN Treasury</div><div className="brand-caption">COMMUNITY OFFICE</div></div>
          <button className="icon-button sidebar-collapse-toggle" type="button" data-tour-target="sidebar-toggle" aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!sidebarCollapsed} onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}>{sidebarCollapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}</button>
          <button className="icon-button sidebar-close" aria-label="Close navigation" onClick={() => setMobileNav(false)}><X size={18} /></button>
        </div>
        {canSwitchWorkspace ? <div className="workspace-switcher" ref={workspaceMenuRef}>
          <button className="workspace-switch" type="button" data-tour-target="workspace-switcher" aria-label="Select workspace" aria-haspopup="menu" aria-expanded={workspaceMenuOpen} title={sidebarCollapsed ? workspaceName : undefined} onClick={toggleWorkspaceMenu}>
            <span className="workspace-avatar">{isMyAccountWorkspace ? <UserRound size={16} /> : <LayoutDashboard size={16} />}</span>
            <span className="workspace-label"><strong>{workspaceName}</strong><span>Workspace</span></span><ChevronDown size={15} />
          </button>
          {workspaceMenuOpen && <div className="workspace-menu" data-tour-target="workspace-options" role="menu" aria-label="Choose workspace">
            <button type="button" role="menuitemradio" aria-checked={workspace === 'admin'} onClick={() => selectWorkspace('admin')}><LayoutDashboard size={16} /><span><strong>Admin Workspace</strong><small>Community administration</small></span>{workspace === 'admin' && <Check size={15} />}</button>
            <button type="button" role="menuitemradio" aria-checked={workspace === 'my-account'} onClick={() => selectWorkspace('my-account')}><UserRound size={16} /><span><strong>My Account</strong><small>Personal maintenance and profile</small></span>{workspace === 'my-account' && <Check size={15} />}</button>
          </div>}
        </div> : <div className="workspace-switch workspace-static" data-tour-target="workspace-static" title={sidebarCollapsed ? workspaceName : undefined}>
          <span className="workspace-avatar">{isMyAccountWorkspace ? <UserRound size={16} /> : <LayoutDashboard size={16} />}</span>
          <span className="workspace-label"><strong>{workspaceName}</strong><span>{role === 'owner' ? 'Personal workspace' : 'Workspace'}</span></span>
        </div>}
        <div className="nav-caption">{workspaceName.toUpperCase()}</div>
        <nav className="primary-nav" data-tour-target={isMyAccountWorkspace ? 'account-nav' : 'admin-nav'} aria-label="Main navigation">
          {!isMyAccountWorkspace && renderNavItem(DASHBOARD_NAV_ITEM)}
          {!isMyAccountWorkspace && ADMIN_NAV_GROUPS.map((group) => {
            const Icon = group.icon;
            const isOpen = openNavGroups.has(group.id);
            const isActive = group.items.some((item) => item.id === activeNavItem);
            const count = group.count ? menuCount(group.count) : 0;
            return <div className="nav-group" key={group.id}>
              <button type="button" className={`nav-item nav-group-toggle ${isActive ? 'active' : ''}`} title={sidebarCollapsed ? group.label : undefined} aria-expanded={isOpen} onClick={() => toggleNavGroup(group.id)}>
                <Icon size={18} strokeWidth={1.8} /><span>{group.label}</span>{count > 0 && <span className="nav-count">{count}</span>}<ChevronDown className="nav-group-chevron" size={15} />
              </button>
              {isOpen && <div className="nav-submenu" role="group" aria-label={`${group.label} menu`}>
                {group.items.filter((item) => !isExecutiveMember || !['add-owner', 'import-owners', 'new-expense'].includes(item.action)).map(renderNavItem)}
              </div>}
            </div>;
          })}
          {isMyAccountWorkspace && OWNER_NAV_ITEMS.map(renderNavItem)}
        </nav>
        <div className="sidebar-bottom">
          {!isMyAccountWorkspace && <div className="fy-side-card"><div className="fy-side-top"><span>FINANCIAL YEAR</span><strong>FY {selectedFinancialYear}</strong><span className="live-dot" /></div><div className="fy-progress"><span /></div><div className="fy-side-foot"><span>Apr 01, {selectedFinancialYear.slice(0, 4)}</span><span>Mar 31, {Number(selectedFinancialYear.slice(0, 4)) + 1}</span></div></div>}
          {canSwitchWorkspace && <button className="workspace-quick-switch" type="button" data-tour-target="workspace-quick-switch" title={sidebarCollapsed ? (isMyAccountWorkspace ? 'Switch to Admin Workspace' : 'Switch to My Account') : undefined} onClick={() => selectWorkspace(isMyAccountWorkspace ? 'admin' : 'my-account')}>
            {isMyAccountWorkspace ? <LayoutDashboard size={17} /> : <UserRound size={17} />}<span>Switch to {isMyAccountWorkspace ? 'Admin Workspace' : 'My Account'}</span><ChevronRight size={14} />
          </button>}
        </div>
      </aside>
      {mobileNav && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMobileNav(false)} />}

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left"><button className="icon-button menu-button" type="button" data-tour-target="sidebar-toggle" aria-label="Open navigation" onClick={() => setMobileNav(true)}><Menu size={19} /></button><div className="breadcrumb" data-tour-target="workspace-breadcrumb"><span>{workspaceName}</span><ChevronRight size={14} /> <span>{currentTitle}</span></div></div>
          <div className="topbar-right"><div className="connection-state"><span className={`connection-dot ${demoMode ? 'demo-dot' : ''}`} />{demoMode ? 'Demo workspace' : 'Google Sheets connected'}</div>{isExecutiveMember && <span className="read-only-mode-indicator">Read Only Mode</span>}{role === 'admin' && !isMyAccountWorkspace && <a className="icon-button" href={DATABASE_GOOGLE_SHEET_URL} target="_blank" rel="noopener noreferrer" aria-label="Open workbook" title="Workbook"><FileSpreadsheet size={18} /></a>}{canAccessAdminWorkspace && !isMyAccountWorkspace && <button className="icon-button notification-button" aria-label="Open expense requests" onClick={() => navigateToPage('expenses')}><Bell size={18} />{pendingCount > 0 && <i />}</button>}<div className="profile-menu-wrap" ref={profileMenuRef}>
            <button type="button" className="profile-menu-trigger" aria-label="Open profile menu" aria-haspopup="menu" aria-expanded={profileMenuOpen} onClick={() => setProfileMenuOpen((open) => !open)}><span className="topbar-avatar">{initials}</span><span className="profile-menu-name">{displayName}</span><ChevronDown size={15} /></button>
            {profileMenuOpen && <div className="profile-menu" role="menu" aria-label="Profile menu">
              <div className="profile-menu-heading"><strong>{displayName}</strong><span>{role === 'admin' ? 'Administrator' : isExecutiveMember ? 'Executive Member' : 'Owner account'}</span></div>
              {!isExecutiveMember && <button type="button" role="menuitem" onClick={() => navigateToPage('my-profile')}><UserRound size={16} /> My Profile</button>}
              <button type="button" role="menuitem" onClick={() => { setProfileMenuOpen(false); onSignOut(); }}><LogOut size={16} /> Logout</button>
            </div>}
          </div></div>
        </header>

        <div className="page-content">
          {dataLoading
            ? <div className="panel profile-loading" role="status"><span className="profile-spinner" />Loading treasury data…</div>
            : !dataLoaded || (dataLoadError && dataFinancialYear !== selectedFinancialYear)
              ? <div className="panel profile-load-error" role="alert">{dataLoadError || 'Treasury data could not be loaded.'} <button type="button" className="button button-quiet" onClick={() => setDataRefreshKey((current) => current + 1)}>Retry</button></div>
              : <>
          {dataLoadError && <div className="profile-load-error" role="alert">Could not refresh treasury data: {dataLoadError} <button type="button" className="button button-quiet" onClick={() => setDataRefreshKey((current) => current + 1)}>Retry</button></div>}
          {page === 'dashboard' && canAccessAdminWorkspace && !isMyAccountWorkspace && <Dashboard data={movedInData} bankBalance={bankBalance} bankBalanceLoading={bankBalanceLoading} bankBalanceError={bankBalanceLoadError} selectedFinancialYear={selectedFinancialYear} setSelectedFinancialYear={setSelectedFinancialYear} role={role} />}
          {page === 'my-dashboard' && isMyAccountWorkspace && <MyDashboard profile={myProfile} payments={myMaintenancePayments.filter((item) => movedInOwnerIds.has(String(item.ownerId)) && String(item.ownerId) === String(user.id))} loading={myMaintenanceLoading} onNavigate={navigateToPage} displayName={displayName} />}
          {page === 'income' && canAccessAdminWorkspace && !isMyAccountWorkspace && <IncomePage role={role} selectedFinancialYear={selectedFinancialYear} setSelectedFinancialYear={setSelectedFinancialYear} />}
          {page === 'expenses' && canAccessAdminWorkspace && !isMyAccountWorkspace && <ExpensesPage initialFilter={navigationView === 'All' ? 'All requests' : navigationView} expenses={filteredExpenses} query={query} setQuery={setQuery} selectedFinancialYear={selectedFinancialYear} setSelectedFinancialYear={setSelectedFinancialYear} onNew={() => openExpenseEditor()} onSelect={setSelectedExpense} canDelete={role === 'admin'} showAudit={canAccessAdminWorkspace} onDelete={deleteExpense} />}
          {page === 'payments' && canAccessAdminWorkspace && !isMyAccountWorkspace && <OwnersMaintenancePage initialStatusFilter="All" payments={movedInMaintenance.filter((item) => recordMatchesFinancialYear(item, selectedFinancialYear))} owners={movedInOwners} selectedFinancialYear={selectedFinancialYear} setSelectedFinancialYear={setSelectedFinancialYear} onUpdateStatus={updateMaintenanceStatus} onEditPayment={openMaintenanceEditor} onDelete={deleteMaintenance} busy={busy} currentOwnerId={user.id} readOnly={isExecutiveMember} />}
          {page === 'my-maintenance' && isMyAccountWorkspace && <MyMaintenancePage initialView={navigationView} payments={myMaintenancePayments.filter((item) => movedInOwnerIds.has(String(item.ownerId)) && String(item.ownerId) === String(user.id))} loading={myMaintenanceLoading} onEditPayment={openMaintenanceEditor} tourPaymentId={pendingPaymentTourPaymentId} />}
          {page === 'owners-maintenance' && canAccessAdminWorkspace && !isMyAccountWorkspace && <OwnersMaintenancePage initialStatusFilter={navigationView} payments={movedInMaintenance.filter((item) => recordMatchesFinancialYear(item, selectedFinancialYear))} owners={movedInOwners} selectedFinancialYear={selectedFinancialYear} setSelectedFinancialYear={setSelectedFinancialYear} onUpdateStatus={updateMaintenanceStatus} onEditPayment={openMaintenanceEditor} onDelete={deleteMaintenance} busy={busy} currentOwnerId={user.id} readOnly={isExecutiveMember} />}

          {page === 'quarterly' && canAccessAdminWorkspace && !isMyAccountWorkspace && <QuarterlyManagementPage owners={movedInOwners} financialYears={data.financialYears || []} selectedFinancialYear={selectedFinancialYear} setSelectedFinancialYear={setSelectedFinancialYear} onSave={saveFinancialYear} onGenerate={generateQuarterlyMaintenanceBulk} busy={busy} readOnly={isExecutiveMember} />}
          {page === 'owners' && canAccessAdminWorkspace && !isMyAccountWorkspace && <OwnersPage owners={filteredOwners} query={query} setQuery={setQuery} canManage={role === 'admin'} canViewDetails={canAccessAdminWorkspace} onNew={() => { setEditingOwner(null); setModal('owner'); }} onImport={() => importRef.current?.click()} onView={setSelectedOwner} onDelete={deleteOwner} />}
          {page === 'my-profile' && isMyAccountWorkspace && <MyProfilePage profile={myProfile} loading={myProfileLoading} loadError={myProfileError} profileSaving={profileSaving} passwordSaving={passwordSaving} canChangePassword={Boolean(API_URL)} onSaveProfile={saveMyProfile} onChangePassword={changeMyPassword} />}
          {page === 'reports' && canAccessAdminWorkspace && !isMyAccountWorkspace && <ReportsPage data={{ ...movedInData, maintenance: movedInMaintenance.filter((item) => String(item.financialYear || '').trim() === selectedFinancialYear) }} quarter={quarter} setQuarter={setQuarter} selectedFinancialYear={selectedFinancialYear} setSelectedFinancialYear={setSelectedFinancialYear} onExport={exportReport} role={role} />}
          {page === 'bank-balance' && canAccessAdminWorkspace && !isMyAccountWorkspace && <BankBalancePage bankBalance={bankBalance} loading={bankBalanceLoading} loadError={bankBalanceLoadError} onSave={saveBankBalance} readOnly={isExecutiveMember} />}
              </>}
        </div>
      </main>

      <input ref={importRef} className="visually-hidden" type="file" accept=".xlsx" onChange={importOwners} />
      {notice && <div className="toast" role="status"><CheckCircle2 size={17} />{notice}<button className="toast-close" aria-label="Dismiss" onClick={() => setNotice('')}><X size={15} /></button></div>}
      {modal && <Modal title={modal === 'expense' ? (editingExpense ? 'Edit expense request' : 'New expense request') : modal === 'maintenance' ? 'Generate quarterly maintenance' : editingOwner ? 'Edit owner details' : 'Add owner details'} onClose={() => { setModal(''); setEditingOwner(null); setEditingExpense(null); setExpenseTypeSelection(''); setSelectedMaintenancePhase(''); setSelectedMaintenanceOwnerId(''); }}>
        {modal === 'expense' && <form className="record-form" onSubmit={submitExpense}>
          <p className="form-intro">{editingExpense ? 'Update this pending expense request.' : 'Create an expense request for Admin review.'}</p>
          <div className="form-grid">
            <label>Expense Type<select name="expenseType" required value={expenseTypeSelection} onChange={(event) => setExpenseTypeSelection(event.target.value)}><option value="" disabled>Select an expense type</option>{editingExpense?.expenseType && !EXPENSE_TYPES.includes(editingExpense.expenseType) && <option value={editingExpense.expenseType}>{editingExpense.expenseType}</option>}{EXPENSE_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}</select></label>
            <label>Amount ({CURRENCY})<input name="amount" type="number" min="0.01" step="0.01" defaultValue={editingExpense?.amount || ''} placeholder="0" required /></label>
          </div>
          {expenseTypeSelection === 'Other' && <label>Other expense type<input name="expenseTypeDetails" defaultValue={editingExpense?.expenseTypeDetails || ''} maxLength="500" placeholder="Enter other expense type" required /></label>}
          <div className="form-grid">
            <label>Financial Year<select name="financialYear" defaultValue={editingExpense?.financialYear || selectedFinancialYear}>{financialYearOptions().map((item) => <option key={item} value={item}>FY {item}</option>)}</select></label>
            <label>Payment Number / UPI ID<input name="paymentNumber" type="text" defaultValue={editingExpense?.paymentNumber || ''} maxLength="120" placeholder="Recipient's payment number or UPI ID" /></label>
          </div>
          <label>Title<input name="title" defaultValue={editingExpense?.title || ''} maxLength="120" placeholder="Expense title" required /></label>
          <label>Description<textarea name="description" rows="3" defaultValue={editingExpense?.description || ''} maxLength="1000" placeholder="Describe the expense" /></label>
          <label>Comment<textarea name="comment" rows="2" defaultValue={editingExpense?.comment || ''} maxLength="1000" placeholder="Additional details" /></label>
          {role === 'admin' && editingExpense && <AuditDetails record={editingExpense} />}
          <EvidenceUploader ref={expenseEvidenceRef} moduleName={EVIDENCE_MODULES.EXPENSE} referenceId={editingExpense?.id || ''} deferUpload maxFiles={2} showAudit={role === 'admin'} />
          <div className="form-footer"><span><ShieldCheck size={15} /> Evidence uploads when you submit</span><button className="button button-primary" disabled={busy}><Plus size={16} /> {editingExpense ? 'Save changes' : 'Submit request'}</button></div>
        </form>}
        {modal === 'maintenance' && <form className="record-form" onSubmit={generateQuarterlyMaintenance}>
          <p className="form-intro">Create one pending record for the selected user.</p>
          <label>Phase<select name="phase" value={selectedMaintenancePhase} onChange={(event) => { setSelectedMaintenancePhase(event.target.value); setSelectedMaintenanceOwnerId(''); }} required><option value="" disabled>Select a phase</option>{['Phase 1', 'Phase 2', 'Phase 3'].map((phase) => <option key={phase}>{phase}</option>)}</select></label>
          <label>User<select name="ownerId" value={selectedMaintenanceOwnerId} onChange={(event) => setSelectedMaintenanceOwnerId(event.target.value)} disabled={!selectedMaintenancePhase} required><option value="" disabled>Select a user</option>{movedInOwners.filter((owner) => owner.phase === selectedMaintenancePhase).map((owner) => <option key={owner.id} value={owner.id}>{owner.name} · {owner.username}</option>)}</select></label>
          <label>Plot number<input value={movedInOwners.find((owner) => owner.id === selectedMaintenanceOwnerId)?.plotNumber || ''} placeholder="Selected user's plot" readOnly /></label>
          <div className="form-grid"><label>Financial Year<select name="financialYear" defaultValue={selectedFinancialYear}>{financialYearOptions().map((item) => <option key={item} value={item}>FY {item}</option>)}</select></label><label>Quarter<select name="quarter" defaultValue="Q1">{QUARTERS.map((item) => <option key={item}>{item}</option>)}</select></label><label>Financial year<input name="financialYear" defaultValue={financialYear()} pattern="[0-9]{4}-[0-9]{2}" required /></label></div>
          <div className="maintenance-total-note">Quarterly amount per house <strong>{money(QUARTERLY_MAINTENANCE_AMOUNT)}</strong></div>
          <div className="form-footer"><span><ShieldCheck size={15} /> Existing user-quarter records are skipped</span><button className="button button-primary" disabled={busy || !selectedMaintenanceOwnerId}><Plus size={16} /> Generate record</button></div>
        </form>}
        {modal === 'owner' && <form className="record-form" onSubmit={submitOwner}>
          <p className="form-intro">{editingOwner ? `Update ${editingOwner.name}'s Owner Details record.` : 'Owner IDs and creator details are assigned automatically.'}</p>
          {editingOwner && <label>Owner ID<input value={editingOwner.id} disabled /></label>}
          <label>User name<input name="username" autoComplete="username" defaultValue={editingOwner?.username || ''} minLength={3} maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,31}" required /></label>
          <label>Full name<input name="name" defaultValue={editingOwner?.name || ''} maxLength="120" required /></label>
          <div className="form-grid"><label>Mobile number<input name="mobileNumber" type="tel" defaultValue={editingOwner?.phone || ''} required /></label><label>Primary email<input name="email" type="email" defaultValue={editingOwner?.email || ''} /></label></div>
          <label>Account role<select name="role" value={ownerRoleSelection} disabled={editingOwner?.role === 'Admin'} onChange={(event) => setOwnerRoleSelection(event.target.value)}>{editingOwner?.role === 'Admin' ? <option value="Member">Admin</option> : <><option value="Member">Owner</option><option value="Executive Member">Executive Member</option></>}</select></label>
          {ownerRoleSelection !== 'Executive Member' && <>
            <div className="form-grid"><label>Phase<select name="phase" defaultValue={editingOwner?.phase || 'Phase 1'} required><option>Phase 1</option><option>Phase 2</option><option>Phase 3</option></select></label><label>Plot number<input name="plotNumber" defaultValue={editingOwner?.plotNumber || ''} required /></label></div>
            <label>Plot type<select name="plotType" defaultValue={editingOwner?.plotType || ''}><option value="">Select plot type</option>{editingOwner?.plotType && !PLOT_TYPES.includes(editingOwner.plotType) && <option value={editingOwner.plotType}>{editingOwner.plotType}</option>}{PLOT_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}</select></label>
          </>}
          <label>Address<textarea name="address" rows="2" defaultValue={editingOwner?.address || ''} /></label>
          <div className="form-grid"><label>Secondary mobile<input name="secondaryMobileNumber" type="tel" defaultValue={editingOwner?.secondaryPhone || ''} /></label><label>Secondary email<input name="secondaryEmail" type="email" defaultValue={editingOwner?.secondaryEmail || ''} /></label></div>
          {ownerRoleSelection !== 'Executive Member' && <label>Move-In Date<input name="moveInDate" type="date" defaultValue={editingOwner?.moveInDate || ''} required /></label>}
          <label>Password<input name="password" type="password" autoComplete="new-password" minLength="6" maxLength="256" required={!editingOwner} placeholder={editingOwner ? 'Leave blank to keep current password' : 'At least 6 characters'} /></label>
          {role === 'admin' && editingOwner && <AuditDetails record={editingOwner} />}
          {role === 'admin' && <EvidenceUploader ref={ownerEvidenceRef} moduleName={EVIDENCE_MODULES.OWNER} referenceId={editingOwner?.id || ''} deferUpload maxFiles={2} showAudit />}
          <div className="form-footer"><span><ShieldCheck size={15} /> Password is saved directly in the Excel database</span><button className="button button-primary" disabled={busy}><Plus size={16} /> {editingOwner ? 'Save changes' : 'Add owner'}</button></div>
        </form>}
      </Modal>}
      {editingMaintenance && <Modal title={isExecutiveMember ? 'View maintenance payment' : !isMyAccountWorkspace ? 'Edit maintenance payment' : 'Submit maintenance payment'} onClose={() => { setEditingMaintenance(null); }}>
        <div className="maintenance-detail-panel" data-tour-target="payment-summary">
          {!isMyAccountWorkspace && <AuditDetails record={editingMaintenance} />}
          <div className="detail-grid">
            <span>Financial year</span><strong>{editingMaintenance.financialYear || 'Unassigned'}</strong>
            <span>Quarter</span><strong>{editingMaintenance.quarter}</strong>
            <span>Plot number</span><strong>{editingMaintenance.plotNumber || '—'}</strong>
            <span>Maintenance amount</span><strong>{money(editingMaintenance.paymentAmount ?? editingMaintenance.amount)}</strong>
            <span>Status</span><strong className="maintenance-status-control">{!isMyAccountWorkspace && role === 'admin'
              ? <><select className="status-select" aria-label="Maintenance payment status" value={maintenanceStatusDraft} disabled={busy || String(editingMaintenance.ownerId) === String(user.id)} onChange={(event) => setMaintenanceStatusDraft(event.target.value)}>{STATUSES.map((status) => <option key={status}>{status}</option>)}</select><button type="button" className="button button-quiet button-compact" disabled={busy || maintenanceStatusDraft === editingMaintenance.status || String(editingMaintenance.ownerId) === String(user.id)} onClick={() => updateMaintenanceStatus(editingMaintenance, maintenanceStatusDraft)}>{busy ? 'Saving…' : 'Save'}</button></>
              : <StatusPill status={editingMaintenance.status} />}</strong>
          </div>
          {!isMyAccountWorkspace && role === 'admin' && editingMaintenance.status !== 'Paid'
            ? <form className="record-form maintenance-submission-form" onSubmit={submitAdminMaintenanceDetails}>
              <p className="form-intro">Update this payment record. Saving these details will mark the payment as Paid.</p>
              <div className="form-grid">
                <label>Payment date<input name="paymentDate" type="date" defaultValue={editingMaintenance.paymentDate || new Date().toISOString().slice(0, 10)} required /></label>
                <label>Paid amount ({CURRENCY})<input name="paidAmount" type="number" min="0.01" step="0.01" max={Number(editingMaintenance.paymentAmount ?? editingMaintenance.amount)} defaultValue={Number(editingMaintenance.paidAmount || editingMaintenance.paymentAmount || editingMaintenance.amount)} required /></label>
              </div>
              <label>Payment method<select name="paymentMethod" defaultValue={editingMaintenance.paymentMethod || ''} required><option value="" disabled>Select method</option><option>UPI</option><option>Bank transfer</option><option>Cash</option><option>Other</option></select></label>
              <label>Transaction reference<input name="reference" maxLength="120" defaultValue={editingMaintenance.reference || ''} placeholder="Optional reference number" /></label>
              <label>Remarks<textarea name="remarks" rows="2" maxLength="500" defaultValue={editingMaintenance.remarks || ''} placeholder="Optional note" /></label>
              <div data-tour-target="payment-upload"><EvidenceUploader ref={maintenanceEvidenceRef} moduleName={EVIDENCE_MODULES.MAINTENANCE} referenceId={editingMaintenance.id} evidenceType={EVIDENCE_TYPES.PAYMENT} deferUpload maxFiles={2} showAudit /></div>
              <div className="evidence-hint">Evidence uploads when you save. Paid amount must cover the full maintenance amount.</div>
              <div className="form-footer"><span><ShieldCheck size={15} /> Saved to the maintenance record</span><button className="button button-primary" disabled={busy}><Check size={15} /> Save &amp; mark Paid</button></div>
            </form>
            : isMyAccountWorkspace && ['Pending', 'Rejected'].includes(editingMaintenance.status)
            ? <form className="record-form maintenance-submission-form" onSubmit={submitMaintenanceDetails}>
              <p className="form-intro">{editingMaintenance.status === 'Rejected' ? 'Update your payment details and attach evidence to resubmit.' : 'Enter your payment details and attach evidence for Admin review.'}</p>
              <div data-tour-target="payment-details">
                <div className="form-grid">
                  <label>Payment date<input name="paymentDate" type="date" defaultValue={editingMaintenance.paymentDate || new Date().toISOString().slice(0, 10)} required /></label>
                  <label>Paid amount ({CURRENCY})<input name="paidAmount" type="number" min="0.01" step="0.01" max={Number(editingMaintenance.paymentAmount ?? editingMaintenance.amount)} defaultValue={Number(editingMaintenance.paymentAmount ?? editingMaintenance.amount)} required /></label>
                </div>
                <label>Payment method<select name="paymentMethod" defaultValue={editingMaintenance.paymentMethod || ''} required><option value="" disabled>Select method</option><option>UPI</option><option>Bank transfer</option><option>Cash</option><option>Other</option></select></label>
              </div>
              <label>Transaction reference<input name="reference" maxLength="120" defaultValue={editingMaintenance.reference || ''} placeholder="Optional reference number" /></label>
              <label>Remarks<textarea name="remarks" rows="2" maxLength="500" defaultValue={editingMaintenance.remarks || ''} placeholder="Optional note for Admin" /></label>
              <div data-tour-target="payment-upload"><EvidenceUploader ref={maintenanceEvidenceRef} moduleName={EVIDENCE_MODULES.MAINTENANCE} referenceId={editingMaintenance.id} evidenceType={EVIDENCE_TYPES.PAYMENT} deferUpload maxFiles={2} showAudit={false} /></div>
              <div className="evidence-hint">Evidence uploads when you submit. Paid amount must cover the full maintenance amount.</div>
              <div className="form-footer"><span><ShieldCheck size={15} /> Evidence is private to you and Admin</span><button data-tour-target="payment-submit" className="button button-primary" disabled={busy}><Paperclip size={15} /> Submit Evidence</button></div>
            </form>
            : <><div data-tour-target="payment-upload"><EvidenceUploader moduleName={EVIDENCE_MODULES.MAINTENANCE} referenceId={editingMaintenance.id} evidenceType={EVIDENCE_TYPES.PAYMENT} readOnly maxFiles={2} showAudit={!isMyAccountWorkspace} /></div><p className={`maintenance-review-note ${editingMaintenance.status === 'Pending Approval' ? 'waiting' : ''}`}>
              {editingMaintenance.status === 'Pending Approval'
                ? 'Your evidence is awaiting Admin approval. Duplicate submissions are disabled.'
                : 'This payment is read-only. Only pending or rejected records can be submitted.'}
            </p></>}
        </div>
      </Modal>}
      {selectedOwner && <Modal title="Owner details" onClose={() => setSelectedOwner(null)}><OwnerDetail owner={selectedOwner} maintenance={(data.maintenance || []).filter((payment) => payment.ownerId === selectedOwner.id)} viewOnly={role !== 'admin'} onEdit={() => { setEditingOwner(selectedOwner); setSelectedOwner(null); setModal('owner'); }} onDelete={deleteOwner} showAudit={canAccessAdminWorkspace} /></Modal>}
      {selectedExpense && <Modal title="Expense request" onClose={() => setSelectedExpense(null)}><ExpenseDetail expense={selectedExpense} canReview={role === 'admin'} canViewAudit={canAccessAdminWorkspace} canEditEvidence={role === 'admin' || (role === 'owner' && selectedExpense.status === 'Pending')} onEdit={() => { setSelectedExpense(null); openExpenseEditor(selectedExpense); }} onUpdate={updateExpenseStatus} onDelete={deleteExpense} busy={busy} /></Modal>}
      {guidedTourPickerOpen && <div className="guided-tour-picker-backdrop">
        <section className="guided-tour-picker" role="dialog" aria-modal="true" aria-labelledby="guided-tour-picker-title">
          <button type="button" className="icon-button guided-tour-picker-close" aria-label="Close tour selection" onClick={() => setGuidedTourPickerOpen(false)}><X size={18} /></button>
          <div className="eyebrow">HELP & GUIDED TOUR</div>
          <h2 id="guided-tour-picker-title">What would you like to explore?</h2>
          <p>Choose a step-by-step guide. You can skip or finish at any time.</p>
          <button type="button" className="guided-tour-choice" onClick={launchWorkspaceTour}>
            <LayoutDashboard size={19} /><span><strong>Workspace navigation</strong><small>Explore My Account, Admin Workspace, and quick switching.</small></span><ChevronRight size={17} />
          </button>
          <button type="button" className="guided-tour-choice" onClick={launchPaymentTour}>
            <Paperclip size={19} /><span><strong>My Maintenance payment</strong><small>Learn how to submit a payment screenshot and follow its status.</small></span><ChevronRight size={17} />
          </button>
        </section>
      </div>}
      {workspaceTourStep >= 0 && <GuidedTour
        step={workspaceTourStep}
        steps={workspaceTourSteps}
        mobileNav={mobileNav}
        label="WORKSPACE GUIDE"
        onStep={navigateWorkspaceTourStep}
        onClose={() => { setWorkspaceMenuOpen(false); setMobileNav(false); setWorkspaceTourStep(-1); }}
        onFinish={() => { setWorkspaceMenuOpen(false); setMobileNav(false); setWorkspaceTourStep(-1); }}
      />}
      {pendingPaymentTourStep >= 0 && isMyAccountWorkspace && <GuidedTour
        step={pendingPaymentTourStep}
        steps={PENDING_PAYMENT_TOUR_STEPS}
        label="PAYMENT GUIDE"
        onStep={navigatePendingPaymentTourStep}
        paymentId={pendingPaymentTourPaymentId}
        canAdvance={!(pendingPaymentTourStep === 6 && editingMaintenance)}
        onClose={() => setPendingPaymentTourStep(-1)}
        onFinish={() => {
          localStorage.setItem(`ssn-treasury-pending-payment-tour-v1:${user.id}`, 'finished');
          setPendingPaymentTourStep(-1);
        }}
      />}
      {deleteRequest && <DeleteConfirmation
        details={deleteRequest.details}
        busy={busy}
        error={deleteConfirmationError}
        onCancel={() => {
          if (busy) return;
          setDeleteRequest(null);
          setDeleteConfirmationError('');
        }}
        onConfirm={confirmDelete}
      />}
    </div>
  );
}

function MyProfilePage({ profile, loading, loadError, profileSaving, passwordSaving, canChangePassword, onSaveProfile, onChangePassword }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({});
  const [profileFeedback, setProfileFeedback] = useState(null);
  const [passwordFeedback, setPasswordFeedback] = useState(null);

  useEffect(() => {
    if (profile) {
      setForm({
        name: profile.name || '',
        mobileNumber: profile.mobileNumber || profile.phone || '',
        secondaryMobileNumber: profile.secondaryMobileNumber || profile.secondaryPhone || '',
        email: profile.email || '',
        secondaryEmail: profile.secondaryEmail || '',
        address: profile.address || '',
      });
    }
  }, [profile]);

  async function submitProfile(event) {
    event.preventDefault();
    setProfileFeedback(null);
    try {
      const updatedProfile = await onSaveProfile(form);
      setForm({
        name: updatedProfile.name || '',
        mobileNumber: updatedProfile.mobileNumber || updatedProfile.phone || '',
        secondaryMobileNumber: updatedProfile.secondaryMobileNumber || updatedProfile.secondaryPhone || '',
        email: updatedProfile.email || '',
        secondaryEmail: updatedProfile.secondaryEmail || '',
        address: updatedProfile.address || '',
      });
      setEditing(false);
      setProfileFeedback({ type: 'success', message: 'Your profile was updated successfully.' });
    } catch (error) {
      setProfileFeedback({ type: 'error', message: error.message || 'Your profile could not be updated.' });
    }
  }

  async function submitPassword(event) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const values = new FormData(formElement);
    const newPassword = String(values.get('newPassword') || '');
    const confirmPassword = String(values.get('confirmPassword') || '');
    setPasswordFeedback(null);
    if (newPassword !== confirmPassword) {
      setPasswordFeedback({ type: 'error', message: 'New password and confirmation do not match.' });
      return;
    }
    try {
      await onChangePassword({
        currentPassword: values.get('currentPassword'),
        newPassword,
        confirmPassword,
      });
      formElement.reset();
      setPasswordFeedback({ type: 'success', message: 'Your password was updated successfully.' });
    } catch (error) {
      setPasswordFeedback({ type: 'error', message: error.message || 'Your password could not be updated.' });
    }
  }

  const setField = (field, value) => setForm((current) => ({ ...current, [field]: value }));
  const initials = String(profile?.name || '').split(/\s+/).filter(Boolean).map((part) => part[0]).slice(0, 2).join('').toUpperCase();

  return <>
    <PageHeading eyebrow="ACCOUNT SETTINGS" title="My Profile" description="View and update your own contact details and account password." />
    {loading
      ? <div className="panel profile-loading" role="status"><span className="profile-spinner" />Loading your profile…</div>
      : !profile
        ? <div className="panel profile-load-error" role="alert">{loadError || 'Your profile could not be found. Contact an administrator.'}</div>
        : <div className="profile-page">
          <section className="profile-hero panel">
            <div className="profile-hero-avatar">{initials || <UserRound size={23} />}</div>
            <div className="profile-hero-copy"><span>MY ACCOUNT</span><h2>{profile.name}</h2><p>{profile.phase} · Plot {profile.plotNumber}</p></div>
            <BadgeCheck size={21} aria-label={`${profile.role || 'Owner'} account`} />
          </section>
          <form className="profile-details panel" onSubmit={submitProfile}>
            <div className="profile-section-heading">
              <div><h2>Owner details</h2><p>Keep your contact information up to date.</p></div>
              {!editing
                ? <button className="button button-quiet" type="button" onClick={() => { setEditing(true); setProfileFeedback(null); }}><Pencil size={15} /> Edit Profile</button>
                : <div className="profile-inline-actions"><button className="button button-quiet" type="button" disabled={profileSaving} onClick={() => {
                  setForm({
                    name: profile.name || '',
                    mobileNumber: profile.mobileNumber || profile.phone || '',
                    secondaryMobileNumber: profile.secondaryMobileNumber || profile.secondaryPhone || '',
                    email: profile.email || '',
                    secondaryEmail: profile.secondaryEmail || '',
                    address: profile.address || '',
                  });
                  setEditing(false);
                  setProfileFeedback(null);
                }}>Cancel</button><button className="button button-primary" type="submit" disabled={profileSaving}><Save size={15} />{profileSaving ? 'Saving…' : 'Save Changes'}</button></div>}
            </div>
            <div className="profile-fields">
              <label>Owner ID<input value={profile.id || profile.ownerId || ''} readOnly /></label>
              <label>Phase Number<input value={profile.phase || ''} readOnly /></label>
              <label>Plot Number<input value={profile.plotNumber || ''} readOnly /></label>
              <label>Created Date<input value={profile.createdDate || ''} readOnly /></label>
              <label>Owner Name<input value={form.name || ''} maxLength="120" required disabled={!editing} onChange={(event) => setField('name', event.target.value)} /></label>
              <label>Primary Mobile Number<input type="tel" value={form.mobileNumber || ''} maxLength="24" pattern="\+?[0-9\s()-]{8,24}" title="Enter a valid phone number." required disabled={!editing} onChange={(event) => setField('mobileNumber', event.target.value)} /></label>
              <label>Secondary Mobile Number<input type="tel" value={form.secondaryMobileNumber || ''} maxLength="24" pattern="\+?[0-9\s()-]{8,24}" title="Enter a valid phone number." disabled={!editing} onChange={(event) => setField('secondaryMobileNumber', event.target.value)} /></label>
              <label>Email Address<input type="email" value={form.email || ''} maxLength="160" disabled={!editing} onChange={(event) => setField('email', event.target.value)} /></label>
              <label>Secondary Email Address<input type="email" value={form.secondaryEmail || ''} maxLength="160" disabled={!editing} onChange={(event) => setField('secondaryEmail', event.target.value)} /></label>
              <label className="profile-address-field">Address<textarea rows="3" maxLength="300" value={form.address || ''} disabled={!editing} onChange={(event) => setField('address', event.target.value)} /></label>
            </div>
            {profileFeedback && <p className={`profile-feedback ${profileFeedback.type}`} role={profileFeedback.type === 'error' ? 'alert' : 'status'}>{profileFeedback.message}</p>}
          </form>
          <form className="profile-password panel" onSubmit={submitPassword}>
            <div className="profile-section-heading"><div><h2>Change Password</h2><p>Confirm your current password before choosing a new one.</p></div><KeyRound size={19} /></div>
            <label>Current Password<input name="currentPassword" type="password" autoComplete="current-password" required disabled={!canChangePassword || passwordSaving} /></label>
            <div className="form-grid">
              <label>New Password<input name="newPassword" type="password" autoComplete="new-password" minLength="6" maxLength="256" required disabled={!canChangePassword || passwordSaving} /></label>
              <label>Confirm New Password<input name="confirmPassword" type="password" autoComplete="new-password" minLength="6" maxLength="256" required disabled={!canChangePassword || passwordSaving} /></label>
            </div>
            {!canChangePassword && <p className="profile-feedback">Connect to the API server to change your password.</p>}
            {passwordFeedback && <p className={`profile-feedback ${passwordFeedback.type}`} role={passwordFeedback.type === 'error' ? 'alert' : 'status'}>{passwordFeedback.message}</p>}
            <div className="profile-password-actions"><span>Passwords are stored as plain text in the workbook.</span><button className="button button-primary" type="submit" disabled={!canChangePassword || passwordSaving}><KeyRound size={15} />{passwordSaving ? 'Updating…' : 'Update Password'}</button></div>
          </form>
        </div>}
  </>;
}

function PageHeading({ eyebrow, title, description, actions }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div><div className="heading-actions">{actions}</div></div>;
}

function MyDashboard({ profile, payments, loading, onNavigate, displayName }) {
  const totalCharges = payments.reduce((total, payment) => total + Number(payment.paymentAmount ?? payment.amount ?? 0), 0);
  const paidAmount = payments.reduce((total, payment) => total + maintenancePaidAmount(payment), 0);
  const pendingAmount = payments.reduce((total, payment) => total + maintenanceBalance(payment), 0);
  const awaitingCount = payments.filter((payment) => payment.status === 'Pending Approval').length;
  const recentPayments = [...payments].sort((a, b) => String(b.financialYear || '').localeCompare(String(a.financialYear || '')) || String(b.createdDate || '').localeCompare(String(a.createdDate || ''))).slice(0, 5);

  return <>
    <PageHeading eyebrow="MY ACCOUNT" title={`Welcome, ${displayName.split(/[\s@+.-]+/)[0]}`} description="Your personal maintenance and payment overview." actions={<><button type="button" className="button button-quiet" onClick={() => onNavigate('my-maintenance')}>My Maintenance</button><button type="button" className="button button-primary" onClick={() => onNavigate('my-payment-history')}>Payment History</button></>} />
    <div className="my-dashboard-metrics" data-tour-target="my-dashboard-page">
      <div><span>Total maintenance</span><strong>{money(totalCharges)}</strong><small>{payments.length} quarter record{payments.length === 1 ? '' : 's'}</small></div>
      <div><span>Paid</span><strong>{money(paidAmount)}</strong><small>{payments.filter(isMaintenanceCollected).length} paid or confirmed</small></div>
      <div><span>Pending balance</span><strong>{money(pendingAmount)}</strong><small>{awaitingCount} awaiting approval</small></div>
    </div>
    <section className="panel my-dashboard-profile">
      <div><span>MY OWNER PROFILE</span><strong>{profile?.name || displayName}</strong></div>
      <div><span>PHASE</span><strong>{profile?.phase || '—'}</strong></div>
      <div><span>PLOT</span><strong>{profile?.plotNumber || '—'}</strong></div>
      <button type="button" className="text-button" onClick={() => onNavigate('my-profile')}>View profile <ChevronRight size={14} /></button>
    </section>
    <section className="panel my-dashboard-payments">
      <div className="panel-heading"><div><h2>Recent maintenance</h2><p>Only your own quarterly payment records are shown.</p></div><button type="button" className="text-button" onClick={() => onNavigate('my-maintenance')}>View all <ChevronRight size={14} /></button></div>
      {loading ? <div className="empty-state">Loading your maintenance records...</div> : recentPayments.length === 0
        ? <div className="empty-state">No maintenance records are available for your account.</div>
        : <div className="table-wrap"><table className="data-table"><thead><tr><th>FINANCIAL YEAR</th><th>QUARTER</th><th>MAINTENANCE</th><th>PAID</th><th>STATUS</th></tr></thead><tbody>
          {recentPayments.map((payment) => <tr key={payment.id}><td>{payment.financialYear || 'Unassigned'}</td><td><span className="quarter-badge">{payment.quarter}</span></td><td className="amount-cell">{money(payment.paymentAmount ?? payment.amount)}</td><td className="amount-cell">{money(maintenancePaidAmount(payment))}</td><td><StatusPill status={payment.status} /></td></tr>)}
        </tbody></table></div>}
    </section>
  </>;
}

function BankBalancePage({ bankBalance, loading, loadError, onSave, readOnly = false }) {
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    setAmount(bankBalance?.bankBalance == null ? '' : String(bankBalance.bankBalance));
  }, [bankBalance?.bankBalance]);

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await onSave(amount);
      setFeedback({ type: 'success', message: 'Bank balance updated.' });
    } catch (error) {
      setFeedback({ type: 'error', message: error.message || 'Bank balance could not be updated.' });
    } finally {
      setSaving(false);
    }
  }

  return <>
    <PageHeading eyebrow="ADMIN FINANCES" title="Bank Balance" description="View and update the current bank account balance." />
    <section className="panel bank-balance-page">
      <div className="bank-balance-current">
        <span>Current bank balance</span>
        <strong>{loading ? 'Loading…' : bankBalance?.bankBalance != null ? moneyWithCents(bankBalance.bankBalance) : 'Not set'}</strong>
        {loadError && <p className="profile-feedback error" role="alert">{loadError}</p>}
      </div>
      {!readOnly && <form className="bank-balance-form" onSubmit={submit}>
        <label>Updated bank balance<input type="number" name="bankBalance" min="0" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} required disabled={saving || loading} /></label>
        <button className="button button-primary" type="submit" disabled={saving || loading}>{saving ? 'Saving…' : 'Save / Update'}</button>
      </form>}
      <AuditDetails record={bankBalance} />
      {feedback && <p className={`profile-feedback ${feedback.type}`} role={feedback.type === 'error' ? 'alert' : 'status'}>{feedback.message}</p>}
    </section>
  </>;
}

function Dashboard({ data, bankBalance, bankBalanceLoading, bankBalanceError, selectedFinancialYear, setSelectedFinancialYear, role }) {
  const canViewAdminData = hasAdminWorkspaceAccess(role);
  const [details, setDetails] = useState(null);
  const [summaryQuarter, setSummaryQuarter] = useState(getCurrentFinancialQuarter);
  const overviewData = data.overview || data;
  const maintenance = overviewData.maintenance || data.maintenance || [];
  const financialSummary = data.financialSummary || {};
  const currentOutstanding = Number(financialSummary.currentOutstanding) || 0;
  const outstandingDescription = currentOutstanding > 0
    ? 'Available surplus'
    : currentOutstanding < 0 ? 'Deficit' : 'Balanced';
  const annualMaintenance = useMemo(() => maintenance.filter((record) => recordMatchesFinancialYear(record, selectedFinancialYear)), [maintenance, selectedFinancialYear]);
  const configuredAmount = Number((data.financialYears || []).find((item) => item.financialYear === selectedFinancialYear)?.quarterlyAmount);
  const quarterlyAmount = configuredAmount > 0 ? configuredAmount : QUARTERLY_MAINTENANCE_AMOUNT;
  const overview = useMemo(() => buildPhaseMaintenanceOverview({
    owners: data.owners || [],
    maintenance: annualMaintenance,
    financialYear: selectedFinancialYear,
    quarterlyAmount,
  }), [data.owners, annualMaintenance, selectedFinancialYear, quarterlyAmount]);
  const totalCollectedAmount = overview.quarters.reduce((total, quarter) => total + quarter.collectedAmount, 0);
  const maxQuarterCollected = Math.max(1, ...overview.quarters.map((quarter) => quarter.collectedAmount));

  function showOwners(quarter, phase, status, owners) {
    setDetails({ quarter, phase, status, owners });
  }

  return <>
    <div className="overall-dashboard-filter">
      <FinancialYearSelect label="Financial Year" value={selectedFinancialYear} onChange={setSelectedFinancialYear} />
      <span>Quarters run from April through March.</span>
    </div>
    <section className="panel overall-owners-panel" aria-labelledby="overall-owners-heading">
      <div className="panel-heading"><div><h2 id="overall-owners-heading">Overall moved-in owners</h2><p>Unique owners with PlotType set to MovedIn; vacant plots are excluded.</p></div><div className="overall-owner-total"><strong>{overview.totalMovedInOwners}</strong><span>Total owners</span></div></div>
      <div className="overall-owner-phases">{overview.phaseCounts.map((item) => <div className="overall-owner-phase" key={item.phase}><span>{item.phase}</span><strong>{item.count}</strong></div>)}</div>
    </section>
    <section className="panel overall-financial-summary" aria-labelledby="overall-financial-summary-heading">
      <div className="panel-heading"><div><h2 id="overall-financial-summary-heading">Overall Financial Summary</h2><p>Approved income and expenses for FY {selectedFinancialYear}.</p></div></div>
      <div className="overall-financial-cards">
        <MetricCard label="Total Income Amount" value={money(financialSummary.totalIncomeAmount)} note="Q3–Q4 paid maintenance + approved other income" tone="green" icon={ArrowUpRight} />
        <MetricCard label="Total Expense Amount" value={money(financialSummary.totalExpenseAmount)} note="Approved expenses only" tone="coral" icon={ArrowDownLeft} />
        <MetricCard label="Current Outstanding" value={money(currentOutstanding)} note={outstandingDescription} tone={currentOutstanding < 0 ? 'coral' : currentOutstanding > 0 ? 'amber' : 'blue'} icon={BadgeCheck} />
      </div>
      <section className="bank-balance-dashboard" aria-labelledby="bank-balance-dashboard-heading">
        <h3 id="bank-balance-dashboard-heading">Bank Balance</h3>
        <div className="bank-balance-dashboard-values">
          <div><span>Bank Balance</span><strong>{bankBalanceLoading ? 'Loading…' : bankBalanceError ? 'Unavailable' : bankBalance?.bankBalance != null ? moneyWithCents(bankBalance.bankBalance) : 'Not set'}</strong></div>
          <div><span>Current Outstanding</span><strong>{moneyWithCents(currentOutstanding)}</strong></div>
          <div><span>Discrepancy Amount</span><strong className="bank-balance-discrepancy">{bankBalance?.bankBalance != null ? moneyWithCents(Number(bankBalance.bankBalance) - currentOutstanding) : '—'}</strong></div>
        </div>
        {bankBalance && <AuditDetails record={bankBalance} />}
      </section>
    </section>
    <section className="panel overall-collected-chart-panel" aria-labelledby="overall-collected-chart-heading">
      <div className="panel-heading overall-collected-chart-heading">
        <div><h2 id="overall-collected-chart-heading">Maintenance collected by quarter and phase</h2><p>Approved, confirmed, or paid amounts for FY {selectedFinancialYear}.</p></div>
        <div className="overall-collected-total"><span>Overall collected</span><strong>{money(totalCollectedAmount)}</strong></div>
      </div>
      <div className="overall-collected-legend" aria-label="Phase legend">
        {overview.phaseCounts.map(({ phase }) => <span key={phase}><i className={`collected-phase-${phase.slice(-1)}`} />{phase}</span>)}
      </div>
      <div className="overall-collected-quarter-grid">
        {overview.quarters.map((quarter) => <article className="overall-collected-quarter" key={quarter.quarter}>
          <div className="overall-collected-quarter-total">{money(quarter.collectedAmount)}</div>
          <div className="overall-collected-stack" role="img" aria-label={`${quarter.quarter} total collected ${money(quarter.collectedAmount)}`}>
            {quarter.phases.map((phase) => <div
              key={phase.phase}
              className={`overall-collected-segment collected-phase-${phase.phase.slice(-1)}`}
              style={{ height: `${phase.collectedAmount / maxQuarterCollected * 100}%` }}
              title={`${phase.phase}: ${money(phase.collectedAmount)}`}
            />)}
          </div>
          <div className="overall-collected-quarter-label"><strong>{quarter.quarter}</strong><span>{quarter.range}</span></div>
          <dl className="overall-collected-breakdown">{quarter.phases.map((phase) => <div key={phase.phase}><dt>{phase.phase}</dt><dd>{money(phase.collectedAmount)}</dd></div>)}</dl>
        </article>)}
      </div>
    </section>
    <section className="overall-quarter-section" aria-labelledby="quarterly-summary-heading">
      <div className="overall-quarter-section-heading">
        <div><h2 id="quarterly-summary-heading">Quarterly maintenance summary</h2><p>Overall totals and phase breakdowns for the selected quarter.</p></div>
        <div className="overall-quarter-controls">
          <label className="financial-year-control"><span>Quarter</span><select className="select-compact" aria-label="Filter quarterly maintenance summary by quarter" value={summaryQuarter} onChange={(event) => setSummaryQuarter(event.target.value)}>{QUARTERS.map((quarter) => <option key={quarter} value={quarter}>{quarter}</option>)}</select></label>
          <span>FY {selectedFinancialYear}</span>
        </div>
      </div>
      <div className="overall-quarter-grid">
        {overview.quarters.filter((quarter) => quarter.quarter === summaryQuarter).map((quarter) => {
          const rows = [{ phase: 'Overall', ...quarter }, ...quarter.phases];
          return <article className="panel overall-quarter-card" key={quarter.quarter}>
            <header className="overall-quarter-heading">
              <div className="overall-quarter-heading-content">
                <div className="overall-quarter-title-row">
                  <h3>{quarter.quarter}</h3>
                  {quarter.quarter === 'Q1' && <p className="quarterly-residency-note"><Info size={15} aria-hidden="true" /><span>Pending owners may include residents who moved in after Q1, during Q2 or Q3.</span></p>}
                  {quarter.quarter === 'Q2' && <p className="quarterly-residency-note"><Info size={15} aria-hidden="true" /><span>Pending owners may include residents who moved in after Q2, during Q3.</span></p>}
                </div>
                <span>{quarter.range}</span>
              </div>
              {quarter.isUpcoming && <span className="overall-upcoming-badge">Upcoming</span>}
            </header>
            <div className="overall-quarter-table-scroll">
              <table className="overall-quarter-table">
                <thead><tr><th>Phase</th><th>Eligible</th><th>Paid</th><th>Pending</th><th>Awaiting approval</th><th>Upcoming</th><th>Expected</th><th>Collected</th><th>Outstanding</th><th>Collection</th></tr></thead>
                <tbody>{rows.map((row) => <tr key={row.phase} className={row.phase === 'Overall' ? 'overall-total-row' : ''}>
                  <th scope="row">{row.phase}</th>
                  <td>{row.eligibleOwnerCount}</td>
                  <td><button type="button" className="overall-status-count overall-paid-count" aria-label={`Show ${row.paidOwners.length} paid owners for ${quarter.quarter}, ${row.phase}`} onClick={() => showOwners(quarter.quarter, row.phase, 'Paid', row.paidOwners)}>{row.paidOwners.length}</button></td>
                  <td><button type="button" className="overall-status-count overall-pending-count" aria-label={`Show ${row.pendingOwners.length} pending owners for ${quarter.quarter}, ${row.phase}`} onClick={() => showOwners(quarter.quarter, row.phase, 'Pending', row.pendingOwners)}>{row.pendingOwners.length}</button></td>
                  <td><span className="overall-awaiting-count">{row.awaitingApprovalOwners.length}</span></td>
                  <td><span className="overall-upcoming-count">{row.upcomingOwners.length}</span></td>
                  <td>{money(row.expectedAmount)}</td>
                  <td>{money(row.collectedAmount)}</td>
                  <td>{money(row.pendingAmount)}</td>
                  <td><div className="overall-collection-cell"><span>{Math.round(row.collectionPercent)}%</span><div className="overall-collection-track" role="progressbar" aria-label={`${quarter.quarter} ${row.phase} collection`} aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(row.collectionPercent)}><i style={{ width: `${row.collectionPercent}%` }} /></div></div></td>
                </tr>)}</tbody>
              </table>
            </div>
          </article>;
        })}
      </div>
    </section>
    {details && <div className="overall-owner-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setDetails(null); }}>
      <section className="overall-owner-dialog" role="dialog" aria-modal="true" aria-labelledby="overall-owner-dialog-heading">
        <header><div><h2 id="overall-owner-dialog-heading">{details.quarter} · {details.phase} · {details.status} owners</h2><p>{details.owners.length} owner{details.owners.length === 1 ? '' : 's'} in FY {selectedFinancialYear}</p></div><button type="button" className="icon-button" aria-label="Close owner details" onClick={() => setDetails(null)}><X size={18} /></button></header>
        <div className="overall-owner-dialog-table-scroll"><table className="overall-owner-dialog-table"><thead><tr><th>Owner name</th><th>Plot number</th><th>Phase</th>{hasAdminWorkspaceAccess(role) && <th>Mobile number</th>}<th>Payment status</th></tr></thead>
          <tbody>{details.owners.map(({ owner, status }) => <tr key={owner.id}><td>{owner.name}</td><td>{owner.plotNumber}</td><td>{owner.phase}</td>{hasAdminWorkspaceAccess(role) && <td>{owner.phone || owner.mobileNumber || owner.mobile || '—'}</td>}<td><span className={`overall-payment-status status-${status.toLowerCase().replace(/\s+/g, '-')}`}>{status}</span></td></tr>)}</tbody></table>
          {!details.owners.length && <div className="overall-empty-details">No owners in this category.</div>}
        </div>
      </section>
    </div>}
  </>;
}

function LegacyDashboard({ data, quarter, setQuarter, periodMenu, setPeriodMenu, onNavigate, onNewExpense, onExport, displayName }) {
  const maintenance = data.maintenance || [];
  const quarterRecords = maintenance.filter((item) => quarter === 'All quarters' || item.quarter === quarter);
  const collected = maintenance.filter(isMaintenanceCollected);
  const pendingMaintenance = maintenance.filter((item) => ['Pending', 'Pending Approval'].includes(item.status));
  const pendingExpenses = data.expenses.filter((item) => item.status === 'Pending');
  const expenseTotal = data.expenses.reduce((sum, item) => sum + Number(item.amount), 0);
  const collectedTotal = collected.reduce((sum, item) => sum + Number(item.paymentAmount ?? item.amount), 0);
  const pendingTotal = pendingMaintenance.reduce((sum, item) => sum + Number(item.paymentAmount ?? item.amount), 0);
  const periodCollected = quarterRecords.filter(isMaintenanceCollected).reduce((sum, item) => sum + Number(item.paymentAmount ?? item.amount), 0);
  const periodPending = quarterRecords.filter((item) => ['Pending', 'Pending Approval'].includes(item.status)).reduce((sum, item) => sum + Number(item.paymentAmount ?? item.amount), 0);
  const quarters = QUARTERS;
  const fiscalStart = Number(financialYear().slice(0, 4));
  const phaseTotals = ['Phase 1', 'Phase 2', 'Phase 3'].map((phase) => ({
    phase,
    total: collected.filter((item) => String(item.phaseNumber) === phase.replace('Phase ', '')).reduce((sum, item) => sum + Number(item.paymentAmount ?? item.amount), 0),
  }));
  const phaseMax = Math.max(1, ...phaseTotals.map((item) => item.total));
  const monthly = Array.from({ length: 12 }, (_, index) => {
    const month = (index + 3) % 12 + 1;
    const year = fiscalStart + (index > 8 ? 1 : 0);
    const prefix = `${year}-${String(month).padStart(2, '0')}`;
    return maintenance.filter((item) => item.createdDate?.startsWith(prefix) && isMaintenanceCollected(item)).reduce((sum, item) => sum + Number(item.paymentAmount ?? item.amount), 0);
  });
  const maxMonth = Math.max(1, ...monthly);
  const quarterPaid = quarters.map((item) => collected.filter((payment) => payment.quarter === item).reduce((sum, payment) => sum + Number(payment.paymentAmount ?? payment.amount), 0));
  return <>
    <PageHeading eyebrow={new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date()).toUpperCase()} title={`Good morning, ${displayName.split(/[\s@+.-]+/)[0]}`} description="Here’s your treasury at a glance." actions={<><button className="button button-quiet" onClick={onExport}><Download size={16} /> Export</button><button className="button button-primary" onClick={onNewExpense}><Plus size={16} /> New request</button></>} />
    <div className="period-row"><div className="period-title"><CalendarDays size={16} /><span>FY {financialYear()}</span><span className="period-divider">/</span><div className="period-control"><button onClick={() => setPeriodMenu(!periodMenu)}>{quarter}<ChevronDown size={14} /></button>{periodMenu && <div className="period-menu">{['All quarters', ...quarters].map((item) => <button key={item} onClick={() => { setQuarter(item); setPeriodMenu(false); }}>{item}{quarter === item && <Check size={14} />}</button>)}</div>}</div></div><span className="period-note">April {fiscalStart} — March {fiscalStart + 1}</span></div>
    <section className="metric-grid" aria-label="Financial summary">
      <MetricCard label="Total owners" value={String(data.owners.length)} note="Registered houses" tone="blue" icon={UsersRound} />
      <MetricCard label="Maintenance collected" value={money(periodCollected)} note={`${quarterRecords.filter(isMaintenanceCollected).length} records counted · ${quarter}`} tone="green" icon={ArrowUpRight} />
      <MetricCard label="Pending maintenance" value={money(periodPending)} note={`${quarterRecords.filter((item) => ['Pending', 'Pending Approval'].includes(item.status)).length} records`} tone="amber" icon={Clock3} />
      <MetricCard label="Total expenses" value={money(expenseTotal)} note={`${data.expenses.length} expense records`} tone="coral" icon={ArrowDownLeft} />
      <MetricCard label="Pending approvals" value={String(pendingExpenses.length).padStart(2, '0')} note="Expense requests" tone="blue" icon={BadgeCheck} />
    </section>
    <section className="dashboard-grid">
      <div className="panel spend-panel"><div className="panel-heading"><div><h2>Maintenance collection</h2><p>Approved or paid records by creation month · FY {financialYear()}</p></div><button className="select-compact" onClick={() => onNavigate('payments')}>Open payments<ChevronRight size={14} /></button></div><div className="chart-legend"><span><i className="legend-expense" /> Maintenance collected</span></div><div className="chart-area"><div className="chart-y-labels"><span>{CURRENCY} {Math.round(maxMonth / 1000)}k</span><span>{CURRENCY} {Math.round(maxMonth * .67 / 1000)}k</span><span>{CURRENCY} {Math.round(maxMonth * .33 / 1000)}k</span><span>0</span></div><div className="chart-main"><div className="chart-grid-lines"><i /><i /><i /><i /></div><div className="bar-set">{monthly.map((amount, index) => <div className="bar-pair" key={index}><span className="bar expense-bar" style={{ height: `${amount ? Math.max(3, amount / maxMonth * 100) : 2}%` }} /></div>)}</div><div className="chart-x-labels">{quarters.map((item) => <span key={item}>{item}</span>)}</div></div></div></div>
      <div className="panel quarter-panel"><div className="panel-heading"><div><h2>Quarterly snapshot</h2><p>FY {financialYear()} performance</p></div><button className="icon-button panel-more" aria-label="Open reports" onClick={() => onNavigate('reports')}><MoreHorizontal size={19} /></button></div><div className="quarter-summary"><span className="quarter-ring"><span>FY<br /><b>{financialYear().slice(2).replace('-', '–')}</b></span></span><div className="quarter-total"><span>Collected this year</span><strong>{money(collectedTotal)}</strong><small>Across {collected.length} records</small></div></div><div className="quarter-list">{quarters.map((item, index) => <div className="quarter-line" key={item}><span className={`quarter-dot q-${index + 1}`} /> <span>{item}</span><span>{['Apr – Jun', 'Jul – Sep', 'Oct – Dec', 'Jan – Mar'][index]}</span><b>{money(quarterPaid[index])}</b></div>)}</div></div>
    </section>
    <section className="panel phase-summary-panel"><div className="panel-heading"><div><h2>Phase-wise collection</h2><p>Approved or paid maintenance records by development phase</p></div><span className="phase-summary-total">{money(collectedTotal)} total</span></div><div className="phase-summary-list">{phaseTotals.map((item) => <div className="phase-summary-row" key={item.phase}><span>{item.phase}</span><div className="phase-track"><i style={{ width: `${item.total / phaseMax * 100}%` }} /></div><strong>{money(item.total)}</strong></div>)}</div></section>
    <section className="panel activity-panel"><div className="panel-heading"><div><h2>Recent activity</h2><p>Your latest requests and payments</p></div><button className="text-button" onClick={() => onNavigate('expenses')}>View all <ChevronRight size={15} /></button></div><ActivityTable data={data} onSelect={(item) => { if (item.type === 'Expense') onNavigate('expenses'); else onNavigate(role === 'admin' ? 'owners-maintenance' : 'my-maintenance'); }} /></section>
    <div className="dashboard-foot"><span><ShieldCheck size={15} /> Financial year runs April to March</span><button onClick={() => onNavigate('reports')}>View annual report <ArrowUpRight size={14} /></button></div>
  </>;
}

function LegacyDashboardContent({ data, income = [], quarter, setQuarter, selectedFinancialYear, setSelectedFinancialYear, periodMenu, setPeriodMenu, onNavigate, onNewExpense, onExport, displayName, role, onDelete }) {
  const overviewData = data.overview || data;
  const maintenance = overviewData.maintenance || [];
  const fiscalStart = Number(selectedFinancialYear.slice(0, 4));
  const yearMaintenance = maintenance.filter((item) => String(item.financialYear || '').trim() === selectedFinancialYear || (!item.financialYear && inFinancialYear(item.createdDate, selectedFinancialYear)));
  const quarterRecords = yearMaintenance.filter((item) => quarter === 'All quarters' || item.quarter === quarter);
  const collected = quarterRecords.filter(isMaintenanceCollected);
  const pendingMaintenance = quarterRecords.filter((item) => ['Pending', 'Pending Approval'].includes(item.status));
  const pendingExpenses = overviewData.expenses.filter((item) => item.status === 'Pending');
  const approvedIncome = income.filter((item) => item.status === 'Approved' && (!item.financialYear || item.financialYear === selectedFinancialYear)).reduce((sum, item) => sum + Number(item.amount), 0);
  const pendingIncome = income.filter((item) => item.status === 'Pending' && (!item.financialYear || item.financialYear === selectedFinancialYear)).reduce((sum, item) => sum + Number(item.amount), 0);
  const paidExpenses = overviewData.expenses.filter((item) => item.status === 'Paid' && (!item.financialYear || item.financialYear === selectedFinancialYear)).reduce((sum, item) => sum + Number(item.amount), 0);
  const yearlyCollected = yearMaintenance.filter(isMaintenanceCollected).reduce((sum, item) => sum + Number(item.paymentAmount), 0);
  const outstandingAmount = Math.max(0, yearlyCollected + approvedIncome - paidExpenses);
  const collectedTotal = collected.reduce((sum, item) => sum + Number(item.paymentAmount), 0);
  const pendingTotal = pendingMaintenance.reduce((sum, item) => sum + Number(item.paymentAmount), 0);
  const quarterlyTotals = QUARTERS.map((item) => yearMaintenance.filter((record) => record.quarter === item && isMaintenanceCollected(record)).reduce((sum, record) => sum + Number(record.paymentAmount), 0));
  const phaseTotals = ['Phase 1', 'Phase 2', 'Phase 3'].map((phase) => ({
    phase,
    amount: yearMaintenance.filter((item) => String(item.phaseNumber) === phase.replace('Phase ', '') && isMaintenanceCollected(item)).reduce((sum, item) => sum + Number(item.paymentAmount), 0),
  }));
  const phaseMax = Math.max(1, ...phaseTotals.map((item) => item.amount));
  const monthlyTotals = Array.from({ length: 12 }, (_, index) => {
    const month = (index + 3) % 12 + 1;
    const year = fiscalStart + (index > 8 ? 1 : 0);
    const monthPrefix = `${year}-${String(month).padStart(2, '0')}`;
    return yearMaintenance.filter((item) => isMaintenanceCollected(item) && item.createdDate?.startsWith(monthPrefix)).reduce((sum, item) => sum + Number(item.paymentAmount), 0);
  });
  const maxMonth = Math.max(1, ...monthlyTotals);
  const phaseOverviewMaintenance = maintenance.filter((item) => recordMatchesFinancialYear(item, selectedFinancialYear));
  const quarterlyAmount = Number((data.financialYears || []).find((item) => item.financialYear === selectedFinancialYear)?.quarterlyAmount) || QUARTERLY_MAINTENANCE_AMOUNT;
  return <>
    <PageHeading eyebrow={new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date()).toUpperCase()} title={`Good morning, ${displayName.split(/[\s@+.-]+/)[0]}`} description="Community treasury overview." actions={<><button className="button button-quiet" onClick={onExport}><Download size={16} /> Export</button>{role === 'admin' && <button className="button button-primary" onClick={onNewExpense}><Plus size={16} /> New expense</button>}</>} />
    <div className="period-row"><div className="period-title"><CalendarDays size={16} /><FinancialYearSelect value={selectedFinancialYear} onChange={setSelectedFinancialYear} /><span className="period-divider">/</span><div className="period-control"><button onClick={() => setPeriodMenu(!periodMenu)}>{quarter}<ChevronDown size={14} /></button>{periodMenu && <div className="period-menu">{['All quarters', ...QUARTERS].map((item) => <button key={item} onClick={() => { setQuarter(item); setPeriodMenu(false); }}>{item}{quarter === item && <Check size={14} />}</button>)}</div>}</div></div><span className="period-note">April {fiscalStart} — March {fiscalStart + 1}</span></div>
    <section className="metric-grid" aria-label="Treasury summary">
      <MetricCard label="Maintenance collected" value={money(yearlyCollected)} note={`${yearMaintenance.filter(isMaintenanceCollected).length} collected records`} tone="green" icon={ArrowUpRight} />
      <MetricCard label="Approved other income" value={money(approvedIncome)} note="Approved income only" tone="blue" icon={WalletCards} />
      <MetricCard label="Outstanding amount" value={money(outstandingAmount)} note="Available funds after paid expenses" tone="amber" icon={BadgeCheck} />
      <MetricCard label="Paid expenses" value={money(paidExpenses)} note={`${overviewData.expenses.filter((item) => item.status === 'Paid').length} paid expense records`} tone="coral" icon={ArrowDownLeft} />
      <MetricCard label="Pending income & maintenance" value={money(pendingIncome + pendingTotal)} note={`${pendingIncome ? 'Includes pending income · ' : ''}${pendingMaintenance.length} pending maintenance`} tone="blue" icon={Clock3} />
    </section>
    <section className="dashboard-grid">
      <div className="panel spend-panel"><div className="panel-heading"><div><h2>Maintenance collection</h2><p>Approved or paid records by creation month · FY {financialYear()}</p></div><button className="select-compact" onClick={() => onNavigate('payments')}>Open payments<ChevronRight size={14} /></button></div><div className="chart-legend"><span><i className="legend-expense" /> Maintenance collected</span></div><div className="chart-area"><div className="chart-y-labels"><span>{CURRENCY} {Math.round(maxMonth / 1000)}k</span><span>{CURRENCY} {Math.round(maxMonth * .67 / 1000)}k</span><span>{CURRENCY} {Math.round(maxMonth * .33 / 1000)}k</span><span>0</span></div><div className="chart-main"><div className="chart-grid-lines"><i /><i /><i /><i /></div><div className="bar-set">{monthlyTotals.map((amount, index) => <div className="bar-pair" key={index}><span className="bar expense-bar" style={{ height: `${amount ? Math.max(3, amount / maxMonth * 100) : 2}%` }} /></div>)}</div><div className="chart-x-labels">{QUARTERS.map((item) => <span key={item}>{item}</span>)}</div></div></div></div>
      <div className="panel quarter-panel"><div className="panel-heading"><div><h2>Quarterly snapshot</h2><p>FY {financialYear()} performance</p></div><button className="icon-button panel-more" aria-label="Open maintenance payments" onClick={() => onNavigate(canViewAdminData ? 'owners-maintenance' : 'my-maintenance')}><MoreHorizontal size={19} /></button></div><div className="quarter-summary"><span className="quarter-ring"><span>FY<br /><b>{financialYear().slice(2).replace('-', '–')}</b></span></span><div className="quarter-total"><span>Collected this year</span><strong>{money(yearlyCollected)}</strong><small>Across {yearMaintenance.filter(isMaintenanceCollected).length} records</small></div></div><div className="quarter-list">{QUARTERS.map((item, index) => <div className="quarter-line" key={item}><span className={`quarter-dot q-${index + 1}`} /> <span>{item}</span><span>{['Apr – Jun', 'Jul – Sep', 'Oct – Dec', 'Jan – Mar'][index]}</span><b>{money(quarterlyTotals[index])}</b></div>)}</div></div>
    </section>
    <section className="panel phase-summary-panel"><div className="panel-heading"><div><h2>Phase-wise collection</h2><p>Approved or paid maintenance records by development phase</p></div><span className="phase-summary-total">{money(yearlyCollected)} total</span></div><div className="phase-summary-list">{phaseTotals.map((item) => <div className="phase-summary-row" key={item.phase}><span>{item.phase}</span><div className="phase-track"><i style={{ width: `${item.amount / phaseMax * 100}%` }} /></div><strong>{money(item.amount)}</strong></div>)}</div></section>
    {canViewAdminData && <PhaseMaintenanceOverview owners={data.owners || []} maintenance={phaseOverviewMaintenance} financialYear={selectedFinancialYear} quarter={quarter} quarterlyAmount={quarterlyAmount} />}
    <section className="panel activity-panel"><div className="panel-heading"><div><h2>Recent activity</h2><p>Latest expense requests and maintenance payments</p></div>{canViewAdminData ? <button className="text-button" onClick={() => onNavigate('expenses')}>View expenses <ChevronRight size={15} /></button> : <button className="text-button" onClick={() => onNavigate('my-maintenance')}>View maintenance <ChevronRight size={15} /></button>}</div><ActivityTable data={overviewData} onSelect={canViewAdminData ? (item) => onNavigate(item.type === 'Expense' ? 'expenses' : 'owners-maintenance') : undefined} canDelete={role === 'admin'} onDelete={onDelete} /></section>
  </>;
}

function PhaseMaintenanceOverview({ owners, maintenance, financialYear, quarter, quarterlyAmount }) {
  const [phaseFilter, setPhaseFilter] = useState('All phases');
  const [details, setDetails] = useState(null);
  const overview = useMemo(() => buildPhaseMaintenanceOverview({ owners, maintenance, quarter, quarterlyAmount }), [owners, maintenance, quarter, quarterlyAmount]);
  const phases = overview.phases.filter((item) => phaseFilter === 'All phases' || item.phase === phaseFilter);
  const periodLabel = quarter === 'All quarters' ? 'All quarters' : quarter;

  function showOwners(phase, status, matchingOwners, selectedPeriod = quarter) {
    setDetails({ phase, status, owners: matchingOwners, quarter: selectedPeriod });
  }

  return <>
    <section className="panel phase-maintenance-overview" aria-labelledby="phase-maintenance-heading">
      <div className="panel-heading phase-maintenance-heading">
        <div><h2 id="phase-maintenance-heading">Phase-wise Maintenance Overview</h2><p>Moved-in owners and maintenance collection for the selected dashboard period.</p></div>
        <div className="phase-maintenance-total"><span>Total moved-in owners</span><strong>{overview.totalMovedInOwners}</strong></div>
      </div>
      <div className="phase-maintenance-filters">
        <span className="phase-maintenance-period">FY {financialYear} · {periodLabel}</span>
        <label><span>Phase</span><select className="select-compact" aria-label="Filter maintenance overview by phase" value={phaseFilter} onChange={(event) => setPhaseFilter(event.target.value)}><option>All phases</option>{overview.phases.map((item) => <option key={item.phase}>{item.phase}</option>)}</select></label>
      </div>
      <div className="phase-maintenance-grid">
        {phases.map((item) => {
          const collectionPercent = Math.round(item.collectionPercent);
          return <article className="phase-maintenance-card" key={item.phase}>
            <div className="phase-maintenance-card-heading"><h3>{item.phase}</h3><span>{item.movedInOwners} moved-in</span></div>
            <div className="phase-maintenance-counts">
              <button type="button" className="phase-maintenance-count phase-count-paid" aria-label={`Show ${item.phase} paid owners`} onClick={() => showOwners(item.phase, 'Paid', item.paidOwners)}><span>Paid owners</span><strong>{item.paidOwners.length}</strong></button>
              <button type="button" className="phase-maintenance-count phase-count-pending" aria-label={`Show ${item.phase} pending owners`} onClick={() => showOwners(item.phase, 'Pending', item.pendingOwners)}><span>Pending owners</span><strong>{item.pendingOwners.length}</strong></button>
              <button type="button" className="phase-maintenance-count phase-count-approval" aria-label={`Show ${item.phase} owners awaiting approval`} onClick={() => showOwners(item.phase, 'Pending Approval', item.awaitingApprovalOwners)}><span>Awaiting approval</span><strong>{item.awaitingApprovalOwners.length}</strong></button>
            </div>
            <div className="phase-maintenance-amounts">
              <div><span>Expected</span><strong>{money(item.expectedAmount)}</strong></div>
              <div><span>Collected</span><strong>{money(item.collectedAmount)}</strong></div>
              <div><span>Outstanding</span><strong>{money(item.outstandingAmount)}</strong></div>
            </div>
            <div className="phase-maintenance-progress-label"><span>Collection</span><strong>{collectionPercent}%</strong></div>
            <div className="phase-maintenance-progress" role="progressbar" aria-label={`${item.phase} maintenance collection`} aria-valuemin="0" aria-valuemax="100" aria-valuenow={collectionPercent}><span style={{ width: `${collectionPercent}%` }} /></div>
            <div className="phase-quarter-breakdown">
              <div className="phase-quarter-heading"><span>Quarter-wise detail</span><small>{quarter === 'All quarters' ? 'Q1–Q4' : `Summary: ${quarter}`}</small></div>
              <div className="phase-quarter-grid">{item.quarters.map((period) => {
                const periodPercent = Math.round(period.collectionPercent);
                return <div className={`phase-quarter-card ${quarter === period.quarter ? 'selected-quarter' : ''}`} key={period.quarter}>
                  <div className="phase-quarter-card-heading"><strong>{period.quarter}</strong><span>{period.movedInOwners} owners</span></div>
                  <div className="phase-quarter-counts">
                    <button type="button" className="quarter-count-paid" aria-label={`Show ${item.phase} ${period.quarter} paid owners`} onClick={() => showOwners(item.phase, 'Paid', period.paidOwners, period.quarter)}><span>Paid</span><strong>{period.paidOwners.length}</strong></button>
                    <button type="button" className="quarter-count-pending" aria-label={`Show ${item.phase} ${period.quarter} pending owners`} onClick={() => showOwners(item.phase, 'Pending', period.pendingOwners, period.quarter)}><span>Pending</span><strong>{period.pendingOwners.length}</strong></button>
                    <button type="button" className="quarter-count-approval" aria-label={`Show ${item.phase} ${period.quarter} owners awaiting approval`} onClick={() => showOwners(item.phase, 'Pending Approval', period.awaitingApprovalOwners, period.quarter)}><span>Approval</span><strong>{period.awaitingApprovalOwners.length}</strong></button>
                  </div>
                  <div className="phase-quarter-amounts"><div><span>Expected</span><strong>{money(period.expectedAmount)}</strong></div><div><span>Collected</span><strong>{money(period.collectedAmount)}</strong></div><div><span>Outstanding</span><strong>{money(period.outstandingAmount)}</strong></div></div>
                  <div className="phase-quarter-progress" role="progressbar" aria-label={`${item.phase} ${period.quarter} collection`} aria-valuemin="0" aria-valuemax="100" aria-valuenow={periodPercent}><span style={{ width: `${periodPercent}%` }} /></div>
                </div>;
              })}</div>
            </div>
          </article>;
        })}
      </div>
      <p className="phase-maintenance-note">Counts are unique and mutually exclusive per owner. Awaiting approval takes priority, then collected payments; owners with no payment record count as pending. Quarter-wise owner counts are unique within each quarter.</p>
    </section>
    {details && <Modal title={`${details.phase} · ${details.status === 'Pending Approval' ? 'Awaiting approval' : `${details.status} owners`}`} onClose={() => setDetails(null)}>
      <div className="phase-owner-detail">
        <p>FY {financialYear} · {details.quarter === 'All quarters' ? 'All quarters' : details.quarter}</p>
        {details.owners.length === 0 ? <EmptyState text={`No ${details.status.toLowerCase()} owners for this phase and period.`} /> : <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>OWNER</th><th>PLOT</th><th>PHASE</th><th>MOBILE</th><th>PAYMENT STATUS</th><th>RECORD AUDIT</th></tr></thead>
            <tbody>{details.owners.map((item) => <tr key={item.owner.id}>
              <td>{item.owner.name}</td>
              <td>{item.owner.plotNumber}</td>
              <td>{item.owner.phase}</td>
              <td>{item.owner.phone || item.owner.mobileNumber || '—'}</td>
              <td><div className="phase-owner-statuses">{item.periods.map((period) => <StatusPill key={period.quarter} status={period.status} />)}</div></td>
              <td><AuditDetails record={item.owner} /></td>
            </tr>)}</tbody>
          </table>
        </div>}
      </div>
    </Modal>}
  </>;
}

function MetricCard({ label, value, delta, note, tone, icon: Icon }) {
  return <div className={`metric-card metric-${tone}`}><div className="metric-top"><span>{label}</span><span className="metric-icon"><Icon size={17} strokeWidth={1.8} /></span></div><div className="metric-value">{value}</div><div className="metric-note">{delta && <span className="metric-delta">↗ {delta}</span>}{note}</div><div className="metric-spark"><svg viewBox="0 0 120 25" preserveAspectRatio="none" aria-hidden="true"><path d="M0 19 C12 16 15 21 25 15 S43 18 51 10 S66 16 74 9 S88 12 96 5 S108 10 120 1" /></svg></div></div>;
}

function ActivityTable({ data, onSelect, canDelete = false, onDelete }) {
  const records = [
    ...data.expenses.map((item) => ({ ...item, type: 'Expense', date: item.submittedAt })),
    ...data.payments.map((item) => ({ ...item, type: 'Payment', date: item.date, description: item.title || item.method || 'Maintenance payment', category: item.quarter || item.reference || 'Maintenance', status: item.status || 'Paid' })),
  ];
  const items = (canDelete
    ? sortByLatestActivity(records)
    : records.sort((left, right) => new Date(right.date) - new Date(left.date))).slice(0, 5);
  return <div className="table-wrap"><table className="data-table"><thead><tr><th>ACTIVITY</th><th>OWNER</th><th>DATE</th><th>AMOUNT</th><th>STATUS</th>{canDelete && <th>RECORD AUDIT</th>}<th />{canDelete && <th>ACTIONS</th>}</tr></thead><tbody>{items.map((item) => <tr key={`${item.type}-${item.id}`} onClick={onSelect ? () => onSelect(item) : undefined}><td><span className={`row-type-icon ${item.type === 'Payment' ? 'payment-type' : ''}`}>{item.type === 'Payment' ? <ArrowUpRight size={15} /> : <FileText size={15} />}</span><span className="activity-name"><strong>{item.description}</strong><small>{item.id} <i /> {item.category}</small></span></td><td>{item.owner || '—'}</td><td>{shortDate(item.date)}</td><td className="amount-cell">{money(item.amount)}</td><td><StatusPill status={item.status} /></td>{canDelete && <td><AuditDetails record={item} /></td>}<td>{onSelect && <ChevronRight size={15} className="table-chevron" />}</td>{canDelete && <td><button className="icon-button row-delete" type="button" title="Delete record" aria-label={`Delete ${item.description}`} onClick={(event) => { event.stopPropagation(); onDelete(item); }}><Trash2 size={15} /></button></td>}</tr>)}</tbody></table></div>;
}

function StatusPill({ status }) {
  const className = status.toLowerCase().replace(/\s+/g, '-');
  return <span className={`status-pill status-${className}`}><i />{status}</span>;
}

function ListToolbar({ query, setQuery, children, placeholder = 'Search records...' }) {
  return <div className="list-toolbar"><label className="search-box"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={placeholder} /><kbd>⌘ K</kbd></label><div className="toolbar-actions">{children}</div></div>;
}

function IncomePage({ role, selectedFinancialYear, setSelectedFinancialYear }) {
  const canReview = role === 'admin';
  const canViewAdminData = hasAdminWorkspaceAccess(role);
  const isExecutiveMember = role === 'executive_member';
  const [income, setIncome] = useState([]);
  const [loadedFinancialYear, setLoadedFinancialYear] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [busy, setBusy] = useState(false);
  const [modalIncome, setModalIncome] = useState(null);
  const incomeEvidenceRef = useRef(null);
  const incomeRequestSequence = useRef(0);

  async function refresh() {
    const requestId = ++incomeRequestSequence.current;
    setLoading(true);
    setLoadError('');
    try {
      const result = await request('getIncome', { financialYear: selectedFinancialYear });
      if (requestId === incomeRequestSequence.current) {
        setIncome(result.income || []);
        setLoadedFinancialYear(selectedFinancialYear);
      }
    } catch (error) {
      if (requestId === incomeRequestSequence.current) setLoadError(error.message || 'Income records could not be loaded.');
      throw error;
    } finally {
      if (requestId === incomeRequestSequence.current) setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    const requestId = ++incomeRequestSequence.current;
    setLoading(true);
    setLoadError('');
    request('getIncome', { financialYear: selectedFinancialYear }).then((result) => {
      if (active && requestId === incomeRequestSequence.current) {
        setIncome(result.income || []);
        setLoadedFinancialYear(selectedFinancialYear);
      }
    }).catch((error) => {
      if (active && requestId === incomeRequestSequence.current) setLoadError(error.message || 'Income records could not be loaded.');
    }).finally(() => {
      if (active && requestId === incomeRequestSequence.current) setLoading(false);
    });
    return () => { active = false; };
  }, [selectedFinancialYear]);

  async function saveIncome(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const incomeId = modalIncome?.id;
    const editingExistingIncome = Boolean(incomeId);
    setBusy(true);
    try {
      const record = { title: form.get('title'), description: form.get('description'), amount: form.get('amount'), financialYear: form.get('financialYear'), quarter: form.get('quarter'), comments: form.get('comments') };
      const saved = await request(editingExistingIncome ? 'updateIncome' : 'createIncome', editingExistingIncome ? { id: incomeId, income: record } : { income: record });
      setModalIncome(saved.income);
      await incomeEvidenceRef.current?.uploadPending(saved.income.id);
      await refresh();
      setModalIncome(saved.income);
    } catch (error) {
      window.alert(error.message || 'Income could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  async function updateStatus(record, status) {
    setBusy(true);
    try {
      const comments = status === 'Rejected' ? window.prompt('Approval/Rejection comments:', '') || '' : window.prompt('Approval comments:', '') || '';
      await request('updateIncomeStatus', { id: record.id, status, comments });
      await refresh();
    } catch (error) {
      window.alert(error.message || 'Income status could not be updated.');
    } finally {
      setBusy(false);
    }
  }

  const currentIncome = loadedFinancialYear === selectedFinancialYear ? income : [];
  const filtered = currentIncome.filter((item) => (statusFilter === 'All' || item.status === statusFilter)
    && `${item.id} ${item.title} ${item.description} ${item.requestedBy} ${item.approvedBy}`.toLowerCase().includes(query.toLowerCase()));
  const visible = canViewAdminData ? sortByLatestActivity(filtered) : filtered;

  return <>
    <PageHeading eyebrow="INCOME MANAGEMENT" title="Income Records" description={isExecutiveMember ? 'View income records, approvals, audit history, and evidence.' : 'Submit and manage approved, pending, and rejected income records.'} actions={canReview && <button type="button" className="button button-primary" onClick={() => setModalIncome({})}><Plus size={16} /> Create income</button>} />
    <div className="payment-summary"><div><span>PENDING</span><strong>{money(visible.filter((item) => item.status === 'Pending').reduce((sum, item) => sum + Number(item.amount), 0))}</strong></div><div><span>APPROVED</span><strong>{money(visible.filter((item) => item.status === 'Approved').reduce((sum, item) => sum + Number(item.amount), 0))}</strong></div><div><span>REJECTED</span><strong>{money(visible.filter((item) => item.status === 'Rejected').reduce((sum, item) => sum + Number(item.amount), 0))}</strong></div></div>
    <ListToolbar query={query} setQuery={setQuery} placeholder="Search income title, requester...">
      <FinancialYearSelect value={selectedFinancialYear} onChange={setSelectedFinancialYear} />
      <select className="select-compact" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option>All</option><option>Pending</option><option>Approved</option><option>Rejected</option></select>
    </ListToolbar>
    {loadError && <div className="profile-load-error" role="alert">Income records could not be refreshed: {loadError} <button type="button" className="button button-quiet" onClick={() => refresh().catch((error) => setLoadError(error.message || 'Income records could not be loaded.'))}>Retry</button></div>}
    {loading && currentIncome.length === 0
      ? <div className="panel profile-loading" role="status"><span className="profile-spinner" />Loading income records…</div>
      : !loadError || currentIncome.length > 0
        ? <div className="panel listing-panel"><div className="table-wrap"><table className="data-table"><thead><tr><th>TITLE</th><th>FINANCIAL YEAR</th><th>QUARTER</th><th>DESCRIPTION</th><th>INCOME AMOUNT</th><th>NOTES</th><th>EVIDENCE</th><th>REQUESTED BY</th><th>STATUS</th><th>APPROVED BY</th>{canViewAdminData && <th>RECORD AUDIT</th>}<th>{isExecutiveMember ? 'DETAILS' : 'ACTIONS'}</th></tr></thead>
      <tbody>{visible.map((item) => <tr key={item.id}><td><span className="activity-name"><strong>{item.title}</strong><small>{item.id}</small></span></td><td>{item.financialYear || 'Unassigned'}</td><td>{item.quarter || '—'}</td><td>{item.description || '—'}</td><td className="amount-cell">{money(item.amount)}</td><td>{item.comments || '—'}</td><td><EvidenceCount moduleName={EVIDENCE_MODULES.INCOME} referenceId={item.id} /></td><td>{item.requestedBy || '—'}</td><td><StatusPill status={item.status} /></td><td><span className="activity-name"><span>{item.approvedBy || '—'}</span>{item.approvalComments && <small>{item.approvalComments}</small>}</span></td>{canViewAdminData && <td><AuditDetails record={item} /></td>}<td><div className="row-actions">{canReview && item.status === 'Pending' && <><button className="button button-quiet" type="button" disabled={busy} onClick={() => updateStatus(item, 'Approved')}>Approve</button><button className="button button-quiet button-danger" type="button" disabled={busy} onClick={() => updateStatus(item, 'Rejected')}>Reject</button></>}{canReview ? <button className="icon-button row-menu" type="button" title="Manage income evidence" aria-label="Manage income evidence" onClick={() => setModalIncome(item)}><Paperclip size={15} /></button> : isExecutiveMember ? <button className="icon-button row-menu" type="button" title="View income details and evidence" aria-label={`View ${item.title} details and evidence`} onClick={() => setModalIncome(item)}><Paperclip size={15} /></button> : item.status === 'Pending' ? <button className="icon-button row-menu" type="button" title="Edit pending income" aria-label="Edit pending income" onClick={() => setModalIncome(item)}><Pencil size={15} /></button> : null}</div></td></tr>)}</tbody>
    </table>{visible.length === 0 && <EmptyState text="No income records match these filters." />}</div></div>
        : null}
    {modalIncome && <Modal title={modalIncome.id ? 'Income record' : 'Create income'} onClose={() => setModalIncome(null)}>
      {canViewAdminData && modalIncome.id && <AuditDetails record={modalIncome} />}
      {isExecutiveMember && modalIncome.id && <>
        <div className="detail-grid"><span>Income title</span><strong>{modalIncome.title || '—'}</strong><span>Amount</span><strong>{money(modalIncome.amount)}</strong><span>Financial year</span><strong>{modalIncome.financialYear || 'Unassigned'}</strong><span>Quarter</span><strong>{modalIncome.quarter || '—'}</strong><span>Status</span><strong>{modalIncome.status || '—'}</strong><span>Requested by</span><strong>{modalIncome.requestedBy || '—'}</strong><span>Approved by</span><strong>{modalIncome.approvedBy || '—'}</strong><span>Description</span><strong>{modalIncome.description || '—'}</strong><span>Notes</span><strong>{modalIncome.comments || '—'}</strong></div>
        <EvidenceUploader moduleName={EVIDENCE_MODULES.INCOME} referenceId={modalIncome.id} readOnly maxFiles={2} showAudit />
      </>}
      {!isExecutiveMember && (!modalIncome.id || modalIncome.status === 'Pending') && <form className="record-form" onSubmit={saveIncome}>
        <label>Title<input name="title" defaultValue={modalIncome.title || ''} maxLength="120" required /></label>
        <div className="form-grid"><label>Income Amount ({CURRENCY})<input name="amount" type="number" min="0.01" step="0.01" defaultValue={modalIncome.amount || ''} required /></label><label>Financial Year<select name="financialYear" defaultValue={modalIncome.financialYear || selectedFinancialYear}>{financialYearOptions().map((item) => <option key={item}>{item}</option>)}</select></label></div>
        <label>Quarter<select name="quarter" defaultValue={modalIncome.quarter || (modalIncome.incomeDate ? quarterFor(modalIncome.incomeDate) : 'Q1')}>{QUARTERS.map((quarter) => <option key={quarter} value={quarter}>{quarter}</option>)}</select></label>
        <label>Description<textarea name="description" rows="3" defaultValue={modalIncome.description || ''} /></label>
        <label>Notes<textarea name="comments" rows="2" defaultValue={modalIncome.comments || ''} /></label>
        <EvidenceUploader ref={incomeEvidenceRef} moduleName={EVIDENCE_MODULES.INCOME} referenceId={modalIncome.id || ''} deferUpload maxFiles={2} readOnly={role !== 'admin' && modalIncome.status !== 'Pending'} showAudit={canViewAdminData} />
        <div className="form-footer"><span>{modalIncome.id ? 'Update pending income details' : 'New records start Pending'}</span><button className="button button-primary" type="submit" disabled={busy}>{modalIncome.id ? 'Save changes' : 'Submit income'}</button></div>
      </form>}
      {!isExecutiveMember && modalIncome.id && modalIncome.status !== 'Pending' && <EvidenceUploader moduleName={EVIDENCE_MODULES.INCOME} referenceId={modalIncome.id} readOnly={role !== 'admin'} maxFiles={2} showAudit={canViewAdminData} />}
    </Modal>}
  </>;
}

function ExpensesPage({ expenses, query, setQuery, selectedFinancialYear, setSelectedFinancialYear, onNew, onSelect, canDelete, showAudit = canDelete, onDelete, initialFilter = 'All requests' }) {
  const [filter, setFilter] = useState(initialFilter);
  useEffect(() => setFilter(initialFilter), [initialFilter]);
  const filtered = filter === 'All requests' ? expenses : expenses.filter((item) => item.status === filter);
  const visible = showAudit ? sortByLatestActivity(filtered) : filtered;
  const pageTitle = { 'All requests': 'Expense Requests', Pending: 'Pending Approvals', Approved: 'Approved Expenses', Paid: 'Expense Payments' }[filter] || 'Expense Requests';
  return <>
    <PageHeading eyebrow="EXPENSE MANAGEMENT" title={pageTitle} description={canDelete ? 'Create requests, review decisions, and track payments.' : 'Review expense requests, approvals, and payment details.'} actions={canDelete && <button className="button button-primary" onClick={onNew}><Plus size={16} /> New request</button>} />
    <div className="list-summary"><div><strong>{expenses.length}</strong><span> requests</span><i /><strong>{expenses.filter((item) => item.status === 'Pending').length}</strong><span> need review</span></div><button className="button button-quiet" onClick={() => setFilter(filter === 'All requests' ? 'Pending' : 'All requests')}><Filter size={15} /> {filter}</button></div>
    <ListToolbar query={query} setQuery={setQuery} placeholder="Search title, requester..."><FinancialYearSelect value={selectedFinancialYear} onChange={setSelectedFinancialYear} /></ListToolbar>
    <div className="panel listing-panel"><div className="table-wrap"><table className="data-table">
      <thead><tr><th>EXPENSE</th><th>FINANCIAL YEAR</th><th>REQUESTED BY</th><th>AMOUNT</th><th>STATUS</th><th>APPROVED BY</th><th>EVIDENCE</th>{showAudit && <th>RECORD AUDIT</th>}<th />{canDelete && <th>ACTIONS</th>}</tr></thead>
      <tbody>{visible.map((item) => <tr key={item.id} onClick={() => onSelect(item)}>
        <td><span className="activity-name"><strong>{item.title || item.description}</strong><small>{item.id} · {item.expenseType || 'Uncategorized'} · {item.description || 'No description'}</small>{item.expenseTypeDetails && <small>Other expense type: {item.expenseTypeDetails}</small>}{item.paymentNumber && <small>Payment: {item.paymentNumber}</small>}</span></td>
        <td>{item.financialYear || 'Unassigned'}</td><td>{item.owner || item.requestedBy || '—'}</td><td className="amount-cell">{money(item.amount)}</td><td><StatusPill status={item.status} /></td><td>{item.approvedBy || '—'}</td><td><EvidenceCount moduleName={EVIDENCE_MODULES.EXPENSE} referenceId={item.id} /></td>{showAudit && <td><AuditDetails record={item} /></td>}<td><ChevronRight size={15} className="table-chevron" /></td>{canDelete && <td><button className="icon-button row-delete" type="button" title="Delete expense" aria-label={`Delete ${item.title || item.description}`} onClick={(event) => { event.stopPropagation(); onDelete(item); }}><Trash2 size={15} /></button></td>}
      </tr>)}</tbody>
    </table>{visible.length === 0 && <EmptyState text="No expense requests match this search." />}</div><div className="table-footer">Showing {visible.length} of {expenses.length} expense records</div></div>
  </>;
}

function QuarterlyManagementPage({ owners, financialYears, selectedFinancialYear, setSelectedFinancialYear, onSave, onGenerate, busy, readOnly = false }) {
  const active = financialYears.find((item) => item.status === 'Active');
  const [financialYearValue, setFinancialYearValue] = useState(selectedFinancialYear || active?.financialYear || financialYear());
  const [quarterlyAmount, setQuarterlyAmount] = useState(active?.quarterlyAmount || QUARTERLY_MAINTENANCE_AMOUNT);
  const [startDate, setStartDate] = useState(active?.startDate || `${financialYearValue.slice(0, 4)}-04-01`);
  const [endDate, setEndDate] = useState(active?.endDate || `${Number(financialYearValue.slice(0, 4)) + 1}-03-31`);
  const [quarter, setQuarter] = useState('Q1');
  const [phase, setPhase] = useState('All phases');
  const [selection, setSelection] = useState('all');
  const [ownerIds, setOwnerIds] = useState([]);
  const [ownerQuery, setOwnerQuery] = useState('');

  useEffect(() => {
    const matching = financialYears.find((item) => item.financialYear === financialYearValue);
    if (matching) {
      setQuarterlyAmount(matching.quarterlyAmount);
      setStartDate(matching.startDate);
      setEndDate(matching.endDate);
    }
  }, [financialYearValue, financialYears]);

  const selectedFinancialYearRecord = financialYears.find((item) => item.financialYear === financialYearValue);
  const selectedOwners = sortByLatestActivity(phase === 'All phases' ? owners : owners.filter((owner) => owner.phase === phase));
  const visibleOwners = sortByLatestActivity(selectedOwners.filter((owner) => `${owner.name || ''} ${owner.username || ''} ${owner.plotNumber || ''} ${owner.mobileNumber || owner.phone || ''}`.toLowerCase().includes(ownerQuery.toLowerCase())));
  const allVisibleSelected = visibleOwners.length > 0 && visibleOwners.every((owner) => ownerIds.includes(owner.id));

  function toggleOwner(ownerId) {
    if (selection === 'individual') {
      setOwnerIds(ownerIds.includes(ownerId) ? [] : [ownerId]);
      return;
    }
    setOwnerIds((current) => current.includes(ownerId) ? current.filter((id) => id !== ownerId) : [...current, ownerId]);
  }

  function toggleVisibleOwners() {
    const visibleIds = visibleOwners.map((owner) => owner.id);
    setOwnerIds((current) => allVisibleSelected
      ? current.filter((id) => !visibleIds.includes(id))
      : Array.from(new Set([...current, ...visibleIds])));
  }

  return <>
    <PageHeading eyebrow={readOnly ? 'ADMIN REPORTING' : 'ADMIN CONFIGURATION'} title={readOnly ? 'Quarterly Payment Schedule' : 'Quarterly Payment Generation'} description={readOnly ? 'View financial year configuration and quarterly payment settings.' : 'Create financial years, configure quarterly charges, and generate owner payment records.'} />
    <section className="panel config-section config-section-primary">
      <h3 className="section-heading">Financial year configuration</h3>
      <div className="form-grid">
        <FinancialYearSelect value={financialYearValue} onChange={(value) => { setFinancialYearValue(value); setSelectedFinancialYear(value); }} />
        <label>Quarterly amount ({CURRENCY})<input type="number" min="1" step="1" value={quarterlyAmount} onChange={(event) => setQuarterlyAmount(event.target.value)} disabled={readOnly} /></label>
        <label>Start date<input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} disabled={readOnly} /></label>
        <label>End date<input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} disabled={readOnly} /></label>
      </div>
      {selectedFinancialYearRecord && <AuditDetails record={selectedFinancialYearRecord} />}
      <div className="form-footer"><span>{active ? `Active: FY ${active.financialYear}` : 'No active financial year'} · Selected: FY {financialYearValue}</span>{!readOnly && <button type="button" className="button button-primary" disabled={busy} onClick={() => onSave({ financialYear: financialYearValue, startDate, endDate, quarterlyAmount, status: 'Active' })}>Save & activate</button>}</div>
    </section>
    {!readOnly && <section className="panel config-section">
      <h3 className="section-heading">Generate quarterly records</h3>
      <div className="form-grid quarterly-generation-grid">
        <FinancialYearSelect value={financialYearValue} onChange={(value) => { setFinancialYearValue(value); setSelectedFinancialYear(value); }} />
        <label>Quarter<select value={quarter} onChange={(event) => setQuarter(event.target.value)}>{QUARTERS.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label>Phase<select value={phase} onChange={(event) => setPhase(event.target.value)}>{['All phases', 'Phase 1', 'Phase 2', 'Phase 3'].map((item) => <option key={item}>{item}</option>)}</select></label>
      </div>
      <div className="quarterly-generation-selection">
        <label>Generate for<select value={selection} onChange={(event) => setSelection(event.target.value)}><option value="all">All selected owners</option><option value="multiple">Multiple selected owners</option><option value="individual">Individual owner</option></select></label>
      </div>
      {selection !== 'all' && <div className="quarterly-owner-picker">
        <div className="quarterly-owner-toolbar">
          <label className="search-box"><Search size={16} /><input value={ownerQuery} onChange={(event) => setOwnerQuery(event.target.value)} placeholder="Search owner, username, plot, mobile..." /></label>
          {selection === 'multiple' && <button type="button" className="button button-quiet" onClick={toggleVisibleOwners}>{allVisibleSelected ? 'Clear visible' : 'Select visible'}</button>}
          {ownerIds.length > 0 && <button type="button" className="button button-quiet" onClick={() => setOwnerIds([])}>Clear selection</button>}
        </div>
        <div className="panel listing-panel quarterly-owner-table">
          <div className="table-wrap"><table className="data-table"><thead><tr>
            <th className="selection-column"><input type="checkbox" aria-label="Select all visible owners" checked={allVisibleSelected} disabled={selection !== 'multiple'} onChange={toggleVisibleOwners} /></th>
            <th>OWNER</th><th>USER NAME</th><th>PHASE</th><th>PLOT</th><th>MOBILE</th><th>RECORD AUDIT</th>
          </tr></thead><tbody>{visibleOwners.map((owner) => <tr key={owner.id} className={ownerIds.includes(owner.id) ? 'selected-owner-row' : ''} onClick={() => toggleOwner(owner.id)}>
            <td><input type={selection === 'individual' ? 'radio' : 'checkbox'} name="quarterly-owner-selection" aria-label={`Select ${owner.name}`} checked={ownerIds.includes(owner.id)} onChange={() => toggleOwner(owner.id)} onClick={(event) => event.stopPropagation()} /></td>
            <td><span className="activity-name"><strong>{owner.name}</strong><small>{owner.id}</small></span></td><td className="mono-cell">{owner.username || '—'}</td><td>{owner.phase || '—'}</td><td>{owner.plotNumber || '—'}</td><td>{owner.mobileNumber || owner.phone || '—'}</td><td><AuditDetails record={owner} /></td>
          </tr>)}</tbody></table>{visibleOwners.length === 0 && <EmptyState text="No owners match this search." />}</div>
        </div>
      </div>}
      <div className="form-footer"><span>{selection === 'all' ? `${selectedOwners.length} owner(s) selected` : `${ownerIds.length} owner(s) selected`}</span><button type="button" className="button button-primary" disabled={busy || (selection !== 'all' && ownerIds.length === 0)} onClick={() => onGenerate({ financialYear: financialYearValue, quarterlyAmount, quarter, phase: phase === 'All phases' ? '' : phase, ownerIds: selection === 'all' ? selectedOwners.map((owner) => owner.id) : ownerIds })}>Generate records</button></div>
    </section>}
  </>;
}

function maintenancePaidAmount(payment) {
  return isMaintenanceCollected(payment) ? Number(payment.paidAmount ?? payment.paymentAmount ?? payment.amount ?? 0) : 0;
}

function maintenanceBalance(payment) {
  if (isMaintenanceNotApplicable(payment)) return 0;
  const amount = Number(payment.paymentAmount ?? payment.amount ?? 0);
  return Math.max(0, amount - maintenancePaidAmount(payment));
}

function GuidedTour({ step, steps, onStep, onClose, onFinish, paymentId, mobileNav, label = 'GUIDED TOUR', canAdvance = true }) {
  const [targetRect, setTargetRect] = useState(null);
  const currentStep = steps[step];

  useEffect(() => {
    if (!currentStep) return undefined;
    let frame = 0;
    let mobileNavMeasure = 0;
    const findTarget = () => {
      const candidates = Array.from(document.querySelectorAll(`[data-tour-target="${currentStep.target}"]`));
      return candidates.find((element) => element.getClientRects().length > 0
        && (!paymentId || element.dataset.tourPaymentId === String(paymentId))) || null;
    };
    const measure = () => {
      const element = findTarget();
      if (!element) {
        setTargetRect(null);
        return;
      }
      const bounds = element.getBoundingClientRect();
      setTargetRect({ top: bounds.top, right: bounds.right, bottom: bounds.bottom, left: bounds.left, width: bounds.width, height: bounds.height });
    };

    const target = findTarget();
    target?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    frame = window.requestAnimationFrame(measure);
    if (mobileNav) mobileNavMeasure = window.setTimeout(measure, 240);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(mobileNavMeasure);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [currentStep, paymentId, mobileNav]);

  if (!currentStep) return null;
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const width = Math.min(390, viewportWidth - 28);
  const bounds = targetRect || {
    top: viewportHeight * 0.4,
    right: viewportWidth / 2,
    bottom: viewportHeight * 0.4,
    left: viewportWidth / 2,
    width: 0,
    height: 0,
  };
  const padded = {
    top: Math.max(6, bounds.top - 8),
    right: Math.min(viewportWidth - 6, bounds.right + 8),
    bottom: Math.min(viewportHeight - 6, bounds.bottom + 8),
    left: Math.max(6, bounds.left - 8),
  };
  padded.right = Math.max(padded.left + 12, padded.right);
  padded.bottom = Math.max(padded.top + 12, padded.bottom);
  const cardLeft = bounds.right + width + 20 <= viewportWidth
    ? bounds.right + 16
    : Math.max(14, Math.min(viewportWidth - width - 14, bounds.left));
  const belowTop = padded.bottom + 16;
  const cardTop = belowTop + 220 <= viewportHeight
    ? belowTop
    : Math.max(12, Math.min(viewportHeight - 220, padded.top - 236));
  const dimmer = { background: 'rgba(17, 26, 22, .58)' };

  return <>
    <div className="guided-tour-dimmer" style={{ ...dimmer, top: 0, left: 0, right: 0, height: padded.top }} />
    <div className="guided-tour-dimmer" style={{ ...dimmer, top: padded.top, left: 0, width: padded.left, height: padded.bottom - padded.top }} />
    <div className="guided-tour-dimmer" style={{ ...dimmer, top: padded.top, left: padded.right, right: 0, height: padded.bottom - padded.top }} />
    <div className="guided-tour-dimmer" style={{ ...dimmer, top: padded.bottom, left: 0, right: 0, bottom: 0 }} />
    <div className="guided-tour-spotlight" style={{ top: padded.top, left: padded.left, width: padded.right - padded.left, height: padded.bottom - padded.top }} />
    <section className="guided-tour-card" role="dialog" aria-modal="false" aria-labelledby="guided-tour-title" aria-live="polite" style={{ top: cardTop, left: cardLeft, width }}>
      <div className="guided-tour-progress"><span>{label}</span><strong>STEP {step + 1} OF {steps.length}</strong></div>
      <h2 id="guided-tour-title">{currentStep.title}</h2>
      <p>{currentStep.description}</p>
      <div className="guided-tour-actions">
        <button type="button" className="button button-quiet guided-tour-skip" onClick={onClose}>Skip</button>
        <div>
          <button type="button" className="button button-quiet" onClick={() => onStep(step - 1)} disabled={step === 0}>Previous</button>
          {step === steps.length - 1
            ? <button type="button" className="button button-primary" onClick={onFinish}>Finish</button>
            : <button type="button" className="button button-primary" onClick={() => onStep(step + 1)} disabled={!canAdvance}>Next</button>}
        </div>
      </div>
    </section>
  </>;
}

function MyMaintenancePage({ payments, loading, onEditPayment, tourPaymentId = '', initialView = 'All' }) {
  const currentFinancialYear = financialYear();
  const [financialYearFilter, setFinancialYearFilter] = useState(currentFinancialYear);
  const [quarterFilter, setQuarterFilter] = useState('All quarters');
  const [statusFilter, setStatusFilter] = useState('All');
  const [receiptsOnly, setReceiptsOnly] = useState(initialView === 'Receipts');
  useEffect(() => {
    setStatusFilter(initialView === 'Pending' ? 'Pending' : ['Paid', 'Receipts'].includes(initialView) ? 'Paid' : 'All');
    setReceiptsOnly(initialView === 'Receipts');
  }, [initialView]);
  const yearFor = (payment) => payment.financialYear
    || String(payment.title || '').match(/FY ([0-9]{4}-[0-9]{2})/)?.[1]
    || 'Unassigned';
  const financialYears = [...new Set([currentFinancialYear, ...payments.map(yearFor)])].sort((a, b) => {
    if (a === 'Unassigned') return 1;
    if (b === 'Unassigned') return -1;
    return Number(b.slice(0, 4)) - Number(a.slice(0, 4));
  });
  const visible = payments.filter((payment) =>
    (financialYearFilter === 'All' || yearFor(payment) === financialYearFilter)
    &&
    (quarterFilter === 'All quarters' || payment.quarter === quarterFilter)
    && (statusFilter === 'All' || payment.status === statusFilter));
  const total = visible.filter((payment) => !isMaintenanceNotApplicable(payment))
    .reduce((sum, payment) => sum + Number(payment.paymentAmount ?? payment.amount ?? 0), 0);
  const paid = visible.reduce((sum, payment) => sum + maintenancePaidAmount(payment), 0);
  const pending = Math.max(0, total - paid);
  const pageTitle = receiptsOnly ? 'My Receipts' : initialView === 'Pending' ? 'Submit Payment' : initialView === 'Paid' ? 'Payment History' : 'My Maintenance';

  return <>
    <PageHeading eyebrow="PERSONAL PAYMENTS" title={pageTitle} description="View only your own quarterly maintenance payment records." />
    <div className="payment-summary"><div><span>TOTAL MAINTENANCE</span><strong>{money(total)}</strong></div><div><span>TOTAL PAID</span><strong>{money(paid)}</strong></div><div><span>TOTAL PENDING</span><strong>{money(pending)}</strong></div></div>
    <ListToolbar query="" setQuery={() => {}} placeholder="Search records...">
      <label className="financial-year-control"><span>Financial year</span><select className="select-compact" aria-label="Filter by financial year" value={financialYearFilter} onChange={(event) => setFinancialYearFilter(event.target.value)}><option value="All">All financial years</option>{financialYears.map((year) => <option key={year} value={year}>{year === 'Unassigned' ? year : `FY ${year}`}</option>)}</select></label>
      <select className="select-compact" aria-label="Filter by quarter" value={quarterFilter} onChange={(event) => setQuarterFilter(event.target.value)}>{['All quarters', ...QUARTERS].map((item) => <option key={item}>{item}</option>)}</select>
      <select className="select-compact" aria-label="Filter by payment status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setReceiptsOnly(false); }}>{['All', 'Pending', 'Pending Approval', 'Rejected', 'Paid', 'Approved', 'NA'].map((item) => <option key={item}>{item}</option>)}</select>
    </ListToolbar>
    <div className="panel listing-panel"><div className="table-wrap"><table className="data-table">
      <thead><tr><th>FINANCIAL YEAR</th><th>QUARTER</th><th>MAINTENANCE</th><th>PAID</th><th>BALANCE</th>{receiptsOnly && <th>RECEIPTS</th>}<th>STATUS</th><th>PAYMENT DATE</th></tr></thead>
      <tbody>{visible.map((payment) => {
        const editable = Boolean(onEditPayment) && ['Pending', 'Rejected'].includes(payment.status);
        const openPayment = () => { if (editable) onEditPayment(payment); };
        return <tr key={payment.id} className={editable ? 'maintenance-editable-row' : ''} data-tour-target={editable ? 'pending-payment' : undefined} data-tour-payment-id={editable ? payment.id : undefined} tabIndex={editable ? 0 : undefined} aria-label={editable ? `Submit evidence for ${payment.quarter} maintenance payment` : undefined} onClick={openPayment} onKeyDown={(event) => {
          if (editable && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
            openPayment();
          }
        }}>
          <td>{yearFor(payment)}</td>
          <td><span className="quarter-badge">{payment.quarter}</span></td>
          <td className="amount-cell">{money(payment.paymentAmount ?? payment.amount)}</td>
          <td className="amount-cell">{money(isMaintenanceCollected(payment) ? payment.paidAmount ?? payment.paymentAmount ?? payment.amount : 0)}</td>
          <td className="amount-cell">{money(maintenanceBalance(payment))}</td>
          {receiptsOnly && <td><EvidenceCount moduleName={EVIDENCE_MODULES.MAINTENANCE} referenceId={payment.id} /></td>}
          <td data-tour-target={String(payment.id) === String(tourPaymentId) ? 'payment-status' : undefined} data-tour-payment-id={String(payment.id) === String(tourPaymentId) ? payment.id : undefined}><StatusPill status={payment.status} /></td>
          <td>{shortDate(payment.paymentDate)}</td>
        </tr>;
      })}</tbody>
    </table>{visible.length === 0 && <EmptyState text={loading ? 'Loading your maintenance records...' : 'No maintenance records match these filters.'} />}</div></div>
  </>;
}

function OwnersMaintenancePage({ payments, owners, selectedFinancialYear, setSelectedFinancialYear, onUpdateStatus, onEditPayment, onDelete, busy, currentOwnerId, initialStatusFilter = 'All', readOnly = false }) {
  const [ownerQuery, setOwnerQuery] = useState('');
  const [ownerFilter, setOwnerFilter] = useState('All owners');
  const [phaseFilter, setPhaseFilter] = useState('All phases');
  const [quarterFilter, setQuarterFilter] = useState('All quarters');
  const [statusFilter, setStatusFilter] = useState(['Outstanding', 'Reminders'].includes(initialStatusFilter) ? 'All' : initialStatusFilter);
  const [navigationFilter, setNavigationFilter] = useState(initialStatusFilter);
  useEffect(() => {
    setStatusFilter(['Outstanding', 'Reminders'].includes(initialStatusFilter) ? 'All' : initialStatusFilter);
    setNavigationFilter(initialStatusFilter);
  }, [initialStatusFilter]);
  const ownerFor = (ownerId) => owners.find((owner) => String(owner.id) === String(ownerId));
  const ownerName = (ownerId) => ownerFor(ownerId)?.name || payments.find((payment) => String(payment.ownerId) === String(ownerId))?.ownerName || '—';
  const whatsappLink = (payment) => {
    const owner = ownerFor(payment.ownerId);
    let phone = String(owner?.phone || owner?.mobileNumber || '').replace(/\D/g, '');
    if (phone.length === 10) phone = `91${phone}`;
    else if (phone.length === 11 && phone.startsWith('0')) phone = `91${phone.slice(1)}`;
    if (!/^[1-9]\d{7,14}$/.test(phone)) return '';
    const financialYear = payment.financialYear || String(payment.title || '').match(/FY ([0-9]{4}-[0-9]{2})/)?.[1] || 'Unassigned';
    const message = buildMaintenanceWhatsAppMessage({
      ownerName: ownerName(payment.ownerId),
      mobileNumber: owner?.phone || owner?.mobileNumber || '',
      phase: owner?.phase || (payment.phaseNumber ? `Phase ${payment.phaseNumber}` : ''),
      plotNumber: owner?.plotNumber || payment.plotNumber,
      financialYear,
      quarter: payment.quarter,
      amount: money(payment.paymentAmount ?? payment.amount),
      status: payment.status,
    });
    return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
  };
  const filtered = payments.filter((payment) =>
    `${ownerName(payment.ownerId)} ${payment.ownerId || ''}`.toLowerCase().includes(ownerQuery.trim().toLowerCase())
    && (ownerFilter === 'All owners' || ownerName(payment.ownerId) === ownerFilter)
    && (phaseFilter === 'All phases' || String(payment.phaseNumber) === phaseFilter.replace('Phase ', ''))
    && (quarterFilter === 'All quarters' || payment.quarter === quarterFilter)
    && (navigationFilter === 'Outstanding'
      ? ['Pending', 'Pending Approval'].includes(payment.status)
      : navigationFilter === 'Reminders'
        ? payment.status === 'Pending'
        : statusFilter === 'All' || payment.status === statusFilter));
  const visible = sortByLatestActivity(filtered);
  const applicablePayments = visible.filter((payment) => !isMaintenanceNotApplicable(payment));
  const totalExpected = applicablePayments.reduce((sum, payment) => sum + Number(payment.paymentAmount ?? payment.amount ?? 0), 0);
  const totalCollected = applicablePayments.reduce((sum, payment) => sum + maintenancePaidAmount(payment), 0);
  const totalPending = Math.max(0, totalExpected - totalCollected);
  const pageTitle = {
    Pending: 'Pending Payments',
    'Pending Approval': 'Payment Verification',
    Paid: 'Payment History',
    Outstanding: 'Outstanding Dues',
    Reminders: 'Send Reminders',
  }[initialStatusFilter] || 'Maintenance Collection';

  return <>
    <PageHeading eyebrow="ADMIN COLLECTIONS" title={pageTitle} description={readOnly ? 'View maintenance records, payment evidence, and audit history for all registered owners.' : 'View and manage maintenance records for all registered owners.'} />
    <div className="payment-summary owners-payment-summary"><div><span>TOTAL EXPECTED COLLECTION</span><strong>{money(totalExpected)}</strong></div><div><span>TOTAL COLLECTED</span><strong>{money(totalCollected)}</strong></div><div><span>TOTAL PENDING</span><strong>{money(totalPending)}</strong></div><div><span>TOTAL OWNERS</span><strong>{owners.length}</strong></div></div>
    <ListToolbar query={ownerQuery} setQuery={setOwnerQuery} placeholder="Search owner...">
      <FinancialYearSelect value={selectedFinancialYear} onChange={setSelectedFinancialYear} />
      <select className="select-compact" aria-label="Filter by owner" value={ownerFilter} onChange={(event) => setOwnerFilter(event.target.value)}><option>All owners</option>{owners.map((owner) => <option key={owner.id}>{owner.name}</option>)}</select>
      <select className="select-compact" aria-label="Filter by phase" value={phaseFilter} onChange={(event) => setPhaseFilter(event.target.value)}>{['All phases', 'Phase 1', 'Phase 2', 'Phase 3'].map((item) => <option key={item}>{item}</option>)}</select>
      <select className="select-compact" aria-label="Filter by quarter" value={quarterFilter} onChange={(event) => setQuarterFilter(event.target.value)}>{['All quarters', ...QUARTERS].map((item) => <option key={item}>{item}</option>)}</select>
      <select className="select-compact" aria-label="Filter by payment status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setNavigationFilter('All'); }}>{['All', ...STATUSES].map((item) => <option key={item}>{item}</option>)}</select>
    </ListToolbar>
    <div className="panel listing-panel"><div className="table-wrap"><table className="data-table owners-maintenance-table"><thead><tr><th>{readOnly ? 'EVIDENCE' : 'ACTIONS'}</th><th>OWNER</th><th>OWNER ID</th><th>PHASE</th><th>PLOT</th><th>FINANCIAL YEAR</th><th>QUARTER</th><th>MAINTENANCE</th><th>PAID</th><th>PAYMENT DETAILS</th><th>EVIDENCE</th><th>STATUS</th><th>RECORD AUDIT</th></tr></thead>
      <tbody>{visible.map((payment) => {
        const isOwnPayment = String(payment.ownerId) === String(currentOwnerId);
        const whatsappHref = whatsappLink(payment);
        return <tr key={payment.id}>
        <td>{readOnly
          ? <button type="button" className="button button-quiet button-compact" onClick={() => onEditPayment(payment)}><Paperclip size={14} /> View evidence</button>
          : <div className="maintenance-admin-actions">
          <button type="button" className="button button-quiet button-compact" title={isOwnPayment && payment.status !== 'Paid' ? 'You cannot approve your own payment' : payment.status === 'Paid' ? 'Manage payment evidence' : 'Edit payment details and evidence'} disabled={busy || (isOwnPayment && payment.status !== 'Paid')} onClick={() => onEditPayment(payment)}>{payment.status === 'Paid' ? <Paperclip size={14} /> : <Pencil size={14} />} {payment.status === 'Paid' ? 'Evidence' : 'Edit'}</button>
          {whatsappHref
            ? <a className="button button-quiet button-compact whatsapp-button" href={whatsappHref} target="_blank" rel="noopener noreferrer" aria-label={`Open WhatsApp message to ${ownerName(payment.ownerId)}`}><MessageCircle size={14} /> WhatsApp</a>
            : <button type="button" className="button button-quiet button-compact" title="No valid owner phone number is available" disabled><MessageCircle size={14} /> WhatsApp</button>}
          {['Pending', 'Rejected', 'Approved'].includes(payment.status) && <button type="button" className="button button-primary button-compact" title={isOwnPayment ? 'You cannot mark your own payment as paid' : 'Mark maintenance as paid'} disabled={busy || isOwnPayment} onClick={() => onUpdateStatus(payment, 'Paid')}><Check size={14} /> Mark Paid</button>}
          {payment.status === 'Pending Approval' && <>
            <button type="button" className="button button-quiet button-compact" title={isOwnPayment ? 'You cannot approve your own payment' : 'Approve payment'} disabled={busy || isOwnPayment} onClick={() => onUpdateStatus(payment, 'Paid')}><Check size={14} /> Approve</button>
            <button type="button" className="button button-quiet button-compact button-reject" title={isOwnPayment ? 'You cannot reject your own payment' : 'Reject payment'} disabled={busy || isOwnPayment} onClick={() => onUpdateStatus(payment, 'Rejected')}><X size={14} /> Reject</button>
          </>}
          <button className="icon-button row-delete" type="button" title="Delete maintenance record" aria-label={`Delete ${ownerName(payment.ownerId)} ${payment.quarter}`} disabled={busy} onClick={() => onDelete(payment)}><Trash2 size={15} /></button>
        </div>}</td>
        <td><strong>{ownerName(payment.ownerId)}</strong></td>
        <td className="mono-cell">{payment.ownerId}</td>
        <td>Phase {payment.phaseNumber}</td>
        <td>{payment.plotNumber || '—'}</td>
        <td>{payment.financialYear || (String(payment.title || '').match(/FY ([0-9]{4}-[0-9]{2})/)?.[1] || 'Unassigned')}</td>
        <td><span className="quarter-badge">{payment.quarter}</span></td>
        <td className="amount-cell">{money(payment.paymentAmount ?? payment.amount)}</td>
        <td className="amount-cell">{payment.paidAmount ? money(payment.paidAmount) : '—'}</td>
        <td><span className="contact-cell">{payment.paymentDate ? shortDate(payment.paymentDate) : '—'}<small>{[payment.paymentMethod, payment.reference].filter(Boolean).join(' · ') || 'No details submitted'}</small>{payment.remarks && <small>{payment.remarks}</small>}</span></td>
        <td><EvidenceCount moduleName={EVIDENCE_MODULES.MAINTENANCE} referenceId={payment.id} /></td>
        <td><StatusPill status={payment.status} /></td>
        <td><AuditDetails record={payment} /></td>
      </tr>;
      })}</tbody>
    </table>{visible.length === 0 && <EmptyState text="No maintenance records match these filters." />}</div></div>
  </>;
}

function MaintenancePage({ payments, query, setQuery, role, selfOwnerId, selectedFinancialYear, setSelectedFinancialYear, onGenerate, onUpdateStatus, onDelete, onEditPayment }) {
  const [quarterFilter, setQuarterFilter] = useState('All quarters');
  const [phaseFilter, setPhaseFilter] = useState('All phases');
  const [plotFilter, setPlotFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [ownerScope, setOwnerScope] = useState('all');
  const filtered = payments.filter((item) => {
    if (role === 'admin' && ownerScope === 'mine' && String(item.ownerId) !== String(selfOwnerId)) return false;
    const text = `${item.ownerId} ${item.ownerName || item.owner} ${item.title} ${item.plotNumber}`.toLowerCase();
    return text.includes(query.toLowerCase())
      && (quarterFilter === 'All quarters' || item.quarter === quarterFilter)
      && (phaseFilter === 'All phases' || String(item.phaseNumber) === phaseFilter.replace('Phase ', ''))
      && String(item.plotNumber).toLowerCase().includes(plotFilter.toLowerCase())
      && recordMatchesFinancialYear(item, selectedFinancialYear)
      && (role !== 'owner' || statusFilter === 'All' || (statusFilter === 'Completed' ? item.status === 'Paid' : ['Pending', 'Pending Approval'].includes(item.status)));
  });
  const visible = role === 'admin' ? sortByLatestActivity(filtered) : filtered;
  const collected = visible.filter(isMaintenanceCollected).reduce((sum, item) => sum + Number(item.paymentAmount ?? item.amount), 0);
  const pending = visible.filter((item) => ['Pending', 'Pending Approval'].includes(item.status)).reduce((sum, item) => sum + Number(item.paymentAmount ?? item.amount), 0);
  return <>
    <PageHeading eyebrow="MAINTENANCE COLLECTIONS" title={role === 'owner' ? 'My Maintenance' : 'Maintenance payments'} description={role === 'owner' ? 'Your quarterly charges and payment status.' : 'Quarterly house contributions at ₹1,500 per quarter.'} actions={role === 'admin' ? <button className="button button-primary" onClick={onGenerate}><Plus size={16} /> Generate quarterly records</button> : null} />
    <div className="payment-summary"><div><span>COLLECTED</span><strong>{money(collected)}</strong></div><div><span>PENDING</span><strong>{money(pending)}</strong></div><div><span>QUARTERLY PER HOUSE</span><strong>{money(QUARTERLY_MAINTENANCE_AMOUNT)}</strong></div></div>
    <ListToolbar query={query} setQuery={setQuery} placeholder="Search owner, plot, title...">
      {role === 'admin' && <div className="quarter-tabs" role="tablist" aria-label="Maintenance owner scope"><button type="button" role="tab" aria-selected={ownerScope === 'all'} className={ownerScope === 'all' ? 'selected' : ''} onClick={() => setOwnerScope('all')}>All owners</button><button type="button" role="tab" aria-selected={ownerScope === 'mine'} className={ownerScope === 'mine' ? 'selected' : ''} onClick={() => setOwnerScope('mine')}>My maintenance</button></div>}
      <FinancialYearSelect value={selectedFinancialYear} onChange={setSelectedFinancialYear} />
      {role === 'owner' && <div className="quarter-tabs" role="tablist" aria-label="Filter maintenance payments">{['All', 'Pending', 'Completed'].map((status) => <button key={status} type="button" role="tab" aria-selected={statusFilter === status} className={statusFilter === status ? 'selected' : ''} onClick={() => setStatusFilter(status)}>{status}</button>)}</div>}
      <select className="select-compact" aria-label="Filter by quarter" value={quarterFilter} onChange={(event) => setQuarterFilter(event.target.value)}>{['All quarters', ...QUARTERS].map((item) => <option key={item}>{item}</option>)}</select>
      <select className="select-compact" aria-label="Filter by phase" value={phaseFilter} onChange={(event) => setPhaseFilter(event.target.value)}>{['All phases', 'Phase 1', 'Phase 2', 'Phase 3'].map((item) => <option key={item}>{item}</option>)}</select>
      <input className="plot-filter" aria-label="Filter by plot number" placeholder="Plot number" value={plotFilter} onChange={(event) => setPlotFilter(event.target.value)} />
    </ListToolbar>
    <div className="panel listing-panel"><div className="table-wrap"><table className="data-table">
      <thead><tr><th>OWNER</th><th>FINANCIAL YEAR</th><th>PHASE</th><th>PLOT</th><th>QUARTER</th><th>TITLE</th><th>AMOUNT</th><th>PAYMENT DETAILS</th><th>STATUS</th>{role === 'admin' && <th>RECORD AUDIT</th>}{role !== 'owner' || visible.some((item) => ['Pending', 'Pending Approval'].includes(item.status)) ? <th>ACTIONS</th> : null}</tr></thead>
      <tbody>{visible.map((item) => <tr key={item.id}>
        <td><span className="activity-name"><strong>{item.ownerName || item.owner}</strong><small>{item.ownerId}</small></span></td><td>{item.financialYear || 'Unassigned'}</td><td>Phase {item.phaseNumber}</td><td>{item.plotNumber}</td><td><span className="quarter-badge">{item.quarter}</span></td><td><span className="activity-name"><strong>{item.title}</strong><EvidenceCount moduleName={EVIDENCE_MODULES.MAINTENANCE} referenceId={item.id} /></span></td><td className="amount-cell">{money(item.paymentAmount ?? item.amount)}</td>
        <td><span className="contact-cell">{item.paymentDate ? shortDate(item.paymentDate) : '—'}<small>{[item.paymentMethod, item.reference].filter(Boolean).join(' · ') || 'No details submitted'}</small></span></td><td>{role === 'admin' ? <select className="status-select" aria-label={`Set ${item.ownerName || item.owner} ${item.quarter} status`} value={item.status} disabled={item.busy} onChange={(event) => onUpdateStatus(item, event.target.value)}>{STATUSES.map((status) => <option key={status}>{status}</option>)}</select> : <StatusPill status={item.status} />}</td>{role === 'admin' && <td><AuditDetails record={item} /></td>}{role === 'admin' ? <td><button className="icon-button row-delete" type="button" title="Delete maintenance record" aria-label={`Delete ${item.ownerName || item.owner} ${item.quarter} maintenance`} onClick={() => onDelete(item)}><Trash2 size={15} /></button></td> : role === 'owner' && ['Pending', 'Pending Approval'].includes(item.status) ? <td><button className="icon-button row-menu" type="button" title="Update payment details" aria-label={`Update ${item.quarter} payment details`} onClick={() => onEditPayment(item)}><Pencil size={15} /></button></td> : role === 'owner' && visible.some((payment) => ['Pending', 'Pending Approval'].includes(payment.status)) ? <td /> : null}
      </tr>)}</tbody>
    </table>{visible.length === 0 && <EmptyState text="No maintenance records match these filters." />}</div><div className="table-footer">Showing {visible.length} maintenance records <span>Quarterly charge: {money(QUARTERLY_MAINTENANCE_AMOUNT)} per house</span></div></div>
  </>;
}

function OwnersPage({ owners, query, setQuery, canManage, canViewDetails = canManage, onNew, onImport, onView, onDelete }) {
  const [phaseFilter, setPhaseFilter] = useState('All phases');
  const [plotFilter, setPlotFilter] = useState('');
  const filtered = owners.filter((owner) => (phaseFilter === 'All phases' || owner.phase === phaseFilter)
    && String(owner.plotNumber).toLowerCase().includes(plotFilter.toLowerCase()));
  const visible = canManage ? sortByLatestActivity(filtered) : filtered;
  return <>
    <PageHeading eyebrow="OWNER DIRECTORY" title="Owner Directory" description={canManage ? 'Manage owner details, plots, phases, and contact information.' : 'Browse owner records, contact details, and audit history.'} actions={canManage ? <><button className="button button-quiet" onClick={onImport}><FileSpreadsheet size={16} /> Import Excel</button><button className="button button-primary" onClick={onNew}><Plus size={16} /> Add owner</button></> : null} />
    <div className="owner-summary"><div className="owner-summary-icon"><UsersRound size={20} /></div><div><strong>{visible.length}</strong><span> owner records</span></div><span className="owner-summary-note">{canManage ? 'Owner and secondary contacts' : 'Names, phases, and plots'}</span></div>
    <ListToolbar query={query} setQuery={setQuery} placeholder="Search owners, contacts...">
      <select className="select-compact" aria-label="Filter owners by phase" value={phaseFilter} onChange={(event) => setPhaseFilter(event.target.value)}>{['All phases', 'Phase 1', 'Phase 2', 'Phase 3'].map((phase) => <option key={phase}>{phase}</option>)}</select>
      <input className="plot-filter" aria-label="Filter owners by plot" placeholder="Plot number" value={plotFilter} onChange={(event) => setPlotFilter(event.target.value)} />
    </ListToolbar>
    <div className="panel listing-panel"><div className="table-wrap"><table className="data-table owner-table">
      <thead><tr><th>OWNER</th>{canViewDetails && <th>USER NAME</th>}<th>ROLE</th><th>PHASE</th><th>PLOT</th>{canViewDetails && <><th>PLOT TYPE</th><th>PRIMARY CONTACT</th><th>SECONDARY CONTACT</th><th>ADDRESS</th><th>RECORD AUDIT</th></>}<th /></tr></thead>
      <tbody>{visible.map((owner) => <tr key={owner.id} onClick={() => onView(owner)}>
        <td><span className="owner-cell">{!String(owner.phone || owner.mobileNumber || '').trim() && <AlertTriangle className="missing-mobile-icon" size={15} aria-label="Mobile number missing" title="Mobile number missing" />}<span className="owner-avatar">{owner.name.split(' ').map((part) => part[0]).slice(0, 2).join('')}</span>{owner.plotType === 'Movedin' && <Home className="moved-in-icon" size={15} aria-label="Moved in" title="Moved in" />}<span className="activity-name"><strong>{owner.name}</strong><small>{owner.id}</small></span></span></td>
        {canViewDetails && <td className="mono-cell">{owner.username || '—'}</td>}<td>{owner.role === 'Member' ? 'Owner' : owner.role || 'Owner'}</td><td>{owner.phase || '—'}</td><td>{owner.plotNumber || '—'}</td>{canViewDetails && <><td>{owner.plotType || '—'}</td><td><span className="contact-cell">{owner.phone || '—'}<small>{owner.email || '—'}</small></span></td><td><span className="contact-cell">{owner.secondaryPhone || '—'}<small>{owner.secondaryEmail || '—'}</small></span></td><td>{owner.address || '—'}</td><td><AuditDetails record={owner} /></td></>}
        <td>{canManage ? <div className="row-actions"><button className="icon-button row-menu" aria-label={`View ${owner.name}`} title="View owner" onClick={(event) => { event.stopPropagation(); onView(owner); }}><ChevronRight size={18} /></button><button className="icon-button row-delete" type="button" title="Delete owner" aria-label={`Delete ${owner.name}`} onClick={(event) => { event.stopPropagation(); onDelete(owner); }}><Trash2 size={15} /></button></div> : null}</td>
      </tr>)}</tbody>
    </table>{visible.length === 0 && <EmptyState text="No owners match these filters." />}</div><div className="table-footer">Showing {visible.length} owner records <span>IDs are assigned by the Excel API</span></div></div>
  </>;
}

function LegacyReportsPage({ data, quarter, setQuarter, onExport }) {
  const selectedQuarter = quarter === 'All quarters' ? null : quarter;
  const expenses = data.expenses;
  const payments = (data.maintenance || []).filter((item) => !isMaintenanceNotApplicable(item)
    && (!selectedQuarter || item.quarter === selectedQuarter));
  const expenseTotal = expenses.reduce((sum, item) => sum + Number(item.amount), 0);
  const paymentTotal = payments.filter(isMaintenanceCollected).reduce((sum, item) => sum + Number(item.paymentAmount), 0);
  const quarters = [{ name: 'Q1', dates: 'APR — JUN', months: ['April', 'May', 'June'] }, { name: 'Q2', dates: 'JUL — SEP', months: ['July', 'August', 'September'] }, { name: 'Q3', dates: 'OCT — DEC', months: ['October', 'November', 'December'] }, { name: 'Q4', dates: 'JAN — MAR', months: ['January', 'February', 'March'] }];
  const fiscalStart = Number(financialYear().slice(0, 4));
  const quarterTotals = quarters.map((item) => (data.maintenance || []).filter((payment) => payment.quarter === item.name && isMaintenanceCollected(payment)).reduce((sum, payment) => sum + Number(payment.paymentAmount), 0));
  return <><PageHeading eyebrow="FINANCIAL REPORTING" title="Reports" description="Quarterly and annual activity for your April–March financial year." actions={<button className="button button-primary" onClick={onExport}><Download size={16} /> Export workbook</button>} /><div className="report-year-banner"><div className="report-year-mark">FY</div><div><span>FINANCIAL YEAR</span><strong>{financialYear()}</strong><small>01 April {fiscalStart} — 31 March {fiscalStart + 1}</small></div><div className="report-year-status"><span className="live-dot" /> In progress</div></div><div className="period-row report-filter-row"><div className="period-title"><CalendarDays size={16} /><span>Report period</span></div><div className="quarter-tabs">{['All quarters', 'Q1', 'Q2', 'Q3', 'Q4'].map((item) => <button key={item} className={quarter === item ? 'selected' : ''} onClick={() => setQuarter(item)}>{item}</button>)}</div></div><section className="report-metrics"><div><span>TOTAL EXPENSES</span><strong>{money(expenseTotal)}</strong><small>{expenses.length} requests</small></div><div><span>PAYMENTS MADE</span><strong>{money(paymentTotal)}</strong><small>{payments.length} transactions</small></div><div><span>NET MOVEMENT</span><strong>{money(paymentTotal - expenseTotal)}</strong><small>Payments less expenses</small></div><div><span>OPEN APPROVALS</span><strong>{expenses.filter((item) => item.status === 'Pending').length}</strong><small>Awaiting review</small></div></section><div className="report-quarter-grid">{quarters.map((item, index) => <div className={`quarter-report-card ${selectedQuarter === item.name ? 'quarter-card-active' : ''}`} key={item.name} onClick={() => setQuarter(selectedQuarter === item.name ? 'All quarters' : item.name)} role="button" tabIndex={0} onKeyDown={(event) => event.key === 'Enter' && setQuarter(item.name)}><div className="quarter-card-head"><span>{item.name}</span><small>{item.dates}</small></div><strong>{money(quarterTotals[index])}</strong><span className="quarter-card-caption">Payments made</span><div className="quarter-mini-bars">{item.months.map((month, monthIndex) => <i key={month} style={{ height: `${24 + ((index + monthIndex * 2) % 4) * 13}%` }} />)}</div><div className="quarter-card-foot"><span>{item.months[0]} 01</span><span>{item.months[2]} {index === 3 ? '31' : '30'}</span></div></div>)}</div><div className="report-footnote"><CircleHelp size={15} /> Financial quarters: Q1 Apr–Jun · Q2 Jul–Sep · Q3 Oct–Dec · Q4 Jan–Mar</div></>;
}

function ReportsPage({ data, quarter, setQuarter, selectedFinancialYear, setSelectedFinancialYear, onExport, role }) {
  const canViewAdminData = hasAdminWorkspaceAccess(role);
  const expenses = data.expenses || [];
  const maintenance = data.maintenance || [];
  const selectedQuarter = quarter === 'All quarters' ? null : quarter;
  const selectedPayments = maintenance.filter((item) => (!selectedQuarter || item.quarter === selectedQuarter) && isMaintenanceCollected(item));
  const expenseTotal = expenses.reduce((sum, item) => sum + Number(item.amount), 0);
  const maintenanceTotal = selectedPayments.reduce((sum, item) => sum + Number(item.paymentAmount), 0);
  const pendingMaintenanceTotal = maintenance.filter((item) => !isMaintenanceNotApplicable(item)
    && (!selectedQuarter || item.quarter === selectedQuarter)
    && ['Pending', 'Pending Approval'].includes(item.status))
    .reduce((sum, item) => sum + Number(item.paymentAmount), 0);
  const quarterlyTotals = QUARTERS.map((name) => maintenance.filter((item) => item.quarter === name && isMaintenanceCollected(item)).reduce((sum, item) => sum + Number(item.paymentAmount), 0));
  const fyStart = Number(selectedFinancialYear.slice(0, 4));
  const monthlyNames = [['Apr', 'May', 'Jun'], ['Jul', 'Aug', 'Sep'], ['Oct', 'Nov', 'Dec'], ['Jan', 'Feb', 'Mar']];
  return <>
    <PageHeading eyebrow="FINANCIAL REPORTING" title="Financial Reports" description={canViewAdminData ? 'Expense and maintenance activity for the April–March financial year.' : 'Your maintenance activity for the April–March financial year.'} actions={<button className="button button-primary" onClick={onExport}><Download size={16} /> Export workbook</button>} />
    <div className="report-year-banner"><div className="report-year-mark">FY</div><div><span>FINANCIAL YEAR</span><FinancialYearSelect value={selectedFinancialYear} onChange={setSelectedFinancialYear} /><small>01 April {fyStart} — 31 March {fyStart + 1}</small></div><div className="report-year-status"><span className="live-dot" /> Selected period</div></div>
    <div className="period-row report-filter-row"><div className="period-title"><CalendarDays size={16} /><span>Report period</span></div><div className="quarter-tabs">{['All quarters', ...QUARTERS].map((item) => <button key={item} className={quarter === item ? 'selected' : ''} onClick={() => setQuarter(item)}>{item}</button>)}</div></div>
    <section className={`report-metrics ${role === 'owner' ? 'owner-report-metrics' : ''}`}>
      {canViewAdminData && <div><span>TOTAL EXPENSES</span><strong>{money(expenseTotal)}</strong><small>{expenses.length} records</small></div>}
      <div><span>MAINTENANCE COLLECTED</span><strong>{money(maintenanceTotal)}</strong><small>{selectedPayments.length} approved or paid records</small></div>
      {canViewAdminData ? <div><span>NET MOVEMENT</span><strong>{money(maintenanceTotal - expenseTotal)}</strong><small>Collection less expenses</small></div> : <div><span>MAINTENANCE PENDING</span><strong>{money(pendingMaintenanceTotal)}</strong><small>Pending payment records</small></div>}
      {canViewAdminData && <div><span>PENDING APPROVALS</span><strong>{expenses.filter((item) => item.status === 'Pending').length}</strong><small>Expense requests</small></div>}
    </section>
    <div className="report-quarter-grid">{QUARTERS.map((name, index) => {
      const quarterPayments = maintenance.filter((item) => item.quarter === name
        && !isMaintenanceNotApplicable(item));
      const collected = quarterPayments.filter(isMaintenanceCollected);
      return <div className={`quarter-report-card ${selectedQuarter === name ? 'quarter-card-active' : ''}`} key={name}>
        <div className="quarter-card-head"><span>{name}</span><small>{monthlyNames[index].join(' — ').toUpperCase()}</small></div>
        <strong>{money(quarterlyTotals[index])}</strong><span className="quarter-card-caption">{collected.length} of {quarterPayments.length} collected</span>
        <div className="quarter-mini-bars">{monthlyNames[index].map((month) => <i key={month} style={{ height: `${collected.length ? 35 + (collected.length % 4) * 13 : 4}%` }} />)}</div>
        <div className="quarter-card-foot"><span>₹1,500 / quarter</span><span>{money(quarterPayments.filter((item) => ['Pending', 'Pending Approval'].includes(item.status)).reduce((sum, item) => sum + Number(item.paymentAmount), 0))} pending</span></div>
      </div>;
    })}</div>
    <div className="report-footnote"><CircleHelp size={15} /> Quarterly maintenance is ₹1,500 per house.{canViewAdminData ? ' Expense Details has no date column, so total expenses include all workbook records.' : ''}</div>
  </>;
}

function EmptyState({ text }) { return <div className="empty-state"><Search size={20} /><span>{text}</span></div>; }

function Modal({ title, onClose, children }) {
  useEffect(() => {
    const onKeyDown = (event) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
  return <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}><section className="modal" role="dialog" aria-modal="true" aria-label={title}><div className="modal-heading"><div><span>SSN COMMUNITY / TREASURY</span><h2>{title}</h2></div><button className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={19} /></button></div>{children}</section></div>;
}

function OwnerDetail({ owner, maintenance = [], viewOnly = false, onEdit, onDelete, showAudit = !viewOnly }) {
  const canViewDetails = !viewOnly || showAudit;
  const sortedMaintenance = sortByLatestActivity(maintenance);
  const completedTotal = maintenance.filter(isMaintenanceCollected).reduce((sum, payment) => sum + Number(payment.paymentAmount), 0);
  const pendingTotal = maintenance.filter((payment) => ['Pending', 'Pending Approval'].includes(payment.status)).reduce((sum, payment) => sum + Number(payment.paymentAmount), 0);
  return <div className="expense-detail">
    <div className="detail-top"><span className="owner-avatar">{owner.name.split(' ').map((part) => part[0]).slice(0, 2).join('')}</span><span className="mono-cell">{owner.id}</span></div>
    <h3>{owner.name}</h3>
    <div className="detail-grid">
      <span>Phase</span><strong>{owner.phase}</strong>
      {canViewDetails && <><span>User name</span><strong>{owner.username || '—'}</strong></>}
      <span>Plot number</span><strong>{owner.plotNumber}</strong>
      {canViewDetails && <>
      <span>Plot type</span><strong>{owner.plotType || '—'}</strong>
      <span>Mobile</span><strong>{owner.phone || '—'}</strong>
      <span>Email</span><strong>{owner.email || '—'}</strong>
      <span>Secondary mobile</span><strong>{owner.secondaryPhone || '—'}</strong>
      <span>Secondary email</span><strong>{owner.secondaryEmail || '—'}</strong>
      <span>Address</span><strong>{owner.address || '—'}</strong>
      <span>Move-In Date</span><strong>{owner.moveInDate ? shortDate(owner.moveInDate) : '—'}</strong>
      </>}
    </div>
    {showAudit && <AuditDetails record={owner} />}
    <EvidenceUploader moduleName={EVIDENCE_MODULES.OWNER} referenceId={owner.id} readOnly={viewOnly} showAudit={showAudit} />
    {canViewDetails && <section className="owner-payment-section" aria-labelledby="owner-payment-heading">
      <div className="owner-payment-heading"><div><h3 id="owner-payment-heading">Maintenance payment details</h3><p>Quarterly payment history for this owner.</p></div><span>{maintenance.length} records</span></div>
      <div className="payment-summary owner-payment-summary"><div><span>COMPLETED</span><strong>{money(completedTotal)}</strong></div><div><span>PENDING</span><strong>{money(pendingTotal)}</strong></div><div><span>QUARTERLY CHARGE</span><strong>{money(QUARTERLY_MAINTENANCE_AMOUNT)}</strong></div></div>
      <div className="panel listing-panel owner-payment-panel"><div className="table-wrap"><table className="data-table"><thead><tr><th>FINANCIAL YEAR</th><th>QUARTER</th><th>TITLE</th><th>AMOUNT</th><th>STATUS</th><th>RECORD AUDIT</th></tr></thead><tbody>{sortedMaintenance.map((payment) => <tr key={payment.id}><td>{payment.financialYear || 'Unassigned'}</td><td><span className="quarter-badge">{payment.quarter}</span></td><td>{payment.title}</td><td className="amount-cell">{money(payment.paymentAmount)}</td><td><StatusPill status={payment.status} /></td><td><AuditDetails record={payment} /></td></tr>)}</tbody></table>{sortedMaintenance.length === 0 && <EmptyState text="No maintenance payment records for this owner." />}</div></div>
    </section>}
    {!viewOnly && <div className="detail-actions"><button className="button button-quiet button-danger" onClick={() => onDelete(owner)}><Trash2 size={15} /> Delete owner</button><button className="button button-primary" onClick={onEdit}>Edit owner details</button></div>}
  </div>;
}

function ExpenseDetail({ expense, canReview, canViewAudit = canReview, canEditEvidence, onEdit, onUpdate, onDelete, busy }) {
  const upiAddress = String(expense.paymentNumber || '').trim();
  const hasUpiAddress = /^[A-Za-z0-9._-]{2,256}@[A-Za-z0-9.-]{2,64}$/.test(upiAddress);
  const gpayParams = new URLSearchParams({
    pa: upiAddress,
    pn: expense.owner || expense.requestedBy || 'SSN Treasury',
    am: Number(expense.amount).toFixed(2),
    cu: 'INR',
    tn: expense.title || expense.description || 'Expense payment',
  });
  const upiPaymentUrl = hasUpiAddress ? `upi://pay?${gpayParams.toString()}` : '';

  return <div className="expense-detail">
    <div className="detail-top"><StatusPill status={expense.status} /><span className="mono-cell">{expense.id}</span></div>
    <h3>{expense.title || expense.description}</h3>
    <div className="detail-amount">{money(expense.amount)}</div>
    <div className="detail-grid">
      <span>Requested by</span><strong>{expense.owner || expense.requestedBy || '—'}</strong>
      <span>Expense type</span><strong>{expense.expenseType || '—'}</strong>
      {expense.expenseType === 'Other' && <><span>Other expense type</span><strong>{expense.expenseTypeDetails || '—'}</strong></>}
      <span>Payment Number / UPI ID</span><strong>{expense.paymentNumber || '—'}</strong>
      <span>Description</span><strong>{expense.description || '—'}</strong>
      <span>Comment</span><strong>{expense.comment || '—'}</strong>
      <span>Approved by</span><strong>{expense.approvedBy || '—'}</strong>
      <span>Financial Year</span><strong>{expense.financialYear || 'Unassigned'}</strong>
    </div>
    {canViewAudit && <AuditDetails record={expense} />}
    <EvidenceUploader moduleName={EVIDENCE_MODULES.EXPENSE} referenceId={expense.id} readOnly={!canEditEvidence} showAudit={canViewAudit} />
    {canReview && expense.status === 'Approved' && upiAddress && <div className="expense-payment-link">
      {hasUpiAddress
        ? <><a className="button button-quiet" href={upiPaymentUrl}><ArrowUpRight size={15} /> Open UPI payment app</a><small>Choose Google Pay if prompted.</small></>
        : <small>To prefill payment, enter a UPI ID. Search for {upiAddress} manually in Google Pay.</small>}
    </div>}
    {expense.status === 'Pending' && canReview && <div className="detail-actions"><button className="button button-quiet" onClick={onEdit} disabled={busy}>Edit request</button><button className="button button-quiet" onClick={() => onUpdate(expense, 'Rejected')} disabled={busy}>Reject</button><button className="button button-primary" onClick={() => onUpdate(expense, 'Approved')} disabled={busy}><Check size={16} /> Approve request</button></div>}
    {expense.status === 'Pending' && !canReview && !canViewAudit && <div className="detail-actions"><p>Your request is waiting for treasury review.</p></div>}
    {expense.status === 'Approved' && canReview && <div className="detail-actions"><button className="button button-primary" onClick={() => onUpdate(expense, 'Paid')} disabled={busy}><Check size={16} /> Mark as paid</button></div>}
    {canReview && <div className="detail-actions"><button className="button button-quiet button-danger" onClick={() => onDelete(expense)} disabled={busy}><Trash2 size={15} /> Delete request</button></div>}
  </div>;
}

export default App;