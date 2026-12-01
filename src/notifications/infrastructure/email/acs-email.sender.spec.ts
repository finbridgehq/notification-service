import { createHash, createHmac } from 'node:crypto';
import { ExternalServiceError } from '../../../shared/application/errors/external-service.error';
import { parseAcsConnectionString } from '../../../shared/infrastructure/config/env.config';
import { EmailAddress } from '../../domain/model/valueobjects/email-address.vo';
import { NotificationContent } from '../../domain/model/valueobjects/notification-content.vo';
import { AcsEmailSender } from './acs-email.sender';

const ACCESS_KEY = Buffer.from('a-test-access-key').toString('base64');
const config = {
  endpoint: 'https://vankoo-acs.unitedstates.communication.azure.com',
  accessKey: ACCESS_KEY,
};
const NOW = new Date('2026-11-24T20:00:00Z');
const content = new NotificationContent(
  'Bienvenido a Vankoo',
  'Tu cuenta ya está activa.',
  'https://app.vankoo.test/',
  { type: 'USER_REGISTERED' },
);

function acceptedFetch() {
  return jest
    .fn<Promise<Response>, Parameters<typeof fetch>>()
    .mockResolvedValue(new Response(null, { status: 202 }));
}

type FetchMock = ReturnType<typeof acceptedFetch>;

describe('AcsEmailSender', () => {
  it('envía el correo a la API de ACS con la dirección del remitente', async () => {
    const fetchFn = acceptedFetch();
    const sender = new AcsEmailSender(
      fetchFn,
      config,
      'Vankoo <DoNotReply@abc.azurecomm.net>',
      () => NOW,
    );

    await sender.send(new EmailAddress('ana@vankoo.test'), content);

    const [url, init] = fetchFn.mock.calls[0];
    expect((url as URL).href).toBe(
      'https://vankoo-acs.unitedstates.communication.azure.com/emails:send?api-version=2023-03-31',
    );
    expect(init?.method).toBe('POST');
    const body = JSON.parse(init?.body as string) as {
      content: { plainText: string; html: string };
    };
    expect(body).toMatchObject({
      senderAddress: 'DoNotReply@abc.azurecomm.net',
      recipients: { to: [{ address: 'ana@vankoo.test' }] },
      content: { subject: 'Bienvenido a Vankoo' },
    });
    expect(body.content.plainText).toContain('Tu cuenta ya está activa.');
    expect(body.content.html).toContain('Tu cuenta ya está activa.');
  });

  it('firma la petición con HMAC-SHA256 sobre método, ruta, fecha, host y hash del cuerpo', async () => {
    const fetchFn = acceptedFetch();
    const sender = new AcsEmailSender(
      fetchFn,
      config,
      'DoNotReply@abc.azurecomm.net',
      () => NOW,
    );

    await sender.send(new EmailAddress('ana@vankoo.test'), content);

    const init = fetchFn.mock.calls[0][1];
    const headers = init?.headers as Record<string, string>;
    const body = init?.body as string;
    const contentHash = createHash('sha256').update(body).digest('base64');
    const expected = createHmac('sha256', Buffer.from(ACCESS_KEY, 'base64'))
      .update(
        `POST\n/emails:send?api-version=2023-03-31\n${NOW.toUTCString()};vankoo-acs.unitedstates.communication.azure.com;${contentHash}`,
      )
      .digest('base64');
    expect(headers['x-ms-date']).toBe('Tue, 24 Nov 2026 20:00:00 GMT');
    expect(headers['x-ms-content-sha256']).toBe(contentHash);
    expect(headers.Authorization).toBe(
      `HMAC-SHA256 SignedHeaders=x-ms-date;host;x-ms-content-sha256&Signature=${expected}`,
    );
  });

  it('traduce una respuesta distinta de 202 a ExternalServiceError', async () => {
    const fetchFn: FetchMock = jest
      .fn()
      .mockResolvedValue(
        new Response('{"error":{"code":"Denied"}}', { status: 401 }),
      );
    const sender = new AcsEmailSender(
      fetchFn,
      config,
      'DoNotReply@abc.azurecomm.net',
    );

    await expect(
      sender.send(new EmailAddress('ana@vankoo.test'), content),
    ).rejects.toThrow(ExternalServiceError);
    await expect(
      sender.send(new EmailAddress('ana@vankoo.test'), content),
    ).rejects.toThrow(/HTTP 401/);
  });

  it('traduce un fallo de red a ExternalServiceError', async () => {
    const fetchFn: FetchMock = jest
      .fn()
      .mockRejectedValue(new Error('ECONNRESET'));
    const sender = new AcsEmailSender(
      fetchFn,
      config,
      'DoNotReply@abc.azurecomm.net',
    );

    await expect(
      sender.send(new EmailAddress('ana@vankoo.test'), content),
    ).rejects.toThrow('ACS: ECONNRESET');
  });
});

describe('parseAcsConnectionString', () => {
  it('lee el endpoint y la clave sin importar mayúsculas ni el ; final', () => {
    expect(
      parseAcsConnectionString(
        'endpoint=https://vankoo-acs.unitedstates.communication.azure.com/;AccessKey=abc==;',
      ),
    ).toEqual({
      endpoint: 'https://vankoo-acs.unitedstates.communication.azure.com/',
      accessKey: 'abc==',
    });
  });

  it('rechaza una cadena sin clave', () => {
    expect(() => parseAcsConnectionString('endpoint=https://x')).toThrow(
      /accesskey/,
    );
  });
});
