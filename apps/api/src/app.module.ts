import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './common/redis/redis.module';
import { SearchModule } from './modules/search/search.module';
import { HmsAdapterModule } from './modules/hms-adapter/hms-adapter.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { PublicModule } from './modules/public/public.module';
import { BookingsModule } from './modules/bookings/bookings.module';
import { AuthModule } from './modules/auth/auth.module';
import { PortalModule } from './modules/portal/portal.module';
import { TeleconsultModule } from './modules/teleconsult/teleconsult.module';
import { DpdpModule } from './modules/dpdp/dpdp.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { StaffAuthModule } from './modules/staff-auth/staff-auth.module';
import { HealthController } from './health/health.controller';
import { PINO_REDACT_CONFIG } from './common/logging/pino-redact';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../../.env'],
    }),
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
        redact: PINO_REDACT_CONFIG,
      },
    }),
    ThrottlerModule.forRoot([
      {
        ttl: 60_000,
        limit: 100,
      },
    ]),
    PrismaModule,
    RedisModule,
    SearchModule,
    NotificationsModule,
    HmsAdapterModule,
    PublicModule,
    BookingsModule,
    AuthModule,
    PortalModule,
    TeleconsultModule,
    DpdpModule,
    PaymentsModule,
    StaffAuthModule,
  ],
  controllers: [HealthController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
