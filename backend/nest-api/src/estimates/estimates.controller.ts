import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/interfaces/authenticated-request.interface';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { SHOP_PERMISSIONS } from '../auth/rbac/permissions';
import { RequirePermissions } from '../auth/rbac/require-permissions.decorator';
import { ShopAuthorizationGuard } from '../auth/rbac/shop-authorization.guard';
import { CreateEstimateDto } from './dto/create-estimate.dto';
import { ListEstimatesDto } from './dto/list-estimates.dto';
import { UpdateEstimateDto } from './dto/update-estimate.dto';
import { EstimatesService } from './estimates.service';

@Controller('shops/:shopId')
@UseGuards(JwtAuthGuard, ShopAuthorizationGuard)
export class EstimatesController {
  constructor(private readonly estimatesService: EstimatesService) {}

  @Post('repairs/:repairId/estimates')
  @RequirePermissions(SHOP_PERMISSIONS.ESTIMATES_MANAGE)
  create(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Param('repairId') repairId: string,
    @Body() dto: CreateEstimateDto,
  ) {
    return this.estimatesService.create(request.user.id, shopId, repairId, dto);
  }

  @Get('estimates')
  @RequirePermissions(SHOP_PERMISSIONS.ESTIMATES_READ)
  findAll(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Query() query: ListEstimatesDto,
  ) {
    return this.estimatesService.findAll(request.user.id, shopId, query);
  }

  @Get('repairs/:repairId/estimates')
  @RequirePermissions(SHOP_PERMISSIONS.ESTIMATES_READ)
  findForRepair(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Param('repairId') repairId: string,
  ) {
    return this.estimatesService.findForRepair(request.user.id, shopId, repairId);
  }

  @Get('estimates/:estimateId')
  @RequirePermissions(SHOP_PERMISSIONS.ESTIMATES_READ)
  findOne(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Param('estimateId') estimateId: string,
  ) {
    return this.estimatesService.findOne(request.user.id, shopId, estimateId);
  }

  @Patch('estimates/:estimateId')
  @RequirePermissions(SHOP_PERMISSIONS.ESTIMATES_MANAGE)
  update(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Param('estimateId') estimateId: string,
    @Body() dto: UpdateEstimateDto,
  ) {
    return this.estimatesService.update(request.user.id, shopId, estimateId, dto);
  }

  @Post('estimates/:estimateId/send')
  @RequirePermissions(SHOP_PERMISSIONS.ESTIMATES_MANAGE)
  send(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Param('estimateId') estimateId: string,
  ) {
    return this.estimatesService.send(request.user.id, shopId, estimateId);
  }
}
