import { afterEach, describe, expect, it, vi } from 'vitest'
import { lookupTracking, TrackingApiError } from './trackingApi'

const token = 'A'.repeat(43)
const response = {
  status: 'IN_REPAIR',
  ticketNumber: 'RL-1042',
  device: { brand: 'Northstar', model: 'Phone 8', type: 'PHONE' },
  title: 'Replace damaged screen',
  receivedAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-02T10:00:00.000Z',
  expectedAt: null,
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('tracking API client', () => {
  it('posts the token in the body to Express without caching or credentials', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ...response,
      customerPhone: 'private phone',
      internalId: 'private id',
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await lookupTracking(token)
    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit]

    expect(url).toBe('/tracking/lookup')
    expect(options.method).toBe('POST')
    expect(options.body).toBe(JSON.stringify({ token }))
    expect(options.cache).toBe('no-store')
    expect(options.credentials).toBe('omit')
    expect(result).toEqual(response)
    expect(result).not.toHaveProperty('customerPhone')
    expect(result).not.toHaveProperty('internalId')
  })

  it('maps lookup errors without exposing upstream response details', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('private upstream details', { status: 404 })))

    await expect(lookupTracking(token)).rejects.toMatchObject({
      name: TrackingApiError.name,
      kind: 'not-found',
    })
  })
})
