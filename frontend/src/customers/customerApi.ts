import { ApiError, type ApiRequestOptions } from '../lib/api'

export interface Customer {
  id: string
  name: string
  email: string | null
  phone: string
  address: string | null
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface CustomerListMeta {
  page: number
  limit: number
  total: number
  totalPages: number
}

export interface CustomerListResponse {
  data: Customer[]
  meta: CustomerListMeta
}

export interface CustomerListQuery {
  page?: number
  limit?: number
  search?: string
}

export interface CreateCustomerInput {
  name: string
  phone: string
  email?: string | null
  address?: string | null
}

export interface UpdateCustomerInput {
  name?: string
  phone?: string
  email?: string | null
  address?: string | null
}

export type CustomerApiRequest = <T>(
  path: string,
  options?: Omit<ApiRequestOptions, 'token'>,
) => Promise<T>

function parseCustomer(value: unknown): Customer {
  if (typeof value !== 'object' || value === null) {
    throw new ApiError('The server returned an invalid customer response.', 0)
  }
  const customer = value as Record<string, unknown>
  if (
    typeof customer.id !== 'string'
    || typeof customer.name !== 'string'
    || (typeof customer.email !== 'string' && customer.email !== null)
    || typeof customer.phone !== 'string'
    || (typeof customer.address !== 'string' && customer.address !== null)
    || typeof customer.isActive !== 'boolean'
    || typeof customer.createdAt !== 'string'
    || typeof customer.updatedAt !== 'string'
  ) {
    throw new ApiError('The server returned an invalid customer response.', 0)
  }
  return {
    id: customer.id,
    name: customer.name,
    email: customer.email,
    phone: customer.phone,
    address: customer.address,
    isActive: customer.isActive,
    createdAt: customer.createdAt,
    updatedAt: customer.updatedAt,
  }
}

function parseCustomerList(value: unknown): CustomerListResponse {
  if (typeof value !== 'object' || value === null) {
    throw new ApiError('The server returned an invalid customer list.', 0)
  }
  const response = value as Record<string, unknown>
  if (!Array.isArray(response.data) || typeof response.meta !== 'object' || response.meta === null) {
    throw new ApiError('The server returned an invalid customer list.', 0)
  }
  const meta = response.meta as Record<string, unknown>
  if (
    !Number.isInteger(meta.page)
    || !Number.isInteger(meta.limit)
    || !Number.isInteger(meta.total)
    || !Number.isInteger(meta.totalPages)
  ) {
    throw new ApiError('The server returned invalid customer pagination data.', 0)
  }
  return {
    data: response.data.map(parseCustomer),
    meta: {
      page: meta.page as number,
      limit: meta.limit as number,
      total: meta.total as number,
      totalPages: meta.totalPages as number,
    },
  }
}

function customerPath(shopId: string, customerId?: string): string {
  const shopPath = `/shops/${encodeURIComponent(shopId)}/customers`
  return customerId ? `${shopPath}/${encodeURIComponent(customerId)}` : shopPath
}

export async function listCustomers(
  request: CustomerApiRequest,
  shopId: string,
  query: CustomerListQuery = {},
): Promise<CustomerListResponse> {
  const page = query.page ?? 1
  const limit = query.limit ?? 20
  const search = query.search?.trim() ?? ''
  if (!Number.isInteger(page) || page < 1) throw new Error('Page must be a positive integer.')
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Page size must be between 1 and 100.')
  if (search.length > 100) throw new Error('Search must be 100 characters or fewer.')

  const params = new URLSearchParams({ page: String(page), limit: String(limit) })
  if (search) params.set('search', search)
  const result = await request<unknown>(`${customerPath(shopId)}?${params.toString()}`)
  return parseCustomerList(result)
}

export async function getCustomer(
  request: CustomerApiRequest,
  shopId: string,
  customerId: string,
): Promise<Customer> {
  return parseCustomer(await request<unknown>(customerPath(shopId, customerId)))
}

export async function createCustomer(
  request: CustomerApiRequest,
  shopId: string,
  input: CreateCustomerInput,
): Promise<Customer> {
  return parseCustomer(await request<unknown>(customerPath(shopId), { method: 'POST', body: input }))
}

export async function updateCustomer(
  request: CustomerApiRequest,
  shopId: string,
  customerId: string,
  input: UpdateCustomerInput,
): Promise<Customer> {
  if (Object.keys(input).length === 0) throw new Error('At least one customer field must be changed.')
  return parseCustomer(await request<unknown>(customerPath(shopId, customerId), { method: 'PATCH', body: input }))
}

export async function deleteCustomer(
  request: CustomerApiRequest,
  shopId: string,
  customerId: string,
): Promise<Customer> {
  return parseCustomer(await request<unknown>(customerPath(shopId, customerId), { method: 'DELETE' }))
}
