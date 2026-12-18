import type { ApiRequestOptions } from '../lib/api'

export type InvoiceItemType = 'PART' | 'LABOR' | 'OTHER'

export interface InvoiceItem {
  id: string
  type: InvoiceItemType
  description: string
  quantity: string
  unitPrice: string
  total: string
}

export interface Invoice {
  id: string
  invoiceNumber: string
  shopId: string
  repairTicketId: string
  estimateId: string
  estimateRevision: number
  currencyCode: string
  subtotal: string
  discount: string
  tax: string
  total: string
  createdAt: string
  items: InvoiceItem[]
}

export interface InvoiceList {
  data: Invoice[]
  meta: { page: number; limit: number; total: number; totalPages: number }
}

type Request = <T>(path: string, options?: Omit<ApiRequestOptions, 'token'>) => Promise<T>

const shopPath = (shopId: string, suffix: string) =>
  `/shops/${encodeURIComponent(shopId)}/${suffix}`

export function listInvoices(request: Request, shopId: string, page = 1, limit = 20, repairTicketId?: string) {
  const query = new URLSearchParams({ page: String(page), limit: String(limit) })
  if (repairTicketId) query.set('repairTicketId', repairTicketId)
  return request<InvoiceList>(`${shopPath(shopId, 'invoices')}?${query}`)
}

export async function listAllInvoices(request: Request, shopId: string): Promise<Invoice[]> {
  const invoices: Invoice[] = []
  let page = 1
  let totalPages = 1
  while (page <= totalPages) {
    const result = await listInvoices(request, shopId, page, 100)
    invoices.push(...result.data)
    totalPages = result.meta.totalPages
    page += 1
  }
  return invoices
}

export async function findInvoiceForEstimate(
  request: Request,
  shopId: string,
  repairTicketId: string,
  estimateId: string,
): Promise<Invoice | null> {
  let page = 1
  let totalPages = 1
  while (page <= totalPages) {
    const result = await listInvoices(request, shopId, page, 100, repairTicketId)
    const existing = result.data.find(invoice => invoice.estimateId === estimateId)
    if (existing) return existing
    totalPages = result.meta.totalPages
    page += 1
  }
  return null
}

export function getInvoice(request: Request, shopId: string, invoiceId: string) {
  return request<Invoice>(shopPath(shopId, `invoices/${encodeURIComponent(invoiceId)}`))
}

export function createInvoice(request: Request, shopId: string, estimateId: string) {
  return request<Invoice>(shopPath(shopId, `estimates/${encodeURIComponent(estimateId)}/invoice`), {
    method: 'POST',
  })
}
