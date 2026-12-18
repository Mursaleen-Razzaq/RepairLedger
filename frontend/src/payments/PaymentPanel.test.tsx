// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PaymentPanel from './PaymentPanel'
import {
  listInvoicePayments,
  recordInvoicePayment,
  voidPayment,
  type PaymentHistoryResponse,
  type PaymentMutationResponse,
} from './paymentApi'

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  selectedShop: {
    id: 'shop-1',
    name: 'Main Shop',
    role: 'OWNER' as 'OWNER' | 'TECHNICIAN',
  },
}))

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({ request: mocks.request }),
}))

vi.mock('../shops/ShopContext', () => ({
  useShop: () => ({ selectedShop: mocks.selectedShop }),
}))

vi.mock('./paymentApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./paymentApi')>()
  return {
    ...actual,
    listInvoicePayments: vi.fn(),
    recordInvoicePayment: vi.fn(),
    voidPayment: vi.fn(),
  }
})

const listMock = vi.mocked(listInvoicePayments)
const recordMock = vi.mocked(recordInvoicePayment)
const voidMock = vi.mocked(voidPayment)

const ownerPayment = {
  id: 'payment-1',
  invoiceId: 'invoice-1',
  amount: '40.00',
  currencyCode: 'PKR',
  method: 'CASH' as const,
  reference: null,
  receivedAt: '2026-12-11T10:00:00.000Z',
  createdAt: '2026-12-11T10:00:00.000Z',
  status: 'ACTIVE' as const,
  voidedAt: null,
  notes: 'Owner note',
  recordedBy: { userId: 'owner-1', name: 'Shop owner' },
  voidReason: null,
  voidedBy: null,
}

const history: PaymentHistoryResponse = {
  data: [ownerPayment],
  summary: {
    invoiceTotal: '100.00',
    amountPaid: '40.00',
    balanceDue: '60.00',
    paymentStatus: 'PARTIALLY_PAID',
    currencyCode: 'PKR',
  },
  meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
}

beforeEach(() => {
  mocks.selectedShop.role = 'OWNER'
  mocks.request.mockReset()
  listMock.mockReset()
  recordMock.mockReset()
  voidMock.mockReset()
  listMock.mockResolvedValue(history)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('PaymentPanel mutations', () => {
  it('records an OWNER payment with decimal strings and refreshes history', async () => {
    const mutation: PaymentMutationResponse = {
      payment: ownerPayment,
      summary: history.summary,
    }
    recordMock.mockResolvedValue(mutation)
    listMock
      .mockResolvedValueOnce(history)
      .mockResolvedValueOnce({
        data: [{ ...ownerPayment, amount: '60.25' }],
        summary: {
          invoiceTotal: '100.00',
          amountPaid: '60.25',
          balanceDue: '39.75',
          paymentStatus: 'PARTIALLY_PAID',
          currencyCode: 'PKR',
        },
        meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
      })
    render(<PaymentPanel invoiceId="invoice-1" />)

    await screen.findByRole('heading', { name: 'Record payment' })
    fireEvent.change(screen.getByRole('textbox', { name: /Amount/ }), { target: { value: '20.25' } })
    fireEvent.change(screen.getByRole('textbox', { name: /Reference/ }), { target: { value: 'RCPT-1' } })
    fireEvent.change(screen.getByRole('textbox', { name: /Internal notes/ }), { target: { value: 'Desk payment' } })
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }))

    await waitFor(() => expect(recordMock).toHaveBeenCalledWith(
      mocks.request,
      'shop-1',
      'invoice-1',
      {
        amount: '20.25',
        method: 'CASH',
        reference: 'RCPT-1',
        notes: 'Desk payment',
      },
    ))
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(2))
    expect((await screen.findAllByText('60.25 PKR')).length).toBeGreaterThan(0)
    expect((await screen.findAllByText('39.75 PKR')).length).toBeGreaterThan(0)
    expect((await screen.findByRole('status')).textContent).toContain('Payment recorded successfully.')
  })

  it('rejects an OWNER amount above the displayed outstanding balance without submitting', async () => {
    render(<PaymentPanel invoiceId="invoice-1" />)

    await screen.findByRole('heading', { name: 'Record payment' })
    fireEvent.change(screen.getByRole('textbox', { name: /Amount/ }), { target: { value: '60.01' } })
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }))

    expect((await screen.findByRole('alert')).textContent).toContain('Amount cannot exceed')
    expect(recordMock).not.toHaveBeenCalled()
  })

  it('shows no recording or voiding controls for TECHNICIAN', async () => {
    mocks.selectedShop.role = 'TECHNICIAN'
    render(<PaymentPanel invoiceId="invoice-1" />)

    await screen.findAllByText('40.00 PKR')
    expect(screen.queryByRole('heading', { name: 'Record payment' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Void payment' })).toBeNull()
    expect(screen.queryByText('Owner note')).toBeNull()
  })

  it('requires a reason and confirms before voiding an active payment', async () => {
    listMock
      .mockResolvedValueOnce(history)
      .mockResolvedValueOnce({
        data: [{ ...ownerPayment, status: 'VOIDED', voidedAt: '2026-12-12T10:00:00.000Z' }],
        summary: {
          invoiceTotal: '100.00',
          amountPaid: '0.00',
          balanceDue: '100.00',
          paymentStatus: 'UNPAID',
          currencyCode: 'PKR',
        },
        meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
      })
    voidMock.mockResolvedValue({
      payment: { ...ownerPayment, status: 'VOIDED', voidedAt: '2026-12-12T10:00:00.000Z' },
      summary: {
        ...history.summary,
        amountPaid: '0.00',
        balanceDue: '100.00',
        paymentStatus: 'UNPAID',
      },
    })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<PaymentPanel invoiceId="invoice-1" />)

    fireEvent.click(await screen.findByRole('button', { name: 'Void payment' }))
    fireEvent.change(screen.getByRole('textbox', { name: /Void reason/ }), { target: { value: 'Wrong invoice' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm void' }))

    await waitFor(() => expect(voidMock).toHaveBeenCalledWith(
      mocks.request,
      'shop-1',
      'payment-1',
      { reason: 'Wrong invoice' },
    ))
    expect(confirm).toHaveBeenCalledOnce()
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(2))
    expect((await screen.findAllByText('100.00 PKR')).length).toBeGreaterThan(0)
    expect((await screen.findByRole('status')).textContent).toContain('Payment voided successfully.')
  })

  it('prevents duplicate recording submissions while a request is running', async () => {
    let resolveRecord: (value: PaymentMutationResponse) => void = () => undefined
    recordMock.mockImplementation(() => new Promise<PaymentMutationResponse>(resolve => {
      resolveRecord = resolve
    }))
    render(<PaymentPanel invoiceId="invoice-1" />)

    await screen.findByRole('heading', { name: 'Record payment' })
    fireEvent.change(screen.getByRole('textbox', { name: /Amount/ }), { target: { value: '20.00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }))
    fireEvent.click(screen.getByRole('button', { name: 'Recording…' }))

    expect(recordMock).toHaveBeenCalledTimes(1)
    resolveRecord({ payment: ownerPayment, summary: history.summary })
  })

  it('rejects an active void without a reason and does not confirm', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<PaymentPanel invoiceId="invoice-1" />)

    fireEvent.click(await screen.findByRole('button', { name: 'Void payment' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm void' }))

    expect((await screen.findByRole('alert')).textContent).toContain('A void reason is required.')
    expect(confirm).not.toHaveBeenCalled()
    expect(voidMock).not.toHaveBeenCalled()
  })

  it('hides the record payment form for a fully paid invoice', async () => {
    listMock.mockResolvedValueOnce({
      data: [{ ...ownerPayment, amount: '100.00' }],
      summary: {
        invoiceTotal: '100.00',
        amountPaid: '100.00',
        balanceDue: '0.00',
        paymentStatus: 'PAID',
        currencyCode: 'PKR',
      },
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    })
    render(<PaymentPanel invoiceId="invoice-1" />)

    await screen.findByText('PAID')
    expect(screen.queryByRole('heading', { name: 'Record payment' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Void payment' })).toBeTruthy()
  })
})
