import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';

const isSecureServiceCredential = (credential: string) => {
  if (!/^[A-Za-z0-9_-]{43}$/.test(credential)) return false;
  const decoded = Buffer.from(credential, 'base64url');
  return decoded.length === 32 && decoded.toString('base64url') === credential;
};

@Injectable()
export class TrackingServiceAuthGuard implements CanActivate {
  constructor(private readonly configService: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const configured = this.configService.get<string>('TRACKING_SERVICE_TOKEN');
    const request = context.switchToHttp().getRequest<Request>();
    const supplied = request.headers['x-tracking-service-token'];

    if (
      typeof configured !== 'string'
      || !isSecureServiceCredential(configured)
      || typeof supplied !== 'string'
      || !isSecureServiceCredential(supplied)
    ) {
      throw new UnauthorizedException('Service authentication required.');
    }

    const configuredBytes = Buffer.from(configured, 'base64url');
    const suppliedBytes = Buffer.from(supplied, 'base64url');
    if (
      configuredBytes.length !== suppliedBytes.length
      || !timingSafeEqual(configuredBytes, suppliedBytes)
    ) {
      throw new UnauthorizedException('Service authentication required.');
    }
    return true;
  }
}
