import { NestFactory } from '@nestjs/core';
import { getRepositoryToken } from '@nestjs/typeorm';
import { IsNull, Not, Repository } from 'typeorm';

import { AppModule } from '../app.module';
import { ChatMessage } from '../modules/chat/entities/chat-message.entity';
import {
  ChatThread,
  ThreadType,
} from '../modules/chat/entities/chat-thread.entity';
import { ChatThreadParticipant } from '../modules/chat/entities/chat-thread-participant.entity';

type ThreadRow = {
  id: string;
  title: string | null;
  threadType: ThreadType;
  lastMessageAt: Date | null;
  createdAt: Date;
  deletedAt: Date | null;
  activeParticipants: number;
  archivedParticipants: number;
  activeMessages: number;
};

function formatDate(value: Date | null | undefined): string {
  return value ? value.toISOString() : '—';
}

function printThreadRows(label: string, rows: ThreadRow[]): void {
  console.log(`\n${label} (${rows.length})`);
  if (rows.length === 0) {
    console.log('  (none)');
    return;
  }

  for (const row of rows) {
    const status = row.deletedAt ? 'soft-deleted' : 'active';
    const kind = row.threadType === ThreadType.ROOM ? 'group' : 'direct';
    console.log(
      `  - [${kind}] ${row.title?.trim() || '(untitled)'} (${row.id})`,
    );
    console.log(
      `      status=${status} | participants=${row.activeParticipants} | archived=${row.archivedParticipants} | messages=${row.activeMessages}`,
    );
    console.log(
      `      created=${formatDate(row.createdAt)} | last_message=${formatDate(row.lastMessageAt)}`,
    );
  }
}

async function buildThreadRows(
  threadRepo: Repository<ChatThread>,
  participantRepo: Repository<ChatThreadParticipant>,
  messageRepo: Repository<ChatMessage>,
  options: { includeDeleted: boolean; threadType?: ThreadType },
): Promise<ThreadRow[]> {
  const threads = await threadRepo.find({
    where: {
      ...(options.threadType ? { threadType: options.threadType } : {}),
      ...(options.includeDeleted ? {} : { deletedAt: IsNull() }),
    },
    withDeleted: options.includeDeleted,
    order: { lastMessageAt: 'DESC', createdAt: 'DESC' },
  });

  const rows: ThreadRow[] = [];

  for (const thread of threads) {
    const [activeParticipants, archivedParticipants, activeMessages] =
      await Promise.all([
        participantRepo.count({
          where: { threadId: thread.id, deletedAt: IsNull() },
        }),
        participantRepo.count({
          where: {
            threadId: thread.id,
            deletedAt: IsNull(),
            archivedAt: Not(IsNull()),
          },
        }),
        messageRepo.count({
          where: { threadId: thread.id, deletedAt: IsNull() },
        }),
      ]);

    rows.push({
      id: thread.id,
      title: thread.title,
      threadType: thread.threadType,
      lastMessageAt: thread.lastMessageAt,
      createdAt: thread.createdAt,
      deletedAt: thread.deletedAt,
      activeParticipants,
      archivedParticipants,
      activeMessages,
    });
  }

  return rows;
}

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });

  try {
    const threadRepo = app.get<Repository<ChatThread>>(
      getRepositoryToken(ChatThread),
    );
    const participantRepo = app.get<Repository<ChatThreadParticipant>>(
      getRepositoryToken(ChatThreadParticipant),
    );
    const messageRepo = app.get<Repository<ChatMessage>>(
      getRepositoryToken(ChatMessage),
    );

    const [
      activeThreads,
      deletedThreads,
      activeMessages,
      deletedMessages,
      activeParticipants,
      archivedParticipants,
    ] = await Promise.all([
      threadRepo.count({ where: { deletedAt: IsNull() } }),
      threadRepo.count({
        where: { deletedAt: Not(IsNull()) },
        withDeleted: true,
      }),
      messageRepo.count({ where: { deletedAt: IsNull() } }),
      messageRepo.count({
        where: { deletedAt: Not(IsNull()) },
        withDeleted: true,
      }),
      participantRepo.count({ where: { deletedAt: IsNull() } }),
      participantRepo.count({
        where: { deletedAt: IsNull(), archivedAt: Not(IsNull()) },
      }),
    ]);

    const activeGroupThreads = await buildThreadRows(
      threadRepo,
      participantRepo,
      messageRepo,
      { includeDeleted: false, threadType: ThreadType.ROOM },
    );
    const deletedGroupThreads = await buildThreadRows(
      threadRepo,
      participantRepo,
      messageRepo,
      { includeDeleted: true, threadType: ThreadType.ROOM },
    ).then((rows) => rows.filter((row) => row.deletedAt));

    console.log('Chat data verification (read-only)');
    console.log('==================================');
    console.log(`Active threads:        ${activeThreads}`);
    console.log(`Soft-deleted threads:  ${deletedThreads}`);
    console.log(`Active messages:       ${activeMessages}`);
    console.log(`Soft-deleted messages: ${deletedMessages}`);
    console.log(`Active participants:   ${activeParticipants}`);
    console.log(`Archived participants: ${archivedParticipants}`);

    printThreadRows('Active group threads', activeGroupThreads);
    printThreadRows('Soft-deleted group threads', deletedGroupThreads);

    console.log('\nNotes:');
    console.log('  - Dev server startup does not delete chat data.');
    console.log(
      '  - Archived threads stay in DB; check the Archived tab in the app.',
    );
    console.log(
      '  - Soft-deleted threads/messages remain in DB with deleted_at set.',
    );
  } finally {
    await app.close();
  }
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
