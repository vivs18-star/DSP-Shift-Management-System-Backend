import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import { extname } from 'path';

import { AuthTokenPayload } from '@common/types';
import { Roles, UserStatus } from '@common/constants';
import { type PreferredLanguage } from '@common/constants/preferred-language';

import { User } from '@modules/user/entities/user.entity';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { NotificationGateway } from '@modules/notification/notification.gateway';

import { ChatThread, ThreadType } from '../entities/chat-thread.entity';
import { ChatThreadParticipant } from '../entities/chat-thread-participant.entity';
import {
  ChatThreadTag,
  ChatThreadTagKind,
} from '../entities/chat-thread-tag.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { ResponsiblePartyPatient } from '@modules/responsible-party-patient/entities/responsible-party-patient.entity';
import { CareCoordinator } from '@modules/care-coordinator/entities/care-coordinator.entity';
import { CareCoordinatorPatient } from '@modules/care-coordinator/entities/care-coordinator-patient.entity';
import { UpdateChatThreadTagsDto } from '../dto/chat-thread-tags.dto';
import { ChatMessage } from '../entities/chat-message.entity';
import {
  ChatMessageAttachment,
  AttachmentType,
} from '../entities/chat-message-attachment.entity';

import { CreateThreadDto, SendMessageDto } from '../dto/create-thread.dto';
import { ChatAccessService } from './chat-access.service';
import { CHAT_ATTACHMENT_PREVIEW_LABELS } from '@common/constants/chat-attachment-labels';
import { TranslationService } from '@shared/translation/translation.service';
import { MediaUploadService } from '@shared/storage';
import { collectDspCountyNames } from '@modules/dsp-match/dsp-match.distance';

type ChatMessageWithRelations = ChatMessage & {
  sender?: (User & { role?: { id: string; name: string } }) | null;
  attachments?: ChatMessageAttachment[];
};

type SerializedThreadMessageListItem = ReturnType<
  typeof serializeThreadMessageListItem
> & {
  wasTranslated?: boolean;
  originalBody?: string;
};

function serializeThreadMessageListItem(m: ChatMessageWithRelations) {
  const createdAt =
    m.createdAt instanceof Date
      ? m.createdAt.toISOString()
      : String(m.createdAt);
  return {
    id: m.id,
    threadId: m.threadId,
    senderId: m.senderId,
    body: m.body,
    createdAt,
    sender: m.sender
      ? {
          id: m.sender.id,
          firstName: m.sender.firstName,
          lastName: m.sender.lastName,
          email: m.sender.email,
          role: m.sender.role
            ? { id: m.sender.role.id, name: m.sender.role.name }
            : undefined,
        }
      : null,
    attachments: (m.attachments ?? []).map((a) => ({
      id: a.id,
      fileUrl: a.fileUrl,
      fileName: a.fileName,
      mimeType: a.mimeType,
      attachmentType: a.attachmentType,
    })),
  };
}

const SUBCHAT_AUTO_TITLE_MAX_LENGTH = 48;

function truncateSubchatTitle(raw: string): string {
  const normalized = raw.replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  if (normalized.length <= SUBCHAT_AUTO_TITLE_MAX_LENGTH) return normalized;
  return `${normalized.slice(0, SUBCHAT_AUTO_TITLE_MAX_LENGTH).trimEnd()}...`;
}

function applyLocalizedBodyForViewer(
  serialized: ReturnType<typeof serializeThreadMessageListItem>,
  originalBody: string,
  localizedBody: string,
): SerializedThreadMessageListItem {
  const trimmedOriginal = originalBody.trim();
  const wasTranslated =
    trimmedOriginal.length > 0 && localizedBody.trim() !== trimmedOriginal;

  return {
    ...serialized,
    body: localizedBody,
    ...(wasTranslated && {
      wasTranslated: true,
      originalBody,
    }),
  };
}

export type CreateThreadResult = {
  threadId: string;
  threadType: ThreadType;
  participants: { userId: string; role: Roles }[];
};

export type SerializedChatThreadTag = {
  kind: ChatThreadTagKind;
  id: string;
  label: string;
};

/** Roles whose client associations limit the tags of chats they take part in; all other roles are backoffice. */
const TAG_SCOPED_ROLES = new Set<string>([
  Roles.DSP,
  Roles.CARE_COORDINATOR,
  Roles.FAMILY,
  Roles.RESPONSIBLE_PARTY,
]);

type ChatThreadTagScope =
  | { restricted: false }
  | {
      restricted: true;
      userIds: Set<string>;
      dspUserIds: Set<string>;
      clientIds: Set<string>;
      counties: Set<string>;
    };

export type ChatThreadTagOption = { value: string; label: string };

export type ChatThreadTagOptions = {
  restricted: boolean;
  users: ChatThreadTagOption[];
  dsps: ChatThreadTagOption[];
  clients: ChatThreadTagOption[];
  counties: ChatThreadTagOption[];
};

@Injectable()
export class ChatThreadService {
  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,

    @InjectRepository(User)
    private readonly userRepo: Repository<User>,

    @InjectRepository(OrgUser)
    private readonly orgUserRepo: Repository<OrgUser>,

    @InjectRepository(ChatThreadParticipant)
    private readonly participantRepo: Repository<ChatThreadParticipant>,

    @InjectRepository(ChatMessage)
    private readonly messageRepo: Repository<ChatMessage>,

    @InjectRepository(ChatMessageAttachment)
    private readonly attachmentRepo: Repository<ChatMessageAttachment>,

    @InjectRepository(ChatThreadTag)
    private readonly threadTagRepo: Repository<ChatThreadTag>,

    @InjectRepository(Patient)
    private readonly patientRepo: Repository<Patient>,

    @InjectRepository(CaregiverPatient)
    private readonly caregiverPatientRepo: Repository<CaregiverPatient>,

    @InjectRepository(ResponsiblePartyPatient)
    private readonly responsiblePartyPatientRepo: Repository<ResponsiblePartyPatient>,

    @InjectRepository(CareCoordinator)
    private readonly careCoordinatorRepo: Repository<CareCoordinator>,

    @InjectRepository(CareCoordinatorPatient)
    private readonly careCoordinatorPatientRepo: Repository<CareCoordinatorPatient>,

    private readonly chatAccess: ChatAccessService,
    private readonly notificationGateway: NotificationGateway,
    private readonly chatTranslation: TranslationService,
    private readonly mediaUpload: MediaUploadService,
  ) {}

  private async deleteChatAttachment(storedPath: string): Promise<void> {
    await this.mediaUpload.deleteStoredPath(storedPath);
  }

  private async removeAttachmentsForMessage(
    messageId: string,
    attachmentRepository: Repository<ChatMessageAttachment>,
    userId: string,
  ): Promise<void> {
    const rows = await attachmentRepository.find({
      where: { messageId, deletedAt: IsNull() },
    });
    for (const row of rows) {
      await this.deleteChatAttachment(row.fileUrl);
      await attachmentRepository.softDelete(row.id);
      await attachmentRepository.update(row.id, { deletedBy: userId });
    }
  }

  private isChatAdmin(user: AuthTokenPayload): boolean {
    const role = user.role?.toUpperCase();
    return role === Roles.ADMIN || role === Roles.SUPERADMIN;
  }

  private assertChatAdmin(user: AuthTokenPayload): void {
    if (!this.isChatAdmin(user)) {
      throw new ForbiddenException(
        'Only administrators can perform this action',
      );
    }
  }

  private async getActiveParticipant(
    threadId: string,
    userId: string,
  ): Promise<ChatThreadParticipant | null> {
    return this.participantRepo.findOne({
      where: {
        threadId,
        userId,
        deletedAt: IsNull(),
      },
    });
  }

  private async getViewerPreferredLanguage(
    userId: string,
  ): Promise<PreferredLanguage> {
    const user = await this.userRepo.findOne({
      where: { id: userId },
      select: { id: true, preferredLanguage: true },
    });

    return this.chatTranslation.resolveViewerLanguage(user?.preferredLanguage);
  }

  private async resolveSerializedAttachmentUrls(
    serialized: SerializedThreadMessageListItem,
  ): Promise<SerializedThreadMessageListItem> {
    if (!serialized.attachments?.length) return serialized;
    const attachments = await Promise.all(
      serialized.attachments.map(async (attachment) => ({
        ...attachment,
        fileUrl: await this.mediaUpload.resolveDisplayUrl(attachment.fileUrl, {
          filename: attachment.fileName,
          mimeType: attachment.mimeType,
        }),
      })),
    );
    return { ...serialized, attachments };
  }

  private async serializeThreadMessageForViewer(
    message: ChatMessageWithRelations,
    viewerId: string,
    viewerLanguage: PreferredLanguage,
    localizedBody?: string,
  ): Promise<SerializedThreadMessageListItem> {
    const serialized = serializeThreadMessageListItem(message);
    const originalBody = serialized.body;

    if (localizedBody !== undefined) {
      return this.resolveSerializedAttachmentUrls(
        applyLocalizedBodyForViewer(serialized, originalBody, localizedBody),
      );
    }

    const localized = await this.chatTranslation.localizeMessageBodyForViewer({
      body: originalBody,
      senderId: message.senderId,
      viewerId,
      senderLanguage: message.sender?.preferredLanguage,
      viewerLanguage,
    });

    return this.resolveSerializedAttachmentUrls(
      applyLocalizedBodyForViewer(serialized, originalBody, localized),
    );
  }

  private async localizeMessagesForViewer(
    messages: ChatMessageWithRelations[],
    viewerId: string,
    viewerLanguage: PreferredLanguage,
  ): Promise<SerializedThreadMessageListItem[]> {
    const translationRequests = messages
      .filter((message) =>
        this.chatTranslation.shouldTranslateMessage({
          body: message.body,
          senderId: message.senderId,
          viewerId,
          senderLanguage: message.sender?.preferredLanguage,
          viewerLanguage,
        }),
      )
      .map((message) => ({
        text: message.body,
        from: 'auto' as const,
        to: viewerLanguage,
        fallbackFrom: message.sender?.preferredLanguage,
      }));

    const translatedByKey =
      await this.chatTranslation.translateMany(translationRequests);

    return Promise.all(
      messages.map(async (message) => {
        const shouldTranslate = this.chatTranslation.shouldTranslateMessage({
          body: message.body,
          senderId: message.senderId,
          viewerId,
          senderLanguage: message.sender?.preferredLanguage,
          viewerLanguage,
        });

        if (!shouldTranslate) {
          return this.resolveSerializedAttachmentUrls(
            serializeThreadMessageListItem(message),
          );
        }

        const cacheKey = this.chatTranslation.cacheKey(
          'auto',
          viewerLanguage,
          message.body,
        );
        const localizedBody =
          translatedByKey.get(cacheKey) ??
          (await this.chatTranslation.localizeMessageBodyForViewer({
            body: message.body,
            senderId: message.senderId,
            viewerId,
            senderLanguage: message.sender?.preferredLanguage,
            viewerLanguage,
          }));

        return this.serializeThreadMessageForViewer(
          message,
          viewerId,
          viewerLanguage,
          localizedBody,
        );
      }),
    );
  }

  private async buildSocketMessagePayload(
    message: ChatMessageWithRelations,
    localizedBody: string,
    translationMeta?: { wasTranslated: boolean; originalBody?: string },
  ): Promise<Record<string, unknown>> {
    const createdAt =
      message.createdAt instanceof Date
        ? message.createdAt.toISOString()
        : String(message.createdAt);
    const firstAtt = message.attachments?.[0];
    const resolvedFirstAtt = firstAtt
      ? {
          ...firstAtt,
          fileUrl: await this.mediaUpload.resolveDisplayUrl(firstAtt.fileUrl, {
            filename: firstAtt.fileName,
            mimeType: firstAtt.mimeType,
          }),
        }
      : undefined;

    return {
      id: message.id,
      threadId: message.threadId,
      senderId: message.senderId,
      body: localizedBody,
      ...(translationMeta?.wasTranslated && {
        wasTranslated: true,
        originalBody: translationMeta.originalBody,
      }),
      createdAt,
      sender: message.sender
        ? {
            id: message.sender.id,
            firstName: message.sender.firstName,
            lastName: message.sender.lastName,
            email: message.sender.email,
            role: message.sender.role
              ? {
                  id: message.sender.role.id,
                  name: message.sender.role.name,
                }
              : undefined,
          }
        : null,
      ...(resolvedFirstAtt && {
        attachments: [
          {
            id: resolvedFirstAtt.id,
            fileUrl: resolvedFirstAtt.fileUrl,
            fileName: resolvedFirstAtt.fileName,
            mimeType: resolvedFirstAtt.mimeType,
            attachmentType: resolvedFirstAtt.attachmentType,
          },
        ],
      }),
    };
  }

  private async emitSavedMessageToParticipants(
    messageId: string,
  ): Promise<void> {
    const full = await this.messageRepo.findOne({
      where: { id: messageId, deletedAt: IsNull() },
      relations: ['sender', 'sender.role', 'attachments'],
    });

    if (!full) {
      return;
    }

    const participantRows = await this.participantRepo.find({
      where: {
        threadId: full.threadId,
        deletedAt: IsNull(),
      },
      select: {
        userId: true,
      },
    });

    const participantUserIds = participantRows.map((p) => p.userId);
    if (participantUserIds.length === 0) {
      return;
    }

    const participantUsers = await this.userRepo.find({
      where: { id: In(participantUserIds) },
      select: { id: true, preferredLanguage: true },
    });
    const preferredLanguageByUserId = new Map(
      participantUsers.map((participant) => [
        participant.id,
        this.chatTranslation.resolveViewerLanguage(
          participant.preferredLanguage,
        ),
      ]),
    );

    for (const participantUserId of participantUserIds) {
      const viewerLanguage =
        preferredLanguageByUserId.get(participantUserId) ?? 'en';
      const originalBody = full.body;
      const shouldTranslate = this.chatTranslation.shouldTranslateMessage({
        body: originalBody,
        senderId: full.senderId,
        viewerId: participantUserId,
        senderLanguage: full.sender?.preferredLanguage,
        viewerLanguage,
      });
      const localizedBody = shouldTranslate
        ? await this.chatTranslation.localizeMessageBodyForViewer({
            body: originalBody,
            senderId: full.senderId,
            viewerId: participantUserId,
            senderLanguage: full.sender?.preferredLanguage,
            viewerLanguage,
          })
        : originalBody;
      const wasTranslated =
        shouldTranslate &&
        localizedBody.trim() !== originalBody.trim() &&
        originalBody.trim().length > 0;

      await this.notificationGateway.emitChatMessageToUser(
        participantUserId,
        await this.buildSocketMessagePayload(full, localizedBody, {
          wasTranslated,
          originalBody: wasTranslated ? originalBody : undefined,
        }),
      );
    }
  }

  private async getThreadForOrg(
    threadId: string,
    orgId: string | undefined,
  ): Promise<ChatThread> {
    if (!orgId) {
      throw new UnauthorizedException('Invalid session');
    }

    const thread = await this.dataSource.getRepository(ChatThread).findOne({
      where: {
        id: threadId,
        orgId,
        deletedAt: IsNull(),
      },
    });

    if (!thread) {
      throw new NotFoundException('Thread not found');
    }

    return thread;
  }

  private async assertRoomThread(
    threadId: string,
    orgId: string | undefined,
  ): Promise<ChatThread> {
    const thread = await this.getThreadForOrg(threadId, orgId);
    if (thread.threadType !== ThreadType.ROOM) {
      throw new BadRequestException(
        'Participant changes are only allowed in group conversations',
      );
    }
    return thread;
  }

  private async countActiveParticipants(threadId: string): Promise<number> {
    return this.participantRepo.count({
      where: {
        threadId,
        deletedAt: IsNull(),
      },
    });
  }

  private async loadParticipantRoles(
    userIds: string[],
  ): Promise<Map<string, Roles>> {
    const users = await this.userRepo.find({
      where: { id: In(userIds) },
      relations: ['role'],
    });

    const byId = new Map<string, Roles>();
    for (const id of userIds) {
      const u = users.find((row) => row.id === id);
      const slug = u?.role?.slug;
      if (!slug) {
        throw new BadRequestException('Could not resolve participant roles');
      }
      const role = this.chatAccess.parseChatRole(slug);
      if (role === null) {
        throw new BadRequestException(
          'This role is not allowed in organization chat',
        );
      }
      byId.set(id, role);
    }
    return byId;
  }

  async create(
    user: AuthTokenPayload,
    dto: CreateThreadDto,
  ): Promise<CreateThreadResult> {
    try {
      const orgId = user.org_id;
      const callerId = user.id;

      if (!orgId || !callerId) {
        throw new UnauthorizedException('Invalid session');
      }

      const participantIds = [
        ...new Set([callerId, ...dto.participantIds]),
      ] as string[];

      const threadType = this.chatAccess.classifyParticipantCount(
        participantIds.length,
      );

      if (threadType === null) {
        throw new BadRequestException(
          'A conversation requires at least one other participant',
        );
      }

      const users = await this.userRepo.find({
        where: {
          id: In(participantIds),
        },
        relations: ['role'],
      });

      if (users.length !== participantIds.length) {
        throw new BadRequestException(
          `Some participant accounts could not be found (expected ${participantIds.length}, found ${users.length})`,
        );
      }

      const byId = new Map(users.map((u) => [u.id, u]));
      const caller = byId.get(callerId);
      const callerIsSuperAdmin = caller?.role?.slug === Roles.SUPERADMIN;

      const recipientIds = participantIds.filter((id) => id !== callerId);
      if (recipientIds.length > 0) {
        const recipientMemberships = await this.orgUserRepo.count({
          where: {
            orgId,
            userId: In(recipientIds),
          },
        });

        if (recipientMemberships !== recipientIds.length) {
          throw new BadRequestException(
            'Some recipients are not members of your organization',
          );
        }
      }

      if (!callerIsSuperAdmin) {
        const senderInOrg = await this.orgUserRepo.count({
          where: { orgId, userId: callerId },
        });
        if (senderInOrg === 0) {
          throw new BadRequestException(
            'Your account is not linked to this organization',
          );
        }
      }

      const roles: Roles[] = [];

      for (const id of participantIds) {
        const u = byId.get(id);
        const slug = u?.role?.slug;

        if (!slug) {
          throw new BadRequestException('Could not resolve participant roles');
        }

        const r = this.chatAccess.parseChatRole(slug);

        if (r === null) {
          throw new BadRequestException(
            'This role is not allowed in organization chat',
          );
        }

        roles.push(r);
      }

      this.chatAccess.assertAllPairsAllowed(roles, threadType);

      const messageText = dto.message?.trim() ?? '';
      if (!messageText && !dto.forceNew) {
        throw new BadRequestException('Message is required');
      }

      /**
       * Direct Thread Exists
       */
      if (threadType === ThreadType.DIRECT && !dto.forceNew) {
        const [a, b] = participantIds;

        const existingId = await this.findExistingDirectThreadId(orgId, a, b);

        if (existingId) {
          let existingMessageId = '';
          await this.dataSource.transaction(async (em) => {
            const threadsRepo = em.getRepository(ChatThread);
            const messagesRepo = em.getRepository(ChatMessage);

            const message = messagesRepo.create({
              threadId: existingId,
              senderId: callerId,
              body: messageText,
              createdBy: callerId,
              updatedBy: callerId,
            });

            const savedMessage = await messagesRepo.save(message);
            existingMessageId = savedMessage.id;

            await threadsRepo.update(existingId, {
              lastMessageAt: new Date(),
              updatedBy: callerId,
            });
          });

          await this.emitSavedMessageToParticipants(existingMessageId);

          return {
            threadId: existingId,
            threadType: ThreadType.DIRECT,
            participants: participantIds.map((userId, i) => ({
              userId,
              role: roles[i],
            })),
          };
        }
      }

      const trimmedTitle = dto?.title?.trim() ?? '';
      if (dto.forceNew) {
        if (!trimmedTitle) {
          throw new BadRequestException('Subchat name is required');
        }
        await this.assertUniqueSubchatTitleAmongPeers(
          orgId,
          callerId,
          participantIds,
          threadType,
          trimmedTitle,
        );
      }

      const title = trimmedTitle || null;

      const savedThread = await this.dataSource.transaction(async (em) => {
        const threadsRepo = em.getRepository(ChatThread);
        const participantRepo = em.getRepository(ChatThreadParticipant);
        const messageRepo = em.getRepository(ChatMessage);

        const thread = threadsRepo.create({
          orgId,
          threadType,
          title,
          createdBy: callerId,
        });

        await threadsRepo.save(thread);

        for (const uid of participantIds) {
          const participant = participantRepo.create({
            threadId: thread.id,
            userId: uid,
            createdBy: callerId,
          });

          await participantRepo.save(participant);
        }

        let savedMessage: ChatMessage | null = null;

        if (messageText) {
          const message = messageRepo.create({
            threadId: thread.id,
            senderId: callerId,
            body: messageText,
            createdBy: callerId,
            updatedBy: callerId,
          });

          savedMessage = await messageRepo.save(message);

          const autoTitle = truncateSubchatTitle(messageText);
          await threadsRepo.update(thread.id, {
            lastMessageAt: new Date(),
            updatedBy: callerId,
            ...(autoTitle && !title ? { title: autoTitle } : {}),
          });
        }

        return {
          thread,
          message: savedMessage,
        };
      });

      if (savedThread.message?.id) {
        await this.emitSavedMessageToParticipants(savedThread.message.id);
      }

      return {
        threadId: savedThread.thread.id,
        threadType: savedThread.thread.threadType,
        participants: participantIds.map((userId, i) => ({
          userId,
          role: roles[i],
        })),
      };
    } catch (error) {
      console.error('Error creating thread:', error);

      if (
        error instanceof BadRequestException ||
        error instanceof UnauthorizedException
      ) {
        throw error;
      }

      throw new BadRequestException('Failed to create thread');
    }
  }

  /**
   * Creates a chat thread on behalf of workflow automation (no HTTP session).
   * Sender is included in participants; uses ROOM for 3+ users, DIRECT for 2.
   * Recipients must belong to orgId via org_users. Super Admin senders are exempt
   * from org membership (they are global users, not org-scoped).
   */
  async createFromWorkflow(params: {
    orgId: string;
    senderUserId: string;
    participantIds: string[];
    title?: string | null;
    message: string;
  }): Promise<CreateThreadResult> {
    const { orgId, senderUserId } = params;
    const body = params.message?.trim();
    if (!body) {
      throw new BadRequestException('Message is required');
    }

    const participantIds = [
      ...new Set([senderUserId, ...params.participantIds]),
    ] as string[];

    const threadType = this.chatAccess.classifyParticipantCount(
      participantIds.length,
    );
    if (threadType === null) {
      throw new BadRequestException(
        'A conversation requires at least one recipient',
      );
    }

    const users = await this.userRepo.find({
      where: { id: In(participantIds) },
      relations: ['role'],
    });
    if (users.length !== participantIds.length) {
      throw new BadRequestException(
        'Some participants are invalid or not in your organization',
      );
    }

    const byId = new Map(users.map((u) => [u.id, u]));
    const sender = byId.get(senderUserId);
    const senderIsSuperAdmin = sender?.role?.slug === Roles.SUPERADMIN;

    const recipientIds = participantIds.filter((id) => id !== senderUserId);
    if (recipientIds.length > 0) {
      const recipientMemberships = await this.orgUserRepo.count({
        where: { orgId, userId: In(recipientIds) },
      });
      if (recipientMemberships !== recipientIds.length) {
        throw new BadRequestException(
          'Some participants are invalid or not in your organization',
        );
      }
    }

    if (!senderIsSuperAdmin) {
      const senderInOrg = await this.orgUserRepo.count({
        where: { orgId, userId: senderUserId },
      });
      if (senderInOrg === 0) {
        throw new BadRequestException(
          'Some participants are invalid or not in your organization',
        );
      }
    }
    const roles: Roles[] = [];
    for (const id of participantIds) {
      const u = byId.get(id);
      const slug = u?.role?.slug;
      if (!slug) {
        throw new BadRequestException('Could not resolve participant roles');
      }
      const r = this.chatAccess.parseChatRole(slug);
      if (r === null) {
        throw new BadRequestException(
          'This role is not allowed in organization chat',
        );
      }
      roles.push(r);
    }

    this.chatAccess.assertAllPairsAllowed(roles, threadType);

    const title = params.title?.trim() ? params.title.trim() : null;

    const savedThread = await this.dataSource.transaction(async (em) => {
      const threadsRepo = em.getRepository(ChatThread);
      const participantRepo = em.getRepository(ChatThreadParticipant);
      const messageRepo = em.getRepository(ChatMessage);

      const thread = threadsRepo.create({
        orgId,
        threadType,
        title,
        createdBy: senderUserId,
      });
      await threadsRepo.save(thread);

      for (const uid of participantIds) {
        await participantRepo.save(
          participantRepo.create({
            threadId: thread.id,
            userId: uid,
            createdBy: senderUserId,
          }),
        );
      }

      const message = messageRepo.create({
        threadId: thread.id,
        senderId: senderUserId,
        body,
        createdBy: senderUserId,
        updatedBy: senderUserId,
      });
      await messageRepo.save(message);

      await threadsRepo.update(thread.id, {
        lastMessageAt: new Date(),
        updatedBy: senderUserId,
      });

      return thread;
    });

    return {
      threadId: savedThread.id,
      threadType: savedThread.threadType,
      participants: participantIds.map((userId, i) => ({
        userId,
        role: roles[i],
      })),
    };
  }

  private async findExistingDirectThreadId(
    orgId: string,
    userA: string,
    userB: string,
  ): Promise<string | null> {
    const rows: { id: string }[] = await this.dataSource.query(
      `
      SELECT t.id AS id
      FROM chat_threads t
      WHERE t.org_id = $1
        AND t.thread_type = $2
        AND t.deleted_at IS NULL
        AND (
          SELECT COUNT(*)::int
          FROM chat_thread_participants p
          WHERE p.thread_id = t.id
            AND p.deleted_at IS NULL
        ) = 2
        AND EXISTS (
          SELECT 1
          FROM chat_thread_participants p
          WHERE p.thread_id = t.id
            AND p.user_id = $3
            AND p.deleted_at IS NULL
        )
        AND EXISTS (
          SELECT 1
          FROM chat_thread_participants p
          WHERE p.thread_id = t.id
            AND p.user_id = $4
            AND p.deleted_at IS NULL
        )
      ORDER BY t.last_message_at DESC NULLS LAST, t.created_at DESC
      LIMIT 1
      `,
      [orgId, ThreadType.DIRECT, userA, userB],
    );

    return rows[0]?.id ?? null;
  }

  private async listDirectThreadIdsWithUser(
    orgId: string,
    userA: string,
    userB: string,
  ): Promise<string[]> {
    const rows: { id: string }[] = await this.dataSource.query(
      `
      SELECT t.id AS id
      FROM chat_threads t
      WHERE t.org_id = $1
        AND t.thread_type = $2
        AND t.deleted_at IS NULL
        AND (
          SELECT COUNT(*)::int
          FROM chat_thread_participants p
          WHERE p.thread_id = t.id
            AND p.deleted_at IS NULL
        ) = 2
        AND EXISTS (
          SELECT 1
          FROM chat_thread_participants p
          WHERE p.thread_id = t.id
            AND p.user_id = $3
            AND p.deleted_at IS NULL
        )
        AND EXISTS (
          SELECT 1
          FROM chat_thread_participants p
          WHERE p.thread_id = t.id
            AND p.user_id = $4
            AND p.deleted_at IS NULL
        )
      ORDER BY t.last_message_at DESC NULLS LAST, t.created_at DESC
      `,
      [orgId, ThreadType.DIRECT, userA, userB],
    );

    return rows.map((row) => row.id);
  }

  private async listRoomThreadIdsWithExactParticipants(
    orgId: string,
    participantIds: string[],
  ): Promise<string[]> {
    if (participantIds.length < 2) return [];

    const rows: { id: string }[] = await this.dataSource.query(
      `
      SELECT t.id AS id
      FROM chat_threads t
      WHERE t.org_id = $1
        AND t.thread_type = $2
        AND t.deleted_at IS NULL
        AND (
          SELECT array_agg(p.user_id ORDER BY p.user_id)
          FROM chat_thread_participants p
          WHERE p.thread_id = t.id
            AND p.deleted_at IS NULL
        ) = $3::uuid[]
      ORDER BY t.last_message_at DESC NULLS LAST, t.created_at DESC
      `,
      [orgId, ThreadType.ROOM, participantIds],
    );

    return rows.map((row) => row.id);
  }

  private async assertUniqueSubchatTitleAmongPeers(
    orgId: string,
    callerId: string,
    participantIds: string[],
    threadType: ThreadType,
    title: string,
  ): Promise<void> {
    const normalized = title.trim().toLowerCase();
    if (!normalized) {
      throw new BadRequestException('Subchat name is required');
    }

    let siblingIds: string[] = [];

    if (threadType === ThreadType.DIRECT && participantIds.length === 2) {
      const other = participantIds.find((id) => id !== callerId);
      if (other) {
        siblingIds = await this.listDirectThreadIdsWithUser(
          orgId,
          callerId,
          other,
        );
      }
    } else if (threadType === ThreadType.ROOM) {
      const sorted = [...participantIds].sort();
      siblingIds = await this.listRoomThreadIdsWithExactParticipants(
        orgId,
        sorted,
      );
    }

    if (siblingIds.length === 0) return;

    const threadRepo = this.dataSource.getRepository(ChatThread);
    const siblings = await threadRepo.find({
      where: { id: In(siblingIds), orgId, deletedAt: IsNull() },
      select: { id: true, title: true },
    });

    const duplicate = siblings.some(
      (row) => (row.title?.trim().toLowerCase() ?? '') === normalized,
    );
    if (duplicate) {
      throw new ConflictException(
        'A subchat with this name already exists in this conversation',
      );
    }
  }

  private async getActiveParticipantUserIds(
    threadId: string,
  ): Promise<string[]> {
    const rows = await this.participantRepo.find({
      where: { threadId, deletedAt: IsNull() },
      select: { userId: true },
    });
    return rows.map((row) => row.userId).sort();
  }

  /** Participant user ids for this thread and sibling threads in the same conversation. */
  private async resolveConversationParticipantUserIds(
    threadId: string,
    orgId: string,
  ): Promise<string[]> {
    const thread = await this.getThreadForOrg(threadId, orgId);
    const participantIds = await this.getActiveParticipantUserIds(threadId);
    const allUserIds = new Set<string>(participantIds);

    let siblingThreadIds: string[] = [];
    if (
      thread.threadType === ThreadType.DIRECT &&
      participantIds.length === 2
    ) {
      const [userA, userB] = [...participantIds].sort();
      siblingThreadIds = await this.listDirectThreadIdsWithUser(
        orgId,
        userA,
        userB,
      );
    } else if (
      thread.threadType === ThreadType.ROOM &&
      participantIds.length >= 2
    ) {
      siblingThreadIds = await this.listRoomThreadIdsWithExactParticipants(
        orgId,
        participantIds,
      );
    }

    for (const siblingId of siblingThreadIds) {
      const siblingParticipantIds =
        await this.getActiveParticipantUserIds(siblingId);
      for (const userId of siblingParticipantIds) {
        allUserIds.add(userId);
      }
    }

    return [...allUserIds].sort();
  }

  private async collectCountyNamesForUserIds(
    userIds: string[],
  ): Promise<Set<string>> {
    const counties = new Set<string>();
    if (userIds.length === 0) return counties;

    const profiles = await this.userRepo.find({
      where: { id: In(userIds) },
    });
    for (const profile of profiles) {
      for (const name of collectDspCountyNames(profile)) {
        const trimmed = name.trim();
        if (trimmed) counties.add(trimmed);
      }
    }
    return counties;
  }

  private async appendLinkedClientCounties(
    counties: Set<string>,
    clientIds: Iterable<string>,
    orgId: string,
  ): Promise<void> {
    const ids = [...clientIds];
    if (ids.length === 0) return;

    const patients = await this.patientRepo.find({
      where: { id: In(ids), orgId, deletedAt: IsNull() },
      select: { county: true },
    });
    for (const patient of patients) {
      const county = patient.county?.trim();
      if (county) counties.add(county);
    }
  }

  private async collectCountyTagOptionsForThread(
    threadId: string,
    orgId: string,
  ): Promise<ChatThreadTagOption[]> {
    const scope = await this.resolveTagScope(threadId, orgId);
    const countySet = scope.restricted
      ? new Set(scope.counties)
      : await this.collectCountyNamesForUserIds(
          await this.resolveConversationParticipantUserIds(threadId, orgId),
        );

    return [...countySet]
      .sort((a, b) => a.localeCompare(b))
      .map((county) => ({ value: county, label: county }));
  }

  async getSubchatThreadsForThread(
    user: AuthTokenPayload,
    threadId: string,
  ): Promise<{
    threads: Array<{
      id: string;
      title: string | null;
      lastMessageAt: Date | null;
      lastMessagePreview: string | null;
      tags: SerializedChatThreadTag[];
    }>;
  }> {
    const orgId = user.org_id;
    const callerId = user.id;

    if (!orgId || !callerId) {
      throw new UnauthorizedException('Invalid session');
    }

    const thread = await this.getThreadForOrg(threadId, orgId);
    const participant = await this.getActiveParticipant(threadId, callerId);
    if (!participant) {
      throw new ForbiddenException('You are not part of this conversation');
    }

    const participantIds = await this.getActiveParticipantUserIds(threadId);

    let threadIds: string[] = [];

    if (
      thread.threadType === ThreadType.DIRECT &&
      participantIds.length === 2
    ) {
      const other = participantIds.find((id) => id !== callerId);
      if (other) {
        threadIds = await this.listDirectThreadIdsWithUser(
          orgId,
          callerId,
          other,
        );
      }
    } else if (thread.threadType === ThreadType.ROOM) {
      threadIds = await this.listRoomThreadIdsWithExactParticipants(
        orgId,
        participantIds,
      );
    }

    if (threadIds.length === 0) {
      return { threads: [] };
    }

    const threads = await this.summarizeDirectThreadsForViewer(
      threadIds,
      callerId,
      orgId,
    );

    return { threads };
  }

  /**
   * Whether a 2-party direct thread already exists between the caller and
   * `otherUserId` in the same org (used e.g. to hide “New Chat” for DSP ↔ admin).
   */
  async getExistingDirectThreadIdWithUser(
    user: AuthTokenPayload,
    otherUserId: string,
  ): Promise<{
    threadId: string | null;
    threads: Array<{
      id: string;
      title: string | null;
      lastMessageAt: Date | null;
      lastMessagePreview: string | null;
      tags: SerializedChatThreadTag[];
    }>;
  }> {
    const orgId = user.org_id;
    const callerId = user.id;

    if (!orgId || !callerId) {
      throw new UnauthorizedException('Invalid session');
    }

    const other = otherUserId?.trim();
    if (!other || other === callerId) {
      throw new BadRequestException('Invalid participant');
    }

    const memberships = await this.orgUserRepo.count({
      where: { orgId, userId: In([callerId, other]) },
    });

    if (memberships !== 2) {
      throw new ForbiddenException('Participant not in your organization');
    }

    const threadIds = await this.listDirectThreadIdsWithUser(
      orgId,
      callerId,
      other,
    );

    if (threadIds.length === 0) {
      return { threadId: null, threads: [] };
    }

    const threads = await this.summarizeDirectThreadsForViewer(
      threadIds,
      callerId,
      orgId,
    );

    return {
      threadId: threads[0]?.id ?? null,
      threads,
    };
  }

  private async summarizeDirectThreadsForViewer(
    threadIds: string[],
    viewerId: string,
    orgId: string,
  ): Promise<
    Array<{
      id: string;
      title: string | null;
      lastMessageAt: Date | null;
      lastMessagePreview: string | null;
      tags: SerializedChatThreadTag[];
    }>
  > {
    if (threadIds.length === 0) return [];

    const threadRepo = this.dataSource.getRepository(ChatThread);
    const threads = await threadRepo
      .createQueryBuilder('thread')
      .where('thread.id IN (:...threadIds)', { threadIds })
      .andWhere('thread.orgId = :orgId', { orgId })
      .andWhere('thread.deletedAt IS NULL')
      .getMany();

    const orderIndex = new Map(threadIds.map((id, i) => [id, i]));
    threads.sort(
      (a, b) => (orderIndex.get(a.id) ?? 0) - (orderIndex.get(b.id) ?? 0),
    );

    const latestByThreadId = new Map<
      string,
      { body: string; senderId: string }
    >();

    type LatestRow = {
      thread_id: string;
      body: string;
      sender_id: string;
    };

    const rows: LatestRow[] = await this.dataSource.query(
      `
      WITH latest AS (
        SELECT DISTINCT ON (m.thread_id)
          m.thread_id,
          m.body,
          m.sender_id
        FROM chat_messages m
        WHERE m.deleted_at IS NULL
          AND m.thread_id = ANY($1::uuid[])
        ORDER BY m.thread_id, m.created_at DESC
      )
      SELECT thread_id, body, sender_id FROM latest
      `,
      [threadIds],
    );

    for (const row of rows) {
      latestByThreadId.set(row.thread_id, {
        body: row.body,
        senderId: row.sender_id,
      });
    }

    const viewerLanguage = await this.getViewerPreferredLanguage(viewerId);

    const summarized = await Promise.all(
      threads.map(async (thread) => {
        const latest = latestByThreadId.get(thread.id);
        let lastMessagePreview: string | null = latest?.body?.trim() ?? null;

        if (lastMessagePreview && latest) {
          const sender = await this.userRepo.findOne({
            where: { id: latest.senderId },
            select: { id: true, preferredLanguage: true },
          });
          if (
            this.chatTranslation.shouldTranslateMessage({
              body: lastMessagePreview,
              senderId: latest.senderId,
              viewerId,
              senderLanguage: sender?.preferredLanguage,
              viewerLanguage,
            })
          ) {
            lastMessagePreview =
              await this.chatTranslation.localizeMessageBodyForViewer({
                body: lastMessagePreview,
                senderId: latest.senderId,
                viewerId,
                senderLanguage: sender?.preferredLanguage,
                viewerLanguage,
              });
          }
        }

        return {
          id: thread.id,
          title: thread.title,
          lastMessageAt: thread.lastMessageAt,
          lastMessagePreview,
        };
      }),
    );

    const tagsByThread = await this.resolveTagsForThreads(
      summarized.map((t) => t.id),
      orgId,
    );

    return summarized.map((row) => ({
      ...row,
      tags: tagsByThread.get(row.id) ?? [],
    }));
  }

  async getMyChats(
    user: AuthTokenPayload,
    params?: {
      page?: number;
      limit?: number;
      search?: string;
      archived?: boolean;
    },
  ) {
    try {
      const userId = user.id;
      const orgId = user.org_id;

      if (!userId || !orgId) {
        throw new UnauthorizedException('Invalid session');
      }

      const page = Math.max(1, Number(params?.page) || 1);
      const limit = Math.min(Math.max(1, Number(params?.limit) || 20), 100);
      const skip = (page - 1) * limit;
      const archivedOnly = params?.archived === true;

      const searchNeedle = params?.search?.trim().toLowerCase() ?? '';
      const sanitizedSearchNeedle = searchNeedle.replace(/[%_]/g, '');
      let searchThreadIds: string[] | null = null;

      if (sanitizedSearchNeedle) {
        const searchPattern = `%${sanitizedSearchNeedle}%`;
        const archivedClause = archivedOnly
          ? 'archived_at IS NOT NULL'
          : 'archived_at IS NULL';

        const matchingRows: { id: string }[] = await this.dataSource.query(
          `
          SELECT DISTINCT t.id
          FROM chat_threads t
          WHERE t.org_id = $1
            AND t.deleted_at IS NULL
            AND t.id IN (
              SELECT thread_id
              FROM chat_thread_participants
              WHERE user_id = $2
                AND deleted_at IS NULL
                AND ${archivedClause}
            )
            AND (
              COALESCE(t.title, '') ILIKE $3
              OR EXISTS (
                SELECT 1
                FROM chat_thread_participants p
                INNER JOIN users u ON u.id = p.user_id
                WHERE p.thread_id = t.id
                  AND p.deleted_at IS NULL
                  AND u.deleted_at IS NULL
                  AND u.id <> $2
                  AND (
                    TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))) ILIKE $3
                    OR COALESCE(u.first_name, '') ILIKE $3
                    OR COALESCE(u.last_name, '') ILIKE $3
                    OR COALESCE(u.email, '') ILIKE $3
                  )
              )
              OR EXISTS (
                SELECT 1
                FROM (
                  SELECT m.body
                  FROM chat_messages m
                  WHERE m.thread_id = t.id
                    AND m.deleted_at IS NULL
                  ORDER BY m.created_at DESC
                  LIMIT 1
                ) latest_message
                WHERE latest_message.body ILIKE $3
              )
            )
          `,
          [orgId, userId, searchPattern],
        );

        searchThreadIds = matchingRows.map((row) => row.id);
      }

      const applyMyChatsFilters = (
        qb: ReturnType<
          ReturnType<DataSource['getRepository']>['createQueryBuilder']
        >,
      ) => {
        qb.where('thread.orgId = :orgId', { orgId })
          .andWhere('thread.deletedAt IS NULL')
          .andWhere(
            `
            thread.id IN (
              SELECT thread_id
              FROM chat_thread_participants
              WHERE user_id = :userId
                AND deleted_at IS NULL
                AND ${archivedOnly ? 'archived_at IS NOT NULL' : 'archived_at IS NULL'}
            )
            `,
            { userId },
          );

        if (searchThreadIds) {
          if (searchThreadIds.length === 0) {
            qb.andWhere('1 = 0');
          } else {
            qb.andWhere('thread.id IN (:...searchThreadIds)', {
              searchThreadIds,
            });
          }
        }
      };

      const threadRepo = this.dataSource.getRepository(ChatThread);

      const countQb = threadRepo.createQueryBuilder('thread');
      applyMyChatsFilters(countQb);
      const total = await countQb.getCount();

      const idsQb = threadRepo
        .createQueryBuilder('thread')
        .select('thread.id', 'id')
        .addSelect('thread.lastMessageAt', 'lastMessageAt');
      applyMyChatsFilters(idsQb);
      const idRows = await idsQb
        .orderBy('thread.lastMessageAt', 'DESC', 'NULLS LAST')
        .skip(skip)
        .take(limit)
        .getRawMany<{ id: string }>();

      const threadIds = idRows.map((row) => row.id);

      if (threadIds.length === 0) {
        return {
          items: [],
          meta: {
            total,
            page,
            limit,
            totalPages: Math.max(1, Math.ceil(total / limit)),
          },
        };
      }

      const threads = await threadRepo
        .createQueryBuilder('thread')
        .leftJoinAndSelect(
          'thread.participants',
          'participant',
          'participant.deletedAt IS NULL',
        )
        .leftJoinAndSelect('participant.user', 'user')
        .leftJoinAndSelect('user.role', 'role')
        .where('thread.id IN (:...threadIds)', { threadIds })
        .orderBy('thread.lastMessageAt', 'DESC', 'NULLS LAST')
        .getMany();

      const latestByThreadId = new Map<
        string,
        {
          body: string;
          senderId: string;
          attachmentType: string | null;
          fileName: string | null;
        }
      >();

      if (threadIds.length > 0) {
        type LatestRow = {
          thread_id: string;
          body: string;
          sender_id: string;
          attachment_type: string | null;
          file_name: string | null;
        };

        const rows: LatestRow[] = await this.dataSource.query(
          `
          WITH latest AS (
            SELECT DISTINCT ON (m.thread_id)
              m.thread_id,
              m.body,
              m.sender_id,
              m.id AS message_id
            FROM chat_messages m
            WHERE m.deleted_at IS NULL
              AND m.thread_id = ANY($1::uuid[])
            ORDER BY m.thread_id, m.created_at DESC
          )
          SELECT
            l.thread_id,
            l.body,
            l.sender_id,
            a.attachment_type AS attachment_type,
            a.file_name AS file_name
          FROM latest l
          LEFT JOIN LATERAL (
            SELECT attachment_type, file_name
            FROM chat_message_attachments
            WHERE message_id = l.message_id
              AND deleted_at IS NULL
            ORDER BY created_at ASC
            LIMIT 1
          ) a ON true
          `,
          [threadIds],
        );

        for (const row of rows) {
          latestByThreadId.set(row.thread_id, {
            body: row.body,
            senderId: row.sender_id,
            attachmentType: row.attachment_type ?? null,
            fileName: row.file_name ?? null,
          });
        }
      }

      /** Inbound messages newer than the viewer's lastReadAt, per thread. */
      const unreadCountByThreadId = new Map<string, number>();
      if (threadIds.length > 0) {
        type UnreadRow = { thread_id: string; unread_count: string | number };
        const unreadRows: UnreadRow[] = await this.dataSource.query(
          `
          SELECT
            m.thread_id,
            COUNT(*)::int AS unread_count
          FROM chat_messages m
          INNER JOIN chat_thread_participants p
            ON p.thread_id = m.thread_id
            AND p.user_id = $2
            AND p.deleted_at IS NULL
          WHERE m.deleted_at IS NULL
            AND m.thread_id = ANY($1::uuid[])
            AND m.sender_id <> $2
            AND (p.last_read_at IS NULL OR m.created_at > p.last_read_at)
          GROUP BY m.thread_id
          `,
          [threadIds, userId],
        );
        for (const row of unreadRows) {
          unreadCountByThreadId.set(
            row.thread_id,
            Number(row.unread_count) || 0,
          );
        }
      }

      const senderIds = Array.from(
        new Set(
          Array.from(latestByThreadId.values()).map(
            (latest) => latest.senderId,
          ),
        ),
      );
      const senderUsers =
        senderIds.length > 0
          ? await this.userRepo.find({
              where: { id: In(senderIds) },
              select: { id: true, preferredLanguage: true },
            })
          : [];
      const senderLanguagesById = new Map(
        senderUsers.map((sender) => [sender.id, sender.preferredLanguage]),
      );

      const viewerLanguage = await this.getViewerPreferredLanguage(userId);

      const previewTranslationRequests = Array.from(latestByThreadId.values())
        .filter((latest) =>
          this.chatTranslation.shouldTranslateMessage({
            body: latest.body,
            senderId: latest.senderId,
            viewerId: userId,
            senderLanguage: senderLanguagesById.get(latest.senderId) ?? 'en',
            viewerLanguage,
          }),
        )
        .map((latest) => ({
          text: latest.body,
          from: 'auto' as const,
          to: viewerLanguage,
          fallbackFrom: senderLanguagesById.get(latest.senderId) ?? 'en',
        }));

      const translatedPreviewByKey = await this.chatTranslation.translateMany(
        previewTranslationRequests,
      );

      const items = await Promise.all(
        threads.map(async (thread) => {
          const latest = latestByThreadId.get(thread.id);

          const lastMessagePreview = await (async () => {
            const text = latest?.body?.trim() ?? '';
            if (!text) {
              const attType = latest?.attachmentType ?? null;
              const fileName = latest?.fileName?.trim() ?? '';
              if (attType === AttachmentType.IMAGE) {
                return CHAT_ATTACHMENT_PREVIEW_LABELS[viewerLanguage].photo;
              }
              if (fileName) {
                return fileName;
              }
              if (attType === AttachmentType.DOCUMENT) {
                return CHAT_ATTACHMENT_PREVIEW_LABELS[viewerLanguage].document;
              }
              return null;
            }

            if (
              !latest ||
              !this.chatTranslation.shouldTranslateMessage({
                body: text,
                senderId: latest.senderId,
                viewerId: userId,
                senderLanguage:
                  senderLanguagesById.get(latest.senderId) ?? 'en',
                viewerLanguage,
              })
            ) {
              return text;
            }

            const cacheKey = this.chatTranslation.cacheKey(
              'auto',
              viewerLanguage,
              text,
            );
            return (
              translatedPreviewByKey.get(cacheKey) ??
              (await this.chatTranslation.localizeMessageBodyForViewer({
                body: text,
                senderId: latest.senderId,
                viewerId: userId,
                senderLanguage:
                  senderLanguagesById.get(latest.senderId) ?? 'en',
                viewerLanguage,
              }))
            );
          })();

          let threadTitle = thread.title;

          /**
           * Direct thread title
           */
          if (!threadTitle && thread.threadType === ThreadType.DIRECT) {
            const otherParticipant = thread.participants.find(
              (p) => p.userId !== userId,
            );

            if (otherParticipant?.user) {
              threadTitle = `${otherParticipant.user.firstName} ${otherParticipant.user.lastName}`;
            }
          }

          return {
            id: thread.id,
            threadType: thread.threadType,
            title: threadTitle,
            lastMessageAt: thread.lastMessageAt,
            lastMessagePreview,
            lastMessageSenderId: latest?.senderId ?? null,
            unreadCount: unreadCountByThreadId.get(thread.id) ?? 0,
            createdAt: thread.createdAt,
            participants: thread.participants
              .filter((p) => !p.deletedAt)
              .map((p) => ({
                userId: p.userId,
                joinedAt: p.joinedAt,
                lastReadAt: p.lastReadAt,
                archivedAt: p.archivedAt,
                user: p.user
                  ? {
                      id: p.user.id,
                      firstName: p.user.firstName,
                      lastName: p.user.lastName,
                      email: p.user.email,
                      role: p.user.role
                        ? {
                            id: p.user.role.id,
                            name: p.user.role.name,
                            slug: p.user.role.slug,
                          }
                        : null,
                    }
                  : null,
              })),
          };
        }),
      );

      return {
        items,
        meta: {
          total,
          page,
          limit,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      };
    } catch (error) {
      console.error('Error fetching user chats:', error);
      throw new BadRequestException('Failed to fetch chats');
    }
  }

  async markThreadRead(
    user: AuthTokenPayload,
    threadId: string,
  ): Promise<void> {
    try {
      const userId = user.id;
      const orgId = user.org_id;

      if (!userId || !orgId) {
        throw new UnauthorizedException('Invalid session');
      }

      const thread = await this.dataSource.getRepository(ChatThread).findOne({
        where: {
          id: threadId,
          orgId,
        },
      });

      if (!thread) {
        throw new NotFoundException('Thread not found');
      }

      const result = await this.dataSource
        .createQueryBuilder()
        .update(ChatThreadParticipant)
        .set({
          lastReadAt: new Date(),
        })
        .where('threadId = :threadId', { threadId })
        .andWhere('userId = :userId', { userId })
        .andWhere('deletedAt IS NULL')
        .execute();

      if (!result.affected) {
        throw new NotFoundException('Thread not found');
      }
    } catch (error) {
      console.error('Error marking thread as read:', error);

      if (
        error instanceof UnauthorizedException ||
        error instanceof NotFoundException
      ) {
        throw error;
      }

      throw new BadRequestException('Failed to mark thread as read');
    }
  }

  async sendMessage(
    user: AuthTokenPayload,
    dto: SendMessageDto,
    file?: Express.Multer.File,
  ) {
    try {
      // Handle file upload if provided
      let attachmentData: {
        attachmentUrl: string;
        attachmentType: string;
        attachmentName: string;
        attachmentSize: number;
        mimeType: string;
      } | null = null;
      if (file) {
        attachmentData = await this.uploadAttachment(user, file, dto.threadId);
      }

      // Validate that either message text or attachment is provided
      if (!dto.message?.trim() && !attachmentData) {
        throw new BadRequestException(
          'Either message text or attachment is required',
        );
      }

      const participant = await this.getActiveParticipant(
        dto.threadId,
        user.id!,
      );

      if (!participant) {
        throw new ForbiddenException('You are not part of this conversation');
      }

      // Attachment-only: empty body so clients do not show placeholder text
      const messageBody = dto.message?.trim() ?? '';

      const message = this.messageRepo.create({
        threadId: dto.threadId,
        senderId: user.id,
        body: messageBody,
        createdBy: user.id,
        updatedBy: user.id,
      });

      await this.messageRepo.save(message);

      // Create attachment record if file was uploaded
      if (attachmentData) {
        const attachment = this.attachmentRepo.create({
          messageId: message.id,
          fileUrl: attachmentData.attachmentUrl,
          fileName: attachmentData.attachmentName,
          mimeType: attachmentData.mimeType,
          fileSize: attachmentData.attachmentSize,
          attachmentType:
            attachmentData.attachmentType === 'image'
              ? AttachmentType.IMAGE
              : AttachmentType.DOCUMENT,
          createdBy: user.id,
          updatedBy: user.id,
        });

        await this.attachmentRepo.save(attachment);
      }

      const threadRepo = this.dataSource.getRepository(ChatThread);
      const thread = await threadRepo.findOne({
        where: { id: dto.threadId, deletedAt: IsNull() },
        select: { id: true, title: true },
      });

      const messageCount = await this.messageRepo.count({
        where: { threadId: dto.threadId, deletedAt: IsNull() },
      });

      const autoTitleSource = messageBody
        ? messageBody
        : attachmentData?.attachmentName?.trim() || 'Attachment';

      const threadUpdate: Partial<ChatThread> = {
        lastMessageAt: new Date(),
        updatedAt: new Date(),
        updatedBy: user.id,
      };

      if (messageCount === 1 && thread && !(thread.title?.trim() ?? '')) {
        const autoTitle = truncateSubchatTitle(autoTitleSource);
        if (autoTitle) {
          threadUpdate.title = autoTitle;
        }
      }

      await threadRepo.update(dto.threadId, threadUpdate);

      const full = await this.messageRepo.findOne({
        where: {
          id: message.id,
        },
        relations: ['sender', 'sender.role', 'attachments'],
      });

      await this.emitSavedMessageToParticipants(message.id);

      if (!full) {
        throw new BadRequestException('Message persistence failed');
      }

      const viewerLanguage = await this.getViewerPreferredLanguage(user.id!);
      return this.serializeThreadMessageForViewer(
        full,
        user.id!,
        viewerLanguage,
      );
    } catch (error) {
      if (
        error instanceof ForbiddenException ||
        error instanceof BadRequestException
      ) {
        throw error;
      }

      throw new BadRequestException('Failed to send message');
    }
  }

  async getThreadMessages(
    user: AuthTokenPayload,
    params: {
      threadId: string;
      page: number;
      limit: number;
    },
  ) {
    try {
      const { threadId, page, limit } = params;

      const participant = await this.getActiveParticipant(threadId, user.id!);

      if (!participant) {
        throw new ForbiddenException('You are not part of this conversation');
      }

      const [messages, total] = await this.messageRepo.findAndCount({
        where: {
          threadId,
          deletedAt: IsNull(),
        },
        relations: ['sender', 'sender.role', 'attachments'],
        order: {
          createdAt: 'DESC',
        },
        skip: (page - 1) * limit,
        take: limit,
      });

      const viewerLanguage = await this.getViewerPreferredLanguage(user.id!);
      const items = await this.localizeMessagesForViewer(
        messages,
        user.id!,
        viewerLanguage,
      );

      return {
        items,
        meta: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit),
        },
      };
    } catch (error) {
      console.error('Error fetching thread messages:', error);

      if (error instanceof ForbiddenException) {
        throw error;
      }

      throw new BadRequestException('Failed to fetch messages');
    }
  }

  async deleteMessage(user: AuthTokenPayload, messageId: string) {
    try {
      const message = await this.messageRepo.findOne({
        where: {
          id: messageId,
        },
      });

      if (!message) {
        throw new NotFoundException('Message not found');
      }

      /**
       * Only sender can delete message
       */
      if (message.senderId !== user.id) {
        throw new ForbiddenException(
          'You are not allowed to delete this message',
        );
      }

      await this.removeAttachmentsForMessage(
        messageId,
        this.attachmentRepo,
        user.id,
      );
      await this.messageRepo.softDelete(messageId);
      await this.messageRepo.update(messageId, { deletedBy: user.id });

      return true;
    } catch (error) {
      console.error('Error deleting message:', error);

      if (
        error instanceof NotFoundException ||
        error instanceof ForbiddenException
      ) {
        throw error;
      }

      throw new BadRequestException('Failed to delete message');
    }
  }

  async deleteThread(user: AuthTokenPayload, threadId: string) {
    try {
      this.assertChatAdmin(user);

      const participant = await this.getActiveParticipant(threadId, user.id!);

      if (!participant) {
        throw new ForbiddenException('You are not part of this conversation');
      }

      await this.getThreadForOrg(threadId, user.org_id);

      await this.dataSource.transaction(async (manager) => {
        const messageRepo = manager.getRepository(ChatMessage);
        const attachmentRepo = manager.getRepository(ChatMessageAttachment);

        const activeMessages = await messageRepo.find({
          where: { threadId, deletedAt: IsNull() },
          select: { id: true },
        });
        const messageIds = activeMessages.map((m) => m.id);
        if (messageIds.length > 0) {
          const attachments = await attachmentRepo.find({
            where: { messageId: In(messageIds), deletedAt: IsNull() },
          });
          for (const att of attachments) {
            void this.deleteChatAttachment(att.fileUrl);
            await attachmentRepo.softDelete(att.id);
            await attachmentRepo.update(att.id, { deletedBy: user.id });
          }
        }

        await messageRepo.softDelete({
          threadId,
        });
        await messageRepo.update({ threadId }, { deletedBy: user.id });

        await manager.getRepository(ChatThreadParticipant).softDelete({
          threadId,
        });
        await manager
          .getRepository(ChatThreadParticipant)
          .update({ threadId }, { deletedBy: user.id });

        await manager.getRepository(ChatThread).softDelete(threadId);
        await manager
          .getRepository(ChatThread)
          .update(threadId, { deletedBy: user.id });
      });

      return true;
    } catch (error) {
      console.error('Error deleting thread:', error);

      if (
        error instanceof NotFoundException ||
        error instanceof ForbiddenException
      ) {
        throw error;
      }

      throw new BadRequestException('Failed to delete thread');
    }
  }

  /** Soft-delete every subchat thread that shares the same peer / participant set. */
  async deletePeerConversation(
    user: AuthTokenPayload,
    threadId: string,
  ): Promise<number> {
    const { threads } = await this.getSubchatThreadsForThread(user, threadId);
    if (threads.length === 0) {
      await this.deleteThread(user, threadId);
      return 1;
    }

    let deleted = 0;
    for (const row of threads) {
      await this.deleteThread(user, row.id);
      deleted += 1;
    }
    return deleted;
  }

  async archiveThread(user: AuthTokenPayload, threadId: string): Promise<void> {
    const userId = user.id;
    if (!userId) {
      throw new UnauthorizedException('Invalid session');
    }

    await this.getThreadForOrg(threadId, user.org_id);
    const participant = await this.getActiveParticipant(threadId, userId);
    if (!participant) {
      throw new ForbiddenException('You are not part of this conversation');
    }

    await this.participantRepo.update(
      { threadId, userId },
      {
        archivedAt: new Date(),
        archivedBy: userId,
        updatedBy: userId,
      },
    );
  }

  async unarchiveThread(
    user: AuthTokenPayload,
    threadId: string,
  ): Promise<void> {
    const userId = user.id;
    if (!userId) {
      throw new UnauthorizedException('Invalid session');
    }

    await this.getThreadForOrg(threadId, user.org_id);
    const participant = await this.getActiveParticipant(threadId, userId);
    if (!participant) {
      throw new ForbiddenException('You are not part of this conversation');
    }

    await this.participantRepo.update(
      { threadId, userId },
      {
        archivedAt: null,
        archivedBy: null,
        updatedBy: userId,
      },
    );
  }

  async addThreadParticipants(
    user: AuthTokenPayload,
    threadId: string,
    userIds: string[],
  ): Promise<void> {
    this.assertChatAdmin(user);

    const callerId = user.id;
    const orgId = user.org_id;
    if (!callerId || !orgId) {
      throw new UnauthorizedException('Invalid session');
    }

    const thread = await this.assertRoomThread(threadId, orgId);
    const callerParticipant = await this.getActiveParticipant(
      threadId,
      callerId,
    );
    if (!callerParticipant) {
      throw new ForbiddenException('You are not part of this conversation');
    }

    const uniqueIds = [...new Set(userIds.map((id) => id.trim()))].filter(
      (id) => id && id !== callerId,
    );
    if (uniqueIds.length === 0) {
      throw new BadRequestException('Select at least one user to add');
    }

    const activeRows = await this.participantRepo.find({
      where: { threadId, deletedAt: IsNull() },
      relations: ['user', 'user.role'],
    });
    const activeIds = new Set(activeRows.map((p) => p.userId));
    const toAdd = uniqueIds.filter((id) => !activeIds.has(id));
    if (toAdd.length === 0) {
      throw new BadRequestException('Selected users are already in this group');
    }

    const recipientMemberships = await this.orgUserRepo.count({
      where: {
        orgId,
        userId: In(toAdd),
      },
    });
    if (recipientMemberships !== toAdd.length) {
      throw new BadRequestException(
        'Some users are not members of your organization',
      );
    }

    const activeUsers = await this.userRepo.count({
      where: {
        id: In(toAdd),
        status: UserStatus.ACTIVE,
      },
    });
    if (activeUsers !== toAdd.length) {
      throw new BadRequestException(
        'Some users are inactive and cannot be added',
      );
    }

    const existingRoles: Roles[] = [];
    for (const row of activeRows) {
      const slug = row.user?.role?.slug;
      if (!slug) {
        throw new BadRequestException('Could not resolve participant roles');
      }
      const role = this.chatAccess.parseChatRole(slug);
      if (role === null) {
        throw new BadRequestException(
          'This role is not allowed in organization chat',
        );
      }
      existingRoles.push(role);
    }

    const newRoleMap = await this.loadParticipantRoles(toAdd);
    for (const newUserId of toAdd) {
      const newRole = newRoleMap.get(newUserId)!;
      for (const existingRole of existingRoles) {
        if (
          !this.chatAccess.isPairAllowed(existingRole, newRole, ThreadType.ROOM)
        ) {
          throw new ForbiddenException(
            'You are not allowed to add one or more of these participants',
          );
        }
      }
      existingRoles.push(newRole);
    }

    await this.dataSource.transaction(async (manager) => {
      const participantRepo = manager.getRepository(ChatThreadParticipant);

      for (const targetUserId of toAdd) {
        const existing = await participantRepo.findOne({
          where: { threadId, userId: targetUserId },
          withDeleted: true,
        });

        if (existing?.deletedAt) {
          await participantRepo.recover(existing);
          await participantRepo.update(
            { threadId, userId: targetUserId },
            {
              archivedAt: null,
              archivedBy: null,
              deletedBy: null,
              createdBy: callerId,
              updatedBy: callerId,
            },
          );
        } else if (!existing) {
          await participantRepo.save(
            participantRepo.create({
              threadId,
              userId: targetUserId,
              createdBy: callerId,
              updatedBy: callerId,
            }),
          );
        }
      }

      await manager.getRepository(ChatThread).update(thread.id, {
        updatedBy: callerId,
      });
    });
  }

  async removeThreadParticipant(
    user: AuthTokenPayload,
    threadId: string,
    targetUserId: string,
  ): Promise<void> {
    const callerId = user.id;
    const orgId = user.org_id;
    if (!callerId || !orgId) {
      throw new UnauthorizedException('Invalid session');
    }

    await this.assertRoomThread(threadId, orgId);

    const isSelf = targetUserId === callerId;
    if (!isSelf) {
      this.assertChatAdmin(user);
    }

    const callerParticipant = await this.getActiveParticipant(
      threadId,
      callerId,
    );
    if (!callerParticipant) {
      throw new ForbiddenException('You are not part of this conversation');
    }

    const targetParticipant = await this.getActiveParticipant(
      threadId,
      targetUserId,
    );
    if (!targetParticipant) {
      throw new NotFoundException('Participant not found in this conversation');
    }

    const activeCount = await this.countActiveParticipants(threadId);
    if (activeCount <= 2) {
      throw new BadRequestException(
        'A group conversation must have at least two participants',
      );
    }

    await this.participantRepo.update(
      { threadId, userId: targetUserId },
      {
        deletedBy: callerId,
        archivedAt: null,
        archivedBy: null,
        updatedBy: callerId,
      },
    );
    await this.participantRepo.softDelete({ threadId, userId: targetUserId });
  }

  private async uploadAttachment(
    user: AuthTokenPayload,
    file: Express.Multer.File,
    threadId: string,
  ) {
    try {
      if (!file) {
        throw new BadRequestException('No file uploaded');
      }
      if (!user.org_id) {
        throw new UnauthorizedException('Invalid session');
      }

      // Validate file size (10MB limit)
      const maxSize = 10 * 1024 * 1024; // 10MB
      if (file.size > maxSize) {
        throw new BadRequestException('File size exceeds 10MB limit');
      }

      // Validate file types (keep in sync with frontend `chatAttachmentRules.ts`)
      const allowedTypes = [
        'image/jpeg',
        'image/png',
        'image/gif',
        'image/webp',
        'application/pdf',
        'text/plain',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'text/csv',
        'application/csv',
        'application/vnd.ms-powerpoint',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      ];

      const extensionToMime: Record<string, string> = {
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        png: 'image/png',
        gif: 'image/gif',
        webp: 'image/webp',
        pdf: 'application/pdf',
        txt: 'text/plain',
        doc: 'application/msword',
        docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        xls: 'application/vnd.ms-excel',
        xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        csv: 'text/csv',
        ppt: 'application/vnd.ms-powerpoint',
        pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      };

      let effectiveMime = (file.mimetype || '').trim().toLowerCase();
      if (
        !effectiveMime ||
        effectiveMime === 'application/octet-stream' ||
        !allowedTypes.includes(effectiveMime)
      ) {
        const ext = extname(file.originalname).replace(/^\./, '').toLowerCase();
        const inferred = extensionToMime[ext];
        if (inferred && allowedTypes.includes(inferred)) {
          effectiveMime = inferred;
        }
      }

      if (!allowedTypes.includes(effectiveMime)) {
        throw new BadRequestException('File type not allowed');
      }

      const attachmentUrl = await this.mediaUpload.uploadChatAttachment({
        orgId: user.org_id,
        threadId,
        file,
      });

      const imageTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
      const attachmentType = imageTypes.includes(effectiveMime)
        ? 'image'
        : 'document';

      return {
        attachmentUrl,
        attachmentType,
        attachmentName: file.originalname,
        attachmentSize: file.size,
        mimeType: effectiveMime,
      };
    } catch (error) {
      console.error('Error uploading attachment:', error);

      if (error instanceof BadRequestException) {
        throw error;
      }

      throw new BadRequestException('Failed to upload attachment');
    }
  }

  async getThreadTags(
    user: AuthTokenPayload,
    threadId: string,
  ): Promise<{ tags: SerializedChatThreadTag[] }> {
    const userId = user.id;
    const orgId = user.org_id;
    if (!userId || !orgId) {
      throw new UnauthorizedException('Invalid session');
    }

    await this.getThreadForOrg(threadId, orgId);
    const participant = await this.getActiveParticipant(threadId, userId);
    if (!participant) {
      throw new ForbiddenException('You are not part of this conversation');
    }

    const tagsByThread = await this.resolveTagsForThreads([threadId], orgId);
    return { tags: tagsByThread.get(threadId) ?? [] };
  }

  async updateThreadTags(
    user: AuthTokenPayload,
    threadId: string,
    dto: UpdateChatThreadTagsDto,
  ): Promise<{ tags: SerializedChatThreadTag[] }> {
    const userId = user.id;
    const orgId = user.org_id;
    if (!userId || !orgId) {
      throw new UnauthorizedException('Invalid session');
    }

    await this.getThreadForOrg(threadId, orgId);
    const participant = await this.getActiveParticipant(threadId, userId);
    if (!participant) {
      throw new ForbiddenException('You are not part of this conversation');
    }

    const userIds = dto.userIds ?? [];
    const dspUserIds = dto.dspUserIds ?? [];
    const clientIds = dto.clientIds ?? [];
    const counties = (dto.counties ?? []).map((c) => c.trim()).filter(Boolean);

    await this.assertOrgUserIds(orgId, userIds);
    await this.assertDspUserIds(orgId, dspUserIds);
    await this.assertClientIds(orgId, clientIds);

    const overlap = userIds.filter((id) => dspUserIds.includes(id));
    if (overlap.length > 0) {
      throw new BadRequestException(
        'A user cannot be tagged as both User and DSP',
      );
    }

    await this.assertTagsWithinScope(threadId, orgId, {
      userIds,
      dspUserIds,
      clientIds,
      counties,
    });

    await this.dataSource.transaction(async (manager) => {
      const tagRepo = manager.getRepository(ChatThreadTag);
      await tagRepo.delete({ threadId, orgId });

      const rows: ChatThreadTag[] = [
        ...userIds.map((referenceId) =>
          tagRepo.create({
            threadId,
            orgId,
            tagKind: ChatThreadTagKind.USER,
            referenceId,
          }),
        ),
        ...dspUserIds.map((referenceId) =>
          tagRepo.create({
            threadId,
            orgId,
            tagKind: ChatThreadTagKind.DSP,
            referenceId,
          }),
        ),
        ...clientIds.map((referenceId) =>
          tagRepo.create({
            threadId,
            orgId,
            tagKind: ChatThreadTagKind.CLIENT,
            referenceId,
          }),
        ),
        ...counties.map((referenceId) =>
          tagRepo.create({
            threadId,
            orgId,
            tagKind: ChatThreadTagKind.COUNTY,
            referenceId,
          }),
        ),
      ];

      if (rows.length > 0) {
        await tagRepo.save(rows);
      }
    });

    const tagsByThread = await this.resolveTagsForThreads([threadId], orgId);
    return { tags: tagsByThread.get(threadId) ?? [] };
  }

  async getThreadTagOptions(
    user: AuthTokenPayload,
    threadId: string,
  ): Promise<ChatThreadTagOptions> {
    const userId = user.id;
    const orgId = user.org_id;
    if (!userId || !orgId) {
      throw new UnauthorizedException('Invalid session');
    }

    await this.getThreadForOrg(threadId, orgId);
    const participant = await this.getActiveParticipant(threadId, userId);
    if (!participant) {
      throw new ForbiddenException('You are not part of this conversation');
    }

    const countyOptions = await this.collectCountyTagOptionsForThread(
      threadId,
      orgId,
    );

    const scope = await this.resolveTagScope(threadId, orgId);
    if (!scope.restricted) {
      return {
        restricted: false,
        users: [],
        dsps: [],
        clients: [],
        counties: countyOptions,
      };
    }

    const scopedUserIds = [...scope.userIds, ...scope.dspUserIds];
    const users =
      scopedUserIds.length > 0
        ? await this.userRepo.find({
            where: { id: In(scopedUserIds) },
            select: { id: true, firstName: true, lastName: true, email: true },
          })
        : [];
    const userLabelById = new Map(
      users.map((u) => [
        u.id,
        `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() ||
          u.email?.trim() ||
          u.id,
      ]),
    );

    const patients =
      scope.clientIds.size > 0
        ? await this.patientRepo.find({
            where: { id: In([...scope.clientIds]), orgId, deletedAt: IsNull() },
            select: { id: true, firstName: true, lastName: true },
          })
        : [];

    const toOptions = (ids: Set<string>): ChatThreadTagOption[] =>
      [...ids]
        .filter((id) => userLabelById.has(id))
        .map((id) => ({ value: id, label: userLabelById.get(id)! }))
        .sort((a, b) => a.label.localeCompare(b.label));

    return {
      restricted: true,
      users: toOptions(scope.userIds),
      dsps: toOptions(scope.dspUserIds),
      clients: patients
        .map((p) => ({
          value: p.id,
          label: `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim() || p.id,
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      counties: countyOptions,
    };
  }

  /**
   * Tags are limited to entities associated with the thread's non-backoffice
   * participants (via their linked clients). Threads with only backoffice
   * participants are unrestricted.
   */
  private async resolveTagScope(
    threadId: string,
    orgId: string,
  ): Promise<ChatThreadTagScope> {
    const participants = await this.participantRepo.find({
      where: { threadId, deletedAt: IsNull() },
      relations: { user: { role: true } },
    });

    const scopedByRole = new Map<string, string[]>();
    for (const p of participants) {
      const slug = p.user?.role?.slug?.toUpperCase();
      if (!slug || !TAG_SCOPED_ROLES.has(slug)) continue;
      const bucket = scopedByRole.get(slug) ?? [];
      bucket.push(p.userId);
      scopedByRole.set(slug, bucket);
    }

    if (scopedByRole.size === 0) {
      return { restricted: false };
    }

    const dspParticipantIds = scopedByRole.get(Roles.DSP) ?? [];
    const familyParticipantIds = scopedByRole.get(Roles.FAMILY) ?? [];
    const responsiblePartyIds = scopedByRole.get(Roles.RESPONSIBLE_PARTY) ?? [];
    const careCoordinatorUserIds =
      scopedByRole.get(Roles.CARE_COORDINATOR) ?? [];

    const linkedClientIds = new Set<string>();
    /** Clients attached to non-DSP participants; only their DSPs count as direct DSP attachments. */
    const nonDspLinkedClientIds = new Set<string>();
    const dspParticipantIdSet = new Set(dspParticipantIds);

    const caregiverUserIds = [...dspParticipantIds, ...familyParticipantIds];
    if (caregiverUserIds.length > 0) {
      const links = await this.caregiverPatientRepo.find({
        where: { userId: In(caregiverUserIds) },
        select: { clientId: true, userId: true },
      });
      for (const l of links) {
        linkedClientIds.add(l.clientId);
        if (!dspParticipantIdSet.has(l.userId)) {
          nonDspLinkedClientIds.add(l.clientId);
        }
      }
    }

    if (responsiblePartyIds.length > 0) {
      const links = await this.responsiblePartyPatientRepo.find({
        where: { userId: In(responsiblePartyIds) },
        select: { clientId: true },
      });
      links.forEach((l) => {
        linkedClientIds.add(l.clientId);
        nonDspLinkedClientIds.add(l.clientId);
      });
    }

    if (careCoordinatorUserIds.length > 0) {
      const coordinators = await this.careCoordinatorRepo.find({
        where: { userId: In(careCoordinatorUserIds), orgId },
        select: { id: true },
      });
      if (coordinators.length > 0) {
        const links = await this.careCoordinatorPatientRepo.find({
          where: { careCoordinatorId: In(coordinators.map((c) => c.id)) },
          select: { patientId: true },
        });
        links.forEach((l) => {
          linkedClientIds.add(l.patientId);
          nonDspLinkedClientIds.add(l.patientId);
        });
      }
    }

    const clientIds = new Set<string>();
    if (linkedClientIds.size > 0) {
      const patients = await this.patientRepo.find({
        where: { id: In([...linkedClientIds]), orgId, deletedAt: IsNull() },
        select: { id: true },
      });
      patients.forEach((p) => clientIds.add(p.id));
    }

    const dspUserIds = new Set<string>(dspParticipantIds);
    const userIds = new Set<string>([
      ...familyParticipantIds,
      ...responsiblePartyIds,
      ...careCoordinatorUserIds,
    ]);

    if (clientIds.size > 0) {
      const clientIdList = [...clientIds];

      const caregiverLinks = await this.caregiverPatientRepo.find({
        where: { clientId: In(clientIdList) },
        relations: { dsp: { role: true } },
      });
      for (const link of caregiverLinks) {
        const slug = link.dsp?.role?.slug?.toUpperCase();
        if (slug === (Roles.DSP as string)) {
          if (nonDspLinkedClientIds.has(link.clientId)) {
            dspUserIds.add(link.userId);
          }
        } else if (slug === (Roles.FAMILY as string)) {
          userIds.add(link.userId);
        }
      }

      const responsibleLinks = await this.responsiblePartyPatientRepo.find({
        where: { clientId: In(clientIdList) },
        select: { userId: true },
      });
      responsibleLinks.forEach((l) => userIds.add(l.userId));

      const coordinatorLinks = await this.careCoordinatorPatientRepo.find({
        where: { patientId: In(clientIdList) },
        relations: { careCoordinator: true },
      });
      for (const link of coordinatorLinks) {
        const coordinatorUserId = link.careCoordinator?.userId;
        if (coordinatorUserId) userIds.add(coordinatorUserId);
      }
    }

    const candidateIds = [...new Set([...userIds, ...dspUserIds])];
    const orgMembers =
      candidateIds.length > 0
        ? await this.orgUserRepo.find({
            where: { orgId, userId: In(candidateIds) },
            select: { userId: true },
          })
        : [];
    const orgMemberIds = new Set(orgMembers.map((m) => m.userId));

    const scopedUserIds = [...userIds].filter(
      (id) => orgMemberIds.has(id) && !dspUserIds.has(id),
    );
    const scopedDspUserIds = [...dspUserIds].filter((id) =>
      orgMemberIds.has(id),
    );

    const counties = await this.collectCountyNamesForUserIds([
      ...scopedUserIds,
      ...scopedDspUserIds,
    ]);
    await this.appendLinkedClientCounties(counties, clientIds, orgId);

    return {
      restricted: true,
      userIds: new Set(scopedUserIds),
      dspUserIds: new Set(scopedDspUserIds),
      clientIds,
      counties,
    };
  }

  private async assertTagsWithinScope(
    threadId: string,
    orgId: string,
    requested: {
      userIds: string[];
      dspUserIds: string[];
      clientIds: string[];
      counties: string[];
    },
  ): Promise<void> {
    const scope = await this.resolveTagScope(threadId, orgId);
    if (!scope.restricted) return;

    const existing = await this.threadTagRepo.find({
      where: { threadId, orgId },
      select: { tagKind: true, referenceId: true },
    });
    const existingKeys = new Set(
      existing.map((row) => `${row.tagKind}:${row.referenceId}`),
    );

    const isAllowed = (
      kind: ChatThreadTagKind,
      allowed: Set<string>,
      id: string,
    ) => allowed.has(id) || existingKeys.has(`${kind}:${id}`);

    const outOfScope =
      requested.userIds.some(
        (id) => !isAllowed(ChatThreadTagKind.USER, scope.userIds, id),
      ) ||
      requested.dspUserIds.some(
        (id) => !isAllowed(ChatThreadTagKind.DSP, scope.dspUserIds, id),
      ) ||
      requested.clientIds.some(
        (id) => !isAllowed(ChatThreadTagKind.CLIENT, scope.clientIds, id),
      ) ||
      requested.counties.some(
        (county) =>
          !isAllowed(ChatThreadTagKind.COUNTY, scope.counties, county),
      );

    if (outOfScope) {
      throw new ForbiddenException(
        'One or more tags are not associated with this conversation',
      );
    }
  }

  private async assertOrgUserIds(
    orgId: string,
    userIds: string[],
  ): Promise<void> {
    if (userIds.length === 0) return;

    const rows = await this.orgUserRepo.find({
      where: { orgId, userId: In(userIds) },
      select: { userId: true },
    });
    const found = new Set(rows.map((r) => r.userId));
    const missing = userIds.filter((id) => !found.has(id));
    if (missing.length > 0) {
      throw new BadRequestException(
        'One or more users are not in organization',
      );
    }
  }

  private async assertDspUserIds(
    orgId: string,
    dspUserIds: string[],
  ): Promise<void> {
    if (dspUserIds.length === 0) return;

    await this.assertOrgUserIds(orgId, dspUserIds);

    const users = await this.userRepo.find({
      where: { id: In(dspUserIds) },
      relations: { role: true },
      select: {
        id: true,
        role: { id: true, slug: true },
      },
    });

    const invalid = dspUserIds.filter((id) => {
      const user = users.find((u) => u.id === id);
      return (
        !user?.role?.slug ||
        user.role.slug.toUpperCase() !== (Roles.DSP as string)
      );
    });

    if (invalid.length > 0) {
      throw new BadRequestException('One or more DSP tags are invalid');
    }
  }

  private async assertClientIds(
    orgId: string,
    clientIds: string[],
  ): Promise<void> {
    if (clientIds.length === 0) return;

    const rows = await this.patientRepo.find({
      where: { id: In(clientIds), orgId, deletedAt: IsNull() },
      select: { id: true },
    });
    const found = new Set(rows.map((r) => r.id));
    const missing = clientIds.filter((id) => !found.has(id));
    if (missing.length > 0) {
      throw new BadRequestException('One or more clients are invalid');
    }
  }

  private async resolveTagsForThreads(
    threadIds: string[],
    orgId: string,
  ): Promise<Map<string, SerializedChatThreadTag[]>> {
    const result = new Map<string, SerializedChatThreadTag[]>();
    if (threadIds.length === 0) return result;

    const tagRows = await this.threadTagRepo.find({
      where: { threadId: In(threadIds), orgId },
    });

    if (tagRows.length === 0) {
      for (const id of threadIds) {
        result.set(id, []);
      }
      return result;
    }

    const userIds = new Set<string>();
    const clientIds = new Set<string>();
    const tagsByThread = new Map<string, ChatThreadTag[]>();

    for (const row of tagRows) {
      const bucket = tagsByThread.get(row.threadId) ?? [];
      bucket.push(row);
      tagsByThread.set(row.threadId, bucket);

      if (
        row.tagKind === ChatThreadTagKind.USER ||
        row.tagKind === ChatThreadTagKind.DSP
      ) {
        userIds.add(row.referenceId);
      } else if (row.tagKind === ChatThreadTagKind.CLIENT) {
        clientIds.add(row.referenceId);
      }
    }

    const users =
      userIds.size > 0
        ? await this.userRepo.find({
            where: { id: In([...userIds]) },
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
            },
          })
        : [];

    const userLabelById = new Map(
      users.map((u) => {
        const name =
          `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() ||
          u.email?.trim() ||
          u.id;
        return [u.id, name] as const;
      }),
    );

    const patients =
      clientIds.size > 0
        ? await this.patientRepo.find({
            where: { id: In([...clientIds]), orgId, deletedAt: IsNull() },
            select: { id: true, firstName: true, lastName: true },
          })
        : [];

    const clientLabelById = new Map(
      patients.map((p) => {
        const name = `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim() || p.id;
        return [p.id, name] as const;
      }),
    );

    for (const threadId of threadIds) {
      const rows = tagsByThread.get(threadId) ?? [];
      const serialized = rows.map((row) => {
        if (row.tagKind === ChatThreadTagKind.COUNTY) {
          return {
            kind: row.tagKind,
            id: row.referenceId,
            label: row.referenceId,
          };
        }
        if (row.tagKind === ChatThreadTagKind.CLIENT) {
          return {
            kind: row.tagKind,
            id: row.referenceId,
            label: clientLabelById.get(row.referenceId) ?? row.referenceId,
          };
        }
        return {
          kind: row.tagKind,
          id: row.referenceId,
          label: userLabelById.get(row.referenceId) ?? row.referenceId,
        };
      });
      result.set(threadId, serialized);
    }

    return result;
  }
}
