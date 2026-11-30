import type {
  Messaging,
  MessagingTopicManagementResponse,
} from 'firebase-admin/messaging';
import { ExternalServiceError } from '../../../shared/application/errors/external-service.error';
import { DomainError } from '../../../shared/domain/model/domain.error';
import type { PushTopicNaming } from '../../../shared/infrastructure/firebase/push-topic-naming';
import type { Logger } from '../../../shared/infrastructure/logging/logger';
import type { DeviceToken } from '../../domain/model/valueobjects/device-token.vo';
import type { UserId } from '../../domain/model/valueobjects/user-id.vo';
import type { IPushSubscriptionGateway } from '../../domain/services/push-subscription-gateway';

/**
 * Errores de FCM que significan "ese token no sirve", no "FCM está caído".
 *
 * Comprobado contra Firebase: con los permisos correctos, un token falso o de otro
 * proyecto responde `invalid-registration-token`.
 */
const REJECTED_TOKEN_CODES = new Set([
  'messaging/invalid-argument',
  'messaging/invalid-registration-token',
  'messaging/registration-token-not-registered',
]);

/**
 * La API de topics responde 403 PERMISSION_DENIED ("Permission
 * 'cloudmessaging.topicSubscriptions.create' denied…") cuando a la cuenta de servicio
 * le falta el rol, y firebase-admin lo traduce a este código. Es un problema nuestro,
 * no del token: se responde 502 y el log dice qué rol falta.
 */
const PERMISSION_ERROR_CODE = 'messaging/authentication-error';
const PERMISSION_HINT =
  'A la cuenta de servicio de Firebase le falta el rol "Firebase Cloud Messaging API Admin" (roles/firebasecloudmessaging.admin) en Google Cloud IAM';

/**
 * @author LiquiLabs
 * @summary Suscribe el dispositivo al topic de FCM de su usuario con Firebase Admin.
 */
export class FirebasePushSubscriptionGateway implements IPushSubscriptionGateway {
  constructor(
    private readonly messaging: Messaging,
    private readonly topicNaming: PushTopicNaming,
    private readonly logger: Logger,
  ) {}

  async subscribe(userId: UserId, deviceToken: DeviceToken): Promise<void> {
    const response = await this.call(() =>
      this.messaging.subscribeToTopic(
        deviceToken.value,
        this.topicNaming.topicFor(userId.value),
      ),
    );
    this.check(response, 'suscribir', deviceToken);
    this.logger.info(
      { userId: userId.value, token: deviceToken.masked() },
      'Dispositivo suscrito a su topic de FCM',
    );
  }

  async unsubscribe(userId: UserId, deviceToken: DeviceToken): Promise<void> {
    const response = await this.call(() =>
      this.messaging.unsubscribeFromTopic(
        deviceToken.value,
        this.topicNaming.topicFor(userId.value),
      ),
    );
    this.check(response, 'desuscribir', deviceToken);
    this.logger.info(
      { userId: userId.value, token: deviceToken.masked() },
      'Dispositivo retirado de su topic de FCM',
    );
  }

  private async call(
    operation: () => Promise<MessagingTopicManagementResponse>,
  ): Promise<MessagingTopicManagementResponse> {
    try {
      return await operation();
    } catch (error) {
      throw new ExternalServiceError(
        'Firebase Cloud Messaging',
        (error as Error).message,
        { cause: error },
      );
    }
  }

  private check(
    response: MessagingTopicManagementResponse,
    action: string,
    deviceToken: DeviceToken,
  ) {
    if (response.failureCount === 0) return;
    const firebaseError = response.errors[0]?.error;
    const code = firebaseError?.code ?? 'unknown';
    const details = {
      token: deviceToken.masked(),
      code,
      // El mensaje de Firebase repite el token completo: se recorta.
      firebaseMessage: firebaseError?.message
        ?.split(deviceToken.value)
        .join(deviceToken.masked()),
    };
    if (REJECTED_TOKEN_CODES.has(code)) {
      this.logger.warn(
        details,
        `Firebase rechazó el token al ${action} el dispositivo`,
      );
      throw new DomainError(
        'DEVICE_TOKEN_REJECTED',
        'Firebase rechazó el token del dispositivo: la app debe pedir uno nuevo',
      );
    }
    const hint = code === PERMISSION_ERROR_CODE ? PERMISSION_HINT : undefined;
    this.logger.error(
      { ...details, hint },
      `Firebase no dejó ${action} el dispositivo`,
    );
    throw new ExternalServiceError(
      'Firebase Cloud Messaging',
      `No se pudo ${action} el dispositivo (${code})`,
    );
  }
}
