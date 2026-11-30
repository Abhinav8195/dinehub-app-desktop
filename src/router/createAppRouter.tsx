import { lazy, Suspense } from 'react'
import {
  createHashRouter,
  createBrowserRouter,
  Navigate,
  Outlet,
  type RouteObject,
} from 'react-router-dom'
import { AppLayout } from '@/components/layout/AppLayout'
import { AuthGuard } from '@/guards/AuthGuard'
import { useTrackPage } from '@/hooks/useTrackPage'
import { useAuth } from '@/hooks/useAuth'
import { SplashScreen } from '@/components/brand/SplashScreen'
import { RouteFallback } from '@/components/common/RouteFallback'
import LoginPage from '@/features/auth/LoginPage'
import PinLoginPage from '@/features/auth/PinLoginPage'
import ForgotPasswordPage from '@/features/auth/ForgotPasswordPage'
import { FeatureRouteGuard } from '@/guards/FeatureRouteGuard'
import type { RestaurantFeature } from '@/types/restaurant-features'
import { NoFeaturesEnabled } from '@/components/auth/FeatureAccessBoundary'

const ResetPasswordPage = lazy(() => import('@/features/auth/ResetPasswordPage'))
const AcceptInvitePage = lazy(() => import('@/features/auth/AcceptInvitePage'))
const RolesPage = lazy(() => import('@/features/auth/RolesPage'))
const TenantsAdminPage = lazy(() => import('@/features/auth/TenantsAdminPage'))
const SessionsPage = lazy(() => import('@/features/auth/SessionsPage'))
const AccountSettingsPage = lazy(() => import('@/features/auth/AccountSettingsPage'))
const OffersPage = lazy(() => import('@/features/offers/OffersPage'))
const DashboardPage = lazy(() => import('@/features/dashboard/DashboardPage'))
const POSPage = lazy(() => import('@/features/pos/POSPage'))
const OrdersPage = lazy(() => import('@/features/orders/OrdersPage'))
const TablesPage = lazy(() => import('@/features/tables/TablesPage'))
const WaiterCallsPage = lazy(() => import('@/features/waiter-calls/WaiterCallsPage'))
const QROrderingPage = lazy(() => import('@/features/qr-ordering/QROrderingPage'))
const KitchenSettingsPage = lazy(() => import('@/features/kitchen/KitchenSettingsPage'))
const KDScreen = lazy(() => import('@/features/kitchen/KDScreen'))
const MenuPage = lazy(() => import('@/features/menu/MenuPage'))
const ModifierManagementPage = lazy(() => import('@/features/menu/ModifierManagementPage'))
const ComboManagementPage = lazy(() => import('@/features/menu/ComboManagementPage'))
const InventoryPage = lazy(() => import('@/features/inventory/InventoryPage'))
const PurchasePage = lazy(() => import('@/features/purchase/PurchasePage'))
const CustomersPage = lazy(() => import('@/features/customers/CustomersPage'))
const EmployeesPage = lazy(() => import('@/features/employees/EmployeesPage'))
const AttendancePage = lazy(() => import('@/features/attendance/AttendancePage'))
const StaffPage = lazy(() => import('@/features/staff/StaffPage'))
const ReservationsPage = lazy(() => import('@/features/reservations/ReservationsPage'))
const ReportsPage = lazy(() => import('@/features/reports/ReportsPage'))
const CRMPage = lazy(() => import('@/features/crm/CRMPage'))
const AccountingPage = lazy(() => import('@/features/accounting/AccountingPage'))
const AnalyticsPage = lazy(() => import('@/features/analytics/AnalyticsPage'))
const NotificationsPage = lazy(() => import('@/features/notifications/NotificationsPage'))
const UsersManagementPage = lazy(() => import('@/features/users/UsersManagementPage'))
const SettingsPage = lazy(() => import('@/features/settings/SettingsPage'))
const SaaSPage = lazy(() => import('@/features/saas/SaaSPage'))
const AiAssistantPage = lazy(() =>
  import('@/features/ai/AiAssistantPage').then((m) => ({ default: m.AiAssistantPage })),
)

function LayoutWrapper() {
  useTrackPage()
  return (
    <Suspense fallback={<RouteFallback />}>
      <Outlet />
    </Suspense>
  )
}

function GuestGuard({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isInitialized, user } = useAuth()
  if (!isInitialized) {
    return <SplashScreen />
  }
  if (isAuthenticated && user) return <Navigate to="/app" replace />
  return <>{children}</>
}

const featurePage = (feature: RestaurantFeature, page: React.ReactNode, permission?: string) => (
  <FeatureRouteGuard feature={feature} permission={permission}>{page}</FeatureRouteGuard>
)

function buildRoutes(): RouteObject[] {
  return [
    { path: '/', element: <Navigate to="/app" replace /> },
    { path: '/login', element: <GuestGuard><LoginPage /></GuestGuard> },
    { path: '/pin-login', element: <GuestGuard><PinLoginPage /></GuestGuard> },
    { path: '/forgot-password', element: <GuestGuard><ForgotPasswordPage /></GuestGuard> },
    {
      path: '/reset-password',
      element: <Suspense fallback={<RouteFallback />}><ResetPasswordPage /></Suspense>,
    },
    {
      path: '/invites/accept',
      element: <Suspense fallback={<RouteFallback />}><AcceptInvitePage /></Suspense>,
    },
    {
      path: '/app',
      element: <AuthGuard><AppLayout /></AuthGuard>,
      children: [
        {
          element: <LayoutWrapper />,
          children: [
            { index: true, element: featurePage('DASHBOARD', <DashboardPage />, 'dashboard.view') },
            { path: 'pos', element: featurePage('POS', <POSPage />, 'pos.access') },
            { path: 'orders', element: featurePage('ORDERS', <OrdersPage />, 'orders.view') },
            { path: 'orders/sales', element: featurePage('ORDERS', <AnalyticsPage />, 'orders.view') },
            { path: 'tables', element: featurePage('TABLE_MANAGEMENT', <TablesPage />, 'tables.view') },
            { path: 'waiter-calls', element: featurePage('QR_ORDERING', <WaiterCallsPage />, 'qr.view') },
            { path: 'qr-ordering', element: featurePage('QR_ORDERING', <QROrderingPage />, 'qr.view') },
            { path: 'kitchen', element: featurePage('KOT_KITCHEN', <KDScreen />, 'kitchen.view') },
            { path: 'menu', element: featurePage('MENU_MANAGEMENT', <MenuPage />, 'menu.view') },
            { path: 'menu/categories', element: featurePage('MENU_CATEGORIES', <MenuPage />, 'menu.view') },
            { path: 'menu/items', element: featurePage('MENU_ITEMS', <MenuPage />, 'menu.view') },
            { path: 'menu/modifiers', element: featurePage('MODIFIERS', <ModifierManagementPage />, 'menu.view') },
            { path: 'menu/combos', element: featurePage('COMBOS', <ComboManagementPage />, 'menu.view') },
            { path: 'inventory', element: featurePage('INVENTORY_DASHBOARD', <InventoryPage />, 'inventory.view') },
            { path: 'inventory/items', element: featurePage('INVENTORY_ITEMS', <InventoryPage />, 'inventory.view') },
            { path: 'inventory/warehouse', element: featurePage('WAREHOUSES', <InventoryPage />, 'inventory.warehouse.manage') },
            { path: 'inventory/materials', element: featurePage('RAW_MATERIALS', <InventoryPage />, 'inventory.view') },
            { path: 'inventory/goods', element: featurePage('FINISHED_GOODS', <InventoryPage />, 'inventory.view') },
            { path: 'inventory/transfer', element: featurePage('STOCK_TRANSFER', <InventoryPage />, 'inventory.view') },
            { path: 'inventory/purchase', element: featurePage('PURCHASE_ORDERS', <InventoryPage />, 'inventory.purchase.view') },
            { path: 'inventory/suppliers', element: featurePage('SUPPLIERS', <InventoryPage />, 'inventory.purchase.view') },
            { path: 'inventory/alerts', element: featurePage('INVENTORY_ALERTS', <InventoryPage />, 'inventory.view') },
            { path: 'inventory/logs', element: featurePage('INVENTORY_LOGS', <InventoryPage />, 'inventory.view') },
            { path: 'purchase', element: featurePage('PURCHASE', <PurchasePage />, 'purchase.view') },
            { path: 'customers', element: featurePage('CUSTOMERS', <CustomersPage />, 'customers.view') },
            { path: 'offers', element: featurePage('CRM', <OffersPage />, 'crm.view') },
            { path: 'users', element: featurePage('USERS', <UsersManagementPage />, 'users.view') },
            { path: 'users/roles', element: featurePage('ROLES_PERMISSIONS', <UsersManagementPage />, 'roles.read') },
            { path: 'users/departments', element: featurePage('DEPARTMENTS', <UsersManagementPage />, 'departments.view') },
            { path: 'users/invites', element: featurePage('INVITATIONS', <UsersManagementPage />, 'users.invites.view') },
            { path: 'users/audit', element: featurePage('AUDIT_LOGS', <UsersManagementPage />, 'audit.view') },
            { path: 'employees', element: featurePage('EMPLOYEES', <EmployeesPage />, 'employees.view') },
            { path: 'employees/attendance', element: featurePage('ATTENDANCE', <AttendancePage />, 'attendance.view') },
            { path: 'staff', element: featurePage('STAFF_PERMISSIONS', <StaffPage />, 'staff.view') },
            { path: 'reservations', element: featurePage('RESERVATIONS', <ReservationsPage />, 'reservations.view') },
            { path: 'reports', element: featurePage('REPORTS', <ReportsPage />, 'reports.view') },
            { path: 'crm', element: featurePage('CRM', <CRMPage />, 'crm.view') },
            { path: 'accounting', element: featurePage('ACCOUNTING', <AccountingPage />, 'accounting.view') },
            { path: 'analytics', element: featurePage('ANALYTICS', <AnalyticsPage />, 'analytics.view') },
            { path: 'notifications', element: featurePage('NOTIFICATIONS', <NotificationsPage />, 'notifications.view') },
            { path: 'ai', element: <AiAssistantPage /> },
            { path: 'settings', element: featurePage('RESTAURANT_SETTINGS', <SettingsPage />, 'settings.view') },
            { path: 'settings/kitchen-output', element: featurePage('RESTAURANT_SETTINGS', <KitchenSettingsPage />, 'settings.view') },
            { path: 'account', element: featurePage('ACCOUNT', <AccountSettingsPage />) },
            { path: 'roles', element: featurePage('ROLES', <RolesPage />, 'roles.manage') },
            { path: 'sessions', element: featurePage('SESSIONS', <SessionsPage />, 'auth.sessions.read') },
            { path: 'admin/tenants', element: featurePage('SAAS_ADMIN', <TenantsAdminPage />) },
            { path: 'saas', element: featurePage('SUBSCRIPTION_PLANS', <SaaSPage />, 'settings.view') },
            { path: 'plans', element: featurePage('SUBSCRIPTION_PLANS', <SaaSPage />, 'settings.view') },
            { path: 'no-features', element: <NoFeaturesEnabled /> },
          ],
        },
      ],
    },
    { path: '*', element: <Navigate to="/app" replace /> },
  ]
}

export function createAppRouter() {
  const routes = buildRoutes()
  const webBase = import.meta.env.VITE_WEB_BASE
  if (webBase && webBase !== '/') {
    const basename = webBase.replace(/\/$/, '')
    return createBrowserRouter(routes, { basename })
  }
  return createHashRouter(routes)
}
