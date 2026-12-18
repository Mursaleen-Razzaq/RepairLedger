import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { TrackingLookupDto } from './tracking-lookup.dto';

describe('TrackingLookupDto', () => {
  it('accepts string token input and rejects non-string values', async () => {
    expect(await validate(plainToInstance(TrackingLookupDto, { token: 'A'.repeat(43) })))
      .toHaveLength(0);
    expect(await validate(plainToInstance(TrackingLookupDto, { token: 123 })))
      .not.toHaveLength(0);
    expect(await validate(plainToInstance(TrackingLookupDto, { token: 'A'.repeat(65) })))
      .toHaveLength(0);
  });
});
