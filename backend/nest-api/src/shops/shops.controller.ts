import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/interfaces/authenticated-request.interface';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RequirePermissions } from '../auth/rbac/require-permissions.decorator';
import { SHOP_PERMISSIONS } from '../auth/rbac/permissions';
import { ShopAuthorizationGuard } from '../auth/rbac/shop-authorization.guard';
import { AddShopMemberDto } from './dto/add-shop-member.dto';
import { CreateShopDto } from './dto/create-shop.dto';
import { ShopsService } from './shops.service';

@Controller('shops')
@UseGuards(JwtAuthGuard, ShopAuthorizationGuard)
export class ShopsController {
  constructor(private readonly shopsService: ShopsService) {}

  @Post()
  create(@Req() request: AuthenticatedRequest, @Body() dto: CreateShopDto) {
    return this.shopsService.create(request.user.id, dto);
  }

  @Get()
  @RequirePermissions(SHOP_PERMISSIONS.SHOP_READ)
  findAll(@Req() request: AuthenticatedRequest) {
    return this.shopsService.findAllForUser(request.user.id);
  }

  @Get(':shopId')
  @RequirePermissions(SHOP_PERMISSIONS.SHOP_READ)
  findOne(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
  ) {
    return this.shopsService.findOneForUser(request.user.id, shopId);
  }

  @Post(':shopId/members')
  @RequirePermissions(SHOP_PERMISSIONS.MEMBERS_MANAGE)
  addMember(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Body() dto: AddShopMemberDto,
  ) {
    return this.shopsService.addMember(request.user.id, shopId, dto);
  }
}
