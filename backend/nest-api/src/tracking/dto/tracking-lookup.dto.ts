import { IsString } from 'class-validator';

export class TrackingLookupDto {
  @IsString()
  token!: string;
}
