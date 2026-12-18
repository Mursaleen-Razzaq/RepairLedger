
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { useShop } from '../shops/ShopContext'
import { listCustomers, type Customer } from '../customers/customerApi'
import { listDevices, type Device } from '../devices/deviceApi'
import RepairForm from '../repairs/RepairForm'
import DiagnosisPanel from '../repairs/DiagnosisPanel'
import TrackingLinkPanel from '../repairs/TrackingLinkPanel'
import {
  cancelRepair,
  createRepair,
  generateTrackingLink,
  getRepair,
  listRepairs,
  nextStatuses,
  repairStatuses,
  setRepairStatus,
  updateRepair,
  type Repair,
  type RepairDiagnosis,
  type RepairInput,
  type RepairStatus,
} from '../repairs/repairApi'
import './CustomerPages.css'
import './RepairPages.css'

function technicianNames(diagnosis: Repair['diagnosis']): string[] {
  const records: RepairDiagnosis[] = Array.isArray(diagnosis)
    ? diagnosis
    : diagnosis
      ? [diagnosis]
      : []

  return records.flatMap(record =>
    record.technician ? [record.technician.name] : [],
  )
}

function formatDate(value?: string | null): string {
  if (!value) return '—'

  const date = new Date(value)

  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString()
}

function formatStatus(status: string): string {
  return status.replaceAll('_', ' ')
}

function RepairsPage({
  shopId,
  shopName,
}: {
  shopId: string
  shopName: string
}) {
  const { request } = useAuth()
  const { selectedShop } = useShop()
  const isTechnician = selectedShop?.role === 'TECHNICIAN'

  const [rows, setRows] = useState<Repair[]>([])
  const [customers, setCustomers] = useState<Customer[]>([])
  const [devices, setDevices] = useState<Device[]>([])
  const [meta, setMeta] = useState({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
  })

  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(20)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [customerId, setCustomerId] = useState('')
  const [deviceId, setDeviceId] = useState('')

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [creating, setCreating] = useState(false)

  const [selected, setSelected] = useState<Repair | null>(null)
  const [editing, setEditing] = useState(false)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [busy, setBusy] = useState(false)

  const requestSequence = useRef(0)

  useEffect(() => {
    let live = true

    Promise.all([
      listCustomers(request, shopId, { page: 1, limit: 100 }),
      listDevices(request, shopId, {
        page: 1,
        limit: 100,
        search: '',
        customerId: '',
      }),
      listRepairs(request, shopId, {
        page,
        limit,
        search,
        status,
        customerId,
        deviceId,
      }),
    ])
      .then(([customerResult, deviceResult, repairResult]) => {
        if (!live) return

        setCustomers(customerResult.data.filter(customer => customer.isActive))
        setDevices(deviceResult.data.filter(device => device.isActive))
        setRows(repairResult.data)
        setMeta(repairResult.meta)
        setError('')
      })
      .catch(error => {
        if (live) {
          setError(
            error instanceof Error
              ? error.message
              : 'Unable to load repairs.',
          )
        }
      })
      .finally(() => {
        if (live) setLoading(false)
      })

    return () => {
      live = false
    }
  }, [
    request,
    shopId,
    page,
    limit,
    search,
    status,
    customerId,
    deviceId,
    refresh,
  ])

  const customerNames = useMemo(
    () => new Map(customers.map(customer => [customer.id, customer.name])),
    [customers],
  )

  function reload() {
    setLoading(true)
    setRefresh(value => value + 1)
  }

  async function openRepair(id: string) {
    const sequence = ++requestSequence.current

    setSelected(null)
    setEditing(false)
    setDetailLoading(true)
    setDetailError('')

    try {
      const repair = await getRepair(request, shopId, id)

      if (sequence === requestSequence.current) {
        setSelected(repair)
      }
    } catch (error) {
      if (sequence === requestSequence.current) {
        setDetailError(
          error instanceof Error
            ? error.message
            : 'Unable to load repair.',
        )
      }
    } finally {
      if (sequence === requestSequence.current) {
        setDetailLoading(false)
      }
    }
  }

  async function saveRepair(input: RepairInput) {
    if (selected) {
      await updateRepair(request, shopId, selected.id, input)
      await openRepair(selected.id)
      setEditing(false)
      setNotice('Repair updated successfully.')
    } else {
      await createRepair(request, shopId, input)
      setCreating(false)
      setNotice('Repair ticket created successfully.')
    }

    reload()
  }

  async function changeStatus(nextStatus: RepairStatus) {
    if (!selected || isTechnician) return

    if (
      nextStatus === 'CANCELLED' &&
      !window.confirm(
        'Cancel this repair ticket? The record will remain in repair history.',
      )
    ) {
      return
    }

    setBusy(true)
    setDetailError('')

    try {
      const result =
        nextStatus === 'CANCELLED'
          ? await cancelRepair(request, shopId, selected.id)
          : await setRepairStatus(
              request,
              shopId,
              selected.id,
              nextStatus,
            )

      setSelected(result)
      setNotice(
        nextStatus === 'CANCELLED'
          ? 'Repair cancelled successfully.'
          : `Status changed to ${formatStatus(nextStatus)}.`,
      )

      reload()
    } catch (error) {
      setDetailError(
        error instanceof Error
          ? error.message
          : 'Unable to update repair status.',
      )
    } finally {
      setBusy(false)
    }
  }

  function closeDetails() {
    requestSequence.current += 1
    setSelected(null)
    setEditing(false)
    setDetailError('')
  }

  return (
    <main id="main" className="section-wrap features-section customer-page repair-page">
      <header className="repair-header">
        <div>
          <span className="repair-eyebrow">{shopName}</span>
          <h1>Repairs</h1>
          <p>Manage repair tickets, monitor progress and review repair history.</p>
        </div>

        <nav className="repair-header-nav" aria-label="Repair navigation">
          <Link to="/app/dashboard">Dashboard</Link>
          <Link to="/app/estimates">Estimates</Link>
          <Link to="/app/shops">Switch shop</Link>
        </nav>
      </header>

      {notice && (
        <p className="repair-notice" role="status">
          {notice}
          <button type="button" onClick={() => setNotice('')} aria-label="Dismiss notification">
            ×
          </button>
        </p>
      )}

      <section className="repair-toolbar" aria-label="Repair filters">
        <label className="repair-search-field">
          Search repairs
          <input
            type="search"
            maxLength={100}
            value={search}
            placeholder="Ticket number, title or customer"
            onChange={event => {
              setSearch(event.target.value.trim())
              setPage(1)
            }}
          />
        </label>

        <label>
          Status
          <select
            value={status}
            onChange={event => {
              setStatus(event.target.value)
              setPage(1)
            }}
          >
            <option value="">All statuses</option>
            {repairStatuses.map(item => (
              <option key={item} value={item}>
                {formatStatus(item)}
              </option>
            ))}
          </select>
        </label>

        <label>
          Customer
          <select
            value={customerId}
            onChange={event => {
              setCustomerId(event.target.value)
              setPage(1)
            }}
          >
            <option value="">All customers</option>
            {customers.map(customer => (
              <option value={customer.id} key={customer.id}>
                {customer.name}
              </option>
            ))}
          </select>
        </label>

        <label>
          Device
          <select
            value={deviceId}
            onChange={event => {
              setDeviceId(event.target.value)
              setPage(1)
            }}
          >
            <option value="">All devices</option>
            {devices.map(device => (
              <option value={device.id} key={device.id}>
                {device.brand || device.type} {device.model || ''}
              </option>
            ))}
          </select>
        </label>

        <label>
          Rows
          <select
            value={limit}
            onChange={event => {
              setLimit(Number(event.target.value))
              setPage(1)
            }}
          >
            {[20, 50, 100].map(value => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>

        {!isTechnician && (
          <button
            type="button"
            className="repair-primary-button"
            onClick={() => setCreating(value => !value)}
          >
            {creating ? 'Close form' : '+ Create repair'}
          </button>
        )}
      </section>

      {creating && !isTechnician && (
        <section className="repair-form-panel">
          <div className="repair-panel-heading">
            <div>
              <span>NEW RECORD</span>
              <h2>Create repair ticket</h2>
            </div>
          </div>

          <RepairForm
            devices={devices}
            customers={customerNames}
            onSave={saveRepair}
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
        <p className="repair-loading" aria-live="polite">
          Loading repairs…
        </p>
      )}

      {!loading && !error && (
        <section className="repair-results">
          <div className="repair-results-heading">
            <div>
              <span className="repair-eyebrow">REPAIR MANAGEMENT</span>
              <h2>Repair tickets</h2>
            </div>

            <span className="repair-total">
              {meta.total} {meta.total === 1 ? 'ticket' : 'tickets'}
            </span>
          </div>

          {rows.length === 0 ? (
            <div className="repair-empty">
              <div className="repair-empty-icon" aria-hidden="true">R</div>
              <h3>No repair tickets found</h3>
              <p>
                Try changing your filters
                {!isTechnician ? ' or create a new repair ticket.' : '.'}
              </p>
            </div>
          ) : (
            <div className="repair-list">
              {rows.map(repair => (
                <article className="repair-card" key={repair.id}>
                  <div className="repair-card-main">
                    <div className="repair-card-heading">
                      <span className="repair-ticket-number">
                        {repair.ticketNumber}
                      </span>
                      <span className={`repair-status repair-status-${repair.status.toLowerCase()}`}>
                        {formatStatus(repair.status)}
                      </span>
                    </div>

                    <h3>{repair.title}</h3>

                    <p className="repair-card-customer">
                      {repair.customer.name}
                      <span>·</span>
                      {[
                        repair.device.brand,
                        repair.device.model,
                        repair.device.type,
                      ].filter(Boolean).join(' ')}
                    </p>

                    <div className="repair-card-meta">
                      <span>Received {formatDate(repair.receivedAt)}</span>
                      {repair.expectedAt && (
                        <span>Expected {formatDate(repair.expectedAt)}</span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    className="repair-view-button"
                    onClick={() => void openRepair(repair.id)}
                  >
                    View details <span aria-hidden="true">→</span>
                  </button>
                </article>
              ))}
            </div>
          )}

          <nav className="repair-pagination" aria-label="Repair pages">
            <button
              type="button"
              className="repair-pagination-button"
              disabled={page <= 1}
              onClick={() => setPage(value => value - 1)}
            >
              Previous
            </button>

            <span>
              Page {meta.page} of {Math.max(1, meta.totalPages)}
            </span>

            <button
              type="button"
              className="repair-pagination-button"
              disabled={page >= meta.totalPages}
              onClick={() => setPage(value => value + 1)}
            >
              Next
            </button>
          </nav>
        </section>
      )}

      {(detailLoading || selected || detailError) && (
        <section className="repair-detail-panel">
          <header className="repair-detail-heading">
            <div>
              <span className="repair-eyebrow">REPAIR RECORD</span>
              <h2>Repair details</h2>
            </div>

            <button
              type="button"
              className="repair-close-button"
              onClick={closeDetails}
            >
              Close
            </button>
          </header>

          {detailLoading && (
            <p className="repair-loading">Loading repair details…</p>
          )}

          {detailError && (
            <div className="auth-error" role="alert">
              {detailError}
              {selected && (
                <button
                  type="button"
                  className="repair-refresh-button"
                  onClick={() => void openRepair(selected.id)}
                >
                  Refresh repair
                </button>
              )}
            </div>
          )}

          {selected && !editing && (
            <>
              <div className="repair-detail-summary">
                <div>
                  <span>Ticket number</span>
                  <strong>{selected.ticketNumber}</strong>
                </div>
                <div>
                  <span>Current status</span>
                  <strong>{formatStatus(selected.status)}</strong>
                </div>
              </div>

              <dl className="repair-detail-grid">
                {[
                  ['Title', selected.title],
                  ['Customer', selected.customer.name],
                  [
                    'Device',
                    [
                      selected.device.brand,
                      selected.device.model,
                      selected.device.type,
                    ].filter(Boolean).join(' '),
                  ],
                  ['Problem description', selected.problemDescription],
                  ['Received date', formatDate(selected.receivedAt)],
                  ['Expected date', formatDate(selected.expectedAt)],
                  ['Completed date', formatDate(selected.completedAt)],
                  ['Estimated cost', selected.estimatedCost],
                  ['Final cost', selected.finalCost],
                  [
                    'Technician',
                    technicianNames(selected.diagnosis).join(', ') ||
                      'No active diagnosis available.',
                  ],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value || '—'}</dd>
                  </div>
                ))}
              </dl>

              <p className="repair-assignment-note">
                Technician assignment is not available here because the shop-member
                listing endpoint has not been implemented.
              </p>

              <TrackingLinkPanel
                generate={() =>
                  generateTrackingLink(request, shopId, selected.id)
                }
              />

              <DiagnosisPanel
                key={`${shopId}:${selected.id}`}
                shopId={shopId}
                repairId={selected.id}
              />

              {!isTechnician && (
                <div className="repair-actions">
                  <button
                    type="button"
                    className="repair-primary-button"
                    onClick={() => setEditing(true)}
                  >
                    Edit repair
                  </button>

                  <Link
                    className="repair-secondary-button"
                    to={`/app/estimates?repairId=${encodeURIComponent(selected.id)}`}
                  >
                    Manage estimates
                  </Link>

                  {nextStatuses[selected.status].map(nextStatus => (
                    <button
                      type="button"
                      key={nextStatus}
                      className={
                        nextStatus === 'CANCELLED'
                          ? 'repair-danger-button'
                          : 'repair-secondary-button'
                      }
                      disabled={busy}
                      onClick={() => void changeStatus(nextStatus)}
                    >
                      {nextStatus === 'CANCELLED'
                        ? 'Cancel repair'
                        : `Move to ${formatStatus(nextStatus)}`}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {selected && editing && !isTechnician && (
            <RepairForm
              devices={devices}
              customers={customerNames}
              repair={selected}
              onSave={saveRepair}
              onCancel={() => setEditing(false)}
            />
          )}
        </section>
      )}
    </main>
  )
}

export default RepairsPage
