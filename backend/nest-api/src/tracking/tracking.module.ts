import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '../prisma/prisma.module';
import { InternalTrackingController } from './internal-tracking.controller';
import { TrackingServiceAuthGuard } from './tracking-service-auth.guard';
import { TrackingService } from './tracking.service';

@Module({
  imports: [ConfigModule, PrismaModule],
  controllers: [InternalTrackingController],
  providers: [TrackingService, TrackingServiceAuthGuard],
})
export class TrackingModule {}
