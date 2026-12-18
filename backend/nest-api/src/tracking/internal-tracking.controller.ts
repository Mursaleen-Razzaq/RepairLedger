import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { TrackingLookupDto } from './dto/tracking-lookup.dto';
import { TrackingServiceAuthGuard } from './tracking-service-auth.guard';
import { TrackingService } from './tracking.service';

@Controller('internal/tracking')
@UseGuards(TrackingServiceAuthGuard)
export class InternalTrackingController {
  constructor(private readonly trackingService: TrackingService) {}

  @Post('lookup')
  @HttpCode(HttpStatus.OK)
  lookup(@Body() dto: TrackingLookupDto) {
    return this.trackingService.lookup(dto);
  }
}
