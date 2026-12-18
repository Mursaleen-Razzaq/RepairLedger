import { useRef, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import './TrackingLinkPanel.css'

interface TrackingLinkPanelProps {
  generate: () => Promise<string>
}

function TrackingLinkPanel({ generate }: TrackingLinkPanelProps) {
  const [trackingUrl, setTrackingUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [copying, setCopying] = useState(false)
  const [error, setError] = useState('')
  const [copyMessage, setCopyMessage] = useState('')
  const qrCodeRef = useRef<SVGSVGElement>(null)

  async function createLink() {
    setLoading(true)
    setTrackingUrl('')
    setError('')
    setCopyMessage('')
    try {
      setTrackingUrl(await generate())
    } catch {
      setError('Unable to generate a tracking link. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  async function copyLink() {
    if (!trackingUrl) return
    setCopying(true)
    setCopyMessage('')
    try {
      await navigator.clipboard.writeText(trackingUrl)
      setCopyMessage('Link copied to clipboard.')
    } catch {
      setCopyMessage('Copy is unavailable. Select the URL above to copy it.')
    } finally {
      setCopying(false)
    }
  }

  function downloadQrCode() {
    const qrCode = qrCodeRef.current
    if (!qrCode) return

    const file = new Blob([new XMLSerializer().serializeToString(qrCode)], {
      type: 'image/svg+xml;charset=utf-8',
    })
    const fileUrl = URL.createObjectURL(file)
    const downloadLink = document.createElement('a')
    downloadLink.href = fileUrl
    downloadLink.download = 'repair-tracking-qr.svg'
    downloadLink.click()
    URL.revokeObjectURL(fileUrl)
  }

  function printQrCode() {
    window.print()
  }

  return (
    <section className="tracking-link-panel" aria-live="polite" aria-busy={loading}>
      <div className="tracking-link-heading">
        <div>
          <h3>Public repair tracking</h3>
          <p>Share a private link so your customer can view approved repair updates.</p>
        </div>
        <button className="customer-secondary-button" type="button" disabled={loading} onClick={() => void createLink()}>
          {loading ? 'Generating…' : 'Generate tracking link'}
        </button>
      </div>
      <p className="tracking-link-warning">
        Generating a new link invalidates the previously issued link. Share the latest link with your customer.
      </p>
      {error && <p className="tracking-link-error" role="alert">{error}</p>}
      {trackingUrl && (
        <>
          <p className="tracking-link-generated" role="status">Tracking link generated. Share the latest link with your customer.</p>
          <div className="tracking-link-result">
            <label htmlFor="generated-tracking-url">Tracking URL</label>
            <div className="tracking-link-copy-row">
              <input
                id="generated-tracking-url"
                type="url"
                readOnly
                value={trackingUrl}
                onFocus={(event) => event.currentTarget.select()}
              />
              <button className="customer-secondary-button" type="button" disabled={copying} onClick={() => void copyLink()}>
                {copying ? 'Copying…' : 'Copy link'}
              </button>
            </div>
            {copyMessage && (
              <p className={copyMessage.startsWith('Link copied') ? 'tracking-link-copy-success' : 'tracking-link-error'} role="status">
                {copyMessage}
              </p>
            )}
          </div>
          <section className="tracking-qr" aria-labelledby="tracking-qr-heading">
            <div className="tracking-qr-print-target">
              <div className="tracking-qr-print-heading">
                <h4>Repair tracking</h4>
                <p>Scan to view the latest repair update.</p>
              </div>
              <QRCodeSVG
                ref={qrCodeRef}
                className="tracking-qr-image"
                value={trackingUrl}
                size={256}
                level="M"
                marginSize={4}
                title="QR code for the public repair tracking link"
                role="img"
              />
            </div>
            <div className="tracking-qr-controls" aria-labelledby="tracking-qr-heading">
              <div>
                <h4 id="tracking-qr-heading">QR code</h4>
                <p>Customers can scan this code to open the public tracking page.</p>
              </div>
              <div className="tracking-qr-buttons">
                <button className="customer-secondary-button" type="button" onClick={downloadQrCode}>
                  Download QR Code
                </button>
                <button className="customer-secondary-button" type="button" onClick={printQrCode}>
                  Print QR Code
                </button>
              </div>
            </div>
          </section>
        </>
      )}
    </section>
  )
}

export default TrackingLinkPanel
