import { useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ApiError } from '../lib/api'
import { getPublicEstimate, respondToEstimate, type PublicEstimate } from '../estimates/estimateApi'
import './EstimatePages.css'

function amount(value: string, currency: string) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? new Intl.NumberFormat('en-PK', { style: 'currency', currency }).format(parsed) : value
}

function EstimateApprovalPage() {
  const { token = '' } = useParams()
  const [estimate, setEstimate] = useState<PublicEstimate | null>(null)
  const [loadedToken, setLoadedToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reason, setReason] = useState('')
  const [action, setAction] = useState<'approve' | 'reject' | ''>('')

  useEffect(() => {
    let active = true
    void getPublicEstimate(token).then(result => { if (active) { setEstimate(result); setError('') } })
      .catch(caught => {
        if (!active) return
        const message = caught instanceof ApiError && caught.status === 410
          ? 'This approval link has expired.'
          : caught instanceof ApiError && caught.status === 409
            ? 'This approval link has already been used or is no longer awaiting a response.'
            : caught instanceof Error ? caught.message : 'Unable to load this estimate.'
        setError(message)
      }).finally(() => { if (active) setLoadedToken(token) })
    return () => { active = false }
  }, [token])

  const loading = loadedToken !== token

  async function respond(nextAction: 'approve' | 'reject') {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await respondToEstimate(token, nextAction, nextAction === 'reject' ? reason : undefined)
      setEstimate(result.estimate)
      setAction(nextAction)
      setNotice(nextAction === 'approve' ? 'Estimate approved.' : 'Estimate rejected. Your reason has been recorded.')
    } catch (caught) {
      const message = caught instanceof ApiError && caught.status === 410
        ? 'This approval link has expired. Contact the repair shop for a current estimate.'
        : caught instanceof ApiError && caught.status === 409
          ? 'This approval link was already used. Refresh to see the latest estimate status.'
          : caught instanceof Error ? caught.message : 'Unable to submit your response.'
      setError(message)
    } finally { setBusy(false) }
  }

  const canRespond = estimate?.status === 'SENT' && !action
  return <main id="main" className="estimate-public-shell">
    <header className="estimate-public-brand"><Link to="/" aria-label="RepairLedger home">Repair<span>Ledger</span></Link><span>Repair estimate</span></header>
    <section className="estimate-public-card">
      {loading && <p className="customer-loading" aria-live="polite">Loading estimate…</p>}
      {error && <div role="alert" className="estimate-link-error"><h1>Approval link unavailable</h1><p>{error}</p><p>If you need help, contact the repair shop that prepared the estimate.</p></div>}
      {!loading && !error && estimate && <>
        <div className="estimate-public-heading"><div><span className="eyebrow">{estimate.repairTicket.customer.name}</span><h1>{estimate.repairTicket.title}</h1><p>{estimate.repairTicket.ticketNumber} · {[estimate.repairTicket.device.brand, estimate.repairTicket.device.model, estimate.repairTicket.device.type].filter(Boolean).join(' ')}</p></div><span className={`estimate-status estimate-status-${estimate.status.toLowerCase()}`}>{estimate.status}</span></div>
        <div className="estimate-public-items">{estimate.items.map((item, index) => <div className="estimate-line" key={`${item.description}-${index}`}><span>{item.description}<small>{item.type === 'LABOR' ? 'Labor' : item.type === 'PART' ? 'Part' : 'Other'} · {item.quantity} × {amount(item.unitPrice, estimate.currencyCode)}</small></span><strong>{amount(item.total, estimate.currencyCode)}</strong></div>)}</div>
        <dl className="estimate-totals"><div><dt>Subtotal</dt><dd>{amount(estimate.subtotal, estimate.currencyCode)}</dd></div><div><dt>Discount</dt><dd>−{amount(estimate.discount, estimate.currencyCode)}</dd></div><div><dt>Tax</dt><dd>{amount(estimate.tax, estimate.currencyCode)}</dd></div><div className="estimate-total"><dt>Total</dt><dd>{amount(estimate.total, estimate.currencyCode)}</dd></div></dl>
        {estimate.notes && <p className="estimate-customer-note"><strong>Note from the repair shop:</strong> {estimate.notes}</p>}
        {estimate.tokenExpiresAt && <p className="estimate-expiry">This link expires {new Date(estimate.tokenExpiresAt).toLocaleString()}.</p>}
        {notice && <p role="status" className="customer-notice">{notice}</p>}
        {error && <p role="alert" className="auth-error">{error}</p>}
        {canRespond && <div className="estimate-response-form">
          <button className="auth-submit" type="button" disabled={busy} onClick={() => void respond('approve')}>{busy ? 'Submitting…' : 'Approve estimate'}</button>
          <form onSubmit={(event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void respond('reject') }}>
            <label>Reason for rejecting (required)<textarea required minLength={1} maxLength={2000} value={reason} onChange={event => setReason(event.target.value)}/></label>
            <button className="customer-danger-button" disabled={busy || !reason.trim()}>{busy ? 'Submitting…' : 'Reject estimate'}</button>
          </form>
        </div>}
      </>}
    </section>
    <footer className="estimate-public-footer">This is a private approval link. Keep it secure and contact the shop if you have questions.</footer>
  </main>
}

export default EstimateApprovalPage
