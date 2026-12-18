import {
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
  Body,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/interfaces/authenticated-request.interface';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { SHOP_PERMISSIONS } from '../auth/rbac/permissions';
import { RequirePermissions } from '../auth/rbac/require-permissions.decorator';
import { ShopAuthorizationGuard } from '../auth/rbac/shop-authorization.guard';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { ListPaymentsDto } from './dto/list-payments.dto';
import { VoidPaymentDto } from './dto/void-payment.dto';
import { PaymentsService } from './payments.service';

@Controller('shops/:shopId')
@UseGuards(JwtAuthGuard, ShopAuthorizationGuard)
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Get('invoices/:invoiceId/payments')
  @RequirePermissions(SHOP_PERMISSIONS.PAYMENTS_READ)
  findAllForInvoice(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Param('invoiceId') invoiceId: string,
    @Query() query: ListPaymentsDto,
  ) {
    return this.paymentsService.findAllForInvoice(
      request.user.id,
      shopId,
      invoiceId,
      query,
    );
  }

  @Post('invoices/:invoiceId/payments')
  @RequirePermissions(SHOP_PERMISSIONS.PAYMENTS_RECORD)
  create(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Param('invoiceId') invoiceId: string,
    @Body() dto: CreatePaymentDto,
  ) {
    return this.paymentsService.create(request.user.id, shopId, invoiceId, dto);
  }

  @Post('payments/:paymentId/void')
  @RequirePermissions(SHOP_PERMISSIONS.PAYMENTS_VOID)
  voidPayment(
    @Req() request: AuthenticatedRequest,
    @Param('shopId') shopId: string,
    @Param('paymentId') paymentId: string,
    @Body() dto: VoidPaymentDto,
  ) {
    return this.paymentsService.voidPayment(
      request.user.id,
      shopId,
      paymentId,
      dto,
    );
  }
}
