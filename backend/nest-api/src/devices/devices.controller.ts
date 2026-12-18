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
import { CreateDeviceDto } from './dto/create-device.dto';
import { ListDevicesDto } from './dto/list-devices.dto';
import { UpdateDeviceDto } from './dto/update-device.dto';
import { DevicesService } from './devices.service';

@Controller('shops/:shopId/devices')
@UseGuards(JwtAuthGuard, ShopAuthorizationGuard)
export class DevicesController {
  constructor(private readonly devicesService: DevicesService) {}

  @Post()
  @RequirePermissions(SHOP_PERMISSIONS.DEVICES_WRITE)
  create(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Body() dto: CreateDeviceDto,
  ) {
    return this.devicesService.create(request.user.id, shopId, dto);
  }

  @Get()
  @RequirePermissions(SHOP_PERMISSIONS.DEVICES_READ)
  findAll(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Query() query: ListDevicesDto,
  ) {
    return this.devicesService.findAll(request.user.id, shopId, query);
  }

  @Get(':deviceId')
  @RequirePermissions(SHOP_PERMISSIONS.DEVICES_READ)
  findOne(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Param('deviceId') deviceId: string,
  ) {
    return this.devicesService.findOne(request.user.id, shopId, deviceId);
  }

  @Patch(':deviceId')
  @RequirePermissions(SHOP_PERMISSIONS.DEVICES_WRITE)
  update(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Param('deviceId') deviceId: string,
    @Body() dto: UpdateDeviceDto,
  ) {
    return this.devicesService.update(request.user.id, shopId, deviceId, dto);
  }

  @Delete(':deviceId')
  @RequirePermissions(SHOP_PERMISSIONS.DEVICES_WRITE)
  remove(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Param('deviceId') deviceId: string,
  ) {
    return this.devicesService.remove(request.user.id, shopId, deviceId);
  }
}
