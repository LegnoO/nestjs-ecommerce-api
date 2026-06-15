import { NestFactory, Reflector } from '@nestjs/core';
import { AppModule } from './app.module';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import { JwtAuthGuard } from './modules/auth/guards/jwt-auth.guard';
import { ClassSerializerInterceptor, ValidationPipe } from '@nestjs/common';
import { PrismaExceptionFilter } from './common/filters';
import { RolesGuard } from './modules/auth/guards/roles.guard';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  const config = app.get(ConfigService);
  const reflector = app.get(Reflector);

  // ─── Security headers ──────────────────────────────────────────────────────
  app.use(helmet());

  // ─── CORS ──────────────────────────────────────────────────────────────────
  app.enableCors({
    origin: '*',
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-device-name'],
  });

  // ─── Global validation pipe ────────────────────────────────────────────────
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
      disableErrorMessages: process.env.NODE_ENV === 'production',
    }),
  );

  // ─── Global JWT guard ────────────────────
  app.useGlobalGuards(new JwtAuthGuard(reflector), new RolesGuard(reflector));

  // ─── Class serializer  ───────────────
  app.useGlobalInterceptors(new ClassSerializerInterceptor(reflector));

  // ─── Global Prisma exception filter ────────────────────────────────────────
  app.useGlobalFilters(new PrismaExceptionFilter());

  const port = config.get<number>('PORT', 3000);
  await app.listen(process.env.PORT ?? 3000);
  console.log(`Application running on port ${port}`);
}
void bootstrap();
