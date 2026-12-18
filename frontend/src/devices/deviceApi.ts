import type { ApiRequestOptions } from '../lib/api'

export type DeviceType = 'MOBILE' | 'TABLET' | 'LAPTOP' | 'DESKTOP' | 'SMARTWATCH' | 'OTHER'
export interface Device { id: string; customerId: string; type: DeviceType; brand: string | null; model: string | null; serialNumber: string | null; color: string | null; description: string | null; isActive: boolean; createdAt: string; updatedAt: string }
export interface DeviceListResponse { data: Device[]; meta: { page: number; limit: number; total: number; totalPages: number } }
export interface DeviceInput { customerId?: string; type?: DeviceType; brand?: string | null; model?: string | null; serialNumber?: string | null; color?: string | null; description?: string | null }
type Request = <T>(path: string, options?: Omit<ApiRequestOptions, 'token'>) => Promise<T>
const path = (shop: string, id?: string) => `/shops/${encodeURIComponent(shop)}/devices${id ? `/${encodeURIComponent(id)}` : ''}`
export async function listDevices(request: Request, shop: string, query: {page:number;limit:number;search:string;customerId:string}): Promise<DeviceListResponse> {
  const params = new URLSearchParams({page:String(query.page),limit:String(query.limit)}); if(query.search) params.set('search',query.search); if(query.customerId) params.set('customerId',query.customerId)
  return request<DeviceListResponse>(`${path(shop)}?${params}`)
}
export const getDevice = (request: Request, shop: string, id: string) => request<Device>(path(shop,id))
export const createDevice = (request: Request, shop: string, input: DeviceInput) => request<Device>(path(shop),{method:'POST',body:input})
export const updateDevice = (request: Request, shop: string, id: string, input: DeviceInput) => { if(!Object.keys(input).length) throw new Error('At least one device field is required.'); return request<Device>(path(shop,id),{method:'PATCH',body:input}) }
export const archiveDevice = (request: Request, shop: string, id: string) => request<Device>(path(shop,id),{method:'DELETE'})
