import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { useAuth } from '../auth/AuthContext'
import { ApiError } from '../lib/api'
import { SELECTED_SHOP_SESSION_KEY, clearSelectedShopSession } from '../lib/session'

export type ShopRole = 'OWNER' | 'ADMIN' | 'MANAGER' | 'TECHNICIAN' | 'RECEPTIONIST'

export interface Shop {
  id: string
  name: string
  slug: string
  email: string | null
  phone: string | null
  address: string | null
  isActive: boolean
  createdAt: string
  updatedAt: string
  role: ShopRole
}

export interface CreateShopInput {
  name: string
  slug?: string
  email?: string
  phone?: string
  address?: string
}

type ShopLoadStatus = 'idle' | 'loading' | 'ready' | 'error'

interface ShopContextValue {
  shops: Shop[]
  selectedShop: Shop | null
  selectedShopId: string | null
  status: ShopLoadStatus
  error: string | null
  refresh: () => Promise<void>
  selectShop: (shopId: string) => void
  createShop: (input: CreateShopInput) => Promise<Shop>
}

const ShopContext = createContext<ShopContextValue | null>(null)
const SHOP_ROLES: ShopRole[] = ['OWNER', 'ADMIN', 'MANAGER', 'TECHNICIAN', 'RECEPTIONIST']

function readSelectedShopId(): string | null {
  try {
    return sessionStorage.getItem(SELECTED_SHOP_SESSION_KEY)
  } catch {
    return null
  }
}

function saveSelectedShopId(shopId: string): void {
  try {
    sessionStorage.setItem(SELECTED_SHOP_SESSION_KEY, shopId)
  } catch {
    throw new Error('Unable to save the selected shop in this browser session.')
  }
}

function isShopRole(value: unknown): value is ShopRole {
  return typeof value === 'string' && SHOP_ROLES.includes(value as ShopRole)
}

function parseShop(value: unknown): Shop {
  if (typeof value !== 'object' || value === null) {
    throw new ApiError('The server returned an invalid shop response.', 0)
  }
  const shop = value as Record<string, unknown>
  if (
    typeof shop.id !== 'string'
    || typeof shop.name !== 'string'
    || typeof shop.slug !== 'string'
    || (typeof shop.email !== 'string' && shop.email !== null)
    || (typeof shop.phone !== 'string' && shop.phone !== null)
    || (typeof shop.address !== 'string' && shop.address !== null)
    || typeof shop.isActive !== 'boolean'
    || typeof shop.createdAt !== 'string'
    || typeof shop.updatedAt !== 'string'
    || !isShopRole(shop.role)
  ) {
    throw new ApiError('The server returned an invalid shop response.', 0)
  }

  return {
    id: shop.id,
    name: shop.name,
    slug: shop.slug,
    email: shop.email,
    phone: shop.phone,
    address: shop.address,
    isActive: shop.isActive,
    createdAt: shop.createdAt,
    updatedAt: shop.updatedAt,
    role: shop.role,
  }
}

function parseShopList(value: unknown): Shop[] {
  if (!Array.isArray(value)) throw new ApiError('The server returned an invalid shop list.', 0)
  return value.map(parseShop)
}

export function ShopProvider({ children }: { children: ReactNode }) {
  const { status: authStatus, user, request } = useAuth()
  const [shops, setShops] = useState<Shop[]>([])
  const [selectedShopId, setSelectedShopId] = useState<string | null>(readSelectedShopId)
  const [status, setStatus] = useState<ShopLoadStatus>(authStatus === 'authenticated' ? 'loading' : 'idle')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (authStatus === 'unauthenticated') {
      clearSelectedShopSession()
      return
    }
    if (authStatus !== 'authenticated' || !user) return

    let active = true
    void request<unknown>('/shops')
      .then((result) => {
        if (!active) return
        const nextShops = parseShopList(result)
        setShops(nextShops)
        const savedId = readSelectedShopId()
        const savedShop = nextShops.find((shop) => shop.id === savedId)
        if (savedShop?.isActive) {
          setSelectedShopId(savedShop.id)
        } else {
          clearSelectedShopSession()
          setSelectedShopId(null)
        }
        setError(null)
        setStatus('ready')
      })
      .catch((caught: unknown) => {
        if (!active) return
        setError(caught instanceof Error ? caught.message : 'Unable to load your shops.')
        setStatus('error')
      })

    return () => {
      active = false
    }
  }, [authStatus, user, request])

  const refresh = useCallback(async () => {
    if (authStatus !== 'authenticated') return
    setStatus('loading')
    setError(null)
    try {
      const result = await request<unknown>('/shops')
      const nextShops = parseShopList(result)
      setShops(nextShops)
      const savedId = readSelectedShopId()
      const savedShop = nextShops.find((shop) => shop.id === savedId)
      if (savedShop?.isActive) {
        setSelectedShopId(savedShop.id)
      } else {
        clearSelectedShopSession()
        setSelectedShopId(null)
      }
      setStatus('ready')
    } catch (caught: unknown) {
      setError(caught instanceof Error ? caught.message : 'Unable to load your shops.')
      setStatus('error')
      throw caught
    }
  }, [authStatus, request])

  const selectShop = useCallback((shopId: string) => {
    const shop = shops.find((item) => item.id === shopId)
    if (!shop?.isActive) throw new Error('Choose an active shop to continue.')
    saveSelectedShopId(shop.id)
    setSelectedShopId(shop.id)
  }, [shops])

  const createShop = useCallback(async (input: CreateShopInput) => {
    const created = parseShop(await request<unknown>('/shops', { method: 'POST', body: input }))
    setShops((current) => [...current.filter((shop) => shop.id !== created.id), created])
    saveSelectedShopId(created.id)
    setSelectedShopId(created.id)
    setStatus('ready')
    setError(null)
    return created
  }, [request])

  const selectedShop = useMemo(
    () => shops.find((shop) => shop.id === selectedShopId && shop.isActive) ?? null,
    [shops, selectedShopId],
  )
  const value = useMemo(() => ({
    shops: authStatus === 'authenticated' ? shops : [],
    selectedShop: authStatus === 'authenticated' ? selectedShop : null,
    selectedShopId: authStatus === 'authenticated' ? selectedShop?.id ?? null : null,
    status: authStatus === 'authenticated' && status === 'idle' ? 'loading' : status,
    error,
    refresh,
    selectShop,
    createShop,
  }), [authStatus, shops, selectedShop, status, error, refresh, selectShop, createShop])

  return <ShopContext.Provider value={value}>{children}</ShopContext.Provider>
}

// eslint-disable-next-line react/only-export-components
export function useShop(): ShopContextValue {
  const context = useContext(ShopContext)
  if (!context) throw new Error('useShop must be used within a ShopProvider.')
  return context
}
