import {
  Body,
  Controller,
  Delete,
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
import { CreateRepairDto } from './dto/create-repair.dto';
import { ListRepairsDto } from './dto/list-repairs.dto';
import { UpdateRepairStatusDto } from './dto/update-repair-status.dto';
import { UpdateRepairDto } from './dto/update-repair.dto';
import { RepairsService } from './repairs.service';

@Controller('shops/:shopId/repairs')
@UseGuards(JwtAuthGuard, ShopAuthorizationGuard)
export class RepairsController {
  constructor(private readonly repairsService: RepairsService) {}

  @Post()
  @RequirePermissions(SHOP_PERMISSIONS.REPAIRS_CREATE)
  create(@Req() request: AuthenticatedRequest, @Param('shopId') shopId: string, @Body() dto: CreateRepairDto) {
    return this.repairsService.create(request.user.id, shopId, dto);
  }

  @Get()
  @RequirePermissions(SHOP_PERMISSIONS.REPAIRS_READ)
  findAll(@Req() request: AuthenticatedRequest, @Param('shopId') shopId: string, @Query() query: ListRepairsDto) {
    return this.repairsService.findAll(request.user.id, shopId, query);
  }

  @Get(':repairId')
  @RequirePermissions(SHOP_PERMISSIONS.REPAIRS_READ)
  findOne(@Req() request: AuthenticatedRequest, @Param('shopId') shopId: string, @Param('repairId') repairId: string) {
    return this.repairsService.findOne(request.user.id, shopId, repairId);
  }

  @Post(':repairId/tracking-link')
  @RequirePermissions(SHOP_PERMISSIONS.REPAIRS_TRACKING_LINK)
  issueTrackingLink(@Req() request: AuthenticatedRequest, @Param('shopId') shopId: string, @Param('repairId') repairId: string) {
    return this.repairsService.issueTrackingLink(request.user.id, shopId, repairId);
  }

  @Patch(':repairId/status')
  @RequirePermissions(SHOP_PERMISSIONS.REPAIRS_STATUS_UPDATE)
  updateStatus(@Req() request: AuthenticatedRequest, @Param('shopId') shopId: string, @Param('repairId') repairId: string, @Body() dto: UpdateRepairStatusDto) {
    return this.repairsService.updateStatus(request.user.id, shopId, repairId, dto.status);
  }

  @Patch(':repairId')
  @RequirePermissions(SHOP_PERMISSIONS.REPAIRS_UPDATE)
  update(@Req() request: AuthenticatedRequest, @Param('shopId') shopId: string, @Param('repairId') repairId: string, @Body() dto: UpdateRepairDto) {
    return this.repairsService.update(request.user.id, shopId, repairId, dto);
  }

  @Delete(':repairId')
  @RequirePermissions(SHOP_PERMISSIONS.REPAIRS_CANCEL)
  remove(@Req() request: AuthenticatedRequest, @Param('shopId') shopId: string, @Param('repairId') repairId: string) {
    return this.repairsService.cancel(request.user.id, shopId, repairId);
  }
}
