import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateRepairDto {
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  deviceId!: string;

  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  problemDescription!: string;

  @IsOptional()
  @IsDateString()
  expectedAt?: string | null;
}
