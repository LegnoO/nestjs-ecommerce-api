import { NestFactory, Reflector } from '@nestjs/core';
import { AppModule } from './app.module';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { JwtAuthGuard } from './modules/auth/guards/jwt-auth.guard';
import { ClassSerializerInterceptor, ValidationPipe } from '@nestjs/common';
import { PrismaExceptionFilter } from './common/filters';
import { RolesGuard } from './modules/auth/guards/roles.guard';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  const config = app.get(ConfigService);
  const reflector = app.get(Reflector);

  // ─── Security headers ──────────────────────────────────────────────────────
  app.use(helmet());

  // ─── Cookie parser — phải đặt trước Guards để req.cookies hoạt động ────────
  app.use(cookieParser());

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

  // ─── Global guards ─────────────────────────────────────────────────────────
  app.useGlobalGuards(new JwtAuthGuard(reflector), new RolesGuard(reflector));

  // ─── Class serializer ──────────────────────────────────────────────────────
  app.useGlobalInterceptors(new ClassSerializerInterceptor(reflector));

  // ─── Global exception filters (từ chung → cụ thể) ─────────────────────────
  // NestJS áp dụng filter theo thứ tự LIFO (last-in first-out):
  // đăng ký HttpExceptionFilter trước → PrismaExceptionFilter xử lý sau (ưu tiên cao hơn)
  app.useGlobalFilters(new HttpExceptionFilter(), new PrismaExceptionFilter());

  const port = config.get<number>('PORT', 3000);
  await app.listen(port);
  console.log(`Application running on port ${port}`);
}
void bootstrap();
