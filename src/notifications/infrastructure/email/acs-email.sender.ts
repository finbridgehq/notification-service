import { createHash, createHmac } from 'node:crypto';
import { ExternalServiceError } from '../../../shared/application/errors/external-service.error';
import type { EmailAddress } from '../../domain/model/valueobjects/email-address.vo';
import type { NotificationContent } from '../../domain/model/valueobjects/notification-content.vo';
import type { IEmailSender } from '../../domain/services/email-sender';
import type { AcsEmailConfig } from '../../../shared/infrastructure/config/env.config';
import { renderEmailHtml, renderEmailText } from './email-layout';

/** Versión GA de la API de correo de Azure Communication Services. */
export const ACS_EMAIL_API_VERSION = '2023-03-31';

/**
 * @author LiquiLabs
 * @summary Envía los emails con la API REST de Azure Communication Services.
 *
 * Se autentica con la clave de la cadena de conexión (HMAC-SHA256), sin SDK y sin app
 * de Entra: el SMTP de ACS exige registrar una app, y el tenant de la universidad no
 * lo permite. ACS acepta el envío con 202 y lo entrega en segundo plano.
 */
export class AcsEmailSender implements IEmailSender {
  private readonly senderAddress: string;

  constructor(
    private readonly fetchFn: typeof fetch,
    private readonly config: AcsEmailConfig,
    from: string,
    private readonly now: () => Date = () => new Date(),
  ) {
    // ACS solo acepta la dirección: el nombre visible lo pone el remitente del dominio.
    this.senderAddress = from.match(/<([^>]+)>/)?.[1] ?? from.trim();
  }

  async send(to: EmailAddress, content: NotificationContent): Promise<void> {
    const url = new URL(
      `/emails:send?api-version=${ACS_EMAIL_API_VERSION}`,
      this.config.endpoint,
    );
    const body = JSON.stringify({
      senderAddress: this.senderAddress,
      recipients: { to: [{ address: to.value }] },
      content: {
        subject: content.title,
        plainText: renderEmailText(content),
        html: renderEmailHtml(content),
      },
    });

    let response: Response;
    try {
      response = await this.fetchFn(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...this.signedHeaders('POST', url, body),
        },
        body,
      });
    } catch (error) {
      throw new ExternalServiceError('ACS', (error as Error).message, {
        cause: error,
      });
    }
    if (response.status !== 202) {
      const detail = await response.text().catch(() => '');
      throw new ExternalServiceError(
        'ACS',
        `HTTP ${response.status} ${detail.slice(0, 300)}`.trim(),
      );
    }
  }

  /** https://learn.microsoft.com/azure/communication-services/tutorials/hmac-header-tutorial */
  private signedHeaders(
    method: string,
    url: URL,
    body: string,
  ): Record<string, string> {
    const date = this.now().toUTCString();
    const contentHash = createHash('sha256').update(body).digest('base64');
    const stringToSign = `${method}\n${url.pathname}${url.search}\n${date};${url.host};${contentHash}`;
    const signature = createHmac(
      'sha256',
      Buffer.from(this.config.accessKey, 'base64'),
    )
      .update(stringToSign)
      .digest('base64');
    return {
      'x-ms-date': date,
      'x-ms-content-sha256': contentHash,
      Authorization: `HMAC-SHA256 SignedHeaders=x-ms-date;host;x-ms-content-sha256&Signature=${signature}`,
    };
  }
}
