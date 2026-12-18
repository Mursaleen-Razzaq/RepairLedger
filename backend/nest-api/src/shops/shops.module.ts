import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { ShopsController } from './shops.controller';
import { ShopsService } from './shops.service';

@Module({
  imports: [AuthModule, PrismaModule],
  controllers: [ShopsController],
  providers: [ShopsService],
})
export class ShopsModule {}
