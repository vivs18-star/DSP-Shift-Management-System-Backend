import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Roles } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import { ShiftSummaryClient } from '@modules/ai-assist/shift-summary.client';
import { isUuidSegment } from '@modules/files/upload-destination.util';
import { Visit } from './entities/visit.entity';
import type { AiNoteReviewResult } from './dto/ai-note-review.dto';

const normalizeForCompare = (text: string): string =>
  text.replace(/\s+/g, ' ').trim();

/**
 * Builds the grammar & clarity review result. The original note is returned
 * untouched; the rewrite is only a suggestion (null when it adds nothing).
 */
export function buildAiNoteReviewResult(
  originalNotes: string,
  rephrased: string | null | undefined,
): AiNoteReviewResult {
  const candidate = typeof rephrased === 'string' ? rephrased.trim() : '';
  const unchanged =
    normalizeForCompare(candidate) === normalizeForCompare(originalNotes);
  const suggestion = candidate && !unchanged ? candidate : null;
  return {
    originalNotes,
    suggestion,
    hasSuggestion: suggestion !== null,
  };
}

/**
 * AI grammar & clarity review for a DSP shift note. Read-only: it never
 * writes to the visit, so the DSP keeps full ownership of the submitted note.
 */
@Injectable()
export class AiNoteReviewService {
  private readonly logger = new Logger(AiNoteReviewService.name);

  constructor(
    @InjectRepository(Visit)
    private readonly visitRepository: Repository<Visit>,
    private readonly shiftSummaryClient: ShiftSummaryClient,
  ) {}

  async reviewNote(
    visitId: string,
    notes: string,
    actor: AuthTokenPayload,
  ): Promise<AiNoteReviewResult> {
    if (!isUuidSegment(visitId)) {
      throw new NotFoundException('Shift not found');
    }
    const orgId = actor?.org_id;
    const visit = await this.visitRepository.findOne({
      where: { id: visitId, deletedAt: IsNull() },
      select: ['id', 'orgId', 'dspId'],
    });
    if (!visit) {
      throw new NotFoundException('Shift not found');
    }
    if (!orgId || visit.orgId !== orgId) {
      throw new ForbiddenException('Not authorized for this shift.');
    }
    if (actor?.role === Roles.DSP && visit.dspId !== actor.id) {
      throw new ForbiddenException('Not your shift.');
    }

    const originalNotes = notes;
    const trimmed = notes.trim();
    if (!trimmed) {
      return buildAiNoteReviewResult(originalNotes, null);
    }

    try {
      const { data } = await this.shiftSummaryClient.rephraseText(trimmed, {
        orgId,
        userId: actor.id,
      });
      return buildAiNoteReviewResult(originalNotes, data?.rephrased_text);
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(`AI note review failed (${visitId}): ${reason}`);
      throw new ServiceUnavailableException(
        'Unable to generate suggestions at this time. Please try again later.',
      );
    }
  }
}
