import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateDiagnosisDto } from './create-diagnosis.dto';
import { UpdateDiagnosisDto } from './update-diagnosis.dto';

describe('Diagnosis DTO validation', () => {
  it.each([undefined, '', '   '])('rejects missing or empty diagnosis findings (%s)', async (findings) => {
    const dto = plainToInstance(CreateDiagnosisDto, { findings });
    const errors = await validate(dto);
    expect(errors.map((error) => error.property)).toContain('findings');
  });

  it('rejects empty findings in an update', async () => {
    const dto = plainToInstance(UpdateDiagnosisDto, { findings: '   ' });
    const errors = await validate(dto);
    expect(errors.map((error) => error.property)).toContain('findings');
  });

  it('accepts valid create and update data, including optional nullable text', async () => {
    const createErrors = await validate(plainToInstance(CreateDiagnosisDto, {
      findings: ' Screen is cracked ', recommendedFix: ' Replace screen ', internalNotes: null,
    }));
    const updateErrors = await validate(plainToInstance(UpdateDiagnosisDto, {
      findings: ' Rechecked ', recommendedFix: null, internalNotes: ' Bench notes ',
    }));

    expect(createErrors).toHaveLength(0);
    expect(updateErrors).toHaveLength(0);
  });
});
