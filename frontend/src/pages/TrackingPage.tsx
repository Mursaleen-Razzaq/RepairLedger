import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  lookupTracking,
  TrackingApiError,
  type PublicTrackingResponse,
} from '../tracking/trackingApi'
import './TrackingPage.css'

type TrackingState =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'invalid' }
  | { status: 'unavailable' }
  | { status: 'success'; repair: PublicTrackingResponse }

function tokenFromHash(hash: string): string | null {
  const fragment = hash.startsWith('#') ? hash.slice(1) : hash
  if (!fragment) return null
  const params = new URLSearchParams(fragment)
  return params.has('token') ? params.get('token') : fragment
}

function readableStatus(status: string): string {
  return status
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

function TrackingPage() {
  const hasReadFragment = useRef(false)
  const [token, setToken] = useState<string | null>(null)
  const [tokenReady, setTokenReady] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<TrackingState>({ status: 'loading' })

  useLayoutEffect(() => {
    if (hasReadFragment.current) return
    hasReadFragment.current = true

    const initialHash = window.location.hash
    const initialToken = tokenFromHash(initialHash)
    if (initialHash) {
      window.history.replaceState(
        window.history.state,
        document.title,
        `${window.location.pathname}${window.location.search}`,
      )
    }
    setToken(initialToken)
    setTokenReady(true)
  }, [])

  useEffect(() => {
    if (!tokenReady) return
    if (!token) return

    let active = true
    const controller = new AbortController()
    void lookupTracking(token, controller.signal)
      .then((repair) => {
        if (active) setState({ status: 'success', repair })
      })
      .catch((error: unknown) => {
        if (!active) return
        setState({
          status: error instanceof TrackingApiError && error.kind === 'not-found'
            ? 'invalid'
            : 'unavailable',
        })
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [token, tokenReady, attempt])

  const retry = () => {
    setState({ status: 'loading' })
    setAttempt((current) => current + 1)
  }
  const visibleState: TrackingState = tokenReady && !token ? { status: 'missing' } : state

  return (
    <div className="tracking-page">
      <a className="skip-link" href="#tracking-main">Skip to tracking information</a>
      <header className="tracking-header">
        <Link className="tracking-brand" to="/" aria-label="RepairLedger home">
          <span className="tracking-brand-mark" aria-hidden="true">R</span>
          <span>Repair<span>Ledger</span></span>
        </Link>
        <span className="tracking-private-label">Private repair tracking</span>
      </header>

      <main className="tracking-main" id="tracking-main">
        <section className="tracking-card" aria-live="polite" aria-busy={visibleState.status === 'loading'}>
          {visibleState.status === 'loading' && (
            <div className="tracking-message">
              <span className="tracking-spinner" aria-hidden="true" />
              <h1>Checking your repair</h1>
              <p>We're getting the latest update for you.</p>
            </div>
          )}

          {visibleState.status === 'missing' && (
            <div className="tracking-message">
              <span className="tracking-symbol tracking-symbol-info" aria-hidden="true">i</span>
              <h1>This link is missing its tracking code</h1>
              <p>Open the full link sent by your repair shop, or ask them to send it again.</p>
            </div>
          )}

          {visibleState.status === 'invalid' && (
            <div className="tracking-message" role="alert">
              <span className="tracking-symbol tracking-symbol-warning" aria-hidden="true">!</span>
              <h1>This tracking link isn't available</h1>
              <p>It may be incorrect, expired, or not yet issued. Ask your repair shop for a current link.</p>
            </div>
          )}

          {visibleState.status === 'unavailable' && (
            <div className="tracking-message" role="alert">
              <span className="tracking-symbol tracking-symbol-warning" aria-hidden="true">!</span>
              <h1>We can't load your repair update right now</h1>
              <p>Please check your connection and try again in a moment.</p>
              <button className="tracking-retry" type="button" onClick={retry}>
                Try again
              </button>
            </div>
          )}

          {visibleState.status === 'success' && <TrackingResult repair={visibleState.repair} />}
        </section>
      </main>

      <footer className="tracking-footer">
        <span>Questions about your repair? Contact the shop that shared this link.</span>
      </footer>
    </div>
  )
}

function TrackingResult({ repair }: { repair: PublicTrackingResponse }) {
  return (
    <>
      <div className="tracking-result-heading">
        <div>
          <span className="tracking-eyebrow">YOUR REPAIR UPDATE</span>
          <h1>{repair.title}</h1>
          <p>Ticket <strong>{repair.ticketNumber}</strong></p>
        </div>
        <span className="tracking-status">
          <span className="tracking-status-dot" aria-hidden="true" />
          {readableStatus(repair.status)}
        </span>
      </div>

      <section className="tracking-details" aria-label="Repair details">
        <h2>Device</h2>
        <dl className="tracking-device-grid">
          <div><dt>Brand</dt><dd>{repair.device.brand || 'Not provided'}</dd></div>
          <div><dt>Model</dt><dd>{repair.device.model || 'Not provided'}</dd></div>
          <div><dt>Type</dt><dd>{repair.device.type}</dd></div>
        </dl>
      </section>

      <section className="tracking-details" aria-label="Important dates">
        <h2>Timing</h2>
        <dl className="tracking-date-grid">
          <div><dt>Received</dt><dd>{formatDate(repair.receivedAt)}</dd></div>
          <div><dt>Last updated</dt><dd>{formatDate(repair.updatedAt)}</dd></div>
          {repair.expectedAt && (
            <div><dt>Expected completion</dt><dd>{formatDate(repair.expectedAt)}</dd></div>
          )}
        </dl>
      </section>

      <p className="tracking-note">This page shows the latest information shared by your repair shop.</p>
    </>
  )
}

export default TrackingPage
