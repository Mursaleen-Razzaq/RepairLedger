import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListInvoicesDto } from './list-invoices.dto';

describe('ListInvoicesDto', () => {
  it('transforms and accepts valid pagination and repair filters', async () => {
    const dto = plainToInstance(ListInvoicesDto, { page: '2', limit: '25', repairTicketId: ' repair_1 ' });
    expect(await validate(dto)).toHaveLength(0);
    expect(dto).toEqual({ page: 2, limit: 25, repairTicketId: 'repair_1' });
  });

  it('rejects invalid page, limit, and repair filter values', async () => {
    const dto = plainToInstance(ListInvoicesDto, { page: '0', limit: '101', repairTicketId: 42 });
    const errors = await validate(dto);
    expect(errors.map(({ property }) => property)).toEqual(expect.arrayContaining(['page', 'limit', 'repairTicketId']));
  });
});
