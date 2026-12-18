import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateRepairDto } from './create-repair.dto';
import { UpdateRepairDto } from './update-repair.dto';

describe('Repair DTO validation', () => {
  it.each([
    [{ title: 'Screen repair', problemDescription: 'Cracked screen' }, 'deviceId'],
    [{ deviceId: 'device_1', title: '', problemDescription: 'Cracked screen' }, 'title'],
    [{ deviceId: 'device_1', title: 'Screen repair' }, 'problemDescription'],
    [{ deviceId: 'device_1', title: 'Screen repair', problemDescription: 'Issue', expectedAt: 'not-a-date' }, 'expectedAt'],
  ])('rejects invalid repair creation payload %#', async (payload, property) => {
    const dto = plainToInstance(CreateRepairDto, payload);
    const errors = await validate(dto);

    expect(errors.map((error) => error.property)).toContain(property);
  });

  it('rejects an update with an empty or whitespace-only title', async () => {
    for (const title of ['', '   ']) {
      const dto = plainToInstance(UpdateRepairDto, { title });
      const errors = await validate(dto);
      expect(errors.map((error) => error.property)).toContain('title');
    }
  });

  it('accepts valid creation and update payloads', async () => {
    const createErrors = await validate(plainToInstance(CreateRepairDto, {
      deviceId: 'device_1', title: ' Screen repair ',
      problemDescription: ' Cracked screen ', expectedAt: '2030-05-20T12:00:00.000Z',
    }));
    const updateErrors = await validate(plainToInstance(UpdateRepairDto, {
      title: ' Screen repair ', problemDescription: ' Replaced screen ',
      expectedAt: '2030-05-21T12:00:00.000Z',
    }));

    expect(createErrors).toHaveLength(0);
    expect(updateErrors).toHaveLength(0);
  });
});
