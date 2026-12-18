import { DeviceType } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateDeviceDto {
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  customerId!: string;

  @IsEnum(DeviceType)
  type!: DeviceType;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  brand?: string | null;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  model?: string | null;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(120)
  serialNumber?: string | null;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(60)
  color?: string | null;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;
}
