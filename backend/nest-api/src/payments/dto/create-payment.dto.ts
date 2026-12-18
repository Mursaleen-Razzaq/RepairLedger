import { PaymentMethod } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';

const trimOptionalText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;

const ISO_DATETIME_WITH_TIMEZONE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

export class CreatePaymentDto {
  @IsString()
  @Matches(/^(?=.*[1-9])(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/)
  amount!: string;

  @IsEnum(PaymentMethod)
  method!: PaymentMethod;

  @Transform(trimOptionalText)
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(100)
  reference?: string | null;

  @Transform(trimOptionalText)
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(500)
  notes?: string | null;

  @IsOptional()
  @IsString()
  @Matches(ISO_DATETIME_WITH_TIMEZONE)
  @IsDateString({ strict: true })
  receivedAt?: string;
}
