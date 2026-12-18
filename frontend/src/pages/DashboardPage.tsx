
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { useShop } from '../shops/ShopContext'
import './DashboardPage.css'

function DashboardPage() {
  const { user, logout } = useAuth()
  const { selectedShop } = useShop()
  const navigate = useNavigate()

  function handleLogout() {
    logout()
    navigate('/login', { replace: true })
  }

  const modules = [
    {
      title: 'Customers',
      description: 'Manage customer information and contact details.',
      path: '/app/customers',
      icon: 'C',
    },
    {
      title: 'Devices',
      description: 'Keep track of customer devices and equipment.',
      path: '/app/devices',
      icon: 'D',
    },
    {
      title: 'Repairs',
      description: 'Manage repair jobs, diagnosis and progress.',
      path: '/app/repairs',
      icon: 'R',
    },
    {
      title: 'Estimates',
      description: 'Prepare repair estimates and manage approvals.',
      path: '/app/estimates',
      icon: 'E',
    },
    {
      title: 'Invoices',
      description: 'View invoices and payment information.',
      path: '/app/invoices',
      icon: 'I',
    },
  ]

  return (
    <main id="main" className="dashboard-page">
      <header className="dashboard-topbar">
        <span className="dashboard-brand">REPAIRLEDGER</span>

        <button
          className="dashboard-logout"
          type="button"
          onClick={handleLogout}
        >
          Log out
        </button>
      </header>

      <section className="dashboard-welcome">
        <span className="dashboard-eyebrow">REPAIR SHOP WORKSPACE</span>

        <h1>Welcome to {selectedShop?.name}</h1>

        <p>
          Manage your repair operations, customers and invoices
          from one place.
        </p>

        <div className="dashboard-user">
          <div className="dashboard-avatar" aria-hidden="true">
            {user?.name?.charAt(0)?.toUpperCase() || 'U'}
          </div>

          <div>
            <strong>{user?.name}</strong>
            <small>{user?.email}</small>
          </div>
        </div>
      </section>

      <section aria-labelledby="dashboard-modules-heading">
        <div className="dashboard-section-heading">
          <div>
            <h2 id="dashboard-modules-heading">Workspace</h2>
            <p>Choose a section to continue your work.</p>
          </div>
        </div>

        <nav className="dashboard-module-grid" aria-label="Workspace navigation">
          {modules.map((module) => (
            <Link
              className="dashboard-module"
              to={module.path}
              key={module.path}
            >
              <div className="dashboard-module-top">
                <span className="dashboard-module-icon" aria-hidden="true">
                  {module.icon}
                </span>
                <span className="dashboard-module-arrow" aria-hidden="true">
                  →
                </span>
              </div>

              <div>
                <h3>{module.title}</h3>
                <p>{module.description}</p>
              </div>
            </Link>
          ))}
        </nav>
      </section>

      <footer className="dashboard-footer">
        <p>
          Signed in as <strong>{selectedShop?.role}</strong>
        </p>

        <Link className="dashboard-switch" to="/app/shops">
          Switch shop →
        </Link>
      </footer>
    </main>
  )
}

export default DashboardPage
