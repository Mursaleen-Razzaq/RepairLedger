import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { EstimateItemType } from '@prisma/client';
import { CreateEstimateDto } from './create-estimate.dto';
import { EstimateItemDto } from './estimate-item.dto';

describe('Estimate DTO validation', () => {
  it('rejects negative price, quantity, discount, and tax values', async () => {
    const invalidItems = [
      { type: EstimateItemType.PART, description: 'Part', quantity: '1', unitPrice: '-1.00' },
      { type: EstimateItemType.LABOR, description: 'Labor', quantity: '-1', unitPrice: '1.00' },
    ];
    for (const item of invalidItems) {
      const errors = await validate(plainToInstance(EstimateItemDto, item));
      expect(errors.length).toBeGreaterThan(0);
    }

    for (const field of ['discount', 'tax'] as const) {
      const dto = plainToInstance(CreateEstimateDto, {
        items: [], [field]: '-0.01',
      });
      const errors = await validate(dto);
      expect(errors.map((error) => error.property)).toContain(field);
    }
  });

  it('does not accept a client-supplied final total', async () => {
    const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });

    await expect(pipe.transform({ items: [], total: '1.00' }, {
      type: 'body', metatype: CreateEstimateDto,
    })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('accepts a fractional labor quantity and valid estimate amounts', async () => {
    const dto = plainToInstance(CreateEstimateDto, {
      items: [{ type: EstimateItemType.LABOR, description: 'Labor', quantity: '1.25', unitPrice: '80.00' }],
      tax: '5.00', discount: '10.00',
    });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
  });
});
