import { Link, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import type { ReactNode } from 'react'
import { useAuth } from './auth/AuthContext'
import { ShopProvider, useShop } from './shops/ShopContext'
import CreateShopPage from './pages/CreateShopPage'
import CustomersPage from './pages/CustomersPage'
import DevicesPage from './pages/DevicesPage'
import RepairsPage from './pages/RepairsPage'
import EstimatesPage from './pages/EstimatesPage'
import EstimateApprovalPage from './pages/EstimateApprovalPage'
import DashboardPage from './pages/DashboardPage'
import LandingPage from './pages/LandingPage'
import LoginPage from './pages/LoginPage'
import RegisterPage from './pages/RegisterPage'
import ShopSelectionPage from './pages/ShopSelectionPage'
import InvoicesPage from './pages/InvoicesPage'
import TrackingPage from './pages/TrackingPage'

function AuthLoading({ message = 'Restoring your session…' }: { message?: string }) {
  return <main className="section-wrap features-section" aria-live="polite">{message}</main>
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { status, sessionError } = useAuth()

  if (status === 'loading') return <AuthLoading />
  if (status === 'error') {
    return (
      <main className="section-wrap features-section" role="alert">
        <p>{sessionError ?? 'Unable to restore your session.'}</p>
        <Link to="/login">Continue to login</Link>
      </main>
    )
  }
  if (status !== 'authenticated') return <Navigate to="/login" replace />
  return children
}

function ProtectedDashboard() {
  const { status, error, selectedShop, refresh } = useShop()

  if (status === 'idle' || status === 'loading') return <AuthLoading message="Loading your shops…" />
  if (status === 'error') {
    return (
      <main className="section-wrap features-section" role="alert">
        <p>{error ?? 'Unable to load your shops.'}</p>
        <button className="auth-submit" type="button" onClick={() => void refresh().catch(() => undefined)}>
          Try again
        </button>
        {' '}
        <Link to="/app/shops">Shop selection</Link>
      </main>
    )
  }
  if (!selectedShop) return <Navigate to="/app/shops" replace />
  return <DashboardPage />
}

function ProtectedCustomers() {
  const { status, error, selectedShop, refresh } = useShop()

  if (status === 'idle' || status === 'loading') return <AuthLoading message="Loading your shops…" />
  if (status === 'error') {
    return (
      <main className="section-wrap features-section" role="alert">
        <p>{error ?? 'Unable to load your shops.'}</p>
        <button className="auth-submit" type="button" onClick={() => void refresh().catch(() => undefined)}>
          Try again
        </button>
        {' '}
        <Link to="/app/shops">Shop selection</Link>
      </main>
    )
  }
  if (!selectedShop) return <Navigate to="/app/shops" replace />
  return <CustomersPage key={selectedShop.id} shopId={selectedShop.id} shopName={selectedShop.name} />
}

function ProtectedDevices() {
  const { status, error, selectedShop, refresh } = useShop()
  if (status === 'idle' || status === 'loading') return <AuthLoading message="Loading your shops…" />
  if (status === 'error') return <main className="section-wrap features-section" role="alert"><p>{error ?? 'Unable to load your shops.'}</p><button className="auth-submit" type="button" onClick={() => void refresh().catch(() => undefined)}>Try again</button> <Link to="/app/shops">Shop selection</Link></main>
  if (!selectedShop) return <Navigate to="/app/shops" replace />
  return <DevicesPage key={selectedShop.id} shopId={selectedShop.id} shopName={selectedShop.name} />
}

function ProtectedRepairs() {
  const { status, error, selectedShop, refresh } = useShop()
  if (status === 'idle' || status === 'loading') return <AuthLoading message="Loading your shops…" />
  if (status === 'error') return <main className="section-wrap features-section" role="alert"><p>{error ?? 'Unable to load your shops.'}</p><button className="auth-submit" type="button" onClick={() => void refresh().catch(() => undefined)}>Try again</button> <Link to="/app/shops">Shop selection</Link></main>
  if (!selectedShop) return <Navigate to="/app/shops" replace />
  return <RepairsPage key={selectedShop.id} shopId={selectedShop.id} shopName={selectedShop.name} />
}

function ProtectedEstimates() {
  const { status, error, selectedShop, refresh } = useShop()
  if (status === 'idle' || status === 'loading') return <AuthLoading message="Loading your shops…" />
  if (status === 'error') return <main className="section-wrap features-section" role="alert"><p>{error ?? 'Unable to load your shops.'}</p><button className="auth-submit" type="button" onClick={() => void refresh().catch(() => undefined)}>Try again</button> <Link to="/app/shops">Shop selection</Link></main>
  if (!selectedShop) return <Navigate to="/app/shops" replace />
  return <EstimatesPage key={selectedShop.id} shopId={selectedShop.id} shopName={selectedShop.name} />
}

function ProtectedInvoices() {
  const { status, error, selectedShop, refresh } = useShop()
  const { invoiceId } = useParams()
  if (status === 'idle' || status === 'loading') return <AuthLoading message="Loading your shops…" />
  if (status === 'error') return <main className="section-wrap features-section" role="alert"><p>{error ?? 'Unable to load your shops.'}</p><button className="auth-submit" type="button" onClick={() => void refresh().catch(() => undefined)}>Try again</button> <Link to="/app/shops">Shop selection</Link></main>
  if (!selectedShop) return <Navigate to="/app/shops" replace />
  return <InvoicesPage key={`${selectedShop.id}:${invoiceId ?? 'list'}`} shopId={selectedShop.id} shopName={selectedShop.name} invoiceId={invoiceId} />
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/app/shops" element={<RequireAuth><ShopSelectionPage /></RequireAuth>} />
      <Route path="/app/shops/new" element={<RequireAuth><CreateShopPage /></RequireAuth>} />
      <Route path="/app/dashboard" element={<RequireAuth><ProtectedDashboard /></RequireAuth>} />
      <Route path="/app/customers" element={<RequireAuth><ProtectedCustomers /></RequireAuth>} />
      <Route path="/app/devices" element={<RequireAuth><ProtectedDevices /></RequireAuth>} />
      <Route path="/app/repairs" element={<RequireAuth><ProtectedRepairs /></RequireAuth>} />
      <Route path="/app/estimates" element={<RequireAuth><ProtectedEstimates /></RequireAuth>} />
      <Route path="/app/invoices" element={<RequireAuth><ProtectedInvoices /></RequireAuth>} />
      <Route path="/app/invoices/:invoiceId" element={<RequireAuth><ProtectedInvoices /></RequireAuth>} />
      <Route path="/estimate-approval/:token" element={<EstimateApprovalPage />} />
      <Route path="/track" element={<TrackingPage />} />
    </Routes>
  )
}

function App() {
  const { status, user } = useAuth()
  const { pathname } = useLocation()
  const providerKey = status === 'authenticated' ? `user-${user?.id ?? 'unknown'}` : status
  const routes = <AppRoutes />

  if (pathname === '/track' || pathname === '/track/') return routes
  return (
    <ShopProvider key={providerKey}>
      {routes}
    </ShopProvider>
  )
}

export default App
