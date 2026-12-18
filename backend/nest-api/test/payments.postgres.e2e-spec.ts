import { ConfigService } from '@nestjs/config';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PaymentMethod, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { PrismaService } from './../src/prisma/prisma.service';

const EXPECTED_DATABASE = 'repairledger_payment_test';
const PASSWORD = 'Payment e2e secure passphrase 42!';
const OWNER_NAME = 'Payment E2E Owner';
const TECHNICIAN_NAME = 'Payment E2E Technician';

type Actor = { email: string; name: string; token: string; userId: string };
type ShopFixture = { id: string; owner: Actor };
type InvoiceFixture = {
  id: string;
  shopId: string;
  total: string;
  currencyCode: string;
};

describe('Payment Management (PostgreSQL e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let owner: Actor;
  let otherOwner: Actor;
  let technician: Actor;
  let admin: Actor;
  let manager: Actor;
  let receptionist: Actor;
  let primaryShop: ShopFixture;
  let otherShop: ShopFixture;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function assertDatabaseIdentity() {
    const databaseUrl = app
      .get(ConfigService)
      .getOrThrow<string>('DATABASE_URL');
    let databaseName: string;
    try {
      const parsed = new URL(databaseUrl);
      databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
    } catch {
      throw new Error('DATABASE_URL is not a valid PostgreSQL URL.');
    }

    if (databaseName !== EXPECTED_DATABASE) {
      throw new Error(
        `Refusing Payment e2e: DATABASE_URL names "${databaseName}", expected "${EXPECTED_DATABASE}".`,
      );
    }

    const rows = await prisma.$queryRaw<Array<{ current_database: string }>>`
      SELECT current_database()
    `;
    if (rows[0]?.current_database !== EXPECTED_DATABASE) {
      throw new Error(
        `Refusing Payment e2e: PostgreSQL reports "${rows[0]?.current_database ?? 'no database'}", expected "${EXPECTED_DATABASE}".`,
      );
    }
  }

  async function registerActor(name: string): Promise<Actor> {
    const email = `payment-${randomUUID()}@example.test`;
    const response = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ name, email, password: PASSWORD })
      .expect(201);
    return {
      email,
      name,
      token: response.body.accessToken as string,
      userId: response.body.user.id as string,
    };
  }

  async function createShop(actor: Actor, name: string): Promise<ShopFixture> {
    const shop = await request(app.getHttpServer())
      .post('/shops')
      .set(auth(actor.token))
      .send({ name, slug: `payment-${randomUUID()}` })
      .expect(201);
    return { id: shop.body.id as string, owner: actor };
  }

  async function addMember(shopId: string, actor: Actor, role: string) {
    await request(app.getHttpServer())
      .post(`/shops/${shopId}/members`)
      .set(auth(owner.token))
      .send({ email: actor.email, role })
      .expect(201);
  }

  async function createInvoiceFixture(
    shop: ShopFixture,
    total = '100.00',
  ): Promise<InvoiceFixture> {
    await assertDatabaseIdentity();
    const suffix = randomUUID();
    const headers = auth(shop.owner.token);
    const customer = await request(app.getHttpServer())
      .post(`/shops/${shop.id}/customers`)
      .set(headers)
      .send({ name: `Payment customer ${suffix}`, phone: suffix.slice(0, 32) })
      .expect(201);
    const device = await request(app.getHttpServer())
      .post(`/shops/${shop.id}/devices`)
      .set(headers)
      .send({ customerId: customer.body.id, type: 'MOBILE', brand: 'E2E' })
      .expect(201);
    const repair = await request(app.getHttpServer())
      .post(`/shops/${shop.id}/repairs`)
      .set(headers)
      .send({
        deviceId: device.body.id,
        title: `Payment repair ${suffix}`,
        problemDescription: `Payment fixture ${suffix}`,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/shops/${shop.id}/repairs/${repair.body.id}/diagnosis`)
      .set(headers)
      .send({ findings: `Payment fixture diagnosis ${suffix}` })
      .expect(201);

    const estimate = await request(app.getHttpServer())
      .post(`/shops/${shop.id}/repairs/${repair.body.id}/estimates`)
      .set(headers)
      .send({
        items: [
          {
            type: 'PART',
            description: `Payment fixture item ${suffix}`,
            quantity: '1',
            unitPrice: total,
          },
        ],
        tax: '0.00',
        discount: '0.00',
      })
      .expect(201);
    const sent = await request(app.getHttpServer())
      .post(`/shops/${shop.id}/estimates/${estimate.body.id}/send`)
      .set(headers)
      .expect(201);
    const approvalToken = (sent.body.approvalUrl as string).split('/').pop();
    if (!approvalToken) throw new Error('Estimate approval token was missing.');
    await request(app.getHttpServer())
      .post(`/public/estimates/${approvalToken}/approve`)
      .expect(201);
    const invoice = await request(app.getHttpServer())
      .post(`/shops/${shop.id}/estimates/${estimate.body.id}/invoice`)
      .set(headers)
      .expect(201);

    return {
      id: invoice.body.id as string,
      shopId: shop.id,
      total: invoice.body.total as string,
      currencyCode: invoice.body.currencyCode as string,
    };
  }

  function recordPayment(
    invoice: InvoiceFixture,
    token: string,
    amount: string,
    extra: Record<string, unknown> = {},
  ) {
    return request(app.getHttpServer())
      .post(`/shops/${invoice.shopId}/invoices/${invoice.id}/payments`)
      .set(auth(token))
      .send({ amount, method: PaymentMethod.CASH, ...extra });
  }

  async function paymentCount(invoice: InvoiceFixture) {
    return prisma.payment.count({
      where: { invoiceId: invoice.id, shopId: invoice.shopId },
    });
  }

  async function expectTriggerRejection(
    operation: () => Promise<unknown>,
    expectedMessage: string,
  ) {
    let failure: unknown;
    try {
      await operation();
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeDefined();

    const error = failure as { message?: unknown; meta?: unknown };
    const details = [
      typeof error.message === 'string' ? error.message : String(failure),
      JSON.stringify(error.meta ?? {}),
    ].join(' ');
    expect(details).toContain(expectedMessage);
  }

  beforeAll(async () => {
    const environmentUrl = process.env.DATABASE_URL;
    if (environmentUrl) {
      const name = decodeURIComponent(
        new URL(environmentUrl).pathname.replace(/^\//, ''),
      );
      if (name !== EXPECTED_DATABASE) {
        throw new Error(
          `Refusing Payment e2e: DATABASE_URL names "${name}", expected "${EXPECTED_DATABASE}".`,
        );
      }
    }

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    prisma = app.get(PrismaService);

    // Both checks must pass before registering users or creating any fixtures.
    await assertDatabaseIdentity();

    owner = await registerActor(OWNER_NAME);
    otherOwner = await registerActor('Payment E2E Other Owner');
    technician = await registerActor(TECHNICIAN_NAME);
    admin = await registerActor('Payment E2E Admin');
    manager = await registerActor('Payment E2E Manager');
    receptionist = await registerActor('Payment E2E Receptionist');

    primaryShop = await createShop(owner, 'Payment E2E Shop');
    otherShop = await createShop(otherOwner, 'Payment E2E Other Shop');
    await addMember(primaryShop.id, technician, 'TECHNICIAN');
    await addMember(primaryShop.id, admin, 'ADMIN');
    await addMember(primaryShop.id, manager, 'MANAGER');
    await addMember(primaryShop.id, receptionist, 'RECEPTIONIST');
  }, 120_000);

  afterAll(async () => {
    await app?.close();
  });

  it('allows the OWNER to record partial and exact payments and derives summaries', async () => {
    const invoice = await createInvoiceFixture(primaryShop);
    const partial = await recordPayment(invoice, owner.token, '40.00').expect(
      201,
    );
    expect(partial.body.summary).toMatchObject({
      invoiceTotal: '100.00',
      amountPaid: '40.00',
      balanceDue: '60.00',
      paymentStatus: 'PARTIALLY_PAID',
      currencyCode: invoice.currencyCode,
    });

    const exact = await recordPayment(invoice, owner.token, '60.00').expect(
      201,
    );
    expect(exact.body.summary).toMatchObject({
      invoiceTotal: '100.00',
      amountPaid: '100.00',
      balanceDue: '0.00',
      paymentStatus: 'PAID',
      currencyCode: invoice.currencyCode,
    });
    const history = await request(app.getHttpServer())
      .get(`/shops/${invoice.shopId}/invoices/${invoice.id}/payments`)
      .set(auth(owner.token))
      .query({ page: 1, limit: 1 })
      .expect(200);
    expect(history.body.data).toHaveLength(1);
    expect(history.body.meta).toMatchObject({
      page: 1,
      limit: 1,
      total: 2,
      totalPages: 2,
    });
    expect(history.body.summary.paymentStatus).toBe('PAID');
  }, 60_000);

  it('rejects overpayment without inserting another payment row', async () => {
    const invoice = await createInvoiceFixture(primaryShop);
    await recordPayment(invoice, owner.token, '100.00').expect(201);
    const before = await paymentCount(invoice);

    await recordPayment(invoice, owner.token, '0.01').expect(409);

    expect(await paymentCount(invoice)).toBe(before);
  }, 60_000);

  it('serializes two simultaneous $60 payments against the same $100 invoice', async () => {
    const invoice = await createInvoiceFixture(primaryShop);
    const responses = await Promise.all([
      recordPayment(invoice, owner.token, '60.00'),
      recordPayment(invoice, owner.token, '60.00'),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      201, 409,
    ]);

    const active = await prisma.payment.findMany({
      where: { invoiceId: invoice.id, shopId: invoice.shopId, voidedAt: null },
      select: { amount: true },
    });
    expect(active).toHaveLength(1);
    expect(
      active
        .reduce(
          (sum, payment) => sum.plus(payment.amount),
          new Prisma.Decimal(0),
        )
        .toFixed(2),
    ).toBe('60.00');
  }, 60_000);

  it('voids an OWNER payment, restores balance, and preserves its audit row', async () => {
    const invoice = await createInvoiceFixture(primaryShop);
    const recorded = await recordPayment(invoice, owner.token, '40.00', {
      reference: 'VOID_ORIGINAL_REF',
      notes: 'Keep the original payment details',
    }).expect(201);
    const paymentId = recorded.body.payment.id as string;

    const voided = await request(app.getHttpServer())
      .post(`/shops/${invoice.shopId}/payments/${paymentId}/void`)
      .set(auth(owner.token))
      .send({ reason: 'Recorded against the wrong invoice' })
      .expect(201);
    expect(voided.body.summary).toMatchObject({
      amountPaid: '0.00',
      balanceDue: '100.00',
      paymentStatus: 'UNPAID',
    });

    const row = await prisma.payment.findUniqueOrThrow({
      where: { id: paymentId },
    });
    expect(row).toMatchObject({
      invoiceId: invoice.id,
      shopId: invoice.shopId,
      amount: new Prisma.Decimal('40.00'),
      method: PaymentMethod.CASH,
      reference: 'VOID_ORIGINAL_REF',
      notes: 'Keep the original payment details',
      voidReason: 'Recorded against the wrong invoice',
      voidedByUserId: owner.userId,
      voidedByName: OWNER_NAME,
      recordedByUserId: owner.userId,
      recordedByName: OWNER_NAME,
    });
    expect(row.voidedAt).toBeInstanceOf(Date);
    expect(await paymentCount(invoice)).toBe(1);
  }, 60_000);

  it('rejects a second void of the same payment', async () => {
    const invoice = await createInvoiceFixture(primaryShop);
    const recorded = await recordPayment(invoice, owner.token, '20.00').expect(
      201,
    );
    const path = `/shops/${invoice.shopId}/payments/${recorded.body.payment.id}/void`;
    await request(app.getHttpServer())
      .post(path)
      .set(auth(owner.token))
      .send({ reason: 'First void' })
      .expect(201);
    await request(app.getHttpServer())
      .post(path)
      .set(auth(owner.token))
      .send({ reason: 'Second void' })
      .expect(409);
  }, 60_000);

  it('allows TECHNICIAN history access but denies recording and voiding', async () => {
    const invoice = await createInvoiceFixture(primaryShop);
    const recorded = await recordPayment(invoice, owner.token, '25.00').expect(
      201,
    );
    const paymentId = recorded.body.payment.id as string;
    const path = `/shops/${invoice.shopId}/invoices/${invoice.id}/payments`;
    const history = await request(app.getHttpServer())
      .get(path)
      .set(auth(technician.token))
      .expect(200);
    expect(history.body.summary).toMatchObject({
      amountPaid: '25.00',
      balanceDue: '75.00',
      paymentStatus: 'PARTIALLY_PAID',
    });
    await recordPayment(invoice, technician.token, '1.00').expect(403);
    await request(app.getHttpServer())
      .post(`/shops/${invoice.shopId}/payments/${paymentId}/void`)
      .set(auth(technician.token))
      .send({ reason: 'Technician is read-only' })
      .expect(403);
  }, 60_000);

  it('denies ADMIN, MANAGER, and RECEPTIONIST on all payment endpoints', async () => {
    const invoice = await createInvoiceFixture(primaryShop);
    const recorded = await recordPayment(invoice, owner.token, '10.00').expect(
      201,
    );
    const paymentId = recorded.body.payment.id as string;
    const historyPath = `/shops/${invoice.shopId}/invoices/${invoice.id}/payments`;
    const actors = [admin, manager, receptionist];

    for (const actor of actors) {
      await request(app.getHttpServer())
        .get(historyPath)
        .set(auth(actor.token))
        .expect(403);
      await recordPayment(invoice, actor.token, '1.00').expect(403);
      await request(app.getHttpServer())
        .post(`/shops/${invoice.shopId}/payments/${paymentId}/void`)
        .set(auth(actor.token))
        .send({ reason: 'Role access check' })
        .expect(403);
    }
  }, 60_000);

  it('denies cross-shop invoice reads, payment recording, and payment voiding', async () => {
    const invoiceA = await createInvoiceFixture(primaryShop);
    const invoiceB = await createInvoiceFixture(otherShop);
    const paymentB = await recordPayment(
      invoiceB,
      otherOwner.token,
      '10.00',
    ).expect(201);

    await request(app.getHttpServer())
      .get(`/shops/${primaryShop.id}/invoices/${invoiceB.id}/payments`)
      .set(auth(owner.token))
      .expect(404);
    await recordPayment(invoiceA, otherOwner.token, '1.00').expect(404);
    await request(app.getHttpServer())
      .post(
        `/shops/${primaryShop.id}/payments/${paymentB.body.payment.id}/void`,
      )
      .set(auth(owner.token))
      .send({ reason: 'Cross-shop access check' })
      .expect(404);
  }, 60_000);

  it('omits internal notes and actor snapshots from TECHNICIAN responses', async () => {
    const invoice = await createInvoiceFixture(primaryShop);
    const privateNote = `OWNER_ONLY_${randomUUID()}`;
    const recorded = await recordPayment(invoice, owner.token, '15.00', {
      notes: privateNote,
    }).expect(201);
    const paymentId = recorded.body.payment.id as string;
    await request(app.getHttpServer())
      .post(`/shops/${invoice.shopId}/payments/${paymentId}/void`)
      .set(auth(owner.token))
      .send({ reason: `OWNER_VOID_${randomUUID()}` })
      .expect(201);

    const history = await request(app.getHttpServer())
      .get(`/shops/${invoice.shopId}/invoices/${invoice.id}/payments`)
      .set(auth(technician.token))
      .expect(200);
    const payment = history.body.data[0] as Record<string, unknown>;
    expect(payment).not.toHaveProperty('notes');
    expect(payment).not.toHaveProperty('recordedBy');
    expect(payment).not.toHaveProperty('recordedByUserId');
    expect(payment).not.toHaveProperty('recordedByName');
    expect(payment).not.toHaveProperty('voidReason');
    expect(payment).not.toHaveProperty('voidedBy');
    expect(payment).not.toHaveProperty('voidedByUserId');
    expect(payment).not.toHaveProperty('voidedByName');
    expect(JSON.stringify(history.body)).not.toContain(privateNote);
    expect(JSON.stringify(history.body)).not.toContain(OWNER_NAME);
  }, 60_000);

  it('lets PostgreSQL reject updates to every original payment field', async () => {
    const invoice = await createInvoiceFixture(primaryShop);
    const otherInvoice = await createInvoiceFixture(otherShop);
    const recorded = await recordPayment(invoice, owner.token, '12.00', {
      reference: 'ORIGINAL_REF',
      notes: 'Original note',
    }).expect(201);
    const paymentId = recorded.body.payment.id as string;
    const now = new Date();
    const changes: Array<{
      field: string;
      data: Prisma.PaymentUncheckedUpdateInput;
    }> = [
      { field: 'id', data: { id: `changed-${randomUUID()}` } },
      { field: 'invoiceId', data: { invoiceId: otherInvoice.id } },
      { field: 'shopId', data: { shopId: otherShop.id } },
      { field: 'amount', data: { amount: new Prisma.Decimal('13.00') } },
      { field: 'method', data: { method: PaymentMethod.CARD } },
      { field: 'reference', data: { reference: 'CHANGED_REF' } },
      { field: 'notes', data: { notes: 'Changed note' } },
      {
        field: 'receivedAt',
        data: { receivedAt: new Date(now.getTime() + 1_000) },
      },
      {
        field: 'createdAt',
        data: { createdAt: new Date(now.getTime() + 2_000) },
      },
      { field: 'recordedByUserId', data: { recordedByUserId: randomUUID() } },
      { field: 'recordedByName', data: { recordedByName: 'Changed actor' } },
    ];

    for (const change of changes) {
      await expectTriggerRejection(
        () =>
          prisma.payment.update({
            where: { id: paymentId },
            data: change.data,
          }),
        'Original payment fields are immutable.',
      );
      const unchanged = await prisma.payment.findUniqueOrThrow({
        where: { id: paymentId },
      });
      expect(unchanged.id).toBe(paymentId);
      expect(unchanged.invoiceId).toBe(invoice.id);
      expect(unchanged.shopId).toBe(invoice.shopId);
      expect(unchanged.amount.toFixed(2)).toBe('12.00');
      expect(unchanged.method).toBe(PaymentMethod.CASH);
      expect(unchanged.reference).toBe('ORIGINAL_REF');
      expect(unchanged.notes).toBe('Original note');
      expect(unchanged.recordedByUserId).toBe(owner.userId);
      expect(unchanged.recordedByName).toBe(OWNER_NAME);
      expect(unchanged.voidedAt).toBeNull();
    }
  }, 60_000);

  it('lets PostgreSQL reject changes to void audit data after voiding', async () => {
    const invoice = await createInvoiceFixture(primaryShop);
    const recorded = await recordPayment(invoice, owner.token, '12.00').expect(
      201,
    );
    const paymentId = recorded.body.payment.id as string;
    await request(app.getHttpServer())
      .post(`/shops/${invoice.shopId}/payments/${paymentId}/void`)
      .set(auth(owner.token))
      .send({ reason: 'Immutable void audit' })
      .expect(201);

    const changes: Prisma.PaymentUncheckedUpdateInput[] = [
      { voidedAt: new Date() },
      { voidReason: 'Changed reason' },
      { voidedByUserId: randomUUID() },
      { voidedByName: 'Changed voiding actor' },
    ];
    for (const data of changes) {
      await expectTriggerRejection(
        () => prisma.payment.update({ where: { id: paymentId }, data }),
        'Voided payment audit information is immutable.',
      );
      const unchanged = await prisma.payment.findUniqueOrThrow({
        where: { id: paymentId },
      });
      expect(unchanged.voidReason).toBe('Immutable void audit');
      expect(unchanged.voidedByUserId).toBe(owner.userId);
      expect(unchanged.voidedByName).toBe(OWNER_NAME);
      expect(unchanged.voidedAt).toBeInstanceOf(Date);
    }
  }, 60_000);

  it('lets PostgreSQL reject DELETE without removing the payment row', async () => {
    const invoice = await createInvoiceFixture(primaryShop);
    const recorded = await recordPayment(invoice, owner.token, '5.00').expect(
      201,
    );
    const paymentId = recorded.body.payment.id as string;
    await assertDatabaseIdentity();

    await expectTriggerRejection(
      () => prisma.payment.delete({ where: { id: paymentId } }),
      'Payment records cannot be deleted or truncated; void the payment instead.',
    );

    expect(
      await prisma.payment.findUnique({ where: { id: paymentId } }),
    ).not.toBeNull();
    expect(await paymentCount(invoice)).toBe(1);
  }, 60_000);

  it('lets PostgreSQL reject TRUNCATE without removing payment rows', async () => {
    const invoice = await createInvoiceFixture(primaryShop);
    const recorded = await recordPayment(invoice, owner.token, '5.00').expect(
      201,
    );
    const paymentId = recorded.body.payment.id as string;
    await assertDatabaseIdentity();

    // This is intentionally a rejected statement against only the guarded test DB.
    await expectTriggerRejection(
      () => prisma.$executeRaw`TRUNCATE TABLE "Payment"`,
      'Payment records cannot be deleted or truncated; void the payment instead.',
    );

    expect(
      await prisma.payment.findUnique({ where: { id: paymentId } }),
    ).not.toBeNull();
    expect(await paymentCount(invoice)).toBe(1);
  }, 60_000);
});
