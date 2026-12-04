import {
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Roles } from '@common/constants';
import {
  AiNoteReviewService,
  buildAiNoteReviewResult,
} from './ai-note-review.service';

const VISIT_ID = '11111111-1111-4111-8111-111111111111';

describe('buildAiNoteReviewResult', () => {
  it('returns the rewrite as an optional suggestion and keeps the original', () => {
    const result = buildAiNoteReviewResult(
      'client eat lunch good',
      ' Client ate lunch well. ',
    );
    expect(result).toEqual({
      originalNotes: 'client eat lunch good',
      suggestion: 'Client ate lunch well.',
      hasSuggestion: true,
    });
  });

  it('returns no suggestion when the rewrite is empty or identical', () => {
    const empty = buildAiNoteReviewResult('Fine note.', '');
    const missing = buildAiNoteReviewResult('Fine note.', null);
    const same = buildAiNoteReviewResult('Fine  note.', ' Fine note. ');
    expect(empty.suggestion).toBeNull();
    expect(missing.hasSuggestion).toBe(false);
    expect(same.suggestion).toBeNull();
  });
});

describe('AiNoteReviewService', () => {
  const visitRepository = { findOne: jest.fn(), update: jest.fn() };
  const shiftSummaryClient = { rephraseText: jest.fn() };
  const service = new AiNoteReviewService(
    visitRepository as never,
    shiftSummaryClient as never,
  );
  const dsp = { id: 'dsp-1', org_id: 'org-1', role: Roles.DSP };

  beforeEach(() => {
    jest.clearAllMocks();
    visitRepository.findOne.mockResolvedValue({
      id: VISIT_ID,
      orgId: 'org-1',
      dspId: 'dsp-1',
    });
  });

  it('returns the suggestion without modifying the visit', async () => {
    shiftSummaryClient.rephraseText.mockResolvedValue({
      data: {
        original_text: 'client eat lunch',
        rephrased_text: 'The client ate lunch.',
      },
      requestId: null,
    });

    const result = await service.reviewNote(VISIT_ID, 'client eat lunch', dsp);

    expect(shiftSummaryClient.rephraseText).toHaveBeenCalledWith(
      'client eat lunch',
      { orgId: 'org-1', userId: 'dsp-1' },
    );
    expect(result.suggestion).toBe('The client ate lunch.');
    expect(result.originalNotes).toBe('client eat lunch');
    expect(visitRepository.update).not.toHaveBeenCalled();
  });

  it('returns an empty result for blank notes without calling the AI', async () => {
    const result = await service.reviewNote(VISIT_ID, '   ', dsp);
    expect(result.hasSuggestion).toBe(false);
    expect(shiftSummaryClient.rephraseText).not.toHaveBeenCalled();
  });

  it('maps AI failures to a friendly 503', async () => {
    shiftSummaryClient.rephraseText.mockRejectedValue(new Error('boom'));
    const review = service.reviewNote(VISIT_ID, 'some note', dsp);
    await expect(review).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(visitRepository.update).not.toHaveBeenCalled();
  });

  it('rejects DSPs reviewing someone else’s shift', async () => {
    visitRepository.findOne.mockResolvedValue({
      id: VISIT_ID,
      orgId: 'org-1',
      dspId: 'other-dsp',
    });
    const review = service.reviewNote(VISIT_ID, 'note', dsp);
    await expect(review).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects shifts from another org and unknown shifts', async () => {
    visitRepository.findOne.mockResolvedValueOnce({
      id: VISIT_ID,
      orgId: 'org-2',
      dspId: 'dsp-1',
    });
    const otherOrg = service.reviewNote(VISIT_ID, 'note', dsp);
    await expect(otherOrg).rejects.toBeInstanceOf(ForbiddenException);

    visitRepository.findOne.mockResolvedValueOnce(null);
    const missing = service.reviewNote(VISIT_ID, 'note', dsp);
    await expect(missing).rejects.toBeInstanceOf(NotFoundException);

    const badId = service.reviewNote('not-a-uuid', 'note', dsp);
    await expect(badId).rejects.toBeInstanceOf(NotFoundException);
  });
});
