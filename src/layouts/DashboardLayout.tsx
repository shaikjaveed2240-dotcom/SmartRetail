import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  Boxes,
  Database,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Package,
  Search,
  Settings,
  Sparkles,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../services/api.ts';

interface SearchResult {
  type: 'product' | 'customer';
  id: number;
  title: string;
  subtitle: string;
}

interface AlertItem {
  productId: number;
  productName: string;
  alertType: string;
  severity: string;
  message: string;
}

const NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/customers', label: 'Customers', icon: Users },
  { to: '/products', label: 'Products', icon: Package },
  { to: '/inventory', label: 'Inventory', icon: Boxes },
  { to: '/forecasting', label: 'Demand Forecasting', icon: TrendingUp },
  { to: '/recommendations', label: 'AI Recommendations', icon: Sparkles },
  { to: '/campaigns', label: 'Campaign Management', icon: Megaphone },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/data', label: 'Data Management', icon: Database },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export default function DashboardLayout() {
  const { appUser, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [alertsOpen, setAlertsOpen] = useState(false);

  const todayFormatted = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date());

  const currentNav = NAV_ITEMS.find((n) =>
    n.to === '/' ? location.pathname === '/' : location.pathname.startsWith(n.to),
  );

  useEffect(() => {
    let active = true;
    api
      .get<{ alerts: AlertItem[] }>('/inventory/alerts')
      .then((res) => {
        if (active) setAlerts(res.data.alerts.slice(0, 8));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [location.pathname]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const [prodRes, custRes] = await Promise.all([
          api.get<{ products: Array<{ id: number; name: string; sku: string; categoryName: string }> }>(
            `/products?search=${encodeURIComponent(q)}`,
          ),
          api.get<{ customers: Array<{ id: number; name: string; externalId: string; segmentName: string }> }>(
            `/customers?search=${encodeURIComponent(q)}`,
          ),
        ]);
        const merged: SearchResult[] = [
          ...prodRes.data.products.slice(0, 4).map((p) => ({
            type: 'product' as const,
            id: p.id,
            title: p.name,
            subtitle: `${p.sku} · ${p.categoryName}`,
          })),
          ...custRes.data.customers.slice(0, 4).map((c) => ({
            type: 'customer' as const,
            id: c.id,
            title: c.name,
            subtitle: `${c.externalId} · ${c.segmentName}`,
          })),
        ];
        setSearchResults(merged);
        setSearchOpen(true);
      } catch {
        setSearchResults([]);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const handleSelectResult = (item: SearchResult) => {
    setSearchOpen(false);
    setSearchQuery('');
    navigate(item.type === 'product' ? `/products/${item.id}` : `/customers/${item.id}`);
  };

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Mobile Sidebar Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Persistent Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-64 shrink-0 bg-white border-r border-slate-200 flex flex-col transition-transform duration-200 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center text-white font-display font-bold text-sm">
              SR
            </div>
            <div className="leading-tight">
              <div className="font-display font-bold text-sm text-slate-900 whitespace-nowrap">
                SmartRetail AI
              </div>
              <div className="text-[11px] text-slate-500 whitespace-nowrap">
                Promotion & Inventory
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="lg:hidden p-1.5 rounded-md text-slate-500 hover:bg-slate-100"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-indigo-50 text-indigo-700'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200">
          <div className="text-xs text-slate-500 truncate mb-2">
            Signed in as {appUser?.name ?? appUser?.email ?? 'Planner'}
          </div>
          <button
            type="button"
            onClick={signOut}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Navigation Bar */}
        <header className="sticky top-0 z-20 h-16 bg-white border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm text-slate-500 whitespace-nowrap shrink-0">
              <span className="font-display font-semibold text-slate-900">
                {currentNav?.label ?? 'Workspace'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="hidden sm:inline tabular-nums">{todayFormatted}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Global Search */}
            <div className="relative w-44 sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => searchResults.length > 0 && setSearchOpen(true)}
                onBlur={() => setTimeout(() => setSearchOpen(false), 180)}
                placeholder="Search products or customers..."
                className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              />
              {searchOpen && searchResults.length > 0 && (
                <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-lg shadow-lg py-1 z-50">
                  {searchResults.map((res) => (
                    <button
                      key={`${res.type}-${res.id}`}
                      type="button"
                      onMouseDown={() => handleSelectResult(res)}
                      className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 truncate">{res.title}</div>
                        <div className="text-xs text-slate-500 truncate">{res.subtitle}</div>
                      </div>
                      <span className="text-xs text-indigo-600 font-medium shrink-0 capitalize">
                        {res.type}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Alerts Notification Popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setAlertsOpen((v) => !v)}
                className="relative p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors"
                aria-label="View inventory and promotion alerts"
              >
                <Bell className="w-4 h-4" />
                {alerts.length > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-red-600 text-white text-[10px] font-mono flex items-center justify-center tabular-nums">
                    {alerts.length}
                  </span>
                )}
              </button>
              {alertsOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-lg p-3 z-50">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
                    <span className="text-sm font-semibold text-slate-900">Inventory Risk Alerts</span>
                    <button
                      type="button"
                      onClick={() => {
                        setAlertsOpen(false);
                        navigate('/inventory');
                      }}
                      className="text-xs font-medium text-indigo-600 hover:underline"
                    >
                      View all
                    </button>
                  </div>
                  {alerts.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4 text-center">No active inventory alerts.</p>
                  ) : (
                    <div className="space-y-2 max-h-72 overflow-y-auto">
                      {alerts.map((a) => (
                        <button
                          key={a.productId}
                          type="button"
                          onClick={() => {
                            setAlertsOpen(false);
                            navigate(`/products/${a.productId}`);
                          }}
                          className="w-full text-left p-2 rounded-lg hover:bg-slate-50 border border-slate-100"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs font-medium">
                            <span className="text-slate-900 truncate">{a.productName}</span>
                            <span
                              className={
                                a.severity === 'Critical'
                                  ? 'text-red-600'
                                  : a.severity === 'Warning'
                                    ? 'text-amber-600'
                                    : 'text-emerald-600'
                              }
                            >
                              {a.alertType}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">{a.message}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* User Profile */}
            <div className="hidden md:flex items-center gap-2.5 pl-2 border-l border-slate-200">
              <div className="w-8 h-8 rounded-full bg-indigo-100 text-indigo-700 font-display font-semibold text-xs flex items-center justify-center">
                {(appUser?.name ?? appUser?.email ?? 'RP').slice(0, 2).toUpperCase()}
              </div>
              <div className="text-xs leading-tight max-w-36">
                <div className="font-medium text-slate-900 truncate">
                  {appUser?.name ?? 'Retail Planner'}
                </div>
                <div className="text-slate-500 truncate">{appUser?.role ?? 'Analyst'}</div>
              </div>
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 p-4 lg:p-8 max-w-[1440px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
