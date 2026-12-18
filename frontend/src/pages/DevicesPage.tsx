
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { useShop } from '../shops/ShopContext'
import { listCustomers, type Customer } from '../customers/customerApi'
import DeviceForm from '../devices/DeviceForm'
import {
  archiveDevice,
  createDevice,
  getDevice,
  listDevices,
  updateDevice,
  type Device,
  type DeviceInput,
} from '../devices/deviceApi'
import './CustomerPages.css'
import './DevicePages.css'

function DevicesPage({
  shopId,
  shopName,
}: {
  shopId: string
  shopName: string
}) {
  const { request } = useAuth()
  const { selectedShop } = useShop()
  const isTechnician = selectedShop?.role === 'TECHNICIAN'

  const [devices, setDevices] = useState<Device[]>([])
  const [customers, setCustomers] = useState<Customer[]>([])
  const [meta, setMeta] = useState({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
  })

  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(20)
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [customerId, setCustomerId] = useState('')

  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState('')
  const [creating, setCreating] = useState(false)

  const [selected, setSelected] = useState<Device | null>(null)
  const [editing, setEditing] = useState(false)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [busy, setBusy] = useState(false)
  const [refresh, setRefresh] = useState(0)

  const requestSeq = useRef(0)

  useEffect(() => {
    let live = true

    Promise.all([
      listCustomers(request, shopId, { page: 1, limit: 100 }),
      listDevices(request, shopId, {
        page,
        limit,
        search,
        customerId,
      }),
    ])
      .then(([customerResult, deviceResult]) => {
        if (!live) return

        setCustomers(customerResult.data.filter((customer) => customer.isActive))
        setDevices(deviceResult.data)
        setMeta(deviceResult.meta)
        setError('')
      })
      .catch((err) => {
        if (live) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load devices.',
          )
        }
      })
      .finally(() => {
        if (live) setLoading(false)
      })

    return () => {
      live = false
    }
  }, [request, shopId, page, limit, search, customerId, refresh])

  const customerNames = useMemo(
    () => new Map(customers.map((customer) => [customer.id, customer.name])),
    [customers],
  )

  function refreshList() {
    setLoading(true)
    setRefresh((value) => value + 1)
  }

  async function openDevice(id: string) {
    const sequence = ++requestSeq.current

    setSelected(null)
    setEditing(false)
    setDetailLoading(true)
    setDetailError('')

    try {
      const device = await getDevice(request, shopId, id)

      if (sequence === requestSeq.current) {
        setSelected(device)
      }
    } catch (err) {
      if (sequence === requestSeq.current) {
        setDetailError(
          err instanceof Error ? err.message : 'Unable to load device.',
        )
      }
    } finally {
      if (sequence === requestSeq.current) {
        setDetailLoading(false)
      }
    }
  }

  async function saveDevice(input: DeviceInput) {
    if (isTechnician) return

    if (selected) {
      await updateDevice(request, shopId, selected.id, input)
      await openDevice(selected.id)
      setEditing(false)
      setNotice('Device updated successfully.')
    } else {
      await createDevice(request, shopId, input)
      setCreating(false)
      setNotice('Device registered successfully.')
    }

    refreshList()
  }

  async function handleArchive() {
    if (isTechnician || !selected) return

    if (!window.confirm('Archive this device? It will be removed from the active list.')) {
      return
    }

    setBusy(true)

    try {
      await archiveDevice(request, shopId, selected.id)
      setNotice('Device archived successfully.')
      setSelected(null)
      setEditing(false)
      refreshList()
    } catch (err) {
      setDetailError(
        err instanceof Error ? err.message : 'Unable to archive device.',
      )
    } finally {
      setBusy(false)
    }
  }

  function closeDetails() {
    requestSeq.current += 1
    setSelected(null)
    setEditing(false)
    setDetailError('')
    setDetailLoading(false)
  }

  return (
    <main
      id="main"
      className="section-wrap features-section customer-page device-page"
    >
      <header className="device-page-header">
        <div>
          <span className="device-eyebrow">{shopName}</span>
          <h1>Devices</h1>
          <p>
            Keep customer devices organised and track the equipment
            registered with your repair shop.
          </p>
        </div>

        <nav aria-label="Device page navigation">
          <Link to="/app/dashboard">Dashboard</Link>
          <Link to="/app/shops">Switch shop</Link>
        </nav>
      </header>

      {notice && (
        <p className="device-notice" role="status">
          {notice}
        </p>
      )}

      <section className="device-toolbar" aria-label="Device filters">
        <div className="device-filter-group device-search-group">
          <label htmlFor="device-search">Search devices</label>
          <input
            id="device-search"
            type="search"
            maxLength={100}
            placeholder="Search brand, model or serial number..."
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setSearch(event.target.value.trim())
              setPage(1)
            }}
          />
        </div>

        <div className="device-filter-group">
          <label htmlFor="device-customer">Customer</label>
          <select
            id="device-customer"
            value={customerId}
            onChange={(event) => {
              setCustomerId(event.target.value)
              setPage(1)
            }}
          >
            <option value="">All customers</option>
            {customers.map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customer.name}
              </option>
            ))}
          </select>
        </div>

        <div className="device-filter-group device-limit-group">
          <label htmlFor="device-limit">Rows per page</label>
          <select
            id="device-limit"
            value={limit}
            onChange={(event) => {
              setLimit(Number(event.target.value))
              setPage(1)
            }}
          >
            {[20, 50, 100].map((number) => (
              <option key={number} value={number}>
                {number}
              </option>
            ))}
          </select>
        </div>

        <div className="device-filter-actions">
          <button
            type="button"
            className="device-clear-button"
            onClick={() => {
              setQuery('')
              setSearch('')
              setCustomerId('')
              setPage(1)
            }}
          >
            Clear filters
          </button>

          {!isTechnician && (
            <button
              type="button"
              className="device-primary-button"
              onClick={() => setCreating((value) => !value)}
            >
              {creating ? 'Close form' : '+ Register device'}
            </button>
          )}
        </div>
      </section>

      {creating && !isTechnician && (
        <section className="device-form-panel">
          <div className="device-panel-heading">
            <div>
              <span className="device-section-label">NEW REGISTRATION</span>
              <h2>Register a device</h2>
              <p>Add a customer device to your shop records.</p>
            </div>
          </div>

          <DeviceForm
            customers={customers}
            onSave={saveDevice}
            onCancel={() => setCreating(false)}
          />
        </section>
      )}

      {error && (
        <p className="auth-error" role="alert">
          {error}
        </p>
      )}

      {loading && (
        <p className="device-loading" aria-live="polite">
          Loading devices...
        </p>
      )}

      {!loading && !error && (
        <section className="device-results">
          <div className="device-results-heading">
            <div>
              <span className="device-section-label">DEVICE INVENTORY</span>
              <h2>Registered devices</h2>
            </div>

            <span className="device-count">
              {meta.total} active {meta.total === 1 ? 'device' : 'devices'}
            </span>
          </div>

          {devices.length === 0 ? (
            <div className="device-empty">
              <div className="device-empty-icon" aria-hidden="true">
                D
              </div>
              <h3>
                {search || customerId
                  ? 'No matching devices'
                  : 'No devices registered yet'}
              </h3>
              <p>
                {search || customerId
                  ? 'Try changing your search or filters.'
                  : 'Registered customer devices will appear here.'}
              </p>
            </div>
          ) : (
            <div className="device-list">
              {devices.map((device) => (
                <article className="device-card" key={device.id}>
                  <div className="device-card-icon" aria-hidden="true">
                    {device.type.charAt(0).toUpperCase()}
                  </div>

                  <div className="device-card-info">
                    <h3>
                      {device.brand || device.type}{' '}
                      {device.model || ''}
                    </h3>
                    <p className="device-card-customer">
                      {customerNames.get(device.customerId) ||
                        'Customer unavailable'}
                    </p>
                    <div className="device-card-meta">
                      <span>{device.type}</span>
                      <span>
                        {device.serialNumber || 'No serial number'}
                      </span>
                      <span>
                        Added {new Date(device.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="device-view-button"
                    onClick={() => void openDevice(device.id)}
                  >
                    View details <span aria-hidden="true">→</span>
                  </button>
                </article>
              ))}
            </div>
          )}

          <nav className="device-pagination" aria-label="Device pages">
            <button
              type="button"
              className="device-page-button"
              disabled={page <= 1}
              onClick={() => setPage((value) => value - 1)}
            >
              Previous
            </button>

            <span>
              Page {meta.page} of {Math.max(1, meta.totalPages)}
            </span>

            <button
              type="button"
              className="device-page-button"
              disabled={page >= meta.totalPages}
              onClick={() => setPage((value) => value + 1)}
            >
              Next
            </button>
          </nav>
        </section>
      )}

      {(detailLoading || selected || detailError) && (
        <section className="device-detail-panel">
          <div className="device-detail-header">
            <div>
              <span className="device-section-label">DEVICE INFORMATION</span>
              <h2>Device details</h2>
            </div>

            <button
              type="button"
              className="device-clear-button"
              onClick={closeDetails}
            >
              Close
            </button>
          </div>

          {detailLoading && (
            <p className="device-loading">Loading device details...</p>
          )}

          {detailError && (
            <p className="auth-error" role="alert">
              {detailError}
            </p>
          )}

          {selected && !editing && (
            <>
              <dl className="device-detail-grid">
                {[
                  ['Customer', customerNames.get(selected.customerId) || selected.customerId],
                  ['Device type', selected.type],
                  ['Brand', selected.brand],
                  ['Model', selected.model],
                  ['Serial number', selected.serialNumber],
                  ['Color', selected.color],
                  ['Description', selected.description],
                  ['Active', selected.isActive ? 'Yes' : 'No'],
                  ['Created', new Date(selected.createdAt).toLocaleString()],
                  ['Updated', new Date(selected.updatedAt).toLocaleString()],
                ].map(([label, value]) => (
                  <div className="device-detail-item" key={label}>
                    <dt>{label}</dt>
                    <dd>{value || '—'}</dd>
                  </div>
                ))}
              </dl>

              {!isTechnician && (
                <div className="device-detail-actions">
                  <button
                    type="button"
                    className="device-primary-button"
                    onClick={() => setEditing(true)}
                  >
                    Edit device
                  </button>

                  <button
                    type="button"
                    className="device-archive-button"
                    disabled={busy}
                    onClick={() => void handleArchive()}
                  >
                    {busy ? 'Archiving...' : 'Archive device'}
                  </button>
                </div>
              )}
            </>
          )}

          {selected && editing && !isTechnician && (
            <DeviceForm
              customers={customers}
              device={selected}
              onSave={saveDevice}
              onCancel={() => setEditing(false)}
            />
          )}
        </section>
      )}
    </main>
  )
}

export default DevicesPage
