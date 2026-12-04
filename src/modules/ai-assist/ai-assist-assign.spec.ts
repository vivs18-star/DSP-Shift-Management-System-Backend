import { AiAssistService } from './ai-assist.service';
import {
  ActionItemStatus,
  ActionItemType,
  TaskSource,
} from '@modules/action-item/entities/action-item.entity';
import { AiSuggestionStatus } from './entities/ai-suggestion.entity';

/**
 * Unit tests for AiAssistService.assignSuggestion — verifies task-key
 * upsert behavior after the alert/task model separation.
 */
describe('AiAssistService.assignSuggestion — task-key upsert', () => {
  let service: AiAssistService;

  const mockSuggestion = {
    id: 'sug-1',
    orgId: 'org-1',
    visitId: 'visit-1',
    itemTypeLabel: 'Care Plan',
    assignedToUserId: null as string | null,
    status: AiSuggestionStatus.AWAITING_REVIEW,
  };

  const mockAssignee = {
    id: 'user-2',
    firstName: 'Jane',
    lastName: 'Doe',
    role: { slug: 'ADMIN' },
  };

  let suggestionRepo: Record<string, jest.Mock>;
  let eventRepo: Record<string, jest.Mock>;
  let visitRepo: Record<string, jest.Mock>;
  let userRepo: Record<string, jest.Mock>;
  let actionItemRepo: Record<string, jest.Mock>;

  beforeEach(() => {
    suggestionRepo = {
      findOne: jest.fn().mockResolvedValue({ ...mockSuggestion }),
      save: jest.fn().mockImplementation((s) => Promise.resolve(s)),
      createQueryBuilder: jest.fn(),
    };
    eventRepo = {
      save: jest.fn().mockResolvedValue({}),
      create: jest.fn().mockImplementation((v: unknown) => v),
      createQueryBuilder: jest.fn(),
    };
    visitRepo = {
      findOne: jest.fn().mockResolvedValue({
        id: 'visit-1',
        clientId: 'client-1',
        dspId: 'dsp-1',
      }),
    };
    userRepo = {
      findOne: jest.fn().mockResolvedValue({ ...mockAssignee }),
    };
    actionItemRepo = {
      findOne: jest.fn(),
      save: jest.fn().mockImplementation((v) => Promise.resolve(v)),
      create: jest.fn().mockImplementation((v: unknown) => v),
    };

    service = new AiAssistService(
      suggestionRepo as never,
      eventRepo as never,
      visitRepo as never,
      userRepo as never,
      {} as never, // roleRepo
      {} as never, // shiftCarePlanItemRepo
      {} as never, // snapshotRepo
      {} as never, // shiftEvidenceRepo
      actionItemRepo as never,
      {} as never, // shiftSummaryClient
      {} as never, // incidentCreationService
      {} as never, // visitService
    );
  });

  it('creates a new task with taskKey and taskSource when none exists', async () => {
    actionItemRepo.findOne.mockResolvedValue(null);

    await service.assignSuggestion('sug-1', 'org-1', 'user-1', 'user-2');

    expect(actionItemRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        type: ActionItemType.TASK,
        taskKey: 'AI_SUGGESTION_REVIEW:sug-1',
        taskSource: TaskSource.AI_ASSIST,
        assignedToId: 'user-2',
        visitId: 'visit-1',
        status: ActionItemStatus.OPEN,
      }),
    );
    expect(actionItemRepo.save).toHaveBeenCalledTimes(1);
    expect(suggestionRepo.save).toHaveBeenCalledTimes(1);
  });

  it('updates existing task assignee when task_key already exists', async () => {
    const existingTask = {
      id: 'task-existing',
      orgId: 'org-1',
      taskKey: 'AI_SUGGESTION_REVIEW:sug-1',
      assignedToId: 'user-old',
      title: 'old title',
      status: ActionItemStatus.OPEN,
      context: { actionType: 'AI_SUGGESTION_REVIEW', suggestionId: 'sug-1' },
    };
    actionItemRepo.findOne.mockResolvedValue({ ...existingTask });

    await service.assignSuggestion('sug-1', 'org-1', 'user-1', 'user-2');

    expect(actionItemRepo.create).not.toHaveBeenCalled();
    const savedTask = actionItemRepo.save.mock.calls.find(
      (call: unknown[]) => (call[0] as Record<string, unknown>).taskKey != null,
    );
    expect(savedTask).toBeDefined();
    expect(savedTask![0]).toEqual(
      expect.objectContaining({
        assignedToId: 'user-2',
        status: ActionItemStatus.OPEN,
        title: 'AI suggestion review — Care Plan',
      }),
    );
  });

  it('two different suggestions for the same visit get different task_keys', async () => {
    actionItemRepo.findOne.mockResolvedValue(null);

    const suggestion2 = {
      ...mockSuggestion,
      id: 'sug-2',
      itemTypeLabel: 'Shift Summary',
    };
    suggestionRepo.findOne.mockResolvedValueOnce({ ...mockSuggestion });
    await service.assignSuggestion('sug-1', 'org-1', 'user-1', 'user-2');

    suggestionRepo.findOne.mockResolvedValueOnce({ ...suggestion2 });
    await service.assignSuggestion('sug-2', 'org-1', 'user-1', 'user-2');

    const createCalls = actionItemRepo.create.mock.calls;
    const keys = createCalls.map(
      (c: unknown[]) => (c[0] as Record<string, string>).taskKey,
    );
    expect(keys).toContain('AI_SUGGESTION_REVIEW:sug-1');
    expect(keys).toContain('AI_SUGGESTION_REVIEW:sug-2');
  });
});
