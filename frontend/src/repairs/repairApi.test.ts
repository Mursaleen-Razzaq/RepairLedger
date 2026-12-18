import { describe, expect, it } from 'vitest'
import { generateTrackingLink } from './repairApi'
import type { ApiRequestOptions } from '../lib/api'

describe('generateTrackingLink', () => {
  it('uses the authenticated repair tracking-link endpoint and returns a same-origin URL', async () => {
    const trackingToken = 'A'.repeat(43)
    const calls: Array<{ path: string; options?: Omit<ApiRequestOptions, 'token'> }> = []
    const request = async <T,>(path: string, options?: Omit<ApiRequestOptions, 'token'>): Promise<T> => {
      calls.push({ path, options })
      expect(path).toBe('/shops/shop%2F1/repairs/repair%3F1/tracking-link')
      expect(options).toEqual({ method: 'POST' })
      return {
        trackingToken,
        trackingUrl: `/track#${trackingToken}`,
      } as T
    }

    const url = await generateTrackingLink(request, 'shop/1', 'repair?1')

    expect(url).toBe(`${window.location.origin}/track#${trackingToken}`)
    expect(calls).toEqual([{
      path: '/shops/shop%2F1/repairs/repair%3F1/tracking-link',
      options: { method: 'POST' },
    }])
  })

  it('does not expose server errors or reject unsafe generated URLs verbatim', async () => {
    const trackingToken = 'A'.repeat(43)
    const request = async <T,>(): Promise<T> => ({
      trackingToken,
      trackingUrl: `https://untrusted.example/track#${trackingToken}`,
    } as T)

    await expect(generateTrackingLink(request, 'shop', 'repair')).rejects.toThrow(
      'Unable to generate a tracking link. Please try again.',
    )
  })
})
