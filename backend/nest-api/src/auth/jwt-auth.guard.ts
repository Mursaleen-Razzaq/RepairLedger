import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { AuthenticatedRequest } from './interfaces/authenticated-request.interface';
import type { JwtPayload } from './interfaces/jwt-payload.interface';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwtService: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.headers.authorization;
    const match =
      typeof authorization === 'string'
        ? /^Bearer\s+(\S+)$/i.exec(authorization.trim())
        : null;

    if (!match) {
      throw new UnauthorizedException('A Bearer access token is required.');
    }

    let payload: unknown;
    try {
      payload = await this.jwtService.verifyAsync<Record<string, unknown>>(
        match[1],
        {
        algorithms: ['HS256'],
        },
      );
    } catch {
      throw new UnauthorizedException('Invalid or expired access token.');
    }

    if (!this.isValidPayload(payload)) {
      throw new UnauthorizedException('Invalid or expired access token.');
    }

    request.user = { id: payload.sub };
    return true;
  }

  private isValidPayload(payload: unknown): payload is JwtPayload {
    if (typeof payload !== 'object' || payload === null) {
      return false;
    }

    const claims = payload as Record<string, unknown>;
    const now = Math.floor(Date.now() / 1000);

    return (
      typeof claims.sub === 'string' &&
      claims.sub.length > 0 &&
      claims.sub.length <= 255 &&
      typeof claims.iat === 'number' &&
      Number.isInteger(claims.iat) &&
      claims.iat <= now + 60 &&
      typeof claims.exp === 'number' &&
      Number.isInteger(claims.exp) &&
      claims.exp > now &&
      claims.exp > claims.iat &&
      claims.exp - claims.iat <= 60 * 60
    );
  }
}
