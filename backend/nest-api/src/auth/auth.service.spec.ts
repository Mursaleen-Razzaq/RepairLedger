import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import { jest } from '@jest/globals';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';

const PASSWORD = 'Correct horse battery staple 41!';

describe('AuthService', () => {
  let authService: AuthService;
  let prisma: {
    user: {
      findUnique: jest.Mock;
      create: jest.Mock;
    };
  };
  let jwtService: { signAsync: jest.Mock };
  let passwordHash: string;

  const safeUser = {
    id: 'user_test123',
    name: 'Repair Owner',
    email: 'owner@example.com',
    phone: null,
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  beforeEach(async () => {
    passwordHash = await bcrypt.hash(PASSWORD, 4);
    prisma = {
      user: {
        findUnique: jest.fn(),
        create: jest.fn(),
      },
    };
    jwtService = { signAsync: jest.fn().mockResolvedValue('test-access-token') };
    authService = new AuthService(
      prisma as unknown as PrismaService,
      jwtService as unknown as JwtService,
    );
  });

  it('normalizes registration data, hashes the password, and returns a safe user', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockImplementation(async ({ data }) => ({
      ...safeUser,
      name: data.name,
      email: data.email,
      phone: data.phone,
    }));

    const response = await authService.register({
      name: ' Repair Owner ',
      email: ' OWNER@EXAMPLE.COM ',
      password: PASSWORD,
      phone: ' 555-0100 ',
    });

    const createCall = prisma.user.create.mock.calls[0][0];
    expect(createCall.data.email).toBe('owner@example.com');
    expect(createCall.data.name).toBe('Repair Owner');
    expect(createCall.data.phone).toBe('555-0100');
    expect(await bcrypt.compare(PASSWORD, createCall.data.passwordHash)).toBe(
      true,
    );
    expect(bcrypt.getRounds(createCall.data.passwordHash)).toBe(12);
    expect(createCall.select).not.toHaveProperty('passwordHash');
    expect(response).toEqual({
      accessToken: 'test-access-token',
      user: expect.not.objectContaining({ passwordHash: expect.anything() }),
    });
  });

  it('rejects an existing email before creating an account', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: safeUser.id });

    await expect(
      authService.register({
        name: 'Repair Owner',
        email: 'OWNER@example.com',
        password: PASSWORD,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('maps a concurrent unique email conflict to a safe conflict response', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: '6.19.3',
        meta: { target: ['email'] },
      }),
    );

    await expect(
      authService.register({
        name: 'Repair Owner',
        email: 'owner@example.com',
        password: PASSWORD,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('uses a generic login error for invalid credentials and inactive accounts', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(
      authService.login({ email: 'unknown@example.com', password: PASSWORD }),
    ).rejects.toThrow('Invalid email or password.');

    prisma.user.findUnique.mockResolvedValue({
      ...safeUser,
      isActive: false,
      passwordHash,
    });
    await expect(
      authService.login({ email: safeUser.email, password: PASSWORD }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(jwtService.signAsync).not.toHaveBeenCalled();
  });

  it('returns only the safe profile fields', async () => {
    prisma.user.findUnique.mockResolvedValue(safeUser);

    const profile = await authService.getProfile(safeUser.id);

    expect(profile).toEqual(safeUser);
    expect(profile).not.toHaveProperty('passwordHash');
    expect(prisma.user.findUnique.mock.calls[0][0].select).not.toHaveProperty(
      'passwordHash',
    );
  });
});
