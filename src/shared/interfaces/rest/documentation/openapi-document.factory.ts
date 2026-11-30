import {
  OpenAPIRegistry,
  OpenApiGeneratorV31,
} from '@asteasolutions/zod-to-openapi';

/** @author LiquiLabs */
export type OpenApiRegistrar = (registry: OpenAPIRegistry) => void;

/** @author LiquiLabs */
export type OpenApiDocument = ReturnType<
  OpenApiGeneratorV31['generateDocument']
>;

/** @author LiquiLabs */
export interface OpenApiServers {
  /** El servicio detrás del API Gateway, p. ej. `http://localhost:8080/notification`. */
  gatewayUrl: string;
  /** El servicio directo, p. ej. `http://localhost:3001`. */
  serverUrl: string;
}

/**
 * @author LiquiLabs
 * @summary Arma el documento OpenAPI 3.1 a partir de los schemas de zod de cada router.
 *
 * Los mismos schemas validan las peticiones, así que la documentación no se desfasa del
 * código. Los servers son URLs absolutas para que el "Send" de Scalar funcione igual
 * desde el Scalar del gateway que desde el propio del servicio. El primero es el API
 * Gateway, que es por donde entran las peticiones reales.
 */
export function createOpenApiDocument(
  registrars: OpenApiRegistrar[],
  version: string,
  servers: OpenApiServers,
): OpenApiDocument {
  const registry = new OpenAPIRegistry();
  registry.registerComponent('securitySchemes', 'bearerAuth', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
    description: 'JWT de IAM. Lo valida el API Gateway, que reenvía X-User-Id',
  });
  for (const register of registrars) register(registry);

  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'Vankoo Notification Service',
      version,
      description:
        'Envía notificaciones push (Firebase Cloud Messaging) y email a partir de los eventos de Kafka de la plataforma Vankoo, y registra los dispositivos móviles que deben recibirlas.',
    },
    servers: [
      {
        url: servers.gatewayUrl,
        description: 'A través del API Gateway (valida el JWT)',
      },
      {
        url: servers.serverUrl,
        description: 'Directo al servicio (sin gateway: X-User-Id a mano)',
      },
    ],
  });
}
