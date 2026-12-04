import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import {
  AI_ANALYTICS_MAX_PAGE_MESSAGES,
  AI_ANALYTICS_MAX_TURNS,
  AI_ANALYTICS_SESSION_TTL_MS,
} from './ai-analytics.constants';
import {
  AiAnalyticsChatTurn,
  AiAnalyticsPageMessage,
  AiAnalyticsSession,
} from './entities/ai-analytics-session.entity';

@Injectable()
export class AiAnalyticsSessionService {
  constructor(
    @InjectRepository(AiAnalyticsSession)
    private readonly sessionRepository: Repository<AiAnalyticsSession>,
  ) {}

  private sessionExpiry(): Date {
    return new Date(Date.now() + AI_ANALYTICS_SESSION_TTL_MS);
  }

  private normalizeConversationId(conversationId?: string | null): string {
    return (conversationId || 'default').trim() || 'default';
  }

  async loadChatSession(
    orgId: string,
    userId: string,
    conversationId?: string | null,
  ): Promise<AiAnalyticsChatTurn[]> {
    const session = await this.findValidSession(orgId, userId, conversationId);
    return session?.messages ?? [];
  }

  async loadPageContext(
    orgId: string,
    userId: string,
    conversationId?: string | null,
  ): Promise<AiAnalyticsPageMessage[]> {
    const session = await this.findValidSession(orgId, userId, conversationId);
    return session?.pageContext ?? [];
  }

  async appendChatTurns(
    orgId: string,
    userId: string,
    conversationId: string | null | undefined,
    turns: AiAnalyticsChatTurn[],
  ): Promise<void> {
    if (!turns.length) return;
    const convId = this.normalizeConversationId(conversationId);
    let session = await this.findValidSession(orgId, userId, convId);
    if (!session) {
      session = this.sessionRepository.create({
        orgId,
        userId,
        conversationId: convId,
        messages: [],
        pageContext: [],
        expiresAt: this.sessionExpiry(),
      });
    }
    session.messages = [...(session.messages ?? []), ...turns].slice(
      -AI_ANALYTICS_MAX_TURNS,
    );
    session.expiresAt = this.sessionExpiry();
    await this.sessionRepository.save(session);
  }

  async appendPageMessage(
    orgId: string,
    userId: string,
    conversationId: string | null | undefined,
    message: AiAnalyticsPageMessage,
  ): Promise<void> {
    const convId = this.normalizeConversationId(conversationId);
    let session = await this.findValidSession(orgId, userId, convId);
    if (!session) {
      session = this.sessionRepository.create({
        orgId,
        userId,
        conversationId: convId,
        messages: [],
        pageContext: [],
        expiresAt: this.sessionExpiry(),
      });
    }
    session.pageContext = [...(session.pageContext ?? []), message].slice(
      -AI_ANALYTICS_MAX_PAGE_MESSAGES,
    );
    session.expiresAt = this.sessionExpiry();
    await this.sessionRepository.save(session);
  }

  async clearUserSessions(orgId: string, userId: string): Promise<number> {
    const result = await this.sessionRepository.delete({ orgId, userId });
    return result.affected ?? 0;
  }

  private async findValidSession(
    orgId: string,
    userId: string,
    conversationId?: string | null,
  ): Promise<AiAnalyticsSession | null> {
    const convId = this.normalizeConversationId(conversationId);
    const session = await this.sessionRepository.findOne({
      where: { orgId, userId, conversationId: convId },
    });
    if (!session) return null;
    if (session.expiresAt.getTime() <= Date.now()) {
      await this.sessionRepository.delete({ id: session.id });
      return null;
    }
    return session;
  }

  /** Best-effort cleanup of expired rows. */
  async purgeExpired(): Promise<void> {
    await this.sessionRepository.delete({
      expiresAt: LessThan(new Date()),
    });
  }
}
