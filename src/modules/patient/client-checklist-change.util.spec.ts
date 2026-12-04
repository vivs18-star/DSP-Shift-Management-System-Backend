import { BadRequestException } from '@nestjs/common';
import { AuditLog } from '@modules/audit-logs/entities/audit-log.entity';
import {
  CarePlanFrequencyKind,
  Patient,
  type CarePlanLabelItem,
} from './entities/patient.entity';
import {
  assertChecklistChangeReason,
  buildChecklistChanges,
  CHECKLIST_CHANGE_REASON_MAX_LENGTH,
  CHECKLIST_CHANGE_REASON_REQUIRED_CODE,
  type ChecklistItemHint,
} from './client-checklist-change.util';
import { PatientService } from './patient.service';
import { ClientChecklistChangeLog } from './entities/client-checklist-change-log.entity';

const oral: CarePlanLabelItem = {
  id: 'item-1',
  label: 'Cue Bella to take her oral medication',
  actionable: true,
  frequencyKind: CarePlanFrequencyKind.DAILY,
  category: 'SUPPORT_NEEDS_ADL_IADL',
  commentRequired: false,
  noteRequired: false,
  timeRequired: false,
};

const monitor: CarePlanLabelItem = {
  id: 'item-2',
  label: 'Monitor Bella and cue her to take a break',
  actionable: true,
  frequencyKind: CarePlanFrequencyKind.WEEKLY,
  category: 'SUPPORT_NEEDS_ADL_IADL',
  commentRequired: false,
  timeRequired: false,
};

describe('buildChecklistChanges', () => {
  it('returns no changes when the checklist is unchanged', () => {
    expect(
      buildChecklistChanges([oral, monitor], [{ ...monitor }, { ...oral }]),
    ).toEqual([]);
  });

  it('ignores representation-only differences (defaults, blank help text)', () => {
    const stored = { id: 'item-1', label: 'Brush teeth' } as CarePlanLabelItem;
    const incoming: CarePlanLabelItem = {
      id: 'item-1',
      label: 'Brush teeth',
      actionable: false,
      frequencyKind: CarePlanFrequencyKind.ONCE_PER_SHIFT,
      category: 'CHECKLIST',
      categoryColor: null,
      commentRequired: false,
      noteRequired: false,
      timeRequired: false,
      commentHelpText: undefined,
      intervalHours: 4,
    };
    expect(buildChecklistChanges([stored], [incoming])).toEqual([]);
  });

  it('records field-level before/after for a modified saved item', () => {
    const changes = buildChecklistChanges(
      [oral, monitor],
      [
        {
          ...oral,
          frequencyKind: CarePlanFrequencyKind.WEEKLY,
          commentRequired: true,
        },
        monitor,
      ],
    );
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      type: 'modified',
      itemId: 'item-1',
      source: 'previous_value',
      fields: [
        {
          field: 'frequencyKind',
          before: CarePlanFrequencyKind.DAILY,
          after: CarePlanFrequencyKind.WEEKLY,
        },
        { field: 'commentRequired', before: false, after: true },
      ],
    });
    expect(changes[0].summary).toContain('frequency Daily → Weekly');
    expect(changes[0].summary).toContain(
      'require note on completion No → Yes',
    );
  });

  it('records added and removed items', () => {
    const added: CarePlanLabelItem = { ...monitor, id: 'item-3', label: 'New' };
    const changes = buildChecklistChanges([oral, monitor], [oral, added]);
    expect(changes.map((c) => [c.type, c.itemId, c.source])).toEqual([
      ['added', 'item-3', 'manual'],
      ['removed', 'item-2', 'previous_value'],
    ]);
    expect(changes[1].summary).toBe(`Removed "${monitor.label}"`);
  });

  it('records edits against the AI suggestion for unsaved AI items', () => {
    const aiItem: CarePlanLabelItem = {
      ...oral,
      id: 'ai-1',
      label: 'Cue Bella to take her evening medication',
      frequencyKind: CarePlanFrequencyKind.DAILY,
    };
    const hints = new Map<string, ChecklistItemHint>([
      [
        'ai-1',
        {
          source: 'ai_suggestion',
          aiOriginal: {
            label: 'Cue Bella to take her medication',
            frequencyKind: CarePlanFrequencyKind.ONCE_PER_SHIFT,
            category: 'SUPPORT_NEEDS_ADL_IADL',
          },
        },
      ],
    ]);
    const changes = buildChecklistChanges([], [aiItem], hints);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      type: 'added',
      source: 'ai_suggestion',
      fields: [
        {
          field: 'label',
          before: 'Cue Bella to take her medication',
          after: 'Cue Bella to take her evening medication',
        },
        {
          field: 'frequencyKind',
          before: CarePlanFrequencyKind.ONCE_PER_SHIFT,
          after: CarePlanFrequencyKind.DAILY,
        },
      ],
    });
    expect(changes[0].summary).toContain('edited from AI suggestion');
  });
});

describe('assertChecklistChangeReason', () => {
  const changes = buildChecklistChanges([oral], []);

  it('does not require a reason when nothing changed', () => {
    expect(assertChecklistChangeReason([], undefined)).toBeNull();
  });

  it('rejects a missing or blank reason when the checklist changed', () => {
    for (const reason of [undefined, '', '   ']) {
      let error: unknown;
      try {
        assertChecklistChangeReason(changes, reason);
      } catch (err) {
        error = err;
      }
      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).getResponse()).toMatchObject({
        code: CHECKLIST_CHANGE_REASON_REQUIRED_CODE,
        changes,
      });
    }
  });

  it('rejects a reason that is too long', () => {
    expect(() =>
      assertChecklistChangeReason(
        changes,
        'x'.repeat(CHECKLIST_CHANGE_REASON_MAX_LENGTH + 1),
      ),
    ).toThrow(BadRequestException);
  });

  it('returns the trimmed reason', () => {
    expect(
      assertChecklistChangeReason(changes, '  Per new care plan  '),
    ).toBe('Per new care plan');
  });
});

describe('PatientService checklist change logging', () => {
  function buildService() {
    const patientRepo = {
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    const logRepo = {
      create: jest.fn((row: Record<string, unknown>) => row),
      save: jest.fn((row: Record<string, unknown>) =>
        Promise.resolve({ ...row, id: 'log-1' }),
      ),
    };
    const auditRepo = {
      create: jest.fn((row: Record<string, unknown>) => row),
      save: jest.fn((row: Record<string, unknown>) => Promise.resolve(row)),
    };
    const manager = {
      getRepository: jest.fn((entity: unknown) => {
        if (entity === Patient) return patientRepo;
        if (entity === ClientChecklistChangeLog) return logRepo;
        if (entity === AuditLog) return auditRepo;
        throw new Error('unexpected repository');
      }),
    };
    const dataSource = {
      transaction: jest.fn((cb: (m: typeof manager) => Promise<unknown>) =>
        cb(manager),
      ),
    };
    const patientRepository = {
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    const service = Object.create(PatientService.prototype) as any;
    service.dataSource = dataSource;
    service.patientRepository = patientRepository;
    return {
      service,
      dataSource,
      patientRepo,
      patientRepository,
      logRepo,
      auditRepo,
    };
  }

  const patient = { id: 'patient-1', orgId: 'org-1' };

  it('writes the patient, change log and audit log in one transaction', async () => {
    const { service, dataSource, patientRepo, logRepo, auditRepo } =
      buildService();
    const changes = buildChecklistChanges([oral], []);

    await service.savePatientUpdate(
      patient,
      { carePlanLabels: [] },
      { reason: 'Goal met', changes },
      'admin-1',
    );

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(patientRepo.update).toHaveBeenCalledWith('patient-1', {
      carePlanLabels: [],
    });
    expect(logRepo.save).toHaveBeenCalledWith({
      orgId: 'org-1',
      patientId: 'patient-1',
      userId: 'admin-1',
      reason: 'Goal met',
      changes,
    });
    const audit = auditRepo.save.mock.calls[0][0] as { requestBody: string };
    expect(audit).toMatchObject({
      operationType: 'CLIENT_CHECKLIST_CHANGED',
      actorUserId: 'admin-1',
      orgId: 'org-1',
      success: true,
    });
    expect(JSON.parse(audit.requestBody) as unknown).toMatchObject({
      changeLogId: 'log-1',
      reason: 'Goal met',
      changesMade: [`Removed "${oral.label}"`],
    });
  });

  it('skips the transaction when the checklist did not change', async () => {
    const { service, dataSource, patientRepository } = buildService();

    await service.savePatientUpdate(patient, { notes: 'x' }, null, 'admin-1');

    expect(dataSource.transaction).not.toHaveBeenCalled();
    expect(patientRepository.update).toHaveBeenCalledWith('patient-1', {
      notes: 'x',
    });
  });
});
