import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError } from '../lib/api'
import { useShop } from '../shops/ShopContext'
import './AuthPages.css'
import './ShopPages.css'

interface ShopFormFields {
  name: string
  slug: string
  email: string
  phone: string
  address: string
}

const EMPTY_FIELDS: ShopFormFields = { name: '', slug: '', email: '', phone: '', address: '' }

function validate(fields: ShopFormFields): string | null {
  const name = fields.name.trim()
  const slug = fields.slug.trim().toLowerCase()
  const email = fields.email.trim()
  if (name.length < 2 || name.length > 120) return 'Shop name must be between 2 and 120 characters.'
  if (slug.length > 100) return 'Slug must be 100 characters or fewer.'
  if (slug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    return 'Slug can contain lowercase letters, numbers, and single hyphens.'
  }
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return 'Enter a valid email address of 254 characters or fewer.'
  }
  if (fields.phone.trim().length > 32) return 'Phone must be 32 characters or fewer.'
  if (fields.address.trim().length > 300) return 'Address must be 300 characters or fewer.'
  return null
}

function CreateShopPage() {
  const { createShop, status, error: shopError, refresh } = useShop()
  const navigate = useNavigate()
  const [fields, setFields] = useState(EMPTY_FIELDS)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function updateField(field: keyof ShopFormFields, value: string) {
    setFields((current) => ({ ...current, [field]: value }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const validationError = validate(fields)
    if (validationError) {
      setError(validationError)
      return
    }

    const slug = fields.slug.trim().toLowerCase()
    setError(null)
    setSubmitting(true)
    try {
      await createShop({
        name: fields.name.trim(),
        ...(slug ? { slug } : {}),
        ...(fields.email.trim() ? { email: fields.email.trim() } : {}),
        ...(fields.phone.trim() ? { phone: fields.phone.trim() } : {}),
        ...(fields.address.trim() ? { address: fields.address.trim() } : {}),
      })
      navigate('/app/dashboard', { replace: true })
    } catch (caught: unknown) {
      if (caught instanceof ApiError && caught.status === 409) {
        setError('That shop slug is already in use. Choose a different slug and try again.')
      } else {
        setError(caught instanceof Error ? caught.message : 'Unable to create the shop. Please try again.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  if (status === 'idle' || status === 'loading') {
    return <main className="section-wrap features-section" aria-live="polite">Loading your shops…</main>
  }
  if (status === 'error') {
    return (
      <main className="section-wrap features-section" role="alert">
        <p>{shopError ?? 'Unable to load your shops.'}</p>
        <button className="auth-submit" type="button" onClick={() => void refresh().catch(() => undefined)}>
          Try again
        </button>
      </main>
    )
  }

  return (
    <main id="main" className="section-wrap features-section shop-page">
      <span className="eyebrow">SET UP YOUR WORKSPACE</span>
      <h1>Create a shop</h1>
      <p>Enter the shop details you want associated with this workspace.</p>
      <form className="auth-form shop-form" onSubmit={handleSubmit}>
        <label htmlFor="shop-name">Shop name</label>
        <input
          id="shop-name"
          name="name"
          type="text"
          minLength={2}
          maxLength={120}
          required
          value={fields.name}
          onChange={(event) => updateField('name', event.target.value)}
        />
        <label htmlFor="shop-slug">Slug <span>(optional)</span></label>
        <input
          id="shop-slug"
          name="slug"
          type="text"
          maxLength={100}
          value={fields.slug}
          onChange={(event) => updateField('slug', event.target.value)}
          aria-describedby="shop-slug-help"
        />
        <small id="shop-slug-help">Use lowercase letters, numbers, and hyphens. Leave blank to generate it from the shop name.</small>
        <label htmlFor="shop-email">Email <span>(optional)</span></label>
        <input
          id="shop-email"
          name="email"
          type="email"
          maxLength={254}
          value={fields.email}
          onChange={(event) => updateField('email', event.target.value)}
        />
        <label htmlFor="shop-phone">Phone <span>(optional)</span></label>
        <input
          id="shop-phone"
          name="phone"
          type="tel"
          maxLength={32}
          value={fields.phone}
          onChange={(event) => updateField('phone', event.target.value)}
        />
        <label htmlFor="shop-address">Address <span>(optional)</span></label>
        <textarea
          id="shop-address"
          name="address"
          maxLength={300}
          rows={3}
          value={fields.address}
          onChange={(event) => updateField('address', event.target.value)}
        />
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="auth-submit" type="submit" disabled={submitting}>
          {submitting ? 'Creating shop…' : 'Create shop'}
        </button>
      </form>
      <Link to="/app/shops">Back to shop selection</Link>
    </main>
  )
}

export default CreateShopPage
