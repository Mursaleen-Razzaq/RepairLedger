import 'reflect-metadata';
import { PATH_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../jwt-auth.guard';
import { AuthController } from '../auth.controller';
import { CustomersController } from '../../customers/customers.controller';
import { DevicesController } from '../../devices/devices.controller';
import { DiagnosesController } from '../../diagnoses/diagnoses.controller';
import { EstimatesController } from '../../estimates/estimates.controller';
import { InvoicesController } from '../../invoices/invoices.controller';
import { PaymentsController } from '../../payments/payments.controller';
import { RepairsController } from '../../repairs/repairs.controller';
import { ShopsController } from '../../shops/shops.controller';
import { PublicEstimatesController } from '../../estimates/public-estimates.controller';
import { InternalTrackingController } from '../../tracking/internal-tracking.controller';
import { TrackingServiceAuthGuard } from '../../tracking/tracking-service-auth.guard';
import { SHOP_PERMISSIONS, type ShopPermission } from './permissions';
import { REQUIRED_SHOP_PERMISSIONS } from './require-permissions.decorator';
import { ShopAuthorizationGuard } from './shop-authorization.guard';

type ControllerClass = { prototype: object };

const protectedRoutes: Array<{
  controller: ControllerClass;
  method: string;
  permission: ShopPermission;
}> = [
  { controller: ShopsController, method: 'findAll', permission: SHOP_PERMISSIONS.SHOP_READ },
  { controller: ShopsController, method: 'findOne', permission: SHOP_PERMISSIONS.SHOP_READ },
  { controller: ShopsController, method: 'addMember', permission: SHOP_PERMISSIONS.MEMBERS_MANAGE },
  { controller: CustomersController, method: 'create', permission: SHOP_PERMISSIONS.CUSTOMERS_WRITE },
  { controller: CustomersController, method: 'findAll', permission: SHOP_PERMISSIONS.CUSTOMERS_READ },
  { controller: CustomersController, method: 'findOne', permission: SHOP_PERMISSIONS.CUSTOMERS_READ },
  { controller: CustomersController, method: 'update', permission: SHOP_PERMISSIONS.CUSTOMERS_WRITE },
  { controller: CustomersController, method: 'remove', permission: SHOP_PERMISSIONS.CUSTOMERS_WRITE },
  { controller: DevicesController, method: 'create', permission: SHOP_PERMISSIONS.DEVICES_WRITE },
  { controller: DevicesController, method: 'findAll', permission: SHOP_PERMISSIONS.DEVICES_READ },
  { controller: DevicesController, method: 'findOne', permission: SHOP_PERMISSIONS.DEVICES_READ },
  { controller: DevicesController, method: 'update', permission: SHOP_PERMISSIONS.DEVICES_WRITE },
  { controller: DevicesController, method: 'remove', permission: SHOP_PERMISSIONS.DEVICES_WRITE },
  { controller: RepairsController, method: 'create', permission: SHOP_PERMISSIONS.REPAIRS_CREATE },
  { controller: RepairsController, method: 'findAll', permission: SHOP_PERMISSIONS.REPAIRS_READ },
  { controller: RepairsController, method: 'findOne', permission: SHOP_PERMISSIONS.REPAIRS_READ },
  { controller: RepairsController, method: 'issueTrackingLink', permission: SHOP_PERMISSIONS.REPAIRS_TRACKING_LINK },
  { controller: RepairsController, method: 'updateStatus', permission: SHOP_PERMISSIONS.REPAIRS_STATUS_UPDATE },
  { controller: RepairsController, method: 'update', permission: SHOP_PERMISSIONS.REPAIRS_UPDATE },
  { controller: RepairsController, method: 'remove', permission: SHOP_PERMISSIONS.REPAIRS_CANCEL },
  { controller: DiagnosesController, method: 'create', permission: SHOP_PERMISSIONS.DIAGNOSES_MANAGE },
  { controller: DiagnosesController, method: 'findOne', permission: SHOP_PERMISSIONS.DIAGNOSES_READ },
  { controller: DiagnosesController, method: 'update', permission: SHOP_PERMISSIONS.DIAGNOSES_MANAGE },
  { controller: DiagnosesController, method: 'archive', permission: SHOP_PERMISSIONS.DIAGNOSES_MANAGE },
  { controller: EstimatesController, method: 'create', permission: SHOP_PERMISSIONS.ESTIMATES_MANAGE },
  { controller: EstimatesController, method: 'findAll', permission: SHOP_PERMISSIONS.ESTIMATES_READ },
  { controller: EstimatesController, method: 'findForRepair', permission: SHOP_PERMISSIONS.ESTIMATES_READ },
  { controller: EstimatesController, method: 'findOne', permission: SHOP_PERMISSIONS.ESTIMATES_READ },
  { controller: EstimatesController, method: 'update', permission: SHOP_PERMISSIONS.ESTIMATES_MANAGE },
  { controller: EstimatesController, method: 'send', permission: SHOP_PERMISSIONS.ESTIMATES_MANAGE },
  { controller: InvoicesController, method: 'createFromEstimate', permission: SHOP_PERMISSIONS.INVOICES_CREATE },
  { controller: InvoicesController, method: 'findAll', permission: SHOP_PERMISSIONS.INVOICES_READ },
  { controller: InvoicesController, method: 'findOne', permission: SHOP_PERMISSIONS.INVOICES_READ },
  { controller: PaymentsController, method: 'findAllForInvoice', permission: SHOP_PERMISSIONS.PAYMENTS_READ },
  { controller: PaymentsController, method: 'create', permission: SHOP_PERMISSIONS.PAYMENTS_RECORD },
  { controller: PaymentsController, method: 'voidPayment', permission: SHOP_PERMISSIONS.PAYMENTS_VOID },
];

const shopControllers: ControllerClass[] = [
  ShopsController,
  CustomersController,
  DevicesController,
  RepairsController,
  DiagnosesController,
  EstimatesController,
  InvoicesController,
  PaymentsController,
];

const permissionExemptRoutes: Array<{
  controller: ControllerClass;
  method: string;
}> = [{ controller: ShopsController, method: 'create' }];

describe('shop controller authorization metadata', () => {
  it.each(protectedRoutes)(
    '$controller.$method declares its expected permission',
    ({ controller, method, permission }) => {
      const handler = Object.getOwnPropertyDescriptor(
        controller.prototype,
        method,
      )?.value;

      expect(handler).toBeDefined();
      expect(
        Reflect.getMetadata(REQUIRED_SHOP_PERMISSIONS, handler),
      ).toEqual([permission]);
    },
  );

  it.each(shopControllers)(
    '%p requires JWT authentication and shop authorization',
    (controller) => {
      const guards = Reflect.getMetadata('__guards__', controller);

      expect(guards).toEqual(
        expect.arrayContaining([JwtAuthGuard, ShopAuthorizationGuard]),
      );
    },
  );

  it.each(shopControllers)(
    '%p has permission metadata for every route handler',
    (controller) => {
      const routeHandlers = Object.getOwnPropertyNames(controller.prototype)
        .filter((method) => method !== 'constructor')
        .filter((method) => {
          const handler = Object.getOwnPropertyDescriptor(
            controller.prototype,
            method,
          )?.value;
          return Reflect.getMetadata(PATH_METADATA, handler) !== undefined;
        })
        .sort();
      const coveredHandlers = [
        ...protectedRoutes
          .filter((route) => route.controller === controller)
          .map((route) => route.method),
        ...permissionExemptRoutes
          .filter((route) => route.controller === controller)
          .map((route) => route.method),
      ].sort();

      expect(coveredHandlers).toEqual(routeHandlers);
    },
  );

  it('keeps shop creation authenticated without requiring an existing membership', () => {
    const handler = ShopsController.prototype.create;
    expect(
      Reflect.getMetadata(REQUIRED_SHOP_PERMISSIONS, handler),
    ).toBeUndefined();
  });

  it('keeps authenticated profile access JWT-protected but outside shop RBAC', () => {
    const handler = AuthController.prototype.getProfile;
    expect(Reflect.getMetadata('__guards__', handler)).toEqual([JwtAuthGuard]);
    expect(
      Reflect.getMetadata(REQUIRED_SHOP_PERMISSIONS, handler),
    ).toBeUndefined();
  });

  it('protects internal tracking only with its service credential guard', () => {
    expect(Reflect.getMetadata('__guards__', InternalTrackingController)).toEqual([
      TrackingServiceAuthGuard,
    ]);
  });

  it('keeps public estimate token routes outside shop-member authorization', () => {
    expect(
      Reflect.getMetadata('__guards__', PublicEstimatesController),
    ).toBeUndefined();
  });
});
