import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { ApiError } from '../lib/api'
import { createInvoice, findInvoiceForEstimate, listAllInvoices } from '../invoices/invoiceApi'
import { listRepairs, type Repair } from '../repairs/repairApi'
import {
  createEstimate,
  listEstimates,
  sendEstimate,
  updateEstimate,
  type Estimate,
  type EstimateItemInput,
  type EstimateItemType,
  type EstimateStatus,
} from '../estimates/estimateApi'
import './EstimatePages.css'
import './CustomerPages.css'

const newItem = (): EstimateItemInput => ({ type: 'LABOR', description: '', quantity: '1', unitPrice: '0.00' })
const statuses: EstimateStatus[] = ['DRAFT', 'SENT', 'APPROVED', 'REJECTED', 'EXPIRED']

function money(value: string, currency = 'PKR') {
  const amount = Number(value)
  return Number.isFinite(amount)
    ? new Intl.NumberFormat('en-PK', { style: 'currency', currency, minimumFractionDigits: 2 }).format(amount)
    : value
}

function EstimateEditor({
  estimate,
  repairs,
  initialRepairId,
  busy,
  onSave,
  onCancel,
}: {
  estimate?: Estimate
  repairs: Repair[]
  initialRepairId: string
  busy: boolean
  onSave: (repairId: string, input: { items: EstimateItemInput[]; tax: string; discount: string; notes: string }) => Promise<void>
  onCancel: () => void
}) {
  const [repairId, setRepairId] = useState(estimate?.repairTicketId ?? initialRepairId)
  const [items, setItems] = useState<EstimateItemInput[]>(() => estimate?.items.map(({ type, description, quantity, unitPrice }) => ({ type, description, quantity, unitPrice })) ?? [newItem()])
  const [tax, setTax] = useState(estimate?.tax ?? '0.00')
  const [discount, setDiscount] = useState(estimate?.discount ?? '0.00')
  const [notes, setNotes] = useState(estimate?.notes ?? '')
  const [error, setError] = useState('')

  function setItem(index: number, update: Partial<EstimateItemInput>) {
    setItems(current => current.map((item, itemIndex) => {
      if (itemIndex !== index) return item
      const next = { ...item, ...update }
      if (update.type === 'PART') next.quantity = String(Math.max(1, Math.floor(Number(next.quantity) || 1)))
      return next
    }))
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    if (!repairId) { setError('Choose a repair before saving this estimate.'); return }
    if (!items.length) { setError('Add at least one line item.'); return }
    if (items.some(item => item.type === 'PART' && !Number.isInteger(Number(item.quantity)))) {
      setError('Part quantities must be whole numbers.'); return
    }
    try { await onSave(repairId, { items, tax, discount, notes }) }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Unable to save estimate.') }
  }

  return <form className="estimate-editor" onSubmit={event => void submit(event)}>
    {!estimate && <label>Repair<select required value={repairId} onChange={event => setRepairId(event.target.value)}>
      <option value="">Choose a repair</option>
      {repairs.map(repair => <option value={repair.id} key={repair.id}>{repair.ticketNumber} · {repair.title} — {repair.customer.name}</option>)}
    </select></label>}
    <div className="estimate-editor-heading"><div><h3>Line items</h3><p>Use a decimal quantity for labor. Part quantities are whole numbers.</p></div><button className="customer-secondary-button" type="button" onClick={() => setItems(current => [...current, newItem()])}>Add item</button></div>
    <div className="estimate-items-editor">{items.map((item, index) => <fieldset className="estimate-item-row" key={index}>
      <legend>Item {index + 1}</legend>
      <label>Type<select value={item.type} onChange={event => setItem(index, { type: event.target.value as EstimateItemType })}><option value="LABOR">Labor</option><option value="PART">Part</option><option value="OTHER">Other</option></select></label>
      <label>Description<input required maxLength={300} value={item.description} onChange={event => setItem(index, { description: event.target.value })}/></label>
      <label>Quantity<input required inputMode="decimal" min="0.001" step={item.type === 'PART' ? '1' : '0.001'} value={item.quantity} onChange={event => setItem(index, { quantity: event.target.value })}/></label>
      <label>Unit price (PKR)<input required inputMode="decimal" min="0" step="0.01" value={item.unitPrice} onChange={event => setItem(index, { unitPrice: event.target.value })}/></label>
      <button className="customer-cancel estimate-remove" type="button" disabled={items.length === 1} onClick={() => setItems(current => current.filter((_, itemIndex) => itemIndex !== index))}>Remove</button>
    </fieldset>)}</div>
    <div className="estimate-adjustments">
      <label>Fixed discount (PKR)<input required inputMode="decimal" min="0" step="0.01" value={discount} onChange={event => setDiscount(event.target.value)}/></label>
      <label>Tax (PKR)<input required inputMode="decimal" min="0" step="0.01" value={tax} onChange={event => setTax(event.target.value)}/></label>
      <label>Customer note<textarea maxLength={4000} value={notes} onChange={event => setNotes(event.target.value)}/></label>
    </div>
    <p className="estimate-helper">Subtotal, discount, tax, and total are calculated and confirmed by the server when you save.</p>
    {error && <p role="alert" className="auth-error">{error}</p>}
    <div className="customer-form-actions"><button className="auth-submit" disabled={busy}>{busy ? 'Saving…' : estimate ? 'Save changes' : 'Create estimate'}</button><button className="customer-cancel" type="button" disabled={busy} onClick={onCancel}>Cancel</button></div>
  </form>
}

function Status({ status }: { status: EstimateStatus }) {
  return <span className={`estimate-status estimate-status-${status.toLowerCase()}`}>{status}</span>
}

function EstimatesPage({ shopId, shopName }: { shopId: string; shopName: string }) {
  const { request } = useAuth()
  const [searchParams] = useSearchParams()
  const initialRepairId = searchParams.get('repairId') ?? ''
  const [repairs, setRepairs] = useState<Repair[]>([])
  const [estimates, setEstimates] = useState<Estimate[]>([])
  const [loadedShopId, setLoadedShopId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [approvalLink, setApprovalLink] = useState('')
  const [invoiceByEstimate, setInvoiceByEstimate] = useState<Record<string, string>>({})
  const [invoicingEstimateId, setInvoicingEstimateId] = useState('')
  const [invoiceLoadStatus, setInvoiceLoadStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [invoiceLoadError, setInvoiceLoadError] = useState('')
  const invoiceSubmissionLocks = useRef(new Set<string>())
  const [creating, setCreating] = useState(Boolean(initialRepairId))
  const [editingId, setEditingId] = useState('')
  const [busy, setBusy] = useState(false)
  const [statusFilter, setStatusFilter] = useState('')

  const loadInvoices = useCallback(async () => {
    setInvoiceLoadStatus('loading')
    setInvoiceLoadError('')
    try {
      const invoices = await listAllInvoices(request, shopId)
      const next = Object.fromEntries(invoices.map(invoice => [invoice.estimateId, invoice.id]))
      setInvoiceByEstimate(current => ({ ...next, ...current }))
      setInvoiceLoadStatus('ready')
    } catch (caught) {
      setInvoiceLoadError(caught instanceof Error ? caught.message : 'Unable to check existing invoices.')
      setInvoiceLoadStatus('error')
    }
  }, [request, shopId])

  const reload = useCallback(async () => {
    const [repairResult, estimateResult] = await Promise.all([
      listRepairs(request, shopId, { page: 1, limit: 100, search: '', status: '', customerId: '', deviceId: '' }),
      listEstimates(request, shopId),
    ])
    setRepairs(repairResult.data)
    setEstimates(estimateResult.data)
    void loadInvoices()
  }, [request, shopId, loadInvoices])

  // oxlint-disable react/set-state-in-effect -- async request completion commits fetched state.
  useEffect(() => {
    let active = true
    // The request is external work; state is committed only after it settles.
    // oxlint-disable-next-line react/set-state-in-effect
    void reload()
      .catch(caught => { if (active) setError(caught instanceof Error ? caught.message : 'Unable to load estimates.') })
      .finally(() => { if (active) setLoadedShopId(shopId) })
    return () => { active = false }
  }, [reload, shopId])
  // oxlint-enable react/set-state-in-effect

  const loading = loadedShopId !== shopId

  const filtered = useMemo(() => statusFilter ? estimates.filter(estimate => estimate.status === statusFilter) : estimates, [estimates, statusFilter])

  async function save(repairId: string, input: { items: EstimateItemInput[]; tax: string; discount: string; notes: string }) {
    setBusy(true)
    try {
      if (editingId) {
        await updateEstimate(request, shopId, editingId, input)
        setNotice('Estimate updated. Totals have been recalculated by the server.')
        setEditingId('')
      } else {
        await createEstimate(request, shopId, repairId, input)
        setNotice('Estimate created as a draft.')
        setCreating(false)
      }
      await reload()
    } finally { setBusy(false) }
  }

  async function send(estimate: Estimate) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await sendEstimate(request, shopId, estimate.id)
      const token = result.approvalUrl.split('/').pop()
      if (!token) throw new Error('The server did not return an approval link.')
      const link = `${window.location.origin}/estimate-approval/${encodeURIComponent(token)}`
      setApprovalLink(link)
      setNotice('Approval link is ready to share. RepairLedger does not send email.')
      await reload()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Unable to prepare estimate approval link.') }
    finally { setBusy(false) }
  }

  async function invoice(estimate: Estimate) {
    if (invoiceSubmissionLocks.current.has(estimate.id)) return
    invoiceSubmissionLocks.current.add(estimate.id)
    setBusy(true)
    setError('')
    setNotice('')
    setInvoicingEstimateId(estimate.id)
    let alreadyExistsOrCreated = false
    try {
      const result = await createInvoice(request, shopId, estimate.id)
      alreadyExistsOrCreated = true
      setInvoiceByEstimate(current => ({ ...current, [estimate.id]: result.id }))
      setNotice(`Invoice ${result.invoiceNumber} was created from estimate revision ${estimate.revision}.`)
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        alreadyExistsOrCreated = true
        try {
          const existing = await findInvoiceForEstimate(request, shopId, estimate.repairTicketId, estimate.id)
          if (existing) {
            setInvoiceByEstimate(current => ({ ...current, [estimate.id]: existing.id }))
            setNotice(`An invoice already exists for estimate revision ${estimate.revision}.`)
          } else {
            setError('This estimate already has an invoice, but it could not be found in the current shop invoice list. Open Invoice Management to review the records.')
          }
        } catch {
          setError('This estimate already has an invoice, but its details could not be loaded. Open Invoice Management to review the records.')
        }
      } else {
        invoiceSubmissionLocks.current.delete(estimate.id)
        setError(caught instanceof Error ? caught.message : 'Unable to create invoice.')
      }
    } finally {
      if (!alreadyExistsOrCreated) invoiceSubmissionLocks.current.delete(estimate.id)
      setInvoicingEstimateId('')
      setBusy(false)
    }
  }

  return <main id="main" className="section-wrap features-section customer-page estimate-page">
    <header className="customer-page-header"><div><span className="eyebrow">{shopName}</span><h1>Estimates</h1><p>Create and manage repair estimates, then prepare a customer approval link.</p></div><nav><Link to="/app/dashboard">Dashboard</Link><Link to="/app/repairs">Repairs</Link><Link to="/app/invoices">Invoices</Link><Link to="/app/shops">Switch shop</Link></nav></header>
    {notice && <p role="status" className="customer-notice">{notice}</p>}
    {invoiceLoadError && <p role="status" className="customer-notice">Existing invoice status could not be checked: {invoiceLoadError} <button className="customer-secondary-button" type="button" onClick={() => void loadInvoices()}>Retry invoice check</button></p>}
    {approvalLink && <section className="estimate-share" aria-label="Customer approval link"><div><strong>Customer approval link</strong><p>Share this private link directly with the customer. It expires after the date shown in the estimate.</p></div><a href={approvalLink} target="_blank" rel="noreferrer">Open approval page</a><input aria-label="Approval link" readOnly value={approvalLink}/></section>}
    <section className="customer-toolbar estimate-toolbar"><label>Status<select value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="">All statuses</option>{statuses.map(status => <option key={status}>{status}</option>)}</select></label><button className="auth-submit" type="button" onClick={() => { setEditingId(''); setCreating(value => !value); setNotice('') }}>{creating ? 'Close form' : 'Create estimate'}</button></section>
    {creating && <section className="customer-form-panel"><h2>New repair estimate</h2>{repairs.length ? <EstimateEditor repairs={repairs} initialRepairId={initialRepairId} busy={busy} onSave={save} onCancel={() => setCreating(false)}/> : <p>No repair tickets are available in this shop yet.</p>}</section>}
    {error && <p role="alert" className="auth-error">{error} <button className="customer-secondary-button" type="button" onClick={() => { setError(''); setLoadedShopId(''); void reload().catch(caught => setError(caught instanceof Error ? caught.message : 'Unable to load estimates.')).finally(() => setLoadedShopId(shopId)) }}>Try again</button></p>}
    {loading ? <p aria-live="polite" className="customer-loading">Loading estimates…</p> : !error && <>
      <p className="customer-result-count">{filtered.length} estimate{filtered.length === 1 ? '' : 's'}</p>
      {!filtered.length ? <section className="customer-empty"><h2>No estimates found</h2><p>Create a draft from one of this shop’s repair tickets.</p></section> : <div className="estimate-list">{filtered.map(estimate => <article className="estimate-card" key={estimate.id}>
        <header><div><p className="estimate-ticket">{estimate.repairTicket.ticketNumber} · Revision {estimate.revision}</p><h2>{estimate.repairTicket.title}</h2><p>{estimate.repairTicket.customer.name}</p></div><Status status={estimate.status}/></header>
        <div className="estimate-lines">{estimate.items.map(item => <div className="estimate-line" key={item.id}><span>{item.description}<small>{item.type === 'LABOR' ? 'Labor' : item.type === 'PART' ? 'Part' : 'Other'} · {item.quantity} × {money(item.unitPrice, estimate.currencyCode)}</small></span><strong>{money(item.total, estimate.currencyCode)}</strong></div>)}</div>
        <dl className="estimate-totals"><div><dt>Subtotal</dt><dd>{money(estimate.subtotal, estimate.currencyCode)}</dd></div><div><dt>Discount</dt><dd>−{money(estimate.discount, estimate.currencyCode)}</dd></div><div><dt>Tax</dt><dd>{money(estimate.tax, estimate.currencyCode)}</dd></div><div className="estimate-total"><dt>Total</dt><dd>{money(estimate.total, estimate.currencyCode)}</dd></div></dl>
        {estimate.notes && <p className="estimate-customer-note"><strong>Customer note:</strong> {estimate.notes}</p>}
        {estimate.tokenExpiresAt && estimate.status === 'SENT' && <p className="estimate-expiry">Approval link expires {new Date(estimate.tokenExpiresAt).toLocaleString()}.</p>}
        {estimate.status === 'DRAFT' && <div className="customer-detail-actions"><button type="button" className="customer-secondary-button" disabled={busy} onClick={() => { setCreating(false); setEditingId(editingId === estimate.id ? '' : estimate.id) }}>{editingId === estimate.id ? 'Close editor' : 'Edit draft'}</button><button type="button" className="auth-submit" disabled={busy} onClick={() => void send(estimate)}>{busy ? 'Preparing…' : 'Prepare approval link'}</button></div>}
        {estimate.status === 'APPROVED' && <div className="customer-detail-actions">{invoiceByEstimate[estimate.id]
          ? <Link className="customer-secondary-button" to={`/app/invoices/${encodeURIComponent(invoiceByEstimate[estimate.id])}`}>View invoice</Link>
          : invoiceLoadStatus === 'ready'
            ? <button type="button" className="auth-submit" disabled={busy || invoicingEstimateId === estimate.id} onClick={() => void invoice(estimate)}>{invoicingEstimateId === estimate.id ? 'Creating invoice…' : 'Create invoice'}</button>
            : <button type="button" className="customer-secondary-button" disabled={invoiceLoadStatus === 'loading'} onClick={() => void loadInvoices()}>{invoiceLoadStatus === 'loading' ? 'Checking invoice…' : 'Retry invoice check'}</button>}
        </div>}
        {editingId === estimate.id && <EstimateEditor estimate={estimate} repairs={repairs} initialRepairId={estimate.repairTicketId} busy={busy} onSave={save} onCancel={() => setEditingId('')}/>}
      </article>)}</div>}
    </>}
  </main>
}

export default EstimatesPage
