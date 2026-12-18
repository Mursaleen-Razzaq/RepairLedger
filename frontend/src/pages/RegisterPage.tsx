import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import './AuthPages.css'

interface RegistrationFields {
  name: string
  email: string
  password: string
  phone: string
}

const EMPTY_FIELDS: RegistrationFields = { name: '', email: '', password: '', phone: '' }

function validate(fields: RegistrationFields): string | null {
  const name = fields.name.trim()
  const email = fields.email.trim()
  if (name.length < 2 || name.length > 100) return 'Name must be between 2 and 100 characters.'
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return 'Enter a valid email address (up to 254 characters).'
  }
  if (fields.password.length < 12 || fields.password.length > 72) {
    return 'Password must be between 12 and 72 characters.'
  }
  if (fields.phone.trim().length > 32) return 'Phone must be 32 characters or fewer.'
  return null
}

function RegisterPage() {
  const { register, status } = useAuth()
  const navigate = useNavigate()
  const [fields, setFields] = useState(EMPTY_FIELDS)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (status === 'authenticated') return <Navigate to="/app/shops" replace />

  function updateField(field: keyof RegistrationFields, value: string) {
    setFields((current) => ({ ...current, [field]: value }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const validationError = validate(fields)
    if (validationError) {
      setError(validationError)
      return
    }

    setError(null)
    setSubmitting(true)
    try {
      await register({
        name: fields.name.trim(),
        email: fields.email.trim(),
        password: fields.password,
        ...(fields.phone.trim() ? { phone: fields.phone.trim() } : {}),
      })
      navigate('/app/shops', { replace: true })
    } catch (caught: unknown) {
      setError(caught instanceof Error ? caught.message : 'Unable to create your account. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main id="main" className="section-wrap features-section">
      <span className="eyebrow">GET STARTED</span>
      <h1>Create a RepairLedger account</h1>
      <form className="auth-form" onSubmit={handleSubmit}>
        <label htmlFor="register-name">Name</label>
        <input
          id="register-name"
          name="name"
          type="text"
          autoComplete="name"
          minLength={2}
          maxLength={100}
          required
          value={fields.name}
          onChange={(event) => updateField('name', event.target.value)}
        />
        <label htmlFor="register-email">Email</label>
        <input
          id="register-email"
          name="email"
          type="email"
          autoComplete="email"
          maxLength={254}
          required
          value={fields.email}
          onChange={(event) => updateField('email', event.target.value)}
        />
        <label htmlFor="register-password">Password</label>
        <input
          id="register-password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={12}
          maxLength={72}
          required
          value={fields.password}
          onChange={(event) => updateField('password', event.target.value)}
        />
        <label htmlFor="register-phone">Phone <span>(optional)</span></label>
        <input
          id="register-phone"
          name="phone"
          type="tel"
          autoComplete="tel"
          maxLength={32}
          value={fields.phone}
          onChange={(event) => updateField('phone', event.target.value)}
        />
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="auth-submit" type="submit" disabled={submitting}>
          {submitting ? 'Creating account…' : 'Create account'}
        </button>
      </form>
      <nav aria-label="Registration navigation">
        <Link to="/login">Log in</Link>{' · '}
        <Link to="/">Back to home</Link>
      </nav>
    </main>
  )
}

export default RegisterPage
