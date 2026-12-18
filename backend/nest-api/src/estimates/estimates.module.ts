import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { EstimatesController } from './estimates.controller';
import { PublicEstimatesController } from './public-estimates.controller';
import { EstimatesService } from './estimates.service';

@Module({
  imports: [AuthModule, PrismaModule],
  controllers: [EstimatesController, PublicEstimatesController],
  providers: [EstimatesService],
})
export class EstimatesModule {}
