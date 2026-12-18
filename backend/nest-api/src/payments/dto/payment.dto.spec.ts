import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PaymentMethod } from '@prisma/client';
import { CreatePaymentDto } from './create-payment.dto';
import { ListPaymentsDto } from './list-payments.dto';
import { VoidPaymentDto } from './void-payment.dto';

describe('payment DTO validation', () => {
  it.each([
    ['1', true],
    ['0.01', true],
    ['9999999999.99', true],
    ['0', false],
    ['-1.00', false],
    ['1.001', false],
    ['10000000000', false],
    ['1e2', false],
    [1, false],
  ])('validates amount %p as %s', async (amount, valid) => {
    const dto = plainToInstance(CreatePaymentDto, {
      amount,
      method: PaymentMethod.CASH,
    });
    const errors = await validate(dto);
    expect(errors.some((error) => error.property === 'amount')).toBe(!valid);
  });

  it.each(Object.values(PaymentMethod))(
    'accepts payment method %s',
    async (method) => {
      const dto = plainToInstance(CreatePaymentDto, {
        amount: '10.00',
        method,
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    },
  );

  it('trims optional text and converts blank values to null', async () => {
    const dto = plainToInstance(CreatePaymentDto, {
      amount: '10.00',
      method: PaymentMethod.CARD,
      reference: '  CARD-123  ',
      notes: '   ',
    });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
    expect(dto.reference).toBe('CARD-123');
    expect(dto.notes).toBeNull();
  });

  it('rejects oversized optional strings and malformed or timezone-free timestamps', async () => {
    const tooLong = plainToInstance(CreatePaymentDto, {
      amount: '1.00',
      method: PaymentMethod.OTHER,
      reference: 'x'.repeat(101),
      notes: 'x'.repeat(501),
      receivedAt: '2026-12-10T10:00:00',
    });
    const errors = await validate(tooLong);
    expect(errors.map((error) => error.property)).toEqual(
      expect.arrayContaining(['reference', 'notes', 'receivedAt']),
    );
  });

  it('requires a nonblank void reason of at most 500 characters', async () => {
    for (const reason of ['', '   ', 'x'.repeat(501)]) {
      const dto = plainToInstance(VoidPaymentDto, { reason });
      expect(await validate(dto)).not.toHaveLength(0);
    }
    const valid = plainToInstance(VoidPaymentDto, {
      reason: '  Wrong invoice  ',
    });
    expect(await validate(valid)).toHaveLength(0);
    expect(valid.reason).toBe('Wrong invoice');
  });

  it('applies pagination defaults at the service boundary and rejects invalid query bounds', async () => {
    const valid = plainToInstance(ListPaymentsDto, { page: '2', limit: '100' });
    expect(await validate(valid)).toHaveLength(0);
    expect(valid.page).toBe(2);
    expect(valid.limit).toBe(100);

    for (const query of [{ page: '0' }, { page: '1.5' }, { limit: '101' }]) {
      expect(
        await validate(plainToInstance(ListPaymentsDto, query)),
      ).not.toHaveLength(0);
    }
  });
});
