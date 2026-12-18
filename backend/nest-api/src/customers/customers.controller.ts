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
import { CreateCustomerDto } from './dto/create-customer.dto';
import { ListCustomersDto } from './dto/list-customers.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';
import { CustomersService } from './customers.service';

@Controller('shops/:shopId/customers')
@UseGuards(JwtAuthGuard, ShopAuthorizationGuard)
export class CustomersController {
  constructor(private readonly customersService: CustomersService) {}

  @Post()
  @RequirePermissions(SHOP_PERMISSIONS.CUSTOMERS_WRITE)
  create(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Body() dto: CreateCustomerDto,
  ) {
    return this.customersService.create(request.user.id, shopId, dto);
  }

  @Get()
  @RequirePermissions(SHOP_PERMISSIONS.CUSTOMERS_READ)
  findAll(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Query() query: ListCustomersDto,
  ) {
    return this.customersService.findAll(
      request.user.id,
      shopId,
      query,
    );
  }

  @Get(':customerId')
  @RequirePermissions(SHOP_PERMISSIONS.CUSTOMERS_READ)
  findOne(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Param('customerId') customerId: string,
  ) {
    return this.customersService.findOne(request.user.id, shopId, customerId);
  }

  @Patch(':customerId')
  @RequirePermissions(SHOP_PERMISSIONS.CUSTOMERS_WRITE)
  update(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Param('customerId') customerId: string,
    @Body() dto: UpdateCustomerDto,
  ) {
    return this.customersService.update(
      request.user.id,
      shopId,
      customerId,
      dto,
    );
  }

  @Delete(':customerId')
  @RequirePermissions(SHOP_PERMISSIONS.CUSTOMERS_WRITE)
  remove(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Param('customerId') customerId: string,
  ) {
    return this.customersService.remove(request.user.id, shopId, customerId);
  }
}
