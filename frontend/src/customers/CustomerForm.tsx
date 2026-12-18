import { useState, type FormEvent } from 'react'
import type { Customer, CreateCustomerInput, UpdateCustomerInput } from './customerApi'

interface CustomerFormFields {
  name: string
  phone: string
  email: string
  address: string
}

interface CustomerFormProps {
  customer?: Customer
  onSave: (input: CreateCustomerInput | UpdateCustomerInput) => Promise<void>
  onCancel?: () => void
}

function fieldsFromCustomer(customer?: Customer): CustomerFormFields {
  return {
    name: customer?.name ?? '',
    phone: customer?.phone ?? '',
    email: customer?.email ?? '',
    address: customer?.address ?? '',
  }
}

function validEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

function CustomerForm({ customer, onSave, onCancel }: CustomerFormProps) {
  const [fields, setFields] = useState(() => fieldsFromCustomer(customer))
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  function updateField(field: keyof CustomerFormFields, value: string) {
    setFields((current) => ({ ...current, [field]: value }))
    setError(null)
    setSuccess(null)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = fields.name.trim()
    const phone = fields.phone.trim()
    const email = fields.email.trim()
    const address = fields.address.trim()

    if (name.length < 1 || name.length > 120) {
      setError('Name must be between 1 and 120 characters.')
      return
    }
    if (phone.length < 1 || phone.length > 32) {
      setError('Phone must be between 1 and 32 characters.')
      return
    }
    if (email && (email.length > 254 || !validEmail(email))) {
      setError('Enter a valid email address of 254 characters or fewer.')
      return
    }
    if (address.length > 300) {
      setError('Address must be 300 characters or fewer.')
      return
    }

    let payload: CreateCustomerInput | UpdateCustomerInput
    if (customer) {
      const changes: UpdateCustomerInput = {}
      if (name !== customer.name) changes.name = name
      if (phone !== customer.phone) changes.phone = phone
      const normalizedEmail = email ? email.toLowerCase() : null
      if (normalizedEmail !== customer.email) changes.email = normalizedEmail
      const normalizedAddress = address || null
      if (normalizedAddress !== customer.address) changes.address = normalizedAddress
      if (Object.keys(changes).length === 0) {
        setError('Change at least one field before saving.')
        return
      }
      payload = changes
    } else {
      payload = {
        name,
        phone,
        email: email ? email.toLowerCase() : null,
        address: address || null,
      }
    }

    setError(null)
    setSuccess(null)
    setSubmitting(true)
    try {
      await onSave(payload)
      setSuccess(customer ? 'Customer updated successfully.' : 'Customer created successfully.')
      if (!customer) setFields({ name: '', phone: '', email: '', address: '' })
    } catch (caught: unknown) {
      setError(caught instanceof Error ? caught.message : 'Unable to save this customer.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form className="auth-form customer-form" onSubmit={handleSubmit}>
      <label htmlFor={customer ? 'edit-customer-name' : 'new-customer-name'}>Name</label>
      <input
        id={customer ? 'edit-customer-name' : 'new-customer-name'}
        name="name"
        type="text"
        minLength={1}
        maxLength={120}
        required
        value={fields.name}
        onChange={(event) => updateField('name', event.target.value)}
      />
      <label htmlFor={customer ? 'edit-customer-phone' : 'new-customer-phone'}>Phone</label>
      <input
        id={customer ? 'edit-customer-phone' : 'new-customer-phone'}
        name="phone"
        type="tel"
        minLength={1}
        maxLength={32}
        required
        value={fields.phone}
        onChange={(event) => updateField('phone', event.target.value)}
      />
      <label htmlFor={customer ? 'edit-customer-email' : 'new-customer-email'}>Email <span>(optional)</span></label>
      <input
        id={customer ? 'edit-customer-email' : 'new-customer-email'}
        name="email"
        type="email"
        maxLength={254}
        value={fields.email}
        onChange={(event) => updateField('email', event.target.value)}
      />
      <label htmlFor={customer ? 'edit-customer-address' : 'new-customer-address'}>Address <span>(optional)</span></label>
      <textarea
        id={customer ? 'edit-customer-address' : 'new-customer-address'}
        name="address"
        maxLength={300}
        rows={3}
        value={fields.address}
        onChange={(event) => updateField('address', event.target.value)}
      />
      {error && <p className="auth-error" role="alert">{error}</p>}
      {success && <p className="customer-success" role="status">{success}</p>}
      <div className="customer-form-actions">
        <button className="auth-submit" type="submit" disabled={submitting}>
          {submitting ? 'Saving…' : customer ? 'Save changes' : 'Create customer'}
        </button>
        {onCancel && <button className="customer-cancel" type="button" onClick={onCancel} disabled={submitting}>Cancel</button>}
      </div>
    </form>
  )
}

export default CustomerForm
