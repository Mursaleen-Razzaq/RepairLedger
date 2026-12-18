
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { useShop } from '../shops/ShopContext'
import CustomerForm from '../customers/CustomerForm'
import {
  createCustomer,
  deleteCustomer,
  getCustomer,
  listCustomers,
  updateCustomer,
  type Customer,
  type CustomerListMeta,
  type CreateCustomerInput,
  type UpdateCustomerInput,
} from '../customers/customerApi'
import { ApiError } from '../lib/api'
import './AuthPages.css'
import './CustomersPage.css'

interface CustomersPageProps {
  shopId: string
  shopName: string
}

const DEFAULT_META: CustomerListMeta = {
  page: 1,
  limit: 20,
  total: 0,
  totalPages: 0,
}

function unavailableMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 404) {
    return 'This customer is no longer active in this shop or could not be found.'
  }
  return error instanceof Error ? error.message : 'Unable to load this customer.'
}

function CustomersPage({ shopId, shopName }: CustomersPageProps) {
  const { request } = useAuth()
  const { selectedShop } = useShop()
  const isTechnician = selectedShop?.role === 'TECHNICIAN'

  const [customers, setCustomers] = useState<Customer[]>([])
  const [meta, setMeta] = useState(DEFAULT_META)
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(20)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const detailRequestId = useRef(0)

  useEffect(() => {
    let active = true
    let pageRedirecting = false

    void listCustomers(request, shopId, { page, limit, search })
      .then((result) => {
        if (!active) return

        const lastPage = Math.max(result.meta.totalPages, 1)

        if (page > lastPage) {
          pageRedirecting = true
          setListLoading(true)
          setPage(lastPage)
          return
        }

        setCustomers(result.data.filter((customer) => customer.isActive))
        setMeta(result.meta)
        setListError(null)
      })
      .catch((caught: unknown) => {
        if (!active) return
        setListError(
          caught instanceof Error ? caught.message : 'Unable to load customers.',
        )
      })
      .finally(() => {
        if (active && !pageRedirecting) setListLoading(false)
      })

    return () => {
      active = false
    }
  }, [request, shopId, page, limit, search, refreshKey])

  function refreshList() {
    setListError(null)
    setListLoading(true)
    setRefreshKey((current) => current + 1)
  }

  function handleSearchChange(value: string) {
    setSearchInput(value)
    const nextSearch = value.trim()

    if (nextSearch !== search || page !== 1) {
      setListError(null)
      setListLoading(true)
      setPage(1)
      setSearch(nextSearch)
    }
  }

  async function openCustomer(customerId: string) {
    const requestId = ++detailRequestId.current

    setSelectedCustomer(null)
    setEditing(false)
    setDetailError(null)
    setDetailLoading(true)

    try {
      const customer = await getCustomer(request, shopId, customerId)

      if (requestId === detailRequestId.current) {
        if (!customer.isActive) {
          throw new ApiError('This customer is no longer active.', 404)
        }
        setSelectedCustomer(customer)
      }
    } catch (caught: unknown) {
      if (requestId === detailRequestId.current) {
        setDetailError(unavailableMessage(caught))
        if (caught instanceof ApiError && caught.status === 404) {
          refreshList()
        }
      }
    } finally {
      if (requestId === detailRequestId.current) {
        setDetailLoading(false)
      }
    }
  }

  function closeDetails() {
    detailRequestId.current += 1
    setSelectedCustomer(null)
    setDetailError(null)
    setEditing(false)
    setDetailLoading(false)
  }

  async function handleCreate(
    input: CreateCustomerInput | UpdateCustomerInput,
  ) {
    await createCustomer(request, shopId, input as CreateCustomerInput)

    setCreating(false)
    setNotice('Customer created successfully.')
    setPage(1)
    setListLoading(true)
    setRefreshKey((current) => current + 1)
  }

  async function handleUpdate(
    input: CreateCustomerInput | UpdateCustomerInput,
  ) {
    if (!selectedCustomer || isTechnician) return

    const customerId = selectedCustomer.id

    await updateCustomer(
      request,
      shopId,
      customerId,
      input as UpdateCustomerInput,
    )

    const refreshedCustomer = await getCustomer(request, shopId, customerId)

    setSelectedCustomer(refreshedCustomer)
    setEditing(false)
    setDetailError(null)
    setNotice('Customer updated successfully.')
    refreshList()
  }

  async function handleDelete() {
    if (!selectedCustomer || isTechnician) return

    const confirmed = window.confirm(
      `Archive ${selectedCustomer.name}? This marks the customer inactive and removes them from the active list. The customer record is not physically deleted.`,
    )

    if (!confirmed) return

    const customerId = selectedCustomer.id

    setDeleting(true)
    setDetailError(null)

    try {
      await deleteCustomer(request, shopId, customerId)

      setCustomers((current) =>
        current.filter((customer) => customer.id !== customerId),
      )

      setMeta((current) => ({
        ...current,
        total: Math.max(0, current.total - 1),
      }))

      setNotice('Customer archived and removed from the active list.')
      closeDetails()
      refreshList()
    } catch (caught: unknown) {
      setDetailError(unavailableMessage(caught))

      if (caught instanceof ApiError && caught.status === 404) {
        setSelectedCustomer(null)
        setEditing(false)
        refreshList()
      }
    } finally {
      setDeleting(false)
    }
  }

  return (
    <main id="main" className="customers-page">
      <header className="customers-header">
        <div>
          <span className="customers-kicker">{shopName}</span>
          <h1>Customers</h1>
          <p>
            {isTechnician
              ? 'View customer records and contact information.'
              : 'Manage customer records and contact information for this shop.'}
          </p>
        </div>

        <nav aria-label="Customer page navigation">
          <Link to="/app/dashboard">Dashboard</Link>
          <Link to="/app/shops">Switch shop</Link>
        </nav>
      </header>

      {notice && (
        <p className="customers-notice" role="status">
          {notice}
        </p>
      )}

      <section className="customers-toolbar" aria-label="Customer search and actions">
        <div className="customers-search">
          <label htmlFor="customer-search">Search customers</label>
          <input
            id="customer-search"
            type="search"
            maxLength={100}
            placeholder="Search by name, email or phone..."
            value={searchInput}
            onChange={(event) => handleSearchChange(event.target.value)}
          />
        </div>

        <div className="customers-limit">
          <label htmlFor="customer-limit">Rows per page</label>
          <select
            id="customer-limit"
            value={limit}
            onChange={(event) => {
              setLimit(Number(event.target.value))
              setPage(1)
              setListLoading(true)
            }}
          >
            <option value={20}>20</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
        </div>

        {!isTechnician && (
          <button
            className="customers-primary-button"
            type="button"
            onClick={() => {
              setCreating((current) => !current)
              setNotice(null)
            }}
          >
            {creating ? 'Close form' : '+ Add customer'}
          </button>
        )}
      </section>

      {creating && !isTechnician && (
        <section className="customers-panel" aria-labelledby="create-customer-heading">
          <h2 id="create-customer-heading">Create customer</h2>
          <CustomerForm
            onSave={handleCreate}
            onCancel={() => setCreating(false)}
          />
        </section>
      )}

      {listError && (
        <p className="auth-error" role="alert">
          {listError}
        </p>
      )}

      {listLoading && (
        <p className="customers-loading" aria-live="polite">
          Loading customers...
        </p>
      )}

      {!listLoading && !listError && customers.length === 0 && (
        <section className="customers-empty">
          <h2>{search ? 'No matching customers' : 'No customers yet'}</h2>
          <p>
            {search
              ? 'Try another name, email or phone search.'
              : isTechnician
                ? 'There are no active customer records to display.'
                : 'Add a customer to begin building this shop’s customer list.'}
          </p>
        </section>
      )}

      {!listLoading && !listError && customers.length > 0 && (
        <>
          <div className="customers-result-row">
            <h2>Customer directory</h2>
            <p>
              {meta.total} active{' '}
              {meta.total === 1 ? 'customer' : 'customers'}
            </p>
          </div>

          <div className="customers-grid">
            {customers.map((customer) => (
              <article className="customers-card" key={customer.id}>
                <div className="customers-card-copy">
                  <h3>{customer.name}</h3>
                  <p>{customer.phone}</p>
                  {customer.email && <p>{customer.email}</p>}
                  {customer.address && <p>{customer.address}</p>}
                </div>

                <button
                  className="customers-secondary-button"
                  type="button"
                  onClick={() => void openCustomer(customer.id)}
                >
                  View details
                </button>
              </article>
            ))}
          </div>

          <nav className="customers-pagination" aria-label="Customer pagination">
            <button
              className="customers-secondary-button"
              type="button"
              disabled={page <= 1 || listLoading}
              onClick={() => {
                setPage((current) => current - 1)
                setListLoading(true)
              }}
            >
              Previous
            </button>

            <span>
              Page {meta.page} of {Math.max(meta.totalPages, 1)}
            </span>

            <button
              className="customers-secondary-button"
              type="button"
              disabled={page >= meta.totalPages || listLoading}
              onClick={() => {
                setPage((current) => current + 1)
                setListLoading(true)
              }}
            >
              Next
            </button>
          </nav>
        </>
      )}

      {(detailLoading || selectedCustomer || detailError) && (
        <section
          className="customers-panel"
          aria-labelledby="customer-details-heading"
          aria-live="polite"
        >
          <div className="customers-result-row">
            <h2 id="customer-details-heading">Customer details</h2>

            <button
              className="customers-secondary-button"
              type="button"
              onClick={closeDetails}
            >
              Close
            </button>
          </div>

          {detailLoading && <p>Loading customer details...</p>}

          {detailError && (
            <p className="auth-error" role="alert">
              {detailError}
            </p>
          )}

          {selectedCustomer && !editing && (
            <>
              <dl className="customers-detail-list">
                <div>
                  <dt>Name</dt>
                  <dd>{selectedCustomer.name}</dd>
                </div>
                <div>
                  <dt>Phone</dt>
                  <dd>{selectedCustomer.phone}</dd>
                </div>
                <div>
                  <dt>Email</dt>
                  <dd>{selectedCustomer.email ?? '—'}</dd>
                </div>
                <div>
                  <dt>Address</dt>
                  <dd>{selectedCustomer.address ?? '—'}</dd>
                </div>
                <div>
                  <dt>Created</dt>
                  <dd>
                    {new Date(selectedCustomer.createdAt).toLocaleString()}
                  </dd>
                </div>
                <div>
                  <dt>Updated</dt>
                  <dd>
                    {new Date(selectedCustomer.updatedAt).toLocaleString()}
                  </dd>
                </div>
              </dl>

              {!isTechnician && (
                <div className="customers-detail-actions">
                  <button
                    className="customers-primary-button"
                    type="button"
                    onClick={() => setEditing(true)}
                  >
                    Edit customer
                  </button>

                  <button
                    className="customers-danger-button"
                    type="button"
                    disabled={deleting}
                    onClick={() => void handleDelete()}
                  >
                    {deleting ? 'Archiving...' : 'Archive customer'}
                  </button>
                </div>
              )}
            </>
          )}

          {selectedCustomer && editing && !isTechnician && (
            <CustomerForm
              key={selectedCustomer.id}
              customer={selectedCustomer}
              onSave={handleUpdate}
              onCancel={() => setEditing(false)}
            />
          )}
        </section>
      )}
    </main>
  )
}

export default CustomersPage
