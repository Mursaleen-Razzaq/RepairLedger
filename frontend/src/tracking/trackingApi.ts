export interface PublicTrackingResponse {
  status: string
  ticketNumber: string
  device: {
    brand: string | null
    model: string | null
    type: string
  }
  title: string
  receivedAt: string
  updatedAt: string
  expectedAt: string | null
}

export type TrackingApiErrorKind = 'not-found' | 'unavailable'

export class TrackingApiError extends Error {
  readonly kind: TrackingApiErrorKind

  constructor(kind: TrackingApiErrorKind) {
    super(kind === 'not-found'
      ? 'This tracking link is unavailable.'
      : 'The tracking service is unavailable.')
    this.name = 'TrackingApiError'
    this.kind = kind
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isDateString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !Number.isNaN(Date.parse(value))
}

function parsePublicTrackingResponse(value: unknown): PublicTrackingResponse | null {
  if (!isRecord(value) || !isRecord(value.device)) return null
  const device = value.device
  if (
    typeof value.status !== 'string'
    || typeof value.ticketNumber !== 'string'
    || typeof value.title !== 'string'
    || !isDateString(value.receivedAt)
    || !isDateString(value.updatedAt)
    || !(value.expectedAt === null || isDateString(value.expectedAt))
    || !(device.brand === null || typeof device.brand === 'string')
    || !(device.model === null || typeof device.model === 'string')
    || typeof device.type !== 'string'
  ) {
    return null
  }

  return {
    status: value.status,
    ticketNumber: value.ticketNumber,
    device: {
      brand: device.brand,
      model: device.model,
      type: device.type,
    },
    title: value.title,
    receivedAt: value.receivedAt,
    updatedAt: value.updatedAt,
    expectedAt: value.expectedAt,
  }
}

export async function lookupTracking(
  token: string,
  signal?: AbortSignal,
): Promise<PublicTrackingResponse> {
  let response: Response
  try {
    response = await fetch('/tracking/lookup', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ token }),
      cache: 'no-store',
      credentials: 'omit',
      signal,
    })
  } catch {
    throw new TrackingApiError('unavailable')
  }

  if (!response.ok) {
    throw new TrackingApiError(response.status === 400 || response.status === 404
      ? 'not-found'
      : 'unavailable')
  }

  try {
    const result = parsePublicTrackingResponse(await response.json())
    if (!result) throw new TrackingApiError('unavailable')
    return result
  } catch {
    throw new TrackingApiError('unavailable')
  }
}
