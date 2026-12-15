import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import DashboardLayout from './layouts/DashboardLayout.tsx';
import AnalyticsPage from './pages/AnalyticsPage.tsx';
import CampaignsPage from './pages/CampaignsPage.tsx';
import CustomerDetailPage from './pages/CustomerDetailPage.tsx';
import CustomersPage from './pages/CustomersPage.tsx';
import DataManagementPage from './pages/DataManagementPage.tsx';
import ForecastingPage from './pages/ForecastingPage.tsx';
import InventoryPage from './pages/InventoryPage.tsx';
import OverviewPage from './pages/OverviewPage.tsx';
import ProductDetailPage from './pages/ProductDetailPage.tsx';
import ProductsPage from './pages/ProductsPage.tsx';
import RecommendationsPage from './pages/RecommendationsPage.tsx';
import SettingsPage from './pages/SettingsPage.tsx';

function AuthGate() {
  const { firebaseUser, loading, error, signIn } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-sm w-full text-center space-y-3">
          <div className="w-10 h-10 rounded-lg bg-indigo-600 text-white font-display font-bold flex items-center justify-center mx-auto">
            SR
          </div>
          <div className="text-sm font-medium text-slate-900">Initializing SmartRetail AI...</div>
          <div className="text-xs text-slate-500">Connecting workspace and synchronizing session</div>
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-md w-full space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-indigo-600 text-white font-display font-bold flex items-center justify-center">
              SR
            </div>
            <div>
              <h1 className="text-xl font-display font-bold text-slate-900">SmartRetail AI</h1>
              <p className="text-xs text-slate-500">Promotion & Inventory Alignment Planner</p>
            </div>
          </div>

          <div className="space-y-2 text-sm text-slate-600">
            <p>
              Sign in with your Google account to access customer segmentation, Random Forest demand forecasting,
              Apriori product affinity, and constraint-verified promotion optimization.
            </p>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-xs px-3 py-2 rounded-lg">
              {error}
            </div>
          )}

          <button
            type="button"
            onClick={signIn}
            className="w-full py-2.5 px-4 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors"
          >
            Sign in with Google
          </button>
        </div>
      </div>
    );
  }

  return (
    <Routes>
      <Route element={<DashboardLayout />}>
        <Route path="/" element={<OverviewPage />} />
        <Route path="/customers" element={<CustomersPage />} />
        <Route path="/customers/:id" element={<CustomerDetailPage />} />
        <Route path="/products" element={<ProductsPage />} />
        <Route path="/products/:id" element={<ProductDetailPage />} />
        <Route path="/inventory" element={<InventoryPage />} />
        <Route path="/forecasting" element={<ForecastingPage />} />
        <Route path="/recommendations" element={<RecommendationsPage />} />
        <Route path="/campaigns" element={<CampaignsPage />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="/data" element={<DataManagementPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AuthGate />
      </AuthProvider>
    </BrowserRouter>
  );
}
