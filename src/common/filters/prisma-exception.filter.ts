import { Prisma } from '../../providers/prisma/generated/prisma-client/client';
import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus, Logger } from '@nestjs/common';
import { Response } from 'express';
import { buildDebugInfo } from '../utils/exception.util';

@Catch(
  Prisma.PrismaClientKnownRequestError,
  Prisma.PrismaClientInitializationError,
  Prisma.PrismaClientUnknownRequestError,
)
export class PrismaExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(PrismaExceptionFilter.name);

  catch(
    exception:
      | Prisma.PrismaClientKnownRequestError
      | Prisma.PrismaClientInitializationError
      | Prisma.PrismaClientUnknownRequestError,
    host: ArgumentsHost,
  ) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    this.logger.error(`Prisma error`, exception.message);
    const debug = buildDebugInfo(exception);
    const { status, message } = this.getErrorResponse(exception);
    response.status(status).json({
      statusCode: status,
      message,
      ...(debug && { debug }),
    });
  }

  private getErrorResponse(
    exception:
      | Prisma.PrismaClientKnownRequestError
      | Prisma.PrismaClientInitializationError
      | Prisma.PrismaClientUnknownRequestError,
  ) {
    // PrismaClientInitializationError và DriverAdapterError (ENOTFOUND, connection refused...)
    if (exception instanceof Prisma.PrismaClientInitializationError) {
      return {
        status: HttpStatus.SERVICE_UNAVAILABLE,
        message: 'Database connection failed',
      };
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      switch (exception.code) {
        case 'P1001':
          return { status: HttpStatus.SERVICE_UNAVAILABLE, message: 'Database is currently unavailable' };
        case 'P2002': {
          const target = Array.isArray(exception.meta?.target)
            ? exception.meta.target.join(', ')
            : typeof exception.meta?.target === 'string'
              ? exception.meta.target
              : 'unknown field';
          return { status: HttpStatus.CONFLICT, message: `Duplicate value on: ${target}` };
        }
        case 'P2025':
          return { status: HttpStatus.NOT_FOUND, message: 'Record not found' };
        default:
          return { status: HttpStatus.INTERNAL_SERVER_ERROR, message: 'Database error' };
      }
    }

    return { status: HttpStatus.INTERNAL_SERVER_ERROR, message: 'Database error' };
  }
}
