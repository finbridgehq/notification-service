import type { ErrorRequestHandler, RequestHandler } from 'express';
import { DomainError } from '../../../domain/model/domain.error';
import { ExternalServiceError } from '../../../application/errors/external-service.error';
import type { Logger } from '../../../infrastructure/logging/logger';
import {
  ApiProblem,
  HttpProblem,
  type ProblemDefinition,
  problemForStatus,
  sendProblem,
} from '../problem-details';

/**
 * Las reglas de negocio que un cliente necesita distinguir por su `code`. Las demás
 * (un id o un token con formato inválido fuera del cuerpo) son `invalid-request`: el
 * mensaje del dominio está en español y es para el log, no viaja al cliente.
 */
const DOMAIN_PROBLEMS: Readonly<Record<string, ProblemDefinition>> = {
  DEVICE_TOKEN_REJECTED: ApiProblem.DEVICE_TOKEN_REJECTED,
};

/**
 * @author LiquiLabs
 * @summary Ruta inexistente: 404 `not-found` en problem+json.
 */
export const notFoundHandler: RequestHandler = (req, res) => {
  sendProblem(res, req.originalUrl, problemForStatus(404), {
    detail: `No route matches ${req.method} ${req.path}.`,
  });
};

/**
 * @author LiquiLabs
 * @summary Traduce los errores a problem+json con su `code`: reglas de negocio 400,
 * servicios externos 502 y el resto 500. El cuerpo nunca lleva internos: la causa real
 * va al log.
 */
export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    if (error instanceof HttpProblem) {
      sendProblem(res, req.originalUrl, error.problem, {
        detail: error.message,
        errors: error.errors,
      });
      return;
    }
    if (error instanceof DomainError) {
      logger.debug(
        { code: error.code, error: error.message },
        'Regla de negocio rechazada',
      );
      sendProblem(
        res,
        req.originalUrl,
        DOMAIN_PROBLEMS[error.code] ?? ApiProblem.INVALID_REQUEST,
      );
      return;
    }
    if (error instanceof ExternalServiceError) {
      logger.error({ error: error.message }, 'Fallo de un servicio externo');
      sendProblem(res, req.originalUrl, ApiProblem.BAD_GATEWAY, {
        detail: `${error.service} is not available right now.`,
      });
      return;
    }
    if (isBodyParserError(error)) {
      sendProblem(res, req.originalUrl, problemForStatus(error.status), {
        detail:
          error.type === 'entity.parse.failed'
            ? 'The request body is not valid JSON.'
            : undefined,
      });
      return;
    }
    logger.error({ err: error }, 'Error inesperado');
    sendProblem(res, req.originalUrl, ApiProblem.INTERNAL_ERROR);
  };
}

/** express.json() marca sus errores con `type` y un estado 4xx. */
function isBodyParserError(
  error: unknown,
): error is { status: number; type: string } {
  return (
    typeof error === 'object' &&
    error !== null &&
    'type' in error &&
    'status' in error &&
    typeof error.status === 'number' &&
    error.status >= 400 &&
    error.status < 500
  );
}
