// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import TrackingPage from './TrackingPage'
import {
  lookupTracking,
  TrackingApiError,
  type PublicTrackingResponse,
} from '../tracking/trackingApi'

vi.mock('../tracking/trackingApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../tracking/trackingApi')>()
  return {
    ...actual,
    lookupTracking: vi.fn(),
  }
})

const lookupMock = vi.mocked(lookupTracking)
const token = 'A'.repeat(43)
const publicRepair: PublicTrackingResponse = {
  status: 'IN_REPAIR',
  ticketNumber: 'RL-1042',
  device: { brand: 'Northstar', model: 'Phone 8', type: 'PHONE' },
  title: 'Replace damaged screen',
  receivedAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-02T10:00:00.000Z',
  expectedAt: '2026-12-05T16:30:00.000Z',
}

function renderPage() {
  return render(<MemoryRouter initialEntries={['/track']}><TrackingPage /></MemoryRouter>)
}

describe('public tracking page', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', `/track#${token}`)
    lookupMock.mockReset()
  })

  afterEach(() => {
    cleanup()
  })

  it('renders the approved repair fields and removes the token from browser history', async () => {
    const privateFields = {
      customerPhone: '555-0101',
      customerEmail: 'private@example.test',
      address: '12 Private Lane',
      serialNumber: 'SECRET-SERIAL',
      diagnosis: 'Private diagnosis',
      technician: 'Private technician',
      estimate: 'Private estimate',
      invoice: 'Private invoice',
      internalId: 'private-id',
    }
    lookupMock.mockResolvedValue({ ...publicRepair, ...privateFields })
    renderPage()

    expect(await screen.findByText('Replace damaged screen')).toBeTruthy()
    expect(screen.getByText('RL-1042')).toBeTruthy()
    expect(screen.getByText('In Repair')).toBeTruthy()
    expect(screen.getByText('Northstar')).toBeTruthy()
    expect(screen.getByText('Phone 8')).toBeTruthy()
    expect(screen.getByText('PHONE')).toBeTruthy()
    expect(screen.getByText('Expected completion')).toBeTruthy()
    expect(screen.queryByText(/555-0101|private@example\.test|Private Lane|SECRET-SERIAL|Private diagnosis|Private technician|Private estimate|Private invoice|private-id/)).toBeNull()
    expect(window.location.hash).toBe('')
    expect(lookupMock).toHaveBeenCalledWith(token, expect.any(AbortSignal))
  })

  it('explains when a tracking token is missing without making a request', async () => {
    window.history.replaceState(null, '', '/track')
    renderPage()

    expect(await screen.findByText('This link is missing its tracking code')).toBeTruthy()
    expect(lookupMock).not.toHaveBeenCalled()
  })

  it('shows a friendly message for an invalid, expired, or unissued link', async () => {
    lookupMock.mockRejectedValue(new TrackingApiError('not-found'))
    renderPage()

    expect(await screen.findByText('This tracking link isn’t available')).toBeTruthy()
    expect(screen.getByText(/incorrect, expired, or not yet issued/)).toBeTruthy()
  })

  it('shows an unavailable state and retries the lookup', async () => {
    lookupMock
      .mockRejectedValueOnce(new TrackingApiError('unavailable'))
      .mockResolvedValueOnce(publicRepair)
    renderPage()

    const retry = await screen.findByRole('button', { name: 'Try again' })
    fireEvent.click(retry)

    await waitFor(() => expect(screen.getByText('Replace damaged screen')).toBeTruthy())
    expect(lookupMock).toHaveBeenCalledTimes(2)
  })

  it('omits expected completion when the service has no estimate', async () => {
    lookupMock.mockResolvedValue({ ...publicRepair, expectedAt: null })
    renderPage()

    expect(await screen.findByText('Replace damaged screen')).toBeTruthy()
    expect(screen.queryByText('Expected completion')).toBeNull()
  })
})
