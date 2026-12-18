import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useAuth } from '../auth/AuthContext'
import { useShop } from '../shops/ShopContext'
import { ApiError } from '../lib/api'
import {
  listInvoicePayments,
  recordInvoicePayment,
  voidPayment,
  type PaymentRecord,
  type RecordPaymentRequest,
  type PaymentSummary,
} from './paymentApi'
import './Payments.css'

interface PaymentPanelProps {
  invoiceId: string
}

function formatDecimal(value: string, currencyCode: string): string {
  const [whole, fraction] = value.split('.')
  const groupedWhole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const formatted = fraction === undefined ? groupedWhole : `${groupedWhole}.${fraction}`
  return `${formatted} ${currencyCode}`
}

function formatDate(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

function methodLabel(method: PaymentRecord['method']): string {
  return method.replaceAll('_', ' ')
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return <div className="payment-detail"><dt>{label}</dt><dd>{children}</dd></div>
}

function decimalCents(value: string): bigint | null {
  if (!/^(?=.*[1-9])(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(value)) return null
  const [whole, fraction = ''] = value.split('.')
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
}

function isZeroDecimal(value: string): boolean {
  return /^0+(?:\.0{1,2})?$/.test(value)
}

function paymentApiError(reason: unknown, action: 'record' | 'void'): string {
  if (reason instanceof ApiError) {
    if (reason.status === 400) {
      return action === 'record'
        ? 'The payment details are invalid. Check the amount and try again.'
        : 'A void reason is required.'
    }
    if (reason.status === 403) return 'You do not have permission to manage payments.'
    if (reason.status === 404) return 'The invoice or payment could not be found.'
    if (reason.status === 409) {
      return action === 'record'
        ? 'The payment could not be recorded because it exceeds the outstanding balance or conflicts with an existing payment.'
        : 'The payment has already been voided or cannot be voided.'
    }
  }
  return reason instanceof Error ? reason.message : `Unable to ${action} payment.`
}

export default function PaymentPanel({ invoiceId }: PaymentPanelProps) {
  const { request } = useAuth()
  const { selectedShop } = useShop()
  const [payments, setPayments] = useState<PaymentRecord[]>([])
  const [summary, setSummary] = useState<PaymentSummary | null>(null)
  const [meta, setMeta] = useState({ page: 1, limit: 20, total: 0, totalPages: 0 })
  const [page, setPage] = useState(1)
  const [loadedKey, setLoadedKey] = useState('')
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<PaymentRecord['method']>('CASH')
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [receivedAt, setReceivedAt] = useState('')
  const [formError, setFormError] = useState('')
  const [actionError, setActionError] = useState('')
  const [success, setSuccess] = useState('')
  const [recording, setRecording] = useState(false)
  const recordingRef = useRef(false)
  const [voidPaymentId, setVoidPaymentId] = useState<string | null>(null)
  const [voidReason, setVoidReason] = useState('')
  const [voiding, setVoiding] = useState(false)
  const voidingRef = useRef(false)

  const role = selectedShop?.role
  const allowed = role === 'OWNER' || role === 'TECHNICIAN'
  const requestKey = `${selectedShop?.id ?? ''}:${invoiceId}:${page}:${refresh}`

  useEffect(() => {
    if (!allowed || !selectedShop) return

    let active = true
    void listInvoicePayments(request, selectedShop.id, invoiceId, { page, limit: 20 })
      .then(result => {
        if (!active) return
        setPayments(result.data)
        setSummary(result.summary)
        setMeta(result.meta)
        setError('')
      })
      .catch(caught => {
        if (!active) return
        setError(caught instanceof Error ? caught.message : 'Unable to load payment history.')
      })
      .finally(() => {
        if (active) setLoadedKey(requestKey)
      })

    return () => {
      active = false
    }
  }, [allowed, invoiceId, page, request, requestKey, selectedShop])

  if (!allowed) return null

  const loading = loadedKey !== requestKey

  async function handleRecordPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedShop || recordingRef.current) return

    setFormError('')
    setActionError('')
    setSuccess('')

    const trimmedAmount = amount.trim()
    const amountInCents = decimalCents(trimmedAmount)
    if (amountInCents === null) {
      setFormError('Enter a positive decimal amount with at most two decimal places.')
      return
    }

    if (summary) {
      if (summary.paymentStatus === 'PAID' || isZeroDecimal(summary.balanceDue)) {
        setFormError('This invoice is fully paid.')
        return
      }
      const balanceInCents = decimalCents(summary.balanceDue)
      if (balanceInCents !== null && amountInCents > balanceInCents) {
        setFormError(`Amount cannot exceed the balance due of ${formatDecimal(summary.balanceDue, summary.currencyCode)}.`)
        return
      }
    }

    let receivedAtIso: string | undefined
    if (receivedAt) {
      const receivedDate = new Date(receivedAt)
      if (Number.isNaN(receivedDate.getTime())) {
        setFormError('Enter a valid received date and time.')
        return
      }
      receivedAtIso = receivedDate.toISOString()
    }

    recordingRef.current = true
    setRecording(true)
    try {
      const input: RecordPaymentRequest = {
        amount: trimmedAmount,
        method,
        reference: reference.trim() ? reference.trim() : null,
        notes: notes.trim() ? notes.trim() : null,
        ...(receivedAtIso ? { receivedAt: receivedAtIso } : {}),
      }
      await recordInvoicePayment(request, selectedShop.id, invoiceId, input)
      setAmount('')
      setMethod('CASH')
      setReference('')
      setNotes('')
      setReceivedAt('')
      setSuccess('Payment recorded successfully.')
      setPage(1)
      setRefresh(value => value + 1)
    } catch (reason) {
      setActionError(paymentApiError(reason, 'record'))
    } finally {
      recordingRef.current = false
      setRecording(false)
    }
  }

  async function handleVoidPayment(paymentId: string) {
    if (!selectedShop || voidingRef.current) return
    const reason = voidReason.trim()
    if (!reason) {
      setActionError('A void reason is required.')
      return
    }
    if (!window.confirm('Void this payment? Its original payment record will remain in history.')) return

    setActionError('')
    setSuccess('')
    voidingRef.current = true
    setVoiding(true)
    try {
      await voidPayment(request, selectedShop.id, paymentId, { reason })
      setVoidPaymentId(null)
      setVoidReason('')
      setSuccess('Payment voided successfully.')
      setRefresh(value => value + 1)
    } catch (caught) {
      setActionError(paymentApiError(caught, 'void'))
    } finally {
      voidingRef.current = false
      setVoiding(false)
    }
  }

  return <section className="payment-panel" aria-labelledby="payment-panel-title">
    <h2 id="payment-panel-title">Payments</h2>

    {loading && <p className="payment-loading" aria-live="polite">Loading payments…</p>}

    {!loading && error && <div className="payment-error" role="alert">
      <span>{error}</span>
      <button type="button" className="payment-button" onClick={() => {
        setError('')
        setRefresh(value => value + 1)
      }}>Try again</button>
    </div>}

    {!loading && !error && <>
      {success && <p className="payment-success" role="status">{success}</p>}
      {actionError && <div className="payment-action-error" role="alert">{actionError}</div>}

      {summary && <dl className="payment-summary" aria-label="Invoice payment summary">
        <Detail label="Invoice total">{formatDecimal(summary.invoiceTotal, summary.currencyCode)}</Detail>
        <Detail label="Amount paid">{formatDecimal(summary.amountPaid, summary.currencyCode)}</Detail>
        <Detail label="Balance due">{formatDecimal(summary.balanceDue, summary.currencyCode)}</Detail>
        <div className="payment-detail">
          <dt>Payment status</dt>
          <dd><span className={`payment-status payment-status-${summary.paymentStatus.toLowerCase()}`}>{summary.paymentStatus}</span></dd>
        </div>
      </dl>}

      {role === 'OWNER' && summary && summary.paymentStatus !== 'PAID' && !isZeroDecimal(summary.balanceDue) && <form className="payment-record-form" onSubmit={handleRecordPayment} aria-labelledby="record-payment-title">
        <h3 id="record-payment-title">Record payment</h3>
        {formError && <p className="payment-form-error" role="alert">{formError}</p>}
        <div className="payment-form-grid">
          <label>
            <span>Amount <span aria-hidden="true">*</span></span>
            <input
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={event => setAmount(event.target.value)}
              placeholder={summary.balanceDue}
              disabled={recording}
              required
            />
          </label>
          <label>
            <span>Payment method <span aria-hidden="true">*</span></span>
            <select value={method} onChange={event => setMethod(event.target.value as PaymentRecord['method'])} disabled={recording}>
              <option value="CASH">CASH</option>
              <option value="CARD">CARD</option>
              <option value="BANK_TRANSFER">BANK TRANSFER</option>
              <option value="MOBILE_WALLET">MOBILE WALLET</option>
              <option value="OTHER">OTHER</option>
            </select>
          </label>
          <label>
            <span>Reference</span>
            <input type="text" value={reference} onChange={event => setReference(event.target.value)} maxLength={100} disabled={recording} />
          </label>
          <label>
            <span>Received date/time</span>
            <input type="datetime-local" value={receivedAt} onChange={event => setReceivedAt(event.target.value)} disabled={recording} />
          </label>
          <label className="payment-form-wide">
            <span>Internal notes</span>
            <textarea value={notes} onChange={event => setNotes(event.target.value)} maxLength={500} rows={3} disabled={recording} />
          </label>
        </div>
        <div className="payment-form-actions">
          <button type="submit" className="payment-button payment-button-primary" disabled={recording}>
            {recording ? 'Recording…' : 'Record payment'}
          </button>
        </div>
      </form>}

      <div className="payment-history-heading">
        <h3>Payment history</h3>
        <span>{meta.total} payment{meta.total === 1 ? '' : 's'}</span>
      </div>

      {!payments.length
        ? <p className="payment-empty">No payments have been recorded for this invoice.</p>
        : <div className="payment-history" role="list">
          {payments.map(payment => <article className="payment-record" role="listitem" key={payment.id}>
            <div className="payment-record-primary">
              <strong>{formatDecimal(payment.amount, payment.currencyCode)}</strong>
              <span className={`payment-record-status payment-record-status-${payment.status.toLowerCase()}`}>{payment.status}</span>
            </div>
            <dl className="payment-record-details">
              <Detail label="Payment method">{methodLabel(payment.method)}</Detail>
              <Detail label="Received date">{formatDate(payment.receivedAt)}</Detail>
              {role === 'OWNER' && <>
                <Detail label="Reference">{payment.reference ?? '—'}</Detail>
                <Detail label="Payment ID">{payment.id}</Detail>
                <Detail label="Invoice ID">{payment.invoiceId}</Detail>
                <Detail label="Created date">{formatDate(payment.createdAt)}</Detail>
                <Detail label="Voided date">{payment.voidedAt ? formatDate(payment.voidedAt) : '—'}</Detail>
                {payment.notes !== undefined && <Detail label="Internal notes">{payment.notes ?? '—'}</Detail>}
                {payment.recordedBy && <Detail label="Recorded by">{payment.recordedBy.name}</Detail>}
                {payment.recordedBy && <Detail label="Recorded by user ID">{payment.recordedBy.userId}</Detail>}
                {payment.voidReason !== undefined && <Detail label="Void reason">{payment.voidReason ?? '—'}</Detail>}
                {payment.voidedBy !== undefined && <Detail label="Voided by">{payment.voidedBy?.name ?? '—'}</Detail>}
                {payment.voidedBy && <Detail label="Voided by user ID">{payment.voidedBy.userId}</Detail>}
                {payment.status === 'ACTIVE' && <div className="payment-void-actions">
                  {voidPaymentId !== payment.id
                    ? <button type="button" className="payment-button payment-button-danger" disabled={voiding} onClick={() => {
                        setActionError('')
                        setSuccess('')
                        setVoidReason('')
                        setVoidPaymentId(payment.id)
                      }}>Void payment</button>
                    : <div className="payment-void-form">
                        <label>
                          <span>Void reason <span aria-hidden="true">*</span></span>
                          <input type="text" value={voidReason} onChange={event => setVoidReason(event.target.value)} maxLength={500} disabled={voiding} />
                        </label>
                        <div className="payment-void-form-actions">
                          <button type="button" className="payment-button" disabled={voiding} onClick={() => {
                            setVoidPaymentId(null)
                            setVoidReason('')
                            setActionError('')
                          }}>Cancel</button>
                          <button type="button" className="payment-button payment-button-danger" disabled={voiding} onClick={() => void handleVoidPayment(payment.id)}>
                            {voiding ? 'Voiding…' : 'Confirm void'}
                          </button>
                        </div>
                      </div>}
                </div>}
              </>}
              {role === 'TECHNICIAN' && payment.reference !== undefined && <Detail label="Reference">{payment.reference ?? '—'}</Detail>}
            </dl>
          </article>)}
        </div>}

      <nav className="payment-pagination" aria-label="Payment history pagination">
        <button type="button" className="payment-button" disabled={page <= 1} onClick={() => setPage(value => value - 1)}>Previous</button>
        <span>Page {meta.page} of {Math.max(1, meta.totalPages)}</span>
        <button type="button" className="payment-button" disabled={page >= meta.totalPages} onClick={() => setPage(value => value + 1)}>Next</button>
      </nav>
    </>}
  </section>
}
