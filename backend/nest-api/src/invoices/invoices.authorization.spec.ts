import 'reflect-metadata';
import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { JwtService } from '@nestjs/jwt';
import { jest } from '@jest/globals';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { InvoicesController } from './invoices.controller';

describe('Invoice authorization guard', () => {
  const makeContext = (authorization?: string) => {
    const request: any = { headers: { authorization } };
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
    } as ExecutionContext;
    return { context, request };
  };

  it.each([undefined, '', 'Basic mock-credentials'])(
    'rejects a missing or non-Bearer authorization header (%s)', async (authorization) => {
      const jwtService = { verifyAsync: jest.fn() };
      const guard = new JwtAuthGuard(jwtService as unknown as JwtService);
      const { context } = makeContext(authorization);

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
      expect(jwtService.verifyAsync).not.toHaveBeenCalled();
    },
  );

  it('rejects an invalid bearer token', async () => {
    const jwtService = { verifyAsync: jest.fn().mockRejectedValue(new Error('invalid mock token')) };
    const guard = new JwtAuthGuard(jwtService as unknown as JwtService);
    const { context } = makeContext('Bearer mock-invalid-token');

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(jwtService.verifyAsync).toHaveBeenCalledWith('mock-invalid-token', { algorithms: ['HS256'] });
  });

  it('protects invoice routes with the existing JWT auth guard', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, InvoicesController)).toContain(JwtAuthGuard);
  });
});
