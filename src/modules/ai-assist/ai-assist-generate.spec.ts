import { BadRequestException } from '@nestjs/common';
import { SHIFT_STATUS } from '@common/constants';
import { AiAssistService } from './ai-assist.service';
import {
  AiSuggestionStatus,
  AiSuggestionType,
} from './entities/ai-suggestion.entity';

/**
 * Unit tests for background AI Assist summary and incident generation.
 */
describe('AiAssistService.generateForShift — one summary per shift', () => {
  let service: AiAssistService;

  let suggestionRepo: Record<string, jest.Mock>;
  let eventRepo: Record<string, jest.Mock>;
  let visitRepo: Record<string, jest.Mock>;
  let carePlanItemRepo: Record<string, jest.Mock>;
  let shiftSummaryClient: Record<string, jest.Mock>;
  let incidentCreationService: Record<string, jest.Mock>;

  const summaryResponse = {
    data: {
      summary: '<p>Shift summary</p>',
      fields: { client_name: 'Jane Doe' },
      usage: { total_tokens: 42 },
    },
    requestId: 'req-1',
  };

  beforeEach(() => {
    suggestionRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation((v: unknown) => v),
      save: jest
        .fn()
        .mockImplementation((s: Record<string, unknown>) =>
          Promise.resolve({ ...s, id: 'sug-new' }),
        ),
    };
    eventRepo = {
      create: jest.fn().mockImplementation((v: unknown) => v),
      save: jest.fn().mockResolvedValue({}),
    };
    visitRepo = {
      findOne: jest.fn().mockResolvedValue({
        id: 'visit-1',
        orgId: 'org-1',
        status: SHIFT_STATUS.COMPLETED,
      }),
      update: jest.fn().mockResolvedValue({}),
    };
    carePlanItemRepo = { find: jest.fn().mockResolvedValue([]) };
    shiftSummaryClient = {
      generateAiAssistShiftSummary: jest
        .fn()
        .mockResolvedValue(summaryResponse),
      detectIncident: jest.fn().mockResolvedValue({
        data: { incident_detected: false },
        requestId: 'incident-req',
      }),
    };
    incidentCreationService = {
      raiseIncidentIfNeeded: jest.fn().mockResolvedValue(undefined),
    };

    service = new AiAssistService(
      suggestionRepo as never,
      eventRepo as never,
      visitRepo as never,
      {} as never, // userRepo
      {} as never, // roleRepo
      carePlanItemRepo as never,
      {} as never, // snapshotRepo
      {} as never, // shiftEvidenceRepo
      {} as never, // actionItemRepo
      shiftSummaryClient as never,
      incidentCreationService as never,
      {} as never, // visitService
    );
  });

  it('creates one summary-only suggestion and runs incident detection', async () => {
    const result = await service.generateForShift('visit-1', 'org-1', 'user-1');

    expect(suggestionRepo.save).toHaveBeenCalledTimes(1);
    expect(suggestionRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        visitId: 'visit-1',
        shiftCarePlanItemId: null,
        suggestionType: AiSuggestionType.SHIFT_SUMMARY,
        status: AiSuggestionStatus.AWAITING_REVIEW,
        itemTypeLabel: 'Shift Summary',
        suggestionText: '<p>Shift summary</p>',
        carePlanCoverage: null,
      }),
    );
    expect(shiftSummaryClient.detectIncident).toHaveBeenCalledWith('visit-1', {
      orgId: 'org-1',
      userId: 'user-1',
    });
    expect(result.data).toEqual(
      expect.objectContaining({
        created: 1,
        suggestions: ['sug-new'],
      }),
    );
  });

  it('persists and raises a detected incident in the background', async () => {
    shiftSummaryClient.detectIncident.mockResolvedValue({
      data: {
        incident_detected: true,
        incident_severity: 'HIGH',
        confidence: 0.9,
        incident_type: ['Fall'],
        incident_summary: 'Client fell.',
        summary: 'Client fell.',
        recommended_admin_review: true,
        suggested_next_step: 'Review now.',
      },
    });
    await service.generateForShift('visit-1', 'org-1', 'user-1');

    expect(visitRepo.update).toHaveBeenCalledWith(
      'visit-1',
      expect.objectContaining({
        aiIncidentDetected: true,
      }),
    );
    expect(incidentCreationService.raiseIncidentIfNeeded).toHaveBeenCalledWith(
      expect.objectContaining({ dspConfirmed: false }),
    );
  });

  it('is a no-op when a visit-level suggestion already exists', async () => {
    suggestionRepo.findOne.mockResolvedValue({ id: 'sug-existing' });

    const result = await service.generateForShift('visit-1', 'org-1', 'user-1');

    expect(
      shiftSummaryClient.generateAiAssistShiftSummary,
    ).not.toHaveBeenCalled();
    expect(suggestionRepo.save).not.toHaveBeenCalled();
    expect(result.data).toEqual(
      expect.objectContaining({ created: 0, suggestions: ['sug-existing'] }),
    );
  });

  it('resolves to the winning row when a concurrent insert wins the race', async () => {
    suggestionRepo.save.mockRejectedValue({ code: '23505' });
    suggestionRepo.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'sug-winner' });

    const result = await service.generateForShift('visit-1', 'org-1', 'user-1');

    expect(result.data).toEqual(
      expect.objectContaining({ created: 0, suggestions: ['sug-winner'] }),
    );
    expect(eventRepo.save).not.toHaveBeenCalled();
  });

  it('rejects shifts that are neither completed nor in review', async () => {
    visitRepo.findOne.mockResolvedValue({
      id: 'visit-1',
      orgId: 'org-1',
      status: SHIFT_STATUS.RUNNING,
    });

    await expect(
      service.generateForShift('visit-1', 'org-1', 'user-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(
      shiftSummaryClient.generateAiAssistShiftSummary,
    ).not.toHaveBeenCalled();
  });
});
