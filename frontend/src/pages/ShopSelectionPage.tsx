import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useShop } from '../shops/ShopContext'
import './ShopPages.css'

function ShopSelectionPage() {
  const { shops, selectedShopId, status, error, refresh, selectShop } = useShop()
  const navigate = useNavigate()
  const [selectionError, setSelectionError] = useState<string | null>(null)

  function handleSelect(shopId: string) {
    setSelectionError(null)
    try {
      selectShop(shopId)
      navigate('/app/dashboard')
    } catch (caught: unknown) {
      setSelectionError(caught instanceof Error ? caught.message : 'Unable to select this shop.')
    }
  }

  return (
    <main id="main" className="section-wrap features-section shop-page">
      <div className="shop-page-heading">
        <div>
          <span className="eyebrow">YOUR REPAIRLEDGER WORKSPACE</span>
          <h1>Select a shop</h1>
          <p>Choose an active shop to continue.</p>
        </div>
        <Link className="button button-primary" to="/app/shops/new">Create New Shop</Link>
      </div>

      {(selectionError || (status === 'error' && error)) && (
        <p className="auth-error" role="alert">{selectionError ?? error}</p>
      )}

      {(status === 'idle' || status === 'loading') && (
        <p className="shop-state" aria-live="polite">Loading your shops…</p>
      )}

      {status === 'error' && (
        <button className="auth-submit" type="button" onClick={() => void refresh().catch(() => undefined)}>
          Try again
        </button>
      )}

      {status === 'ready' && shops.length === 0 && (
        <section className="shop-empty">
          <h2>No shops yet</h2>
          <p>Create a shop to start using RepairLedger.</p>
          <Link className="button button-primary" to="/app/shops/new">Create your first shop</Link>
        </section>
      )}

      {status === 'ready' && shops.length > 0 && (
        <div className="shop-list">
          {shops.map((shop) => (
            <article className={`shop-card${shop.isActive ? '' : ' shop-card-inactive'}`} key={shop.id}>
              <div className="shop-card-heading">
                <div>
                  <h2>{shop.name}</h2>
                  <p className="shop-slug">{shop.slug}</p>
                </div>
                <span className={`shop-status${shop.isActive ? '' : ' shop-status-inactive'}`}>
                  {shop.isActive ? 'Active' : 'Inactive'}
                </span>
              </div>
              <p className="shop-role">Your role: <strong>{shop.role}</strong></p>
              {(shop.email || shop.phone || shop.address) && (
                <dl className="shop-contact">
                  {shop.email && <div><dt>Email</dt><dd>{shop.email}</dd></div>}
                  {shop.phone && <div><dt>Phone</dt><dd>{shop.phone}</dd></div>}
                  {shop.address && <div><dt>Address</dt><dd>{shop.address}</dd></div>}
                </dl>
              )}
              <button
                className="auth-submit"
                type="button"
                disabled={!shop.isActive}
                aria-pressed={selectedShopId === shop.id}
                onClick={() => handleSelect(shop.id)}
              >
                {!shop.isActive ? 'Unavailable' : selectedShopId === shop.id ? 'Continue with this shop' : 'Select shop'}
              </button>
            </article>
          ))}
        </div>
      )}
    </main>
  )
}

export default ShopSelectionPage
