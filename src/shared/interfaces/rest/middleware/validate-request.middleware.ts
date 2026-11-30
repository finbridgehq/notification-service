import type { RequestHandler } from 'express';
import type { ZodType, core } from 'zod';
import {
  ApiProblem,
  HttpProblem,
  type ProblemViolation,
} from '../problem-details';

/**
 * @author LiquiLabs
 * @summary Valida el cuerpo con un schema de zod (el mismo que documenta Scalar) y lo deja ya parseado.
 *
 * Un cuerpo inválido es un `400 validation-failed` con una violación por regla rota,
 * como pide el contrato: el `code` nombra la regla y no la función de zod que la
 * expresó, para que cambiar una validación por otra equivalente no rompa a un cliente.
 */
export function validateBody(schema: ZodType): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      next(
        new HttpProblem(
          ApiProblem.VALIDATION_FAILED,
          result.error.issues.map((issue) => toViolation(issue, req.body)),
        ),
      );
      return;
    }
    req.body = result.data;
    next();
  };
}

function toViolation(issue: core.$ZodIssue, body: unknown): ProblemViolation {
  return {
    field: issue.path.map(String).join('.') || '(body)',
    code: ruleOf(issue, body),
    message: issue.message,
  };
}

/** La regla rota, con los nombres del contrato: `required`, `invalid-length`… */
function ruleOf(issue: core.$ZodIssue, body: unknown): string {
  switch (issue.code) {
    case 'invalid_type':
      return valueAt(body, issue.path) === undefined
        ? 'required'
        : 'invalid-format';
    case 'too_small':
    case 'too_big':
      return issue.origin === 'number' || issue.origin === 'bigint'
        ? 'out-of-range'
        : 'invalid-length';
    default:
      return 'invalid-format';
  }
}

function valueAt(body: unknown, path: readonly PropertyKey[]): unknown {
  return path.reduce<unknown>(
    (value, key) =>
      value !== null && typeof value === 'object'
        ? (value as Record<PropertyKey, unknown>)[key]
        : undefined,
    body,
  );
}
