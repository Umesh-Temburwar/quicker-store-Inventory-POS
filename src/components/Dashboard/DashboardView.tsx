import React, { Suspense } from 'react';
import { PeriodFilter } from './PeriodFilter';
import { MetricsOverview } from './MetricsOverview';
import { Skeleton } from '../ui/Skeleton';
import { BestSellersWidget } from './BestSellersWidget';
import { OwnerAdminCounterWidget } from './OwnerAdminCounterWidget';
import { MyPlanCard } from './MyPlanCard';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import { getEffectiveUserAccess, canAccessView } from '../../lib/permissions';
import { 
  ShoppingCart, 
  Truck, 
  Plus, 
  BookOpen,
  Headset
} from 'lucide-react';

const SalesProfitChart = React.lazy(() =>
  import('./SalesProfitChart').then((m) => ({ default: m.SalesProfitChart }))
);
const PaymentBreakdownChart = React.lazy(() =>
  import('./PaymentBreakdownChart').then((m) => ({ default: m.PaymentBreakdownChart }))
);

interface DashboardViewProps {
  onOpenAddProduct: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ onOpenAddProduct }) => {
  const { setActiveView } = useStore();
  const { user, role, workerProfile } = useAuth();
  const userAccess = getEffectiveUserAccess(role, workerProfile);

  const { greeting, formattedDate } = React.useMemo(() => {
    const hour = new Date().getHours();
    const g = hour < 12 ? 'Good Morning' : hour < 17 ? 'Good Afternoon' : 'Good Evening';
    const d = new Date().toLocaleDateString('en-IN', {
      weekday: 'long',
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
    return { greeting: g, formattedDate: d };
  }, []);

  const userName =
    typeof user?.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()
      ? user.user_metadata.full_name.trim().split(' ')[0]
      : role === 'Owner'
      ? 'Owner'
      : 'Admin';

  const quickActions = [
    ...(canAccessView('pos', userAccess)
      ? [{
          id: 'new-sale',
          label: 'New Sale (POS)',
          icon: ShoppingCart,
          isPrimary: true,
          action: () => setActiveView('pos')
        }]
      : []),
    ...(canAccessView('purchases', userAccess)
      ? [{
          id: 'add-stock',
          label: 'Add Stock',
          icon: Truck,
          isPrimary: false,
          action: () => setActiveView('purchases')
        }]
      : []),
    ...(userAccess.hasOwnerUiAccess || userAccess.permissions.inventory_edit
      ? [{
          id: 'add-product',
          label: 'Add Product',
          icon: Plus,
          isPrimary: false,
          action: onOpenAddProduct
        }]
      : []),
    ...(canAccessView('udhar', userAccess)
      ? [{
          id: 'khata',
          label: 'Khata',
          icon: BookOpen,
          isPrimary: false,
          action: () => setActiveView('udhar')
        }]
      : []),
    ...(canAccessView('support', userAccess)
      ? [{
          id: 'support',
          label: 'Support',
          icon: Headset,
          isPrimary: false,
          action: () => setActiveView('support')
        }]
      : [])
  ];

  return (
    <div className="space-y-4 max-w-7xl mx-auto pb-28 lg:pb-8">

      {/* 1. STICKY TOP BAR: Period Pills Row (Auto-scrolled, non-clipped) */}
      <PeriodFilter />

      {/* 2. GREETING + QUICK ACTIONS */}
      <div className="space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-0.5 px-0.5">
          <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight">
            {greeting}, {userName}
          </h2>
          <span className="text-xs text-slate-500 dark:text-[#8FA69C] font-medium">
            {formattedDate}
          </span>
        </div>

        {/* Equal Quick Action Tiles */}
        {quickActions.length > 0 && (
          <div className={`grid gap-2 sm:gap-3 ${quickActions.length === 1 ? 'grid-cols-1' : quickActions.length === 2 ? 'grid-cols-2' : quickActions.length === 3 ? 'grid-cols-3' : 'grid-cols-4'}`}>
          {quickActions.map((qa) => {
            const Icon = qa.icon;
            return (
              <button
                key={qa.id}
                type="button"
                onClick={qa.action}
                className={`min-h-[64px] sm:min-h-[72px] flex flex-col items-center justify-center p-2 rounded-2xl transition-all active:scale-95 cursor-pointer text-center ${
                  qa.isPrimary
                    ? 'bg-emerald-700 hover:bg-emerald-800 text-white shadow-xs'
                    : 'bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/40 text-emerald-900 dark:text-emerald-200 border border-emerald-200/80 dark:border-emerald-800/40'
                }`}
              >
                <Icon className={`w-5 h-5 mb-1 ${qa.isPrimary ? 'text-white' : 'text-emerald-700 dark:text-emerald-400'}`} />
                <span className="text-[10px] sm:text-xs font-bold leading-tight line-clamp-1">
                  {qa.label}
                </span>
              </button>
            );
          })}
          </div>
        )}
      </div>

      {/* 3, 4, 5. HERO CARD (Net Profit), KPI GRID (2 columns, 6 cards), ATTENTION CARD */}
      <MetricsOverview />

      {/* 6. OWNER CONTROL CENTER (Strictly visible to Shop Owner accounts only) */}
      {userAccess.hasOwnerUiAccess && <OwnerAdminCounterWidget />}

      {/* 7. MY PLAN (Owner-only SaaS subscription status + upgrade) */}
      {userAccess.hasOwnerUiAccess && <MyPlanCard />}

      {/* 8. Analytical Visuals: Sales Trend & Payment Breakdown */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-3 sm:gap-4">
        <div className="xl:col-span-2">
          <Suspense fallback={<Skeleton className="h-72 w-full rounded-2xl" />}>
            <SalesProfitChart />
          </Suspense>
        </div>
        <div className="xl:col-span-1">
          <Suspense fallback={<Skeleton className="h-72 w-full rounded-2xl" />}>
            <PaymentBreakdownChart />
          </Suspense>
        </div>
      </div>

      {/* Operational Widgets: Best Sellers */}
      <div>
        <BestSellersWidget />
      </div>

    </div>
  );
};
