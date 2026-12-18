import { Controller, Get, Param, Post, Body } from '@nestjs/common';
import { RejectEstimateDto } from './dto/reject-estimate.dto';
import { EstimatesService } from './estimates.service';

@Controller('public/estimates')
export class PublicEstimatesController {
  constructor(private readonly estimatesService: EstimatesService) {}

  @Get(':token')
  findOne(@Param('token') token: string) {
    return this.estimatesService.findPublic(token);
  }

  @Post(':token/approve')
  approve(@Param('token') token: string) {
    return this.estimatesService.respondPublic(token, 'APPROVED');
  }

  @Post(':token/reject')
  reject(@Param('token') token: string, @Body() dto: RejectEstimateDto) {
    return this.estimatesService.respondPublic(token, 'REJECTED', dto.reason);
  }
}
