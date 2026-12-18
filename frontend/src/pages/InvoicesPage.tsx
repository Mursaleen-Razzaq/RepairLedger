import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { getInvoice, listInvoices, type Invoice } from '../invoices/invoiceApi'
import PaymentPanel from '../payments/PaymentPanel'
import { getRepair, type Repair } from '../repairs/repairApi'
import './CustomerPages.css'
import './InvoicePages.css'

function money(value: string, currency: string) {
  const amount = Number(value)
  return Number.isFinite(amount)
    ? new Intl.NumberFormat('en-PK', { style: 'currency', currency, minimumFractionDigits: 2 }).format(amount)
    : `${value} ${currency}`
}

function dateTime(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

function InvoiceDetail({ shopId, shopName, invoiceId }: { shopId: string; shopName: string; invoiceId: string }) {
  const { request } = useAuth()
  const [invoice, setInvoice] = useState<Invoice | null>(null)
  const [repair, setRepair] = useState<Repair | null>(null)
  const [loadedKey, setLoadedKey] = useState(-1)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    let active = true
    void getInvoice(request, shopId, invoiceId)
      .then(async result => {
        if (!active) return
        setInvoice(result)
        setError('')
        try {
          const relatedRepair = await getRepair(request, shopId, result.repairTicketId)
          if (active) setRepair(relatedRepair)
        } catch {
          // Invoice data remains available if the related repair cannot be loaded.
        }
      })
      .catch(caught => {
        if (active) setError(caught instanceof Error ? caught.message : 'Unable to load this invoice.')
      })
      .finally(() => { if (active) setLoadedKey(refresh) })
    return () => { active = false }
  }, [request, shopId, invoiceId, refresh])

  const loading = loadedKey !== refresh

  return <main id="main" className="section-wrap features-section customer-page invoice-page">
    <header className="customer-page-header">
      <div><span className="eyebrow">{shopName}</span><h1>Invoice details</h1><p>Read-only snapshot of the approved estimate.</p></div>
      <nav aria-label="Invoice navigation"><Link to="/app/invoices">All invoices</Link><Link to="/app/estimates">Estimates</Link><Link to="/app/shops">Switch shop</Link></nav>
    </header>
    {loading && <p aria-live="polite" className="customer-loading">Loading invoice…</p>}
    {!loading && error && <div role="alert" className="auth-error invoice-error">{error}<button className="customer-secondary-button" type="button" onClick={() => { setError(''); setRefresh(value => value + 1) }}>Try again</button></div>}
    {!loading && !error && invoice && <>
      <section className="invoice-detail-heading">
        <div><span className="invoice-kicker">INVOICE</span><h2>{invoice.invoiceNumber}</h2><p>Created {dateTime(invoice.createdAt)}</p></div>
        <strong className="invoice-grand-total">{money(invoice.total, invoice.currencyCode)}</strong>
      </section>
      <section className="invoice-facts" aria-label="Invoice information">
        <div><span>Repair ticket</span><strong>{repair ? `${repair.ticketNumber} · ${repair.title}` : invoice.repairTicketId}</strong></div>
        <div><span>Estimate revision</span><strong>Revision {invoice.estimateRevision}</strong></div>
        <div><span>Estimate</span><strong>{invoice.estimateId}</strong></div>
        <div><span>Currency</span><strong>{invoice.currencyCode}</strong></div>
      </section>
      <section className="invoice-items-panel" aria-labelledby="invoice-items-title">
        <h2 id="invoice-items-title">Line items</h2>
        {!invoice.items.length ? <p className="invoice-no-items">This invoice has no line items.</p> : <div className="invoice-table-wrap">
          <table className="invoice-table">
            <thead><tr><th scope="col">Description</th><th scope="col">Type</th><th scope="col">Quantity</th><th scope="col">Unit price</th><th scope="col">Line total</th></tr></thead>
            <tbody>{invoice.items.map(item => <tr key={item.id}>
              <td>{item.description}</td><td>{item.type}</td><td>{item.quantity}</td>
              <td>{money(item.unitPrice, invoice.currencyCode)}</td><td>{money(item.total, invoice.currencyCode)}</td>
            </tr>)}</tbody>
          </table>
        </div>}
      </section>
      <dl className="estimate-totals invoice-totals">
        <div><dt>Subtotal</dt><dd>{money(invoice.subtotal, invoice.currencyCode)}</dd></div>
        <div><dt>Discount</dt><dd>−{money(invoice.discount, invoice.currencyCode)}</dd></div>
        <div><dt>Tax</dt><dd>{money(invoice.tax, invoice.currencyCode)}</dd></div>
        <div className="estimate-total"><dt>Total</dt><dd>{money(invoice.total, invoice.currencyCode)}</dd></div>
      </dl>
      <PaymentPanel invoiceId={invoice.id} />
      <p className="invoice-readonly-note">Invoice values are fixed from estimate revision {invoice.estimateRevision}.</p>
    </>}
  </main>
}

function InvoiceList({ shopId, shopName }: { shopId: string; shopName: string }) {
  const { request } = useAuth()
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [meta, setMeta] = useState({ page: 1, limit: 20, total: 0, totalPages: 0 })
  const [page, setPage] = useState(1)
  const [loadedKey, setLoadedKey] = useState('')
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)

  const requestKey = `${shopId}:${page}:${refresh}`

  useEffect(() => {
    let active = true
    void listInvoices(request, shopId, page, 20)
      .then(result => {
        if (!active) return
        setInvoices(result.data)
        setMeta(result.meta)
        setError('')
      })
      .catch(caught => { if (active) setError(caught instanceof Error ? caught.message : 'Unable to load invoices.') })
      .finally(() => { if (active) setLoadedKey(requestKey) })
    return () => { active = false }
  }, [request, shopId, page, refresh, requestKey])

  const loading = loadedKey !== requestKey

  return <main id="main" className="section-wrap features-section customer-page invoice-page">
    <header className="customer-page-header">
      <div><span className="eyebrow">{shopName}</span><h1>Invoices</h1><p>Invoices are read-only snapshots created from approved estimates.</p></div>
      <nav aria-label="Invoice navigation"><Link to="/app/dashboard">Dashboard</Link><Link to="/app/estimates">Estimates</Link><Link to="/app/shops">Switch shop</Link></nav>
    </header>
    {!loading && error && <div role="alert" className="auth-error invoice-error">{error}<button className="customer-secondary-button" type="button" onClick={() => { setError(''); setRefresh(value => value + 1) }}>Try again</button></div>}
    {loading && <p aria-live="polite" className="customer-loading">Loading invoices…</p>}
    {!loading && !error && <>
      <p className="customer-result-count">{meta.total} invoice{meta.total === 1 ? '' : 's'}</p>
      {!invoices.length ? <section className="customer-empty"><h2>No invoices yet</h2><p>Create an invoice from an approved estimate in Estimates.</p><Link className="customer-secondary-button" to="/app/estimates">View estimates</Link></section> : <div className="invoice-list">
        {invoices.map(invoice => <article className="invoice-card" key={invoice.id}>
          <div className="invoice-card-main">
            <div><span className="invoice-kicker">{invoice.invoiceNumber}</span><h2>Repair {invoice.repairTicketId}</h2><p>Estimate revision {invoice.estimateRevision} · Created {new Date(invoice.createdAt).toLocaleDateString()}</p></div>
            <strong>{money(invoice.total, invoice.currencyCode)}</strong>
          </div>
          <dl className="invoice-card-financials">
            <div><dt>Currency</dt><dd>{invoice.currencyCode}</dd></div>
            <div><dt>Subtotal</dt><dd>{money(invoice.subtotal, invoice.currencyCode)}</dd></div>
            <div><dt>Discount</dt><dd>{money(invoice.discount, invoice.currencyCode)}</dd></div>
            <div><dt>Tax</dt><dd>{money(invoice.tax, invoice.currencyCode)}</dd></div>
          </dl>
          <Link className="customer-secondary-button invoice-view-link" to={`/app/invoices/${encodeURIComponent(invoice.id)}`}>View invoice details</Link>
        </article>)}
      </div>}
      <nav className="customer-pagination" aria-label="Invoice pagination">
        <button className="customer-secondary-button" type="button" disabled={page <= 1} onClick={() => setPage(value => value - 1)}>Previous</button>
        <span>Page {meta.page} of {Math.max(1, meta.totalPages)}</span>
        <button className="customer-secondary-button" type="button" disabled={page >= meta.totalPages} onClick={() => setPage(value => value + 1)}>Next</button>
      </nav>
    </>}
  </main>
}

function InvoicesPage({ shopId, shopName, invoiceId }: { shopId: string; shopName: string; invoiceId?: string }) {
  return invoiceId
    ? <InvoiceDetail key={`${shopId}:${invoiceId}`} shopId={shopId} shopName={shopName} invoiceId={invoiceId}/>
    : <InvoiceList key={shopId} shopId={shopId} shopName={shopName}/>
}

export default InvoicesPage
