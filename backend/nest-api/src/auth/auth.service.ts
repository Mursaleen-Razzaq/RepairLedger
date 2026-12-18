import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';

const PASSWORD_SALT_ROUNDS = 12;

const SAFE_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  phone: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

type SafeUser = Prisma.UserGetPayload<{ select: typeof SAFE_USER_SELECT }>;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {}

  async register(dto: RegisterDto): Promise<{
    accessToken: string;
    user: SafeUser;
  }> {
    const email = dto.email.trim().toLowerCase();

    if (bcrypt.truncates(dto.password)) {
      throw new BadRequestException(
        'Password must be no longer than 72 UTF-8 bytes.',
      );
    }

    const existingUser = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });

    if (existingUser) {
      throw new ConflictException('An account with this email already exists.');
    }

    const passwordHash = await bcrypt.hash(dto.password, PASSWORD_SALT_ROUNDS);
    let user: SafeUser;

    try {
      user = await this.prisma.user.create({
        data: {
          name: dto.name.trim(),
          email,
          passwordHash,
          phone: dto.phone?.trim() || null,
        },
        select: SAFE_USER_SELECT,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'An account with this email already exists.',
        );
      }

      throw error;
    }

    return this.createAuthResponse(user);
  }

  async login(dto: LoginDto): Promise<{
    accessToken: string;
    user: SafeUser;
  }> {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    const passwordMatches =
      user !== null &&
      !bcrypt.truncates(dto.password) &&
      (await bcrypt.compare(dto.password, user.passwordHash));

    if (!user || !passwordMatches || !user.isActive) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    return this.createAuthResponse(this.toSafeUser(user));
  }

  async getProfile(userId: string): Promise<SafeUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: SAFE_USER_SELECT,
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid or inactive account.');
    }

    return user;
  }

  private async createAuthResponse(user: SafeUser) {
    const accessToken = await this.jwtService.signAsync({ sub: user.id });
    return { accessToken, user };
  }

  private toSafeUser(user: SafeUser): SafeUser {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      isActive: user.isActive,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }
}
