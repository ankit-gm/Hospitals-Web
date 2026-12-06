import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import {
  buildSecurityHelmetConfig,
  createCorsOriginValidator,
} from './common/security/http-security.config';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true, rawBody: true });
  app.useLogger(app.get(Logger));

  const isProd = process.env.NODE_ENV === 'production';
  app.use(helmet(buildSecurityHelmetConfig(isProd)));
  app.use(cookieParser());

  app.enableCors({
    origin: createCorsOriginValidator(process.env),
    credentials: true,
  });

  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  if (!isProd) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Hospital Website & Patient Portal BFF API')
      .setDescription('NestJS Integration Layer & BFF for the public hospital website and patient portal')
      .setVersion('1.0.0')
      .addCookieAuth('access_token')
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }

  const port = Number(process.env.BFF_PORT || 4100);
  await app.listen(port);
}

void bootstrap();
