import { z } from 'zod';
import { DevicePlatform } from '../../../domain/model/valueobjects/device-platform.enum';

/**
 * @author LiquiLabs
 * @summary Cuerpo de POST /device-registrations: el token que la app obtuvo de Firebase.
 */
export const RegisterDeviceResource = z
  .object({
    // Sin mensajes propios: los de zod están en inglés, como pide el contrato para
    // el `message` de cada violación (solo para depurar; el cliente lee `code`).
    deviceToken: z.string().min(20).max(4096).meta({
      description: 'Token de registro de FCM del dispositivo',
      example:
        'fGx3c1V9QkK0yN2b:APA91bH7dK2mE5xQwZr8T1pLsVn3cY6uJ0aB4fG9hI2kL7mN',
    }),
    platform: z.enum(DevicePlatform).meta({ example: DevicePlatform.ANDROID }),
  })
  .meta({ id: 'RegisterDeviceResource' });

/** @author LiquiLabs */
export type RegisterDeviceResource = z.infer<typeof RegisterDeviceResource>;
