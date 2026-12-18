import { ConfigService } from '@nestjs/config';
import { ValidationPipe, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { PrismaService } from './../src/prisma/prisma.service';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const EXPECTED_DATABASE = 'repairledger_e2e';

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
        `Refusing app e2e: DATABASE_URL names "${databaseName}", expected "${EXPECTED_DATABASE}".`,
      );
    }

    const rows = await prisma.$queryRaw<Array<{ current_database: string }>>`
      SELECT current_database()
    `;
    if (rows[0]?.current_database !== EXPECTED_DATABASE) {
      throw new Error(
        `Refusing app e2e: PostgreSQL reports "${rows[0]?.current_database ?? 'no database'}", expected "${EXPECTED_DATABASE}".`,
      );
    }
  }

  beforeEach(async () => {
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
    await assertDatabaseIdentity();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it('/health (GET)', () => {
    return request(app.getHttpServer())
      .get('/health')
      .expect(200)
      .expect(({ body }) => {
        expect(body.status).toBe('healthy');
        expect(body.database).toBe('connected');
      });
  });

  it('registers, logs in, and serves the safe authenticated profile', async () => {
    const email = `repairledger-${randomUUID()}@example.test`;
    const password = 'E2e secure passphrase 42!';
    const prisma = app.get(PrismaService);

    try {
      const registration = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ name: 'E2E Repair Owner', email, password })
        .expect(201);

      expect(registration.body.user.email).toBe(email);
      expect(registration.body.user).not.toHaveProperty('passwordHash');

      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password })
        .expect(200);

      expect(login.body.user).not.toHaveProperty('passwordHash');

      const profile = await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Bearer ${login.body.accessToken}`)
        .expect(200);

      expect(profile.body.id).toBe(registration.body.user.id);
      expect(profile.body).not.toHaveProperty('passwordHash');

      await request(app.getHttpServer()).get('/auth/me').expect(401);

      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password: 'wrong password' })
        .expect(401)
        .expect(({ body }) => {
          expect(body.message).toBe('Invalid email or password.');
        });
    } finally {
      await prisma.user.deleteMany({ where: { email } });
    }
  });

  it('enforces shop membership and OWNER-only member management', async () => {
    const ownerAEmail = `shop-owner-a-${randomUUID()}@example.test`;
    const ownerBEmail = `shop-owner-b-${randomUUID()}@example.test`;
    const password = 'E2e shop passphrase 42!';
    const createdShopIds: string[] = [];
    const prisma = app.get(PrismaService);

    try {
      const ownerA = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ name: 'Shop Owner A', email: ownerAEmail, password })
        .expect(201);
      const ownerB = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ name: 'Shop Owner B', email: ownerBEmail, password })
        .expect(201);
      const ownerAToken = ownerA.body.accessToken as string;
      const ownerBToken = ownerB.body.accessToken as string;

      await request(app.getHttpServer()).post('/shops').send({ name: 'No Token Shop' }).expect(401);

      const shopA = await request(app.getHttpServer())
        .post('/shops')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({ name: 'Alpha Repair', slug: `alpha-${randomUUID()}` })
        .expect(201);
      createdShopIds.push(shopA.body.id);
      expect(shopA.body.role).toBe('OWNER');

      const shopB = await request(app.getHttpServer())
        .post('/shops')
        .set('Authorization', `Bearer ${ownerBToken}`)
        .send({ name: 'Bravo Repair', slug: `bravo-${randomUUID()}` })
        .expect(201);
      createdShopIds.push(shopB.body.id);
      expect(shopB.body.role).toBe('OWNER');

      const ownerAShops = await request(app.getHttpServer())
        .get('/shops')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .expect(200);
      expect(ownerAShops.body.map((shop: { id: string }) => shop.id)).toEqual([
        shopA.body.id,
      ]);

      const ownerBShops = await request(app.getHttpServer())
        .get('/shops')
        .set('Authorization', `Bearer ${ownerBToken}`)
        .expect(200);
      expect(ownerBShops.body.map((shop: { id: string }) => shop.id)).toEqual([
        shopB.body.id,
      ]);

      await request(app.getHttpServer())
        .get(`/shops/${shopB.body.id}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .expect(404);
      await request(app.getHttpServer())
        .get(`/shops/${shopA.body.id}`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .expect(404);

      await request(app.getHttpServer())
        .post(`/shops/${shopA.body.id}/members`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .send({ email: ownerAEmail, role: 'MANAGER' })
        .expect(404);

      await request(app.getHttpServer())
        .post(`/shops/${shopA.body.id}/members`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({ email: ownerBEmail, role: 'TECHNICIAN' })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/shops/${shopA.body.id}/members`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({ email: ownerBEmail, role: 'OWNER' })
        .expect(400);

      const nowMember = await request(app.getHttpServer())
        .get(`/shops/${shopA.body.id}`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .expect(200);
      expect(nowMember.body.role).toBe('TECHNICIAN');

      await request(app.getHttpServer())
        .post(`/shops/${shopA.body.id}/members`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .send({ email: ownerAEmail, role: 'ADMIN' })
        .expect(403);

      await request(app.getHttpServer())
        .post(`/shops/${shopA.body.id}/members`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({ email: ownerBEmail, role: 'TECHNICIAN' })
        .expect(409);
    } finally {
      if (createdShopIds.length > 0) {
        await prisma.shop.deleteMany({ where: { id: { in: createdShopIds } } });
      }
      await prisma.user.deleteMany({
        where: { email: { in: [ownerAEmail, ownerBEmail] } },
      });
    }
  });

  it('keeps customer CRUD, search, pagination, and deletion scoped to shop membership', async () => {
    const ownerEmail = `customer-owner-${randomUUID()}@example.test`;
    const otherEmail = `customer-other-${randomUUID()}@example.test`;
    const password = 'E2e customer passphrase 42!';
    const shopIds: string[] = [];
    const customerIds: string[] = [];
    const deviceIds: string[] = [];
    const ticketIds: string[] = [];
    const prisma = app.get(PrismaService);

    try {
      const owner = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ name: 'Customer Owner', email: ownerEmail, password })
        .expect(201);
      const other = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ name: 'Other User', email: otherEmail, password })
        .expect(201);
      const ownerToken = owner.body.accessToken as string;
      const otherToken = other.body.accessToken as string;

      await request(app.getHttpServer())
        .get('/shops/not-a-member/customers')
        .expect(401);

      const ownerShop = await request(app.getHttpServer())
        .post('/shops')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Customer Shop', slug: `customer-${randomUUID()}` })
        .expect(201);
      shopIds.push(ownerShop.body.id);
      const otherShop = await request(app.getHttpServer())
        .post('/shops')
        .set('Authorization', `Bearer ${otherToken}`)
        .send({ name: 'Other Shop', slug: `other-${randomUUID()}` })
        .expect(201);
      shopIds.push(otherShop.body.id);

      const createPath = `/shops/${ownerShop.body.id}/customers`;
      await request(app.getHttpServer())
        .post(createPath)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Rejected', phone: '555', shopId: otherShop.body.id })
        .expect(400);

      const created = await request(app.getHttpServer())
        .post(createPath)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Sam Customer', email: 'SAM@example.test', phone: '555-0101', address: 'Main St' })
        .expect(201);
      customerIds.push(created.body.id);
      expect(created.body.shopId).toBeUndefined();
      expect(created.body.notes).toBeUndefined();

      const duplicate = await request(app.getHttpServer())
        .post(createPath)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Sam Customer 2', email: 'sam@example.test', phone: '555-0101' })
        .expect(201);
      customerIds.push(duplicate.body.id);

      await request(app.getHttpServer())
        .get(createPath)
        .set('Authorization', `Bearer ${otherToken}`)
        .expect(404);
      await request(app.getHttpServer())
        .get(createPath)
        .set('Authorization', `Bearer ${ownerToken}`)
        .query({ page: '0', limit: '101' })
        .expect(400);
      const page = await request(app.getHttpServer())
        .get(createPath)
        .set('Authorization', `Bearer ${ownerToken}`)
        .query({ page: '1', limit: '1', search: 'sam' })
        .expect(200);
      expect(page.body.data).toHaveLength(1);
      expect(page.body.meta).toMatchObject({ page: 1, limit: 1, total: 2, totalPages: 2 });

      await request(app.getHttpServer())
        .get(`/shops/${otherShop.body.id}/customers/${created.body.id}`)
        .set('Authorization', `Bearer ${otherToken}`)
        .expect(404);
      await request(app.getHttpServer())
        .patch(`/shops/${otherShop.body.id}/customers/${created.body.id}`)
        .set('Authorization', `Bearer ${otherToken}`)
        .send({ name: 'Attempted takeover' })
        .expect(404);
      await request(app.getHttpServer())
        .delete(`/shops/${otherShop.body.id}/customers/${created.body.id}`)
        .set('Authorization', `Bearer ${otherToken}`)
        .expect(404);

      await request(app.getHttpServer())
        .patch(`/shops/${ownerShop.body.id}/customers/${created.body.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ shopId: otherShop.body.id })
        .expect(400);
      const updated = await request(app.getHttpServer())
        .patch(`/shops/${ownerShop.body.id}/customers/${created.body.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Sam Updated', email: null })
        .expect(200);
      expect(updated.body.name).toBe('Sam Updated');
      expect(updated.body.email).toBeNull();
      await request(app.getHttpServer())
        .post(createPath)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: '', phone: '555' })
        .expect(400);

      const device = await prisma.device.create({
        data: { shopId: ownerShop.body.id, customerId: created.body.id, type: 'MOBILE' },
      });
      deviceIds.push(device.id);
      const ticket = await prisma.repairTicket.create({
        data: {
          shopId: ownerShop.body.id,
          customerId: created.body.id,
          deviceId: device.id,
          ticketNumber: `CUST-${randomUUID()}`,
          title: 'Screen repair',
          problemDescription: 'Cracked screen',
        },
      });
      ticketIds.push(ticket.id);

      const removed = await request(app.getHttpServer())
        .delete(`/shops/${ownerShop.body.id}/customers/${created.body.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);
      expect(removed.body.isActive).toBe(false);
      expect(await prisma.repairTicket.findUnique({ where: { id: ticket.id } })).not.toBeNull();
      await request(app.getHttpServer())
        .get(`/shops/${ownerShop.body.id}/customers/${created.body.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(404);
    } finally {
      await prisma.repairTicket.deleteMany({ where: { id: { in: ticketIds } } });
      await prisma.device.deleteMany({ where: { id: { in: deviceIds } } });
      await prisma.customer.deleteMany({ where: { id: { in: customerIds } } });
      await prisma.shop.deleteMany({ where: { id: { in: shopIds } } });
      await prisma.user.deleteMany({ where: { email: { in: [ownerEmail, otherEmail] } } });
    }
  });

  it('manages devices with shop and customer scoping while preserving repair history', async () => {
    const ownerEmail = `device-owner-${randomUUID()}@example.test`;
    const otherEmail = `device-other-${randomUUID()}@example.test`;
    const password = 'E2e device passphrase 42!';
    const shopIds: string[] = [];
    const customerIds: string[] = [];
    const deviceIds: string[] = [];
    const ticketIds: string[] = [];
    const prisma = app.get(PrismaService);

    try {
      const owner = await request(app.getHttpServer()).post('/auth/register')
        .send({ name: 'Device Owner', email: ownerEmail, password }).expect(201);
      const other = await request(app.getHttpServer()).post('/auth/register')
        .send({ name: 'Device Other', email: otherEmail, password }).expect(201);
      const ownerToken = owner.body.accessToken as string;
      const otherToken = other.body.accessToken as string;
      const shop = await request(app.getHttpServer()).post('/shops')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Device Shop', slug: `device-${randomUUID()}` }).expect(201);
      shopIds.push(shop.body.id);
      const otherShop = await request(app.getHttpServer()).post('/shops')
        .set('Authorization', `Bearer ${otherToken}`)
        .send({ name: 'Foreign Device Shop', slug: `foreign-device-${randomUUID()}` }).expect(201);
      shopIds.push(otherShop.body.id);

      const customer = await request(app.getHttpServer())
        .post(`/shops/${shop.body.id}/customers`).set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Device Customer', phone: '555-0222' }).expect(201);
      customerIds.push(customer.body.id);
      const foreignCustomer = await request(app.getHttpServer())
        .post(`/shops/${otherShop.body.id}/customers`).set('Authorization', `Bearer ${otherToken}`)
        .send({ name: 'Foreign Customer', phone: '555-0333' }).expect(201);
      customerIds.push(foreignCustomer.body.id);
      const path = `/shops/${shop.body.id}/devices`;

      await request(app.getHttpServer()).post(path).send({ customerId: customer.body.id, type: 'MOBILE' }).expect(401);
      await request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${otherToken}`).expect(404);
      await request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${ownerToken}`)
        .send({ customerId: customer.body.id, type: 'MOBILE', shopId: otherShop.body.id }).expect(400);
      await request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${ownerToken}`)
        .send({ customerId: foreignCustomer.body.id, type: 'MOBILE' }).expect(404);

      const created = await request(app.getHttpServer()).post(path)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ customerId: customer.body.id, type: 'MOBILE', brand: 'Acme', model: 'X1', serialNumber: 'SER-123' })
        .expect(201);
      deviceIds.push(created.body.id);
      expect(created.body.shopId).toBeUndefined();
      expect(created.body.customerId).toBe(customer.body.id);
      await request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${ownerToken}`)
        .send({ customerId: customer.body.id, type: 'MOBILE', unexpected: true }).expect(400);

      const page = await request(app.getHttpServer()).get(path)
        .set('Authorization', `Bearer ${ownerToken}`).query({ page: 1, limit: 1, search: 'acme', customerId: customer.body.id }).expect(200);
      expect(page.body.data.map((item: { id: string }) => item.id)).toContain(created.body.id);
      expect(page.body.meta).toMatchObject({ page: 1, limit: 1, total: 1, totalPages: 1 });
      await request(app.getHttpServer()).get(`${path}/${created.body.id}`)
        .set('Authorization', `Bearer ${otherToken}`).expect(404);
      const detail = await request(app.getHttpServer()).get(`${path}/${created.body.id}`)
        .set('Authorization', `Bearer ${ownerToken}`).expect(200);
      expect(detail.body.brand).toBe('Acme');
      const updated = await request(app.getHttpServer()).patch(`${path}/${created.body.id}`)
        .set('Authorization', `Bearer ${ownerToken}`).send({ model: 'X2' }).expect(200);
      expect(updated.body.model).toBe('X2');
      await request(app.getHttpServer()).patch(`${path}/${created.body.id}`)
        .set('Authorization', `Bearer ${ownerToken}`).send({ shopId: otherShop.body.id }).expect(400);
      await request(app.getHttpServer()).patch(`${path}/${created.body.id}`)
        .set('Authorization', `Bearer ${ownerToken}`).send({ customerId: foreignCustomer.body.id }).expect(404);

      const ticket = await prisma.repairTicket.create({ data: {
        shopId: shop.body.id, customerId: customer.body.id, deviceId: created.body.id,
        ticketNumber: `DEV-${randomUUID()}`, title: 'Device repair', problemDescription: 'Needs repair',
      } });
      ticketIds.push(ticket.id);
      const removed = await request(app.getHttpServer()).delete(`${path}/${created.body.id}`)
        .set('Authorization', `Bearer ${ownerToken}`).expect(200);
      expect(removed.body.isActive).toBe(false);
      expect(await prisma.repairTicket.findUnique({ where: { id: ticket.id } })).not.toBeNull();
      expect((await prisma.device.findUnique({ where: { id: created.body.id } }))?.isActive).toBe(false);
      await request(app.getHttpServer()).get(`${path}/${created.body.id}`)
        .set('Authorization', `Bearer ${ownerToken}`).expect(404);

      const inactive = await request(app.getHttpServer()).post(path)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ customerId: customer.body.id, type: 'TABLET' }).expect(201);
      deviceIds.push(inactive.body.id);
      await prisma.customer.update({ where: { id: customer.body.id }, data: { isActive: false } });
      await request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${ownerToken}`)
        .send({ customerId: customer.body.id, type: 'MOBILE' }).expect(400);
      await request(app.getHttpServer()).patch(`${path}/${inactive.body.id}`)
        .set('Authorization', `Bearer ${ownerToken}`).send({ customerId: customer.body.id }).expect(400);
    } finally {
      await prisma.repairTicket.deleteMany({ where: { id: { in: ticketIds } } });
      await prisma.device.deleteMany({ where: { id: { in: deviceIds } } });
      await prisma.customer.deleteMany({ where: { id: { in: customerIds } } });
      await prisma.shop.deleteMany({ where: { id: { in: shopIds } } });
      await prisma.user.deleteMany({ where: { email: { in: [ownerEmail, otherEmail] } } });
    }
  });

  it('manages repair tickets with scoped intake, assignment, transitions, and cancellation', async () => {
    const emails = [0, 1, 2, 3].map((n) => `repair-${n}-${randomUUID()}@example.test`);
    const password = 'E2e repair passphrase 42!';
    const shopIds: string[] = [];
    const customerIds: string[] = [];
    const deviceIds: string[] = [];
    const repairIds: string[] = [];
    const prisma = app.get(PrismaService);

    try {
      const registered = await Promise.all(emails.map((email, index) =>
        request(app.getHttpServer()).post('/auth/register')
          .send({ name: `Repair User ${index}`, email, password }).expect(201),
      ));
      const ownerToken = registered[0].body.accessToken as string;
      const otherToken = registered[1].body.accessToken as string;
      const shop = await request(app.getHttpServer()).post('/shops')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Repair Shop', slug: `repair-${randomUUID()}` }).expect(201);
      shopIds.push(shop.body.id);
      const otherShop = await request(app.getHttpServer()).post('/shops')
        .set('Authorization', `Bearer ${otherToken}`)
        .send({ name: 'Other Repair Shop', slug: `other-repair-${randomUUID()}` }).expect(201);
      shopIds.push(otherShop.body.id);
      await request(app.getHttpServer()).post(`/shops/${shop.body.id}/members`)
        .set('Authorization', `Bearer ${ownerToken}`).send({ email: emails[2], role: 'TECHNICIAN' }).expect(201);
      await request(app.getHttpServer()).post(`/shops/${shop.body.id}/members`)
        .set('Authorization', `Bearer ${ownerToken}`).send({ email: emails[3], role: 'RECEPTIONIST' }).expect(201);

      const customer = await request(app.getHttpServer()).post(`/shops/${shop.body.id}/customers`)
        .set('Authorization', `Bearer ${ownerToken}`).send({ name: 'Repair Customer', phone: '555-0444' }).expect(201);
      customerIds.push(customer.body.id);
      const foreignCustomer = await request(app.getHttpServer()).post(`/shops/${otherShop.body.id}/customers`)
        .set('Authorization', `Bearer ${otherToken}`).send({ name: 'Foreign Repair Customer', phone: '555-0555' }).expect(201);
      customerIds.push(foreignCustomer.body.id);
      const device = await request(app.getHttpServer()).post(`/shops/${shop.body.id}/devices`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ customerId: customer.body.id, type: 'MOBILE', brand: 'RepairCo', model: 'R1', serialNumber: 'REPAIR-SN' }).expect(201);
      deviceIds.push(device.body.id);
      const foreignDevice = await request(app.getHttpServer()).post(`/shops/${otherShop.body.id}/devices`)
        .set('Authorization', `Bearer ${otherToken}`)
        .send({ customerId: foreignCustomer.body.id, type: 'TABLET', brand: 'ForeignCo' }).expect(201);
      deviceIds.push(foreignDevice.body.id);
      const path = `/shops/${shop.body.id}/repairs`;

      await request(app.getHttpServer()).post(path).send({ deviceId: device.body.id, title: 'Screen', problemDescription: 'Cracked' }).expect(401);
      await request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${otherToken}`).expect(404);
      await request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${ownerToken}`)
        .send({ deviceId: foreignDevice.body.id, title: 'Screen', problemDescription: 'Cracked' }).expect(404);
      await request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${ownerToken}`)
        .send({ deviceId: device.body.id, customerId: foreignCustomer.body.id, title: 'Screen', problemDescription: 'Cracked' }).expect(400);

      const created = await request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${ownerToken}`)
        .send({ deviceId: device.body.id, title: 'Screen repair', problemDescription: 'Cracked glass' }).expect(201);
      repairIds.push(created.body.id);
      const second = await request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${ownerToken}`)
        .send({ deviceId: device.body.id, title: 'Battery repair', problemDescription: 'Battery issue' }).expect(201);
      repairIds.push(second.body.id);
      expect(created.body.ticketNumber).toMatch(/^RPR-\d{6}-[A-F0-9]{6}$/);
      expect(second.body.ticketNumber).not.toBe(created.body.ticketNumber);
      expect(created.body.customer.id).toBe(customer.body.id);
      expect(created.body.shopId).toBeUndefined();

      const listing = await request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${ownerToken}`)
        .query({ page: 1, limit: 1, search: 'RepairCo', status: 'RECEIVED', customerId: customer.body.id, deviceId: device.body.id }).expect(200);
      expect(listing.body.data).toHaveLength(1);
      expect(listing.body.meta).toMatchObject({ page: 1, limit: 1, total: 2, totalPages: 2 });
      const detail = await request(app.getHttpServer()).get(`${path}/${created.body.id}`)
        .set('Authorization', `Bearer ${ownerToken}`).expect(200);
      expect(detail.body.device.model).toBe('R1');
      await request(app.getHttpServer()).get(`/shops/${otherShop.body.id}/repairs/${created.body.id}`)
        .set('Authorization', `Bearer ${otherToken}`).expect(404);

      const diagnosisPath = `${path}/${second.body.id}/diagnosis`;
      await request(app.getHttpServer()).post(diagnosisPath)
        .send({ findings: 'Unauthenticated' }).expect(401);
      await request(app.getHttpServer()).get(diagnosisPath)
        .set('Authorization', `Bearer ${otherToken}`).expect(404);
      await request(app.getHttpServer()).get(`/shops/${otherShop.body.id}/repairs/${second.body.id}/diagnosis`)
        .set('Authorization', `Bearer ${otherToken}`).expect(404);
      await request(app.getHttpServer()).get(`${path}/invalid-repair-id/diagnosis`)
        .set('Authorization', `Bearer ${ownerToken}`).expect(404);
      await request(app.getHttpServer()).get(`${path}/${created.body.id}/diagnosis`)
        .set('Authorization', `Bearer ${ownerToken}`).expect(404);
      const diagnosis = await request(app.getHttpServer()).post(diagnosisPath)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ findings: 'Initial inspection', recommendedFix: 'Replace battery', internalNotes: 'Private bench notes' })
        .expect(201);
      expect(diagnosis.body.technician).toBeNull();
      expect(diagnosis.body.internalNotes).toBe('Private bench notes');
      await request(app.getHttpServer()).post(diagnosisPath)
        .set('Authorization', `Bearer ${ownerToken}`).send({ findings: 'Duplicate' }).expect(409);
      const diagnosisDetail = await request(app.getHttpServer()).get(diagnosisPath)
        .set('Authorization', `Bearer ${ownerToken}`).expect(200);
      expect(diagnosisDetail.body.findings).toBe('Initial inspection');
      const diagnosisUpdated = await request(app.getHttpServer()).patch(diagnosisPath)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ findings: 'Battery inspection', recommendedFix: null, internalNotes: 'Updated private notes' })
        .expect(200);
      expect(diagnosisUpdated.body.recommendedFix).toBeNull();
      expect(diagnosisUpdated.body.internalNotes).toBe('Updated private notes');
      await request(app.getHttpServer()).patch(diagnosisPath)
        .set('Authorization', `Bearer ${ownerToken}`).send({ shopId: otherShop.body.id }).expect(400);
      const repairWithPrivateDiagnosis = await request(app.getHttpServer()).get(`${path}/${second.body.id}`)
        .set('Authorization', `Bearer ${ownerToken}`).expect(200);
      expect(JSON.stringify(repairWithPrivateDiagnosis.body)).not.toContain('Updated private notes');

      const assigned = await request(app.getHttpServer()).patch(`${path}/${second.body.id}`)
        .set('Authorization', `Bearer ${ownerToken}`).send({ technicianId: registered[2].body.user.id }).expect(200);
      expect(assigned.body.diagnosis.technician.id).toBe(registered[2].body.user.id);
      await request(app.getHttpServer()).patch(`${path}/${second.body.id}`)
        .set('Authorization', `Bearer ${ownerToken}`).send({ technicianId: registered[3].body.user.id }).expect(400);
      await request(app.getHttpServer()).patch(`${path}/${second.body.id}`)
        .set('Authorization', `Bearer ${ownerToken}`).send({ technicianId: registered[1].body.user.id }).expect(400);
      const unassigned = await request(app.getHttpServer()).patch(`${path}/${second.body.id}`)
        .set('Authorization', `Bearer ${ownerToken}`).send({ technicianId: null }).expect(200);
      expect(unassigned.body.diagnosis.technician).toBeNull();
      await prisma.user.update({ where: { id: registered[2].body.user.id }, data: { isActive: false } });
      await request(app.getHttpServer()).patch(`${path}/${second.body.id}`)
        .set('Authorization', `Bearer ${ownerToken}`).send({ technicianId: registered[2].body.user.id }).expect(400);
      await request(app.getHttpServer()).patch(`${path}/${second.body.id}`)
        .set('Authorization', `Bearer ${ownerToken}`).send({ shopId: otherShop.body.id }).expect(400);
      const archivedDiagnosis = await request(app.getHttpServer()).delete(diagnosisPath)
        .set('Authorization', `Bearer ${ownerToken}`).expect(200);
      expect(archivedDiagnosis.body.archivedAt).toBeTruthy();
      const archivedRecord = await prisma.diagnosis.findUnique({ where: { repairTicketId: second.body.id } });
      expect(archivedRecord?.findings).toBe('Battery inspection');
      expect(archivedRecord?.internalNotes).toBe('Updated private notes');
      expect(archivedRecord?.archivedAt).not.toBeNull();
      await request(app.getHttpServer()).get(diagnosisPath)
        .set('Authorization', `Bearer ${ownerToken}`).expect(404);
      const repairAfterArchive = await request(app.getHttpServer()).get(`${path}/${second.body.id}`)
        .set('Authorization', `Bearer ${ownerToken}`).expect(200);
      expect(repairAfterArchive.body.diagnosis).toBeNull();
      expect(await prisma.repairTicket.findUnique({ where: { id: second.body.id } })).not.toBeNull();

      await request(app.getHttpServer()).patch(`${path}/${created.body.id}/status`)
        .set('Authorization', `Bearer ${ownerToken}`).send({ status: 'COMPLETED' }).expect(400);
      const progressing = await request(app.getHttpServer()).patch(`${path}/${created.body.id}/status`)
        .set('Authorization', `Bearer ${ownerToken}`).send({ status: 'DIAGNOSING' }).expect(200);
      expect(progressing.body.status).toBe('DIAGNOSING');
      const cancelled = await request(app.getHttpServer()).delete(`${path}/${created.body.id}`)
        .set('Authorization', `Bearer ${ownerToken}`).expect(200);
      expect(cancelled.body.status).toBe('CANCELLED');
      expect(await prisma.repairTicket.findUnique({ where: { id: created.body.id } })).not.toBeNull();
      expect((await prisma.diagnosis.findUnique({ where: { repairTicketId: second.body.id } }))?.findings).toBe('Battery inspection');

      const inactiveDevice = await request(app.getHttpServer()).post(`/shops/${shop.body.id}/devices`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ customerId: customer.body.id, type: 'MOBILE' }).expect(201);
      deviceIds.push(inactiveDevice.body.id);
      await prisma.device.update({ where: { id: inactiveDevice.body.id }, data: { isActive: false } });
      await request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${ownerToken}`)
        .send({ deviceId: inactiveDevice.body.id, title: 'Screen', problemDescription: 'Cracked' }).expect(400);
      await prisma.customer.update({ where: { id: customer.body.id }, data: { isActive: false } });
      await request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${ownerToken}`)
        .send({ deviceId: device.body.id, title: 'Screen', problemDescription: 'Cracked' }).expect(400);
    } finally {
      await prisma.repairTicket.deleteMany({ where: { id: { in: repairIds } } });
      await prisma.device.deleteMany({ where: { id: { in: deviceIds } } });
      await prisma.customer.deleteMany({ where: { id: { in: customerIds } } });
      await prisma.shop.deleteMany({ where: { id: { in: shopIds } } });
      await prisma.user.deleteMany({ where: { email: { in: emails } } });
    }
  });

  it('manages estimate revisions, pricing, and secure single-use customer approval links', async () => {
    const ownerEmail = `estimate-owner-${randomUUID()}@example.test`;
    const outsiderEmail = `estimate-outsider-${randomUUID()}@example.test`;
    const password = 'E2e estimate passphrase 42!';
    const shopIds: string[] = [];
    const customerIds: string[] = [];
    const deviceIds: string[] = [];
    const repairIds: string[] = [];
    const estimateIds: string[] = [];
    const prisma = app.get(PrismaService);

    try {
      const [owner, outsider] = await Promise.all([
        request(app.getHttpServer()).post('/auth/register')
          .send({ name: 'Estimate Owner', email: ownerEmail, password }).expect(201),
        request(app.getHttpServer()).post('/auth/register')
          .send({ name: 'Estimate Outsider', email: outsiderEmail, password }).expect(201),
      ]);
      const ownerToken = owner.body.accessToken as string;
      const outsiderToken = outsider.body.accessToken as string;
      const shop = await request(app.getHttpServer()).post('/shops')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Estimate Shop', slug: `estimate-${randomUUID()}` }).expect(201);
      shopIds.push(shop.body.id);
      const otherShop = await request(app.getHttpServer()).post('/shops')
        .set('Authorization', `Bearer ${outsiderToken}`)
        .send({ name: 'Estimate Other Shop', slug: `estimate-other-${randomUUID()}` }).expect(201);
      shopIds.push(otherShop.body.id);
      const customer = await request(app.getHttpServer()).post(`/shops/${shop.body.id}/customers`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Estimate Customer', phone: '555-0666' }).expect(201);
      customerIds.push(customer.body.id);
      const device = await request(app.getHttpServer()).post(`/shops/${shop.body.id}/devices`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ customerId: customer.body.id, type: 'MOBILE', brand: 'EstimateCo', model: 'E1' }).expect(201);
      deviceIds.push(device.body.id);
      const repair = await request(app.getHttpServer()).post(`/shops/${shop.body.id}/repairs`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ deviceId: device.body.id, title: 'Estimate repair', problemDescription: 'Needs service' }).expect(201);
      repairIds.push(repair.body.id);

      const repairEstimatesPath = `/shops/${shop.body.id}/repairs/${repair.body.id}/estimates`;
      await request(app.getHttpServer()).post(repairEstimatesPath)
        .send({ items: [] }).expect(401);
      await request(app.getHttpServer()).get(`/shops/${shop.body.id}/estimates`)
        .set('Authorization', `Bearer ${outsiderToken}`).expect(404);
      await request(app.getHttpServer()).post(repairEstimatesPath)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ items: [], subtotal: '0.00' }).expect(400);
      await request(app.getHttpServer()).post(repairEstimatesPath)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ items: [{ type: 'PART', description: 'Bad fractional part', quantity: '1.5', unitPrice: '2.00' }] }).expect(400);

      const created = await request(app.getHttpServer()).post(repairEstimatesPath)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          items: [
            { type: 'PART', description: 'Replacement part', quantity: '2', unitPrice: '250.50' },
            { type: 'LABOR', description: 'Bench work', quantity: '0.005', unitPrice: '1.50' },
            { type: 'OTHER', description: 'Shop supplies', quantity: '1', unitPrice: '0.50' },
          ],
          tax: '20.00', discount: '1.00', notes: 'Customer-visible estimate note',
        }).expect(201);
      estimateIds.push(created.body.id);
      expect(created.body.revision).toBe(1);
      expect(created.body.currencyCode).toBe('PKR');
      expect(created.body.subtotal).toBe('501.51');
      expect(created.body.total).toBe('520.51');
      expect(created.body.items.find((item: { type: string }) => item.type === 'LABOR').quantity).toBe('0.005');

      await request(app.getHttpServer()).post(`/shops/${shop.body.id}/estimates/${created.body.id}/send`)
        .set('Authorization', `Bearer ${ownerToken}`).expect(409);
      await request(app.getHttpServer())
        .post(`/shops/${shop.body.id}/repairs/${repair.body.id}/diagnosis`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          findings: 'Repair findings',
          internalNotes: 'PRIVATE_DIAGNOSIS_SECRET',
        })
        .expect(201);
      const sent = await request(app.getHttpServer())
        .post(`/shops/${shop.body.id}/estimates/${created.body.id}/send`)
        .set('Authorization', `Bearer ${ownerToken}`).expect(201);
      expect(
        (await prisma.repairTicket.findUnique({ where: { id: repair.body.id } }))?.status,
      ).toBe('WAITING_FOR_APPROVAL');
      const approvalToken = (sent.body.approvalUrl as string).split('/').pop() as string;
      expect(approvalToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
      const sentRow = await prisma.estimate.findUnique({ where: { id: created.body.id } });
      expect(sentRow.approvalTokenHash).toHaveLength(64);
      expect(sentRow.approvalTokenHash).not.toBe(approvalToken);
      expect(sentRow.tokenExpiresAt.getTime() - sentRow.sentAt.getTime()).toBe(7 * 24 * 60 * 60 * 1000);
      const customerView = await request(app.getHttpServer())
        .get(`/public/estimates/${approvalToken}`).expect(200);
      expect(customerView.body.notes).toBe('Customer-visible estimate note');
      const publicJson = JSON.stringify(customerView.body);
      expect(publicJson).not.toContain('PRIVATE_DIAGNOSIS_SECRET');
      expect(publicJson).not.toContain('approvalTokenHash');
      expect(publicJson).not.toContain(approvalToken);
      await request(app.getHttpServer()).get('/public/estimates/not-a-valid-token').expect(404);
      await request(app.getHttpServer()).get(`/shops/${otherShop.body.id}/estimates/${created.body.id}`)
        .set('Authorization', `Bearer ${outsiderToken}`).expect(404);
      await request(app.getHttpServer()).post(repairEstimatesPath)
        .set('Authorization', `Bearer ${ownerToken}`).send({ items: [] }).expect(409);

      await prisma.diagnosis.update({
        where: { repairTicketId: repair.body.id }, data: { archivedAt: new Date() },
      });
      await request(app.getHttpServer()).get(`/public/estimates/${approvalToken}`).expect(200);
      const concurrentApprovals = await Promise.all([
        request(app.getHttpServer()).post(`/public/estimates/${approvalToken}/approve`),
        request(app.getHttpServer()).post(`/public/estimates/${approvalToken}/approve`),
      ]);
      expect(concurrentApprovals.map((result) => result.status).sort()).toEqual([201, 409]);
      const approved = await prisma.estimate.findUnique({ where: { id: created.body.id } });
      expect(approved.status).toBe('APPROVED');
      expect(
        (await prisma.repairTicket.findUnique({ where: { id: repair.body.id } }))?.status,
      ).toBe('APPROVED');
      expect(await prisma.estimateApprovalEvent.count({ where: { estimateId: created.body.id, action: 'APPROVED' } })).toBe(1);
      await request(app.getHttpServer()).get(`/public/estimates/${approvalToken}`).expect(409);
      await request(app.getHttpServer()).patch(`/shops/${shop.body.id}/estimates/${created.body.id}`)
        .set('Authorization', `Bearer ${ownerToken}`).send({ notes: 'Attempt to edit approved quote' }).expect(409);
      await request(app.getHttpServer()).post(repairEstimatesPath)
        .set('Authorization', `Bearer ${ownerToken}`).send({ items: [] }).expect(409);

      const secondRepair = await request(app.getHttpServer()).post(`/shops/${shop.body.id}/repairs`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ deviceId: device.body.id, title: 'Second estimate repair', problemDescription: 'Another service' }).expect(201);
      repairIds.push(secondRepair.body.id);
      await request(app.getHttpServer())
        .post(`/shops/${shop.body.id}/repairs/${secondRepair.body.id}/diagnosis`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ findings: 'Second repair diagnosis' })
        .expect(201);
      const secondPath = `/shops/${shop.body.id}/repairs/${secondRepair.body.id}/estimates`;
      const rejectedDraft = await request(app.getHttpServer()).post(secondPath)
        .set('Authorization', `Bearer ${ownerToken}`).send({
          items: [{ type: 'PART', description: 'Preserved revision part', quantity: '1', unitPrice: '5.00' }],
        }).expect(201);
      estimateIds.push(rejectedDraft.body.id);
      const rejectedSent = await request(app.getHttpServer()).post(`/shops/${shop.body.id}/estimates/${rejectedDraft.body.id}/send`)
        .set('Authorization', `Bearer ${ownerToken}`).expect(201);
      const rejectedToken = (rejectedSent.body.approvalUrl as string).split('/').pop() as string;
      await request(app.getHttpServer()).post(`/public/estimates/${rejectedToken}/reject`)
        .send({}).expect(400);
      const rejected = await request(app.getHttpServer()).post(`/public/estimates/${rejectedToken}/reject`)
        .send({ reason: 'Customer declined this revision.' }).expect(201);
      expect(rejected.body.response.reason).toBe('Customer declined this revision.');
      expect(
        (await prisma.repairTicket.findUnique({ where: { id: secondRepair.body.id } }))?.status,
      ).toBe('DIAGNOSING');
      await request(app.getHttpServer()).post(`/public/estimates/${rejectedToken}/reject`)
        .send({ reason: 'Duplicate response.' }).expect(409);
      const revisionTwo = await request(app.getHttpServer()).post(secondPath)
        .set('Authorization', `Bearer ${ownerToken}`).send({ items: [] }).expect(201);
      estimateIds.push(revisionTwo.body.id);
      expect(revisionTwo.body.revision).toBe(2);
      const secondSent = await request(app.getHttpServer()).post(`/shops/${shop.body.id}/estimates/${revisionTwo.body.id}/send`)
        .set('Authorization', `Bearer ${ownerToken}`).expect(201);
      const expiredToken = (secondSent.body.approvalUrl as string).split('/').pop() as string;
      await prisma.estimate.update({
        where: { id: revisionTwo.body.id }, data: { tokenExpiresAt: new Date(Date.now() - 1000) },
      });
      const expiredRequests = await Promise.all([
        request(app.getHttpServer()).get(`/public/estimates/${expiredToken}`),
        request(app.getHttpServer()).post(`/public/estimates/${expiredToken}/approve`),
        request(app.getHttpServer()).post(`/public/estimates/${expiredToken}/reject`).send({ reason: 'Too late' }),
      ]);
      expect(expiredRequests.map((result) => result.status)).toEqual([410, 410, 410]);
      expect((await prisma.estimate.findUnique({ where: { id: revisionTwo.body.id } })).status).toBe('EXPIRED');
      expect(
        (await prisma.repairTicket.findUnique({ where: { id: secondRepair.body.id } }))?.status,
      ).toBe('DIAGNOSING');
      expect(await prisma.estimateApprovalEvent.count({
        where: { estimateId: revisionTwo.body.id, action: 'EXPIRED' },
      })).toBe(1);
      await request(app.getHttpServer()).patch(`/shops/${shop.body.id}/estimates/${revisionTwo.body.id}`)
        .set('Authorization', `Bearer ${ownerToken}`).send({ notes: 'Cannot edit expired estimate' }).expect(409);
      await request(app.getHttpServer()).post(`/shops/${shop.body.id}/estimates/${revisionTwo.body.id}/send`)
        .set('Authorization', `Bearer ${ownerToken}`).expect(409);
      const revisionThree = await request(app.getHttpServer()).post(secondPath)
        .set('Authorization', `Bearer ${ownerToken}`).send({ items: [] }).expect(201);
      estimateIds.push(revisionThree.body.id);
      expect(revisionThree.body.revision).toBe(3);
      const repairEstimateHistory = await request(app.getHttpServer()).get(secondPath)
        .set('Authorization', `Bearer ${ownerToken}`).expect(200);
      expect(repairEstimateHistory.body.map((item: { revision: number }) => item.revision)).toEqual([3, 2, 1]);
      expect(repairEstimateHistory.body[0].status).toBe('DRAFT');
      expect(repairEstimateHistory.body[1].status).toBe('EXPIRED');
      expect(repairEstimateHistory.body[2].status).toBe('REJECTED');
      expect(repairEstimateHistory.body[2].items[0]).toMatchObject({
        description: 'Preserved revision part', total: '5',
      });

      const shopList = await request(app.getHttpServer()).get(`/shops/${shop.body.id}/estimates`)
        .set('Authorization', `Bearer ${ownerToken}`).query({ page: 1, limit: 2, repairTicketId: secondRepair.body.id }).expect(200);
      expect(shopList.body.data).toHaveLength(2);
      expect(shopList.body.meta.total).toBe(3);
      expect(shopList.body.data[0].repairTicket.customer.name).toBe('Estimate Customer');
    } finally {
      await prisma.estimate.deleteMany({ where: { id: { in: estimateIds } } });
      await prisma.repairTicket.deleteMany({ where: { id: { in: repairIds } } });
      await prisma.device.deleteMany({ where: { id: { in: deviceIds } } });
      await prisma.customer.deleteMany({ where: { id: { in: customerIds } } });
      await prisma.shop.deleteMany({ where: { id: { in: shopIds } } });
      await prisma.user.deleteMany({ where: { email: { in: [ownerEmail, outsiderEmail] } } });
    }
  });

  afterEach(async () => {
    if (app) {
      await app.close();
    }
  });
});
