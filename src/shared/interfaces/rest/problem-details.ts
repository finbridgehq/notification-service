import { STATUS_CODES } from 'node:http';
import type { Response } from 'express';

/** Base de `type`: el mismo prefijo que usan IAM y el gateway. */
export const PROBLEM_TYPE_BASE = 'https://docs.vankoo.dev/errors/';

/**
 * @author LiquiLabs
 * @summary Un tipo de error de la API: su estado, su `code` y los textos en inglés.
 */
export interface ProblemDefinition {
  status: number;
  /** kebab-case. Es el contrato con los clientes: una vez publicado no se renombra. */
  code: string;
  title: string;
  detail: string;
}

/**
 * @author LiquiLabs
 * @summary Catálogo de errores del servicio, como `ApiProblem` en vankoo-iam-service.
 *
 * Contrato en vankoo-docs, `docs/architecture/error-handling.md`: el cliente decide solo
 * por `code` y traduce con sus propias palabras, así que `title` y `detail` van en
 * inglés y están pensados para quien lee un log o Scalar.
 */
export const ApiProblem = {
  VALIDATION_FAILED: {
    status: 400,
    code: 'validation-failed',
    title: 'Validation failed',
    detail: 'The request body did not pass validation.',
  },
  INVALID_REQUEST: {
    status: 400,
    code: 'invalid-request',
    title: 'Invalid request',
    detail: 'The request contains invalid data.',
  },
  DEVICE_TOKEN_REJECTED: {
    status: 400,
    code: 'device-token-rejected',
    title: 'Device token rejected',
    detail:
      'Firebase does not recognise the device token. The app must request a new one.',
  },
  UNAUTHENTICATED: {
    status: 401,
    code: 'unauthenticated',
    title: 'Unauthenticated',
    detail:
      'This endpoint requires the X-User-Id header that the API Gateway sets from the bearer token.',
  },
  BAD_GATEWAY: {
    status: 502,
    code: 'bad-gateway',
    title: 'Bad gateway',
    detail: 'A service this request depends on is not available right now.',
  },
  INTERNAL_ERROR: {
    status: 500,
    code: 'internal-error',
    title: 'Internal error',
    detail: 'Something went wrong on our side.',
  },
} as const satisfies Record<string, ProblemDefinition>;

/**
 * @author LiquiLabs
 * @summary El problema de un estado que no está en el catálogo (404, 413…), como hace IAM:
 * el `code` sale de la frase del estado (`Not Found` → `not-found`).
 */
export function problemForStatus(status: number): ProblemDefinition {
  const reason = STATUS_CODES[status] ?? 'Error';
  return {
    status,
    code: reason.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    title: reason,
    detail: reason,
  };
}

/** @author LiquiLabs */
export interface ProblemViolation {
  field: string;
  /** La regla rota: `required`, `invalid-format`, `invalid-length`, `out-of-range`. */
  code: string;
  /** Inglés, solo para depurar. */
  message?: string;
}

/**
 * @author LiquiLabs
 * @summary Un error que el error handler responde como problem+json.
 */
export class HttpProblem extends Error {
  constructor(
    public readonly problem: ProblemDefinition,
    public readonly errors?: ProblemViolation[],
    detail?: string,
  ) {
    super(detail ?? problem.detail);
    this.name = 'HttpProblem';
  }
}

/** @author LiquiLabs */
export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
  code: string;
  errors?: ProblemViolation[];
}

/**
 * @author LiquiLabs
 * @summary Responde un error en formato RFC 9457 (`application/problem+json`), con el
 * `code` que exige el contrato del equipo.
 */
export function sendProblem(
  res: Response,
  instance: string,
  problem: ProblemDefinition,
  options: { detail?: string; errors?: ProblemViolation[] } = {},
): void {
  const body: ProblemDetails = {
    type: `${PROBLEM_TYPE_BASE}${problem.code}`,
    title: problem.title,
    status: problem.status,
    detail: options.detail ?? problem.detail,
    instance,
    code: problem.code,
    ...(options.errors ? { errors: options.errors } : {}),
  };
  res.status(problem.status).type('application/problem+json').json(body);
}
