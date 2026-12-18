import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/interfaces/authenticated-request.interface';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { SHOP_PERMISSIONS } from '../auth/rbac/permissions';
import { RequirePermissions } from '../auth/rbac/require-permissions.decorator';
import { ShopAuthorizationGuard } from '../auth/rbac/shop-authorization.guard';
import { CreateDiagnosisDto } from './dto/create-diagnosis.dto';
import { UpdateDiagnosisDto } from './dto/update-diagnosis.dto';
import { DiagnosesService } from './diagnoses.service';

@Controller('shops/:shopId/repairs/:repairId/diagnosis')
@UseGuards(JwtAuthGuard, ShopAuthorizationGuard)
export class DiagnosesController {
  constructor(private readonly diagnosesService: DiagnosesService) {}

  @Post()
  @RequirePermissions(SHOP_PERMISSIONS.DIAGNOSES_MANAGE)
  create(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Param('repairId') repairId: string,
    @Body() dto: CreateDiagnosisDto,
  ) {
    return this.diagnosesService.create(request.user.id, shopId, repairId, dto);
  }

  @Get()
  @RequirePermissions(SHOP_PERMISSIONS.DIAGNOSES_READ)
  findOne(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Param('repairId') repairId: string,
  ) {
    return this.diagnosesService.findOne(request.user.id, shopId, repairId);
  }

  @Patch()
  @RequirePermissions(SHOP_PERMISSIONS.DIAGNOSES_MANAGE)
  update(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Param('repairId') repairId: string,
    @Body() dto: UpdateDiagnosisDto,
  ) {
    return this.diagnosesService.update(request.user.id, shopId, repairId, dto);
  }

  @Delete()
  @RequirePermissions(SHOP_PERMISSIONS.DIAGNOSES_MANAGE)
  archive(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Param('repairId') repairId: string,
  ) {
    return this.diagnosesService.archive(request.user.id, shopId, repairId);
  }
}
