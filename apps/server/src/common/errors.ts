import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { ErrorCode } from '@ow/shared';
import type { Response } from 'express';
import { ZodError } from 'zod';

export class AppException extends HttpException {
  constructor(
    readonly code: ErrorCode,
    status: number,
  ) {
    super({ code }, status);
  }
}

function codeForStatus(status: number): ErrorCode {
  switch (status) {
    case 401:
      return 'UNAUTHENTICATED';
    case 413:
      return 'PAYLOAD_TOO_LARGE';
    case 415:
      return 'UNSUPPORTED_MEDIA';
    case 429:
      return 'RATE_LIMITED';
    // There is no NOT_FOUND code (and none is added): unknown routes and other
    // client errors answer VALIDATION_FAILED. Feature controllers throw
    // AppException with their own specific codes.
    default:
      return 'VALIDATION_FAILED';
  }
}

function clientStatus(e: unknown): number | undefined {
  if (typeof e !== 'object' || e === null) return undefined;
  const s = (e as { status?: unknown; statusCode?: unknown }).status ?? (e as { statusCode?: unknown }).statusCode;
  return typeof s === 'number' && s >= 400 && s < 500 ? s : undefined;
}

/** Maps every error to `{ code }`. Never echoes messages, bodies or headers. */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('ErrorFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    let status: number;
    let code: ErrorCode;

    if (exception instanceof AppException) {
      status = exception.getStatus();
      code = exception.code;
    } else if (exception instanceof ZodError) {
      status = 400;
      code = 'VALIDATION_FAILED';
    } else if (exception instanceof HttpException && exception.getStatus() < 500) {
      status = exception.getStatus();
      code = codeForStatus(status);
    } else if (clientStatus(exception) !== undefined) {
      // Express body-parser errors (entity.too.large -> 413, entity.parse.failed -> 400).
      status = clientStatus(exception) as number;
      code = codeForStatus(status);
    } else {
      status = 500;
      code = 'INTERNAL';
      // Only name + stack: never the request body or headers.
      const err = exception instanceof Error ? exception : undefined;
      this.logger.error(`${err?.name ?? 'UnknownError'}`, err?.stack);
    }
    res.status(status).json({ code });
  }
}
