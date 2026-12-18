// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TrackingLinkPanel from './TrackingLinkPanel'

vi.mock('qrcode.react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('qrcode.react')>()
  return {
    ...actual,
    QRCodeSVG: ({ value, ...props }: React.ComponentProps<typeof actual.QRCodeSVG>) => (
      <actual.QRCodeSVG {...props} value={value} data-encoded-value={value} />
    ),
  }
})

const generatedUrl = `http://localhost:3000/track#${'A'.repeat(43)}`

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('TrackingLinkPanel', () => {
  it('shows loading, displays the generated URL, and copies it', async () => {
    let resolveLink: (url: string) => void = () => undefined
    const generate = vi.fn(() => new Promise<string>((resolve) => {
      resolveLink = resolve
    }))
    const clipboardWrite = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: clipboardWrite },
    })
    render(<TrackingLinkPanel generate={generate} />)

    fireEvent.click(screen.getByRole('button', { name: 'Generate tracking link' }))
    expect(screen.getByRole('button', { name: 'Generating…' }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByText(/invalidates the previously issued link/)).toBeTruthy()

    await act(async () => resolveLink(generatedUrl))
    const urlField = await screen.findByRole('textbox', { name: 'Tracking URL' })
    expect((urlField as HTMLInputElement).value).toBe(generatedUrl)
    expect(screen.getByText('Tracking link generated. Share the latest link with your customer.')).toBeTruthy()
    expect(screen.getByRole('img', { name: 'QR code for the public repair tracking link' }).getAttribute('data-encoded-value')).toBe(generatedUrl)

    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
    await waitFor(() => expect(clipboardWrite).toHaveBeenCalledWith(generatedUrl))
    expect(await screen.findByText('Link copied to clipboard.')).toBeTruthy()
  })

  it('only shows QR controls after successful link generation and downloads the rendered SVG', async () => {
    const generate = vi.fn().mockResolvedValue(generatedUrl)
    const createObjectUrl = vi.fn().mockReturnValue('blob:tracking-qr')
    const revokeObjectUrl = vi.fn()
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectUrl })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectUrl })
    let downloadedFilename = ''
    const clickLink = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLElement) {
      downloadedFilename = (this as HTMLAnchorElement).download
    })
    render(<TrackingLinkPanel generate={generate} />)

    expect(screen.queryByRole('button', { name: 'Download QR Code' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Print QR Code' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Generate tracking link' }))

    const downloadButton = await screen.findByRole('button', { name: 'Download QR Code' })
    expect(screen.getByRole('img', { name: 'QR code for the public repair tracking link' }).getAttribute('data-encoded-value')).toBe(generatedUrl)
    fireEvent.click(downloadButton)

    expect(createObjectUrl).toHaveBeenCalledWith(expect.objectContaining({ type: 'image/svg+xml;charset=utf-8' }))
    expect(clickLink).toHaveBeenCalledOnce()
    expect(downloadedFilename).toBe('repair-tracking-qr.svg')
    expect(revokeObjectUrl).toHaveBeenCalledWith('blob:tracking-qr')
  })

  it('prints the QR code using the browser print dialog', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined)
    render(<TrackingLinkPanel generate={vi.fn().mockResolvedValue(generatedUrl)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Generate tracking link' }))

    fireEvent.click(await screen.findByRole('button', { name: 'Print QR Code' }))
    expect(print).toHaveBeenCalledOnce()
  })

  it('shows a safe error without exposing token-bearing errors', async () => {
    const secret = 'sensitive-tracking-token'
    const generate = vi.fn().mockRejectedValue(new Error(`Request failed for ${secret}`))
    render(<TrackingLinkPanel generate={generate} />)

    fireEvent.click(screen.getByRole('button', { name: 'Generate tracking link' }))
    const error = await screen.findByRole('alert')

    expect(error.textContent).toBe('Unable to generate a tracking link. Please try again.')
    expect(error.textContent).not.toContain(secret)
  })
})
