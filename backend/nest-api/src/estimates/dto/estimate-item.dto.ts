import { EstimateItemType } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsString, Matches, MaxLength, MinLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class EstimateItemDto {
  @IsEnum(EstimateItemType)
  type!: EstimateItemType;

  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  description!: string;

  @IsString()
  @Matches(/^(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/)
  quantity!: string;

  @IsString()
  @Matches(/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/)
  unitPrice!: string;
}
