import 'reflect-metadata';
import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { jest } from '@jest/globals';
import { randomBytes } from 'node:crypto';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { InternalTrackingController } from './internal-tracking.controller';
import { TrackingServiceAuthGuard } from './tracking-service-auth.guard';

describe('TrackingServiceAuthGuard', () => {
  const configuredCredential = randomBytes(32).toString('base64url');
  const makeContext = (headers: Record<string, string> = {}) => ({
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  }) as ExecutionContext;
  const config = (value?: string) => ({ get: jest.fn(() => value) }) as unknown as ConfigService;

  it('accepts only the dedicated tracking service credential', () => {
    const guard = new TrackingServiceAuthGuard(config(configuredCredential));
    const context = makeContext({ 'x-tracking-service-token': configuredCredential });

    expect(guard.canActivate(context)).toBe(true);
  });

  it('rejects an invalid service credential', () => {
    const guard = new TrackingServiceAuthGuard(config(configuredCredential));
    const context = makeContext({ 'x-tracking-service-token': randomBytes(32).toString('base64url') });

    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('fails closed when the service credential is missing or malformed in configuration', () => {
    const context = makeContext({ 'x-tracking-service-token': configuredCredential });

    expect(() => new TrackingServiceAuthGuard(config(undefined)).canActivate(context))
      .toThrow(UnauthorizedException);
    expect(() => new TrackingServiceAuthGuard(config('too-short')).canActivate(context))
      .toThrow(UnauthorizedException);
  });

  it('does not accept a normal user JWT as service authentication', () => {
    const guard = new TrackingServiceAuthGuard(config(configuredCredential));
    const context = makeContext({ authorization: 'Bearer mock-user-jwt' });

    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('applies the service credential guard to the internal controller', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, InternalTrackingController))
      .toContain(TrackingServiceAuthGuard);
  });
});
