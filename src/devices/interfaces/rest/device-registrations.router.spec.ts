import request from 'supertest';
import { createApp } from '../../../app';
import type { INotificationQueryService } from '../../../notifications/domain/services/notification-query.service';
import { ExternalServiceError } from '../../../shared/application/errors/external-service.error';
import { DomainError } from '../../../shared/domain/model/domain.error';
import { createOpenApiDocument } from '../../../shared/interfaces/rest/documentation/openapi-document.factory';
import { silentLogger } from '../../../test-support/silent-logger';
import { DeviceRegistration } from '../../domain/model/aggregates/device-registration.aggregate';
import { RegisterDeviceCommand } from '../../domain/model/commands/register-device.command';
import { DevicePlatform } from '../../domain/model/valueobjects/device-platform.enum';
import type { IDeviceCommandService } from '../../domain/services/device-command.service';

const TOKEN = 'fGx3c1V9QkK0yN2b:APA91bH7dK2mE5xQwZr8T1pLsVn3cY6uJ0aB4fG9hI2k';
const PATH = '/api/v1/device-registrations';

function setUp() {
  const deviceCommandService: jest.Mocked<IDeviceCommandService> = {
    handleRegisterDevice: jest.fn((command) =>
      Promise.resolve(
        DeviceRegistration.register(
          command,
          new Date('2026-11-03T15:00:00.000Z'),
        ),
      ),
    ),
    handleUnregisterDevice: jest.fn().mockResolvedValue(undefined),
  };
  const app = createApp({
    logger: silentLogger(),
    deviceCommandService,
    notificationQueryService: {} as INotificationQueryService,
    readinessChecks: [],
    openApiDocument: createOpenApiDocument([], '1.0.0', {
      gatewayUrl: 'http://localhost:8080/notification',
      serverUrl: 'http://localhost:3001',
    }),
  });
  return { app, deviceCommandService };
}

describe('POST /api/v1/device-registrations', () => {
  it('registra el dispositivo del usuario autenticado', async () => {
    const { app, deviceCommandService } = setUp();

    const response = await request(app)
      .post(PATH)
      .set('X-User-Id', 'user-1')
      .send({ deviceToken: TOKEN, platform: 'ANDROID' })
      .expect(201);

    expect(response.body).toEqual({
      userId: 'user-1',
      platform: 'ANDROID',
      registeredAt: '2026-11-03T15:00:00.000Z',
    });
    expect(deviceCommandService.handleRegisterDevice).toHaveBeenCalledWith(
      new RegisterDeviceCommand('user-1', TOKEN, DevicePlatform.ANDROID),
    );
  });

  it('responde 401 unauthenticated sin X-User-Id', async () => {
    const { app, deviceCommandService } = setUp();
    const response = await request(app)
      .post(PATH)
      .send({ deviceToken: TOKEN, platform: 'IOS' })
      .expect(401);
    expect(response.body).toMatchObject({
      type: 'https://docs.vankoo.dev/errors/unauthenticated',
      title: 'Unauthenticated',
      status: 401,
      code: 'unauthenticated',
      instance: PATH,
    });
    expect(deviceCommandService.handleRegisterDevice).not.toHaveBeenCalled();
  });

  it('responde 400 validation-failed con la regla rota de cada campo', async () => {
    const { app } = setUp();
    const response = await request(app)
      .post(PATH)
      .set('X-User-Id', 'user-1')
      .send({ deviceToken: 'corto', platform: 'WINDOWS' })
      .expect(400);
    expect(response.body).toMatchObject({
      code: 'validation-failed',
      title: 'Validation failed',
    });
    const { errors } = response.body as {
      errors: { field: string; code: string; message: string }[];
    };
    expect(errors.map(({ field, code }) => ({ field, code }))).toEqual([
      { field: 'deviceToken', code: 'invalid-length' },
      { field: 'platform', code: 'invalid-format' },
    ]);
  });

  it('un campo que falta es required', async () => {
    const { app } = setUp();
    const response = await request(app)
      .post(PATH)
      .set('X-User-Id', 'user-1')
      .send({ platform: 'IOS', deviceToken: 42 })
      .expect(400);
    const { errors } = response.body as {
      errors: { field: string; code: string }[];
    };
    expect(errors).toEqual([
      expect.objectContaining({ field: 'deviceToken', code: 'invalid-format' }),
    ]);

    const missing = await request(app)
      .post(PATH)
      .set('X-User-Id', 'user-1')
      .send({ platform: 'IOS' })
      .expect(400);
    expect(missing.body.errors).toEqual([
      expect.objectContaining({ field: 'deviceToken', code: 'required' }),
    ]);
  });

  it('responde 400 bad-request si el JSON está mal formado', async () => {
    const { app } = setUp();
    const response = await request(app)
      .post(PATH)
      .set('X-User-Id', 'user-1')
      .set('Content-Type', 'application/json')
      .send('{"deviceToken":')
      .expect(400);
    expect(response.body).toMatchObject({
      code: 'bad-request',
      detail: 'The request body is not valid JSON.',
    });
  });

  it('responde 400 device-token-rejected si Firebase rechaza el token', async () => {
    const { app, deviceCommandService } = setUp();
    deviceCommandService.handleRegisterDevice.mockRejectedValue(
      new DomainError('DEVICE_TOKEN_REJECTED', 'Firebase rechazó el token'),
    );
    const response = await request(app)
      .post(PATH)
      .set('X-User-Id', 'user-1')
      .send({ deviceToken: TOKEN, platform: 'IOS' })
      .expect(400);
    expect(response.body).toMatchObject({
      type: 'https://docs.vankoo.dev/errors/device-token-rejected',
      code: 'device-token-rejected',
      title: 'Device token rejected',
    });
    // El mensaje del dominio (en español) no viaja al cliente.
    expect(JSON.stringify(response.body)).not.toContain('rechazó');
  });

  it('responde 502 bad-gateway si Firebase no está disponible', async () => {
    const { app, deviceCommandService } = setUp();
    deviceCommandService.handleRegisterDevice.mockRejectedValue(
      new ExternalServiceError('Firebase Cloud Messaging', 'timeout'),
    );
    const response = await request(app)
      .post(PATH)
      .set('X-User-Id', 'user-1')
      .send({ deviceToken: TOKEN, platform: 'IOS' })
      .expect(502);
    expect(response.body).toMatchObject({
      code: 'bad-gateway',
      detail: 'Firebase Cloud Messaging is not available right now.',
    });
  });

  it('responde 500 internal-error sin filtrar el error real', async () => {
    const { app, deviceCommandService } = setUp();
    deviceCommandService.handleRegisterDevice.mockRejectedValue(
      new Error('bug en la línea 42'),
    );
    const response = await request(app)
      .post(PATH)
      .set('X-User-Id', 'user-1')
      .send({ deviceToken: TOKEN, platform: 'IOS' })
      .expect(500);
    expect(response.body).toMatchObject({
      code: 'internal-error',
      detail: 'Something went wrong on our side.',
    });
    expect(JSON.stringify(response.body)).not.toContain('línea 42');
  });
});

describe('DELETE /api/v1/device-registrations/:deviceToken', () => {
  it('da de baja el dispositivo', async () => {
    const { app, deviceCommandService } = setUp();
    await request(app)
      .delete(`${PATH}/${TOKEN}`)
      .set('X-User-Id', 'user-1')
      .expect(204);
    expect(deviceCommandService.handleUnregisterDevice).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', deviceToken: TOKEN }),
    );
  });

  it('un token con formato inválido en la ruta es invalid-request', async () => {
    const { app, deviceCommandService } = setUp();
    deviceCommandService.handleUnregisterDevice.mockRejectedValue(
      new DomainError('INVALID_DEVICE_TOKEN', 'El token no tiene formato FCM'),
    );
    const response = await request(app)
      .delete(`${PATH}/corto`)
      .set('X-User-Id', 'user-1')
      .expect(400);
    expect(response.body.code).toBe('invalid-request');
  });
});
