import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { AppLogger } from '@common/logger/app.logger';
import { Server, Socket } from 'socket.io';
import { AuthTokenPayload } from '@common/types';
import { generateSocketId } from '@helper/generateSocketId';
import { NotificationPreferenceService } from './notification-preference.service';
import { NotificationPreferenceCategory } from './types';
import { isOriginAllowed } from '../../config/cors.config';

/** Emitted to each thread participant’s personal room when a new chat message is saved. */
export const CHAT_MESSAGE_SOCKET_EVENT = 'chat:message';

/**
 * MED-SEC-18: only user access tokens may open the notification socket. A
 * token carrying any `typ` claim (medication-support sessions, refresh tokens,
 * ...) or no user id is refused with a logged reason.
 */
export function describeSocketTokenRejection(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return 'payload is not an object';
  const claims = payload as Record<string, unknown>;
  if (claims.typ !== undefined && claims.typ !== 'access') {
    return `token type "${String(claims.typ)}" is not an access token`;
  }
  if (typeof claims.id !== 'string' || claims.id.trim() === '') {
    return 'token has no user id';
  }
  return null;
}

@WebSocketGateway({
  cors: {
    // Evaluated per handshake so the allowlist is read after config loads.
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      try {
        callback(null, isOriginAllowed(origin));
      } catch (err) {
        callback(err as Error, false);
      }
    },
    credentials: true,
  },
})
export class NotificationGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  constructor(
    private readonly jwtService: JwtService,
    private readonly logger: AppLogger,
    private readonly notificationPreferenceService: NotificationPreferenceService,
  ) {}

  @WebSocketServer()
  server: Server;

  @SubscribeMessage('message')
  handleMessage(_client: any, _payload: any): string {
    return 'Hello world!';
  }

  async handleConnection(client: Socket): Promise<any> {
    try {
      let token = client.handshake.auth?.token;

      if (!token && client.handshake.headers?.authorization) {
        const [type, authToken] =
          client.handshake.headers.authorization.split(' ');
        if (type === 'Bearer' && authToken) {
          token = authToken;
        }
      }

      if (!token) {
        this.logger.error('No token provided for client:', client.id);
        client.disconnect();
        return;
      }

      const origin = client.handshake.headers?.origin;
      if (!isOriginAllowed(origin)) {
        this.logger.warn(
          `Socket rejected for client ${client.id}: origin not allowed`,
        );
        client.disconnect();
        return;
      }

      const payload: AuthTokenPayload = this.jwtService.verify(token as string);
      const rejection =
        payload?.token_type === 'refresh'
          ? 'refresh tokens cannot open the socket'
          : describeSocketTokenRejection(payload);
      if (rejection) {
        this.logger.warn(`Socket rejected for client ${client.id}: ${rejection}`);
        client.disconnect();
        return;
      }
      const userId = payload.id as string;
      const socketId = generateSocketId(userId);
      await client.join(socketId);

      client.data.user = { userId };
    } catch (_e) {
      this.logger.warn(
        `Socket rejected for client ${client.id}: token verification failed`,
      );
      client.disconnect();
    }
  }

  handleDisconnect(client: any): any {
    this.logger.log('Client disconnected:', client.id);
  }

  /** Notify all given user ids (typically all thread participants). */
  async emitChatMessage(
    participantUserIds: string[],
    payload: Record<string, unknown>,
  ): Promise<void> {
    const enabledUserIds =
      await this.notificationPreferenceService.filterUserIdsByCategory(
        participantUserIds,
        NotificationPreferenceCategory.MESSAGES,
      );

    for (const userId of enabledUserIds) {
      await this.emitChatMessageToUser(userId, payload);
    }
  }

  /** Notify a single user with a localized chat payload. */
  async emitChatMessageToUser(
    userId: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    const [enabledUserId] =
      await this.notificationPreferenceService.filterUserIdsByCategory(
        [userId],
        NotificationPreferenceCategory.MESSAGES,
      );

    if (!enabledUserId) {
      return;
    }

    this.server
      .to(generateSocketId(enabledUserId))
      .emit(CHAT_MESSAGE_SOCKET_EVENT, payload);
  }
}
