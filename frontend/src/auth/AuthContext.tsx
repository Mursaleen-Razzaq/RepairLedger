import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError, apiRequest, type ApiRequestOptions } from '../lib/api'
import { AUTH_TOKEN_SESSION_KEY, clearSelectedShopSession } from '../lib/session'

export interface AuthUser {
  id: string
  name: string
  email: string
  phone: string | null
  isActive: boolean
  createdAt: string
  updatedAt: string
}

interface AuthResponse {
  accessToken: string
  user: AuthUser
}

interface RegisterInput {
  name: string
  email: string
  password: string
  phone?: string
}

type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'error'

interface AuthContextValue {
  user: AuthUser | null
  status: AuthStatus
  sessionError: string | null
  login: (email: string, password: string) => Promise<void>
  register: (input: RegisterInput) => Promise<void>
  request: <T>(path: string, options?: Omit<ApiRequestOptions, 'token'>) => Promise<T>
  logout: () => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

function readSessionToken(): string | null {
  try {
    return sessionStorage.getItem(AUTH_TOKEN_SESSION_KEY)
  } catch {
    return null
  }
}

function clearSessionToken(): void {
  try {
    sessionStorage.removeItem(AUTH_TOKEN_SESSION_KEY)
  } catch {
    // Auth state is still cleared if browser storage is unavailable.
  }
}

function isAuthUser(value: unknown): value is AuthUser {
  if (typeof value !== 'object' || value === null) return false
  const user = value as Record<string, unknown>
  return typeof user.id === 'string'
    && typeof user.name === 'string'
    && typeof user.email === 'string'
    && (typeof user.phone === 'string' || user.phone === null)
    && typeof user.isActive === 'boolean'
    && typeof user.createdAt === 'string'
    && typeof user.updatedAt === 'string'
}

function parseAuthResponse(value: unknown): AuthResponse {
  if (typeof value !== 'object' || value === null) {
    throw new ApiError('The server returned an invalid authentication response.', 0)
  }
  const result = value as Record<string, unknown>
  if (typeof result.accessToken !== 'string' || !result.accessToken || !isAuthUser(result.user)) {
    throw new ApiError('The server returned an invalid authentication response.', 0)
  }
  return { accessToken: result.accessToken, user: result.user }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const [user, setUser] = useState<AuthUser | null>(null)
  const [status, setStatus] = useState<AuthStatus>(() => readSessionToken() ? 'loading' : 'unauthenticated')
  const [sessionError, setSessionError] = useState<string | null>(null)

  useEffect(() => {
    const storedToken = readSessionToken()
    if (!storedToken) {
      return
    }

    let active = true

    void apiRequest<unknown>('/auth/me', { token: storedToken })
      .then((profile) => {
        if (!active) return
        if (!isAuthUser(profile)) throw new ApiError('The server returned an invalid profile response.', 0)
        setUser(profile)
        setSessionError(null)
        setStatus('authenticated')
      })
      .catch((error: unknown) => {
        if (!active) return
        if (error instanceof ApiError && error.status === 401) {
          clearSessionToken()
          setUser(null)
          setStatus('unauthenticated')
          navigate('/login', { replace: true })
          return
        }
        setUser(null)
        setSessionError(error instanceof Error ? error.message : 'Unable to restore your session.')
        setStatus('error')
      })

    return () => {
      active = false
    }
  }, [navigate])

  const acceptAuthResponse = useCallback((value: unknown) => {
    const authResponse = parseAuthResponse(value)
    try {
      sessionStorage.setItem(AUTH_TOKEN_SESSION_KEY, authResponse.accessToken)
    } catch {
      throw new Error('Unable to save your session in this browser. Check your browser storage settings.')
    }
    setUser(authResponse.user)
    setSessionError(null)
    setStatus('authenticated')
  }, [])

  const login = useCallback(async (email: string, password: string) => {
    const response = await apiRequest<unknown>('/auth/login', {
      method: 'POST',
      body: { email, password },
    })
    acceptAuthResponse(response)
  }, [acceptAuthResponse])

  const register = useCallback(async (input: RegisterInput) => {
    const response = await apiRequest<unknown>('/auth/register', {
      method: 'POST',
      body: input,
    })
    acceptAuthResponse(response)
  }, [acceptAuthResponse])

  const request = useCallback(<T,>(path: string, options: Omit<ApiRequestOptions, 'token'> = {}) => {
    const token = readSessionToken()
    if (!token) throw new ApiError('Your session has expired. Please log in again.', 401)
    return apiRequest<T>(path, { ...options, token })
  }, [])

  const logout = useCallback(() => {
    clearSessionToken()
    clearSelectedShopSession()
    setUser(null)
    setSessionError(null)
    setStatus('unauthenticated')
  }, [])

  const value = useMemo(() => ({ user, status, sessionError, login, register, request, logout }), [
    user,
    status,
    sessionError,
    login,
    register,
    request,
    logout,
  ])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react/only-export-components
export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used within an AuthProvider.')
  return context
}
