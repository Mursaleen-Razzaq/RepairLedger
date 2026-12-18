import { apiRequest, type ApiRequestOptions } from '../lib/api'

export type EstimateStatus = 'DRAFT' | 'SENT' | 'APPROVED' | 'REJECTED' | 'EXPIRED'
export type EstimateItemType = 'PART' | 'LABOR' | 'OTHER'

export interface EstimateItemInput {
  type: EstimateItemType
  description: string
  quantity: string
  unitPrice: string
}

export interface EstimateItem extends EstimateItemInput {
  id: string
  total: string
  createdAt: string
}

export interface Estimate {
  id: string
  repairTicketId: string
  revision: number
  status: EstimateStatus
  currencyCode: string
  subtotal: string
  tax: string
  discount: string
  total: string
  notes: string | null
  sentAt: string | null
  tokenExpiresAt: string | null
  approvedAt: string | null
  rejectedAt: string | null
  items: EstimateItem[]
  repairTicket: {
    id: string
    ticketNumber: string
    title: string
    customer: { id: string; name: string }
  }
}

export interface PublicEstimate extends Omit<Estimate, 'repairTicket' | 'repairTicketId' | 'items' | 'createdAt' | 'updatedAt'> {
  items: Array<Pick<EstimateItem, 'type' | 'description' | 'quantity' | 'unitPrice' | 'total'>>
  repairTicket: {
    ticketNumber: string
    title: string
    customer: { name: string }
    device: { type: string; brand: string | null; model: string | null }
  }
}

interface EstimateList {
  data: Estimate[]
  meta: { page: number; limit: number; total: number; totalPages: number }
}

type Request = <T>(path: string, options?: Omit<ApiRequestOptions, 'token'>) => Promise<T>

const shopPath = (shopId: string, suffix: string) =>
  `/shops/${encodeURIComponent(shopId)}/${suffix}`

export function listEstimates(request: Request, shopId: string) {
  return request<EstimateList>(`${shopPath(shopId, 'estimates')}?page=1&limit=100`)
}

export function createEstimate(
  request: Request,
  shopId: string,
  repairId: string,
  input: { items: EstimateItemInput[]; tax: string; discount: string; notes: string },
) {
  return request<Estimate>(shopPath(shopId, `repairs/${encodeURIComponent(repairId)}/estimates`), {
    method: 'POST', body: input,
  })
}

export function updateEstimate(
  request: Request,
  shopId: string,
  estimateId: string,
  input: { items: EstimateItemInput[]; tax: string; discount: string; notes: string },
) {
  return request<Estimate>(shopPath(shopId, `estimates/${encodeURIComponent(estimateId)}`), {
    method: 'PATCH', body: input,
  })
}

export function sendEstimate(request: Request, shopId: string, estimateId: string) {
  return request<{ estimate: Estimate; approvalUrl: string; expiresAt: string }>(
    shopPath(shopId, `estimates/${encodeURIComponent(estimateId)}/send`), { method: 'POST' },
  )
}

export function getPublicEstimate(token: string) {
  return requestPublic<PublicEstimate>(`/public/estimates/${encodeURIComponent(token)}`)
}

export function respondToEstimate(token: string, action: 'approve' | 'reject', reason?: string) {
  return requestPublic<{ estimate: PublicEstimate; response: { status: 'APPROVED' | 'REJECTED'; reason?: string } }>(
    `/public/estimates/${encodeURIComponent(token)}/${action}`,
    { method: 'POST', ...(reason !== undefined ? { body: { reason } } : {}) },
  )
}

function requestPublic<T>(path: string, options: Omit<ApiRequestOptions, 'token'> = {}) {
  return apiRequest<T>(path, options)
}
