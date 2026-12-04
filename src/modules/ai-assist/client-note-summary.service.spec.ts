import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  CLIENT_NOTE_SUMMARY_DEFAULT_TIME_ZONE,
  ClientNoteSummaryService,
} from './client-note-summary.service';
import {
  ClientNoteDetailDto,
  ClientNotePeriodDto,
  ClientNoteSourceDto,
  ClientNoteSummaryDto,
} from './dto/client-note-summary.dto';

describe('ClientNoteSummaryService', () => {
  const dto: ClientNoteSummaryDto = {
    clientId: '11111111-1111-1111-1111-111111111111',
    startDate: '2026-08-01',
    endDate: '2026-08-21',
    period: ClientNotePeriodDto.WEEKLY,
    detail: ClientNoteDetailDto.QUICK,
  };

  const patientRepo = {
    findOne: jest.fn(),
  };
  const shiftSummaryClient = {
    summarizeClientNotes: jest.fn(),
  };

  const service = new ClientNoteSummaryService(
    patientRepo as never,
    shiftSummaryClient as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    patientRepo.findOne.mockResolvedValue({ id: dto.clientId });
    shiftSummaryClient.summarizeClientNotes.mockResolvedValue({
      data: {
        periods: [
          {
            label: 'Aug 17 – 23, 2026',
            start: '2026-08-17',
            end: '2026-08-23',
            shift_count: 2,
            summary: 'Stable week.',
          },
        ],
      },
      requestId: 'req-1',
    });
  });

  it('forwards shift note summaries after verifying the client belongs to the org', async () => {
    const result = await service.summarize(
      dto,
      'shift_notes',
      'org-1',
      'user-1',
    );

    expect(patientRepo.findOne).toHaveBeenCalledWith({
      where: { id: dto.clientId, orgId: 'org-1' },
      select: ['id'],
    });
    expect(shiftSummaryClient.summarizeClientNotes).toHaveBeenCalledWith(
      expect.objectContaining({
        client_id: dto.clientId,
        source: 'shift_notes',
        sources: ['shift_notes'],
        period: 'weekly',
        detail: 'quick',
      }),
      { orgId: 'org-1', userId: 'user-1' },
    );
    expect(result.message).toBe('Client notes summarized');
    expect(result.data.periods).toHaveLength(1);
  });

  it('forwards monthly and full-range grouping', async () => {
    await service.summarize(
      { ...dto, period: ClientNotePeriodDto.MONTHLY },
      'shift_notes',
      'org-1',
      'user-1',
    );
    expect(shiftSummaryClient.summarizeClientNotes).toHaveBeenCalledWith(
      expect.objectContaining({ period: 'monthly' }),
      expect.any(Object),
    );

    await service.summarize(
      { ...dto, period: ClientNotePeriodDto.RANGE },
      'shift_notes',
      'org-1',
      'user-1',
    );
    expect(shiftSummaryClient.summarizeClientNotes).toHaveBeenCalledWith(
      expect.objectContaining({ period: 'range' }),
      expect.any(Object),
    );
  });

  it('forwards goal comment summaries', async () => {
    await service.summarize(dto, 'goal_comments', 'org-1', 'user-1');
    expect(shiftSummaryClient.summarizeClientNotes).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'goal_comments' }),
      expect.any(Object),
    );
  });

  it('maps selected sources to the shift AI source', () => {
    expect(service.resolveSources([ClientNoteSourceDto.SHIFT_NOTES])).toBe(
      'shift_notes',
    );
    expect(service.resolveSources([ClientNoteSourceDto.GOAL_COMMENTS])).toBe(
      'goal_comments',
    );
    expect(
      service.resolveSources([
        ClientNoteSourceDto.SHIFT_NOTES,
        ClientNoteSourceDto.GOAL_COMMENTS,
      ]),
    ).toBe('shift_notes_and_goal_comments');
  });

  it('forwards combined summaries when both sources are selected', async () => {
    await service.summarizeWithSources(
      {
        ...dto,
        sources: [
          ClientNoteSourceDto.SHIFT_NOTES,
          ClientNoteSourceDto.GOAL_COMMENTS,
        ],
      },
      'org-1',
      'user-1',
    );
    expect(shiftSummaryClient.summarizeClientNotes).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'shift_notes_and_goal_comments',
        sources: ['shift_notes', 'goal_comments'],
      }),
      expect.any(Object),
    );
  });

  it('forwards chat sources for tagged subchat summaries', async () => {
    await service.summarizeWithSources(
      {
        ...dto,
        sources: [ClientNoteSourceDto.CHAT_MESSAGES],
      },
      'org-1',
      'user-1',
    );
    expect(shiftSummaryClient.summarizeClientNotes).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'chat_messages',
        sources: ['chat_messages'],
      }),
      expect.any(Object),
    );
  });

  it('MED-BUG-34: sends the org time zone so note dates are not labeled in UTC', async () => {
    await service.summarize(dto, 'shift_notes', 'org-1', 'user-1');
    expect(shiftSummaryClient.summarizeClientNotes).toHaveBeenCalledWith(
      expect.objectContaining({
        timezone: CLIENT_NOTE_SUMMARY_DEFAULT_TIME_ZONE,
      }),
      expect.any(Object),
    );
    expect(CLIENT_NOTE_SUMMARY_DEFAULT_TIME_ZONE).toBe('America/Chicago');
  });

  it('rejects unknown clients', async () => {
    patientRepo.findOne.mockResolvedValue(null);
    await expect(
      service.summarize(dto, 'shift_notes', 'org-1', 'user-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(shiftSummaryClient.summarizeClientNotes).not.toHaveBeenCalled();
  });

  it('rejects ranges longer than 90 days', async () => {
    await expect(
      service.summarize(
        { ...dto, startDate: '2026-01-01', endDate: '2026-06-01' },
        'shift_notes',
        'org-1',
        'user-1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
