import { z } from 'zod';

/**
 * @author LiquiLabs
 * @summary Schemas comunes de la documentación OpenAPI.
 */
export const ProblemDetailsResource = z
  .object({
    type: z.string().meta({
      example: 'https://docs.vankoo.dev/errors/device-token-rejected',
    }),
    title: z.string().meta({ example: 'Device token rejected' }),
    status: z.number().int().meta({ example: 400 }),
    detail: z.string().meta({
      description:
        'En inglés, para quien lee un log. No se muestra en pantalla.',
    }),
    instance: z.string().meta({ example: '/api/v1/device-registrations' }),
    code: z.string().meta({
      description:
        'El contrato con los clientes (kebab-case): deciden y traducen según este valor',
      example: 'device-token-rejected',
    }),
    errors: z
      .array(
        z.object({
          field: z.string().meta({ example: 'deviceToken' }),
          code: z.string().meta({
            description:
              'La regla rota: required, invalid-format, invalid-length u out-of-range',
            example: 'invalid-length',
          }),
          message: z.string().optional(),
        }),
      )
      .optional()
      .meta({ description: 'Solo en 400 validation-failed' }),
  })
  .meta({ id: 'ProblemDetails' });

/** Cabecera que inyecta el API Gateway; directo al servicio hay que mandarla a mano. */
export const UserIdHeaders = z.object({
  'x-user-id': z.string().meta({
    description: 'Id del usuario en IAM; lo pone el API Gateway desde el JWT',
    example: '40000000-0000-4000-8000-000000000001',
  }),
});

/** @author LiquiLabs */
export const problemResponse = (description: string) => ({
  description,
  content: { 'application/problem+json': { schema: ProblemDetailsResource } },
});
