import { Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/interfaces/authenticated-request.interface';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { SHOP_PERMISSIONS } from '../auth/rbac/permissions';
import { RequirePermissions } from '../auth/rbac/require-permissions.decorator';
import { ShopAuthorizationGuard } from '../auth/rbac/shop-authorization.guard';
import { ListInvoicesDto } from './dto/list-invoices.dto';
import { InvoicesService } from './invoices.service';

@Controller('shops/:shopId')
@UseGuards(JwtAuthGuard, ShopAuthorizationGuard)
export class InvoicesController {
  constructor(private readonly invoicesService: InvoicesService) {}

  @Post('estimates/:estimateId/invoice')
  @RequirePermissions(SHOP_PERMISSIONS.INVOICES_CREATE)
  createFromEstimate(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Param('estimateId') estimateId: string,
  ) {
    return this.invoicesService.createFromEstimate(request.user.id, shopId, estimateId);
  }

  @Get('invoices')
  @RequirePermissions(SHOP_PERMISSIONS.INVOICES_READ)
  findAll(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Query() query: ListInvoicesDto,
  ) {
    return this.invoicesService.findAll(request.user.id, shopId, query);
  }

  @Get('invoices/:invoiceId')
  @RequirePermissions(SHOP_PERMISSIONS.INVOICES_READ)
  findOne(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Param('invoiceId') invoiceId: string,
  ) {
    return this.invoicesService.findOne(request.user.id, shopId, invoiceId);
  }
}
