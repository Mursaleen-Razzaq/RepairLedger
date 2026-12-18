import { Transform } from 'class-transformer';
import { ShopRole } from '@prisma/client';
import { IsEmail, IsIn, MaxLength } from 'class-validator';

export class AddShopMemberDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsIn([
    ShopRole.ADMIN,
    ShopRole.MANAGER,
    ShopRole.RECEPTIONIST,
    ShopRole.TECHNICIAN,
  ])
  role!: ShopRole;
}
