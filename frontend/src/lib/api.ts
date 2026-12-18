const API_BASE_PATH = '/api'

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  token?: string
  body?: unknown
}

export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

function getErrorMessage(payload: unknown, status: number): string {
  if (typeof payload === 'object' && payload !== null && 'message' in payload) {
    const message = payload.message
    if (typeof message === 'string' && message.trim()) return message
    if (Array.isArray(message)) {
      const messages = message.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      if (messages.length > 0) return messages.join(' ')
    }
  }

  return `Request failed (${status}). Please try again.`
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  const headers = new Headers({ Accept: 'application/json' })

  if (options.body !== undefined) headers.set('Content-Type', 'application/json')
  if (options.token) headers.set('Authorization', `Bearer ${options.token}`)

  let response: Response
  try {
    response = await fetch(`${API_BASE_PATH}${normalizedPath}`, {
      method: options.method ?? 'GET',
      headers,
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      credentials: 'omit',
    })
  } catch {
    throw new ApiError('Unable to reach the server. Check your connection and try again.', 0)
  }

  const responseText = await response.text()
  let payload: unknown
  if (responseText) {
    try {
      payload = JSON.parse(responseText) as unknown
    } catch {
      payload = undefined
    }
  }

  if (!response.ok) throw new ApiError(getErrorMessage(payload, response.status), response.status)
  if (response.status === 204 || !responseText) return undefined as T
  if (payload === undefined) throw new ApiError('The server returned an invalid response.', response.status)
  return payload as T
}
