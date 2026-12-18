import { Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { TrackingLookupDto } from './dto/tracking-lookup.dto';

const TRACKING_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export interface PublicTrackingResponse {
  status: string;
  ticketNumber: string;
  device: { brand: string | null; model: string | null; type: string };
  title: string;
  receivedAt: Date;
  updatedAt: Date;
  expectedAt: Date | null;
}

@Injectable()
export class TrackingService {
  constructor(private readonly prisma: PrismaService) {}

  async lookup(dto: TrackingLookupDto): Promise<PublicTrackingResponse> {
    const token = dto.token;
    if (!this.isValidToken(token)) throw new NotFoundException('Tracking information not found.');

    const trackingTokenHash = createHash('sha256').update(token).digest('hex');
    const repair = await this.prisma.repairTicket.findUnique({
      where: { trackingTokenHash },
      select: {
        status: true,
        ticketNumber: true,
        device: { select: { brand: true, model: true, type: true } },
        title: true,
        receivedAt: true,
        updatedAt: true,
        expectedAt: true,
      },
    });

    if (!repair) throw new NotFoundException('Tracking information not found.');
    return {
      status: repair.status,
      ticketNumber: repair.ticketNumber,
      device: {
        brand: repair.device.brand,
        model: repair.device.model,
        type: repair.device.type,
      },
      title: repair.title,
      receivedAt: repair.receivedAt,
      updatedAt: repair.updatedAt,
      expectedAt: repair.expectedAt,
    };
  }

  private isValidToken(token: string): boolean {
    if (!TRACKING_TOKEN_PATTERN.test(token)) return false;
    const decoded = Buffer.from(token, 'base64url');
    return decoded.length === 32 && decoded.toString('base64url') === token;
  }
}
