import { DataSource, EntityManager } from 'typeorm';
import { Roles, SHIFT_STATUS, UserRoleSlugs } from '@common/constants';
import { CareCoordinator } from '@modules/care-coordinator/entities/care-coordinator.entity';
import { CareCoordinatorPatient } from '@modules/care-coordinator/entities/care-coordinator-patient.entity';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import {
  CarePlanFrequencyKind,
  CarePlanLabelItem,
  Patient,
} from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { VisitTrackingLog } from '@modules/visit-tracking-logs/entity/visit-tracking-logs.entity';
import {
  GuardianQaAccountResult,
  GuardianQaLogger,
  isProductionEnvironment,
} from './guardian-qa-accounts.util';

/**
 * Guardian QA test data (issue #1307).
 *
 * Gives each QA role account something to look at on its everyday screens:
 *
 * - DSP: two assigned clients with a care plan, a current (RUNNING) shift, an
 *   upcoming (SCHEDULED) shift and one approved shift in the history.
 * - Care Coordinator: a coordinator profile linked to the QA clients, so the
 *   supervisor dashboard, client and shift lists have rows.
 * - Admin: the same clients, the QA DSP and coordinator as staff, and the
 *   shifts above in the organisation's lists.
 *
 * Every row is found by a deterministic key (the QA client names, the QA
 * users' ids and the QA_SEED_MARKER in visit notes), so re-running on every
 * deploy tops up what is missing instead of duplicating. Only QA-owned rows
 * are read or written; real people's data is never touched. Refuses to run on
 * production.
 */

/** Marker written into the notes of every QA client and visit. */
export const QA_SEED_MARKER = '[GUARDIAN_QA_SEED]';

/** First name shared by the QA clients (their natural key with last name). */
export const QA_CLIENT_FIRST_NAME = 'GuardianQA';

interface QaClientSpec {
  lastName: string;
  phone: string;
  address: string;
  /** Assigned to the QA DSP (the coordinator gets every QA client). */
  assignedToDsp: boolean;
}

export const QA_CLIENTS: readonly QaClientSpec[] = [
  {
    lastName: 'Avery',
    phone: '5035550191',
    address: '100 SW Main St, Portland, OR 97204',
    assignedToDsp: true,
  },
  {
    lastName: 'Brooks',
    phone: '5035550192',
    address: '200 NE Broadway St, Portland, OR 97232',
    assignedToDsp: true,
  },
  {
    lastName: 'Carter',
    phone: '5035550193',
    address: '300 SE Hawthorne Blvd, Portland, OR 97214',
    assignedToDsp: false,
  },
];

/** Care plan given to a QA client that has none; ids are stable per item. */
export function qaCarePlan(clientIndex: number): CarePlanLabelItem[] {
  const prefix = `00000000-0000-4000-8000-0000013070${clientIndex}`;
  return [
    {
      id: `${prefix}1`,
      label: 'Assist with morning hygiene routine',
      actionable: true,
      category: 'CHECKLIST',
      frequencyKind: CarePlanFrequencyKind.ONCE_PER_SHIFT,
    },
    {
      id: `${prefix}2`,
      label: 'Prepare a balanced meal',
      actionable: true,
      category: 'CHECKLIST',
      frequencyKind: CarePlanFrequencyKind.ONCE_PER_SHIFT,
    },
    {
      id: `${prefix}3`,
      label: 'Medication reminder',
      actionable: true,
      category: 'CHECKLIST',
      frequencyKind: CarePlanFrequencyKind.AT_SHIFT_START,
      timeRequired: true,
    },
    {
      id: `${prefix}4`,
      label: 'Practise a community outing skill',
      actionable: true,
      category: 'DESIRED_OUTCOMES_GOALS',
      frequencyKind: CarePlanFrequencyKind.WEEKLY,
    },
  ];
}

const QA_MONTHLY_HOURS = 160;
const HOUR_MS = 60 * 60 * 1000;
/** A running QA shift older than this is restarted, so it stays "current". */
const RUNNING_REFRESH_AFTER_HOURS = 12;

export interface GuardianQaTestDataResult {
  clients: number;
  dspAssignments: number;
  coordinatorAssignments: number;
  visitsCreated: number;
}

const noopLogger: GuardianQaLogger = {
  log: () => undefined,
  warn: () => undefined,
};

function firstUserIdWithRole(
  accounts: GuardianQaAccountResult[],
  slug: string,
): string | null {
  return accounts.find((account) => account.role === slug)?.userId ?? null;
}

async function upsertQaClients(
  manager: EntityManager,
  orgId: string,
  createdBy: string | null,
): Promise<Patient[]> {
  const repo = manager.getRepository(Patient);
  const clients: Patient[] = [];
  for (const [index, spec] of QA_CLIENTS.entries()) {
    const existing = await repo.findOne({
      where: {
        orgId,
        firstName: QA_CLIENT_FIRST_NAME,
        lastName: spec.lastName,
      },
    });
    if (existing) {
      // Keep QA's own edits; only fill what a usable client needs.
      const patch: Partial<Patient> = {};
      if (!existing.carePlanLabels?.length) {
        patch.carePlanLabels = qaCarePlan(index + 1);
      }
      if (existing.monthlyHoursAllocation == null) {
        patch.monthlyHoursAllocation = QA_MONTHLY_HOURS;
      }
      if (!existing.status) patch.status = 'ACTIVE';
      if (Object.keys(patch).length > 0) {
        await repo.update(existing.id, patch);
        Object.assign(existing, patch);
      }
      clients.push(existing);
      continue;
    }
    const created = await repo.save(
      repo.create({
        orgId,
        firstName: QA_CLIENT_FIRST_NAME,
        lastName: spec.lastName,
        phone: spec.phone,
        address: spec.address,
        status: 'ACTIVE',
        notes: `${QA_SEED_MARKER} Test client for Guardian QA. Not a real person.`,
        carePlanLabels: qaCarePlan(index + 1),
        availableHours: QA_MONTHLY_HOURS,
        monthlyHoursAllocation: QA_MONTHLY_HOURS,
        createdBy,
      }),
    );
    clients.push(created);
  }
  return clients;
}

async function assignClientsToDsp(
  manager: EntityManager,
  dspId: string,
  clients: Patient[],
): Promise<number> {
  const repo = manager.getRepository(CaregiverPatient);
  let assigned = 0;
  for (const [index, client] of clients.entries()) {
    if (!QA_CLIENTS[index]?.assignedToDsp) continue;
    const existing = await repo.findOne({
      where: { clientId: client.id, userId: dspId },
    });
    if (!existing) {
      await repo.save(repo.create({ clientId: client.id, userId: dspId }));
    }
    assigned += 1;
  }
  return assigned;
}

async function upsertCoordinatorProfile(
  manager: EntityManager,
  orgId: string,
  coordinatorUserId: string,
  clients: Patient[],
): Promise<number> {
  const user = await manager
    .getRepository(User)
    .findOne({ where: { id: coordinatorUserId } });
  if (!user) return 0;

  const ccRepo = manager.getRepository(CareCoordinator);
  let profile = await ccRepo.findOne({
    where: { orgId, userId: coordinatorUserId },
  });
  if (!profile) {
    profile = await ccRepo.findOne({ where: { orgId, email: user.email } });
    if (profile) {
      await ccRepo.update(profile.id, { userId: coordinatorUserId });
    }
  }
  if (!profile) {
    profile = await ccRepo.save(
      ccRepo.create({
        orgId,
        userId: coordinatorUserId,
        firstName: user.firstName || 'Guardian',
        lastName: user.lastName || 'QA',
        email: user.email,
        phone: '',
        type: 'CARE_SUPPORT',
        createdBy: coordinatorUserId,
      }),
    );
  }

  const linkRepo = manager.getRepository(CareCoordinatorPatient);
  for (const client of clients) {
    const link = await linkRepo.findOne({
      where: { careCoordinatorId: profile.id, patientId: client.id },
    });
    if (!link) {
      await linkRepo.save(
        linkRepo.create({
          careCoordinatorId: profile.id,
          patientId: client.id,
        }),
      );
    }
  }
  return clients.length;
}

function startOfTomorrowAt(now: Date, hour: number): Date {
  const date = new Date(now.getTime());
  date.setDate(date.getDate() + 1);
  date.setHours(hour, 0, 0, 0);
  return date;
}

async function seedDspShifts(
  manager: EntityManager,
  orgId: string,
  dspId: string,
  clients: Patient[],
  now: Date,
): Promise<number> {
  const visitRepo = manager.getRepository(Visit);
  const logRepo = manager.getRepository(VisitTrackingLog);
  const dspClients = clients.filter(
    (_client, index) => QA_CLIENTS[index]?.assignedToDsp,
  );
  const currentClient = dspClients[0];
  const upcomingClient = dspClients[1] ?? dspClients[0];
  if (!currentClient) return 0;

  const qaVisits = await visitRepo.find({
    where: { dspId, notes: QA_SEED_MARKER },
  });
  let created = 0;

  // Current shift: one running shift, unless the DSP already has one.
  const running = (
    await visitRepo.find({ where: { dspId, status: SHIFT_STATUS.RUNNING } })
  ).filter((visit) => !visit.endedAt);
  const startedAt = new Date(now.getTime() - HOUR_MS);
  if (running.length === 0) {
    const visit = await visitRepo.save(
      visitRepo.create({
        orgId,
        dspId,
        clientId: currentClient.id,
        startedAt,
        activatedAt: startedAt,
        dateOfService: startedAt,
        status: SHIFT_STATUS.RUNNING,
        draft: false,
        notes: QA_SEED_MARKER,
        serviceType: 'Personal Support',
        address: currentClient.address ?? undefined,
        createdBy: dspId,
      }),
    );
    await logRepo.save(
      logRepo.create({
        shiftId: visit.id,
        status: 'START',
        timestamp: startedAt,
      }),
    );
    created += 1;
  } else {
    // Keep a QA-owned running shift "current" so the 48-hour auto-cancel
    // never retires it between deploys. Real running shifts are left alone.
    for (const visit of running) {
      if (visit.notes !== QA_SEED_MARKER || !visit.startedAt) continue;
      const ageHours = (now.getTime() - visit.startedAt.getTime()) / HOUR_MS;
      if (ageHours > RUNNING_REFRESH_AFTER_HOURS) {
        await visitRepo.update(visit.id, {
          startedAt,
          activatedAt: startedAt,
          dateOfService: startedAt,
          runningAlertCount: 0,
        });
      }
    }
  }

  // Upcoming shift: a scheduled shift that has not started yet. A QA shift
  // whose time has passed is moved forward rather than adding another.
  const scheduled = qaVisits.filter(
    (visit) => visit.status === SHIFT_STATUS.SCHEDULED,
  );
  const hasUpcoming = scheduled.some(
    (visit) =>
      !!visit.scheduledStartAt &&
      visit.scheduledStartAt.getTime() > now.getTime(),
  );
  if (!hasUpcoming && upcomingClient) {
    const scheduledStartAt = startOfTomorrowAt(now, 9);
    const timing = {
      scheduledStartAt,
      scheduledEndAt: new Date(scheduledStartAt.getTime() + 4 * HOUR_MS),
      dateOfService: scheduledStartAt,
    };
    if (scheduled[0]) {
      await visitRepo.update(scheduled[0].id, timing);
    } else {
      await visitRepo.save(
        visitRepo.create({
          orgId,
          dspId,
          clientId: upcomingClient.id,
          ...timing,
          status: SHIFT_STATUS.SCHEDULED,
          draft: false,
          notes: QA_SEED_MARKER,
          serviceType: 'Community Living',
          address: upcomingClient.address ?? undefined,
          hoursSubtracted: false,
          createdBy: dspId,
        }),
      );
      created += 1;
    }
  }

  // History: one approved shift from a few days ago.
  const hasHistory = qaVisits.some(
    (visit) => visit.status === SHIFT_STATUS.APPROVED,
  );
  if (!hasHistory) {
    const pastStart = new Date(now.getTime() - 3 * 24 * HOUR_MS);
    await visitRepo.save(
      visitRepo.create({
        orgId,
        dspId,
        clientId: currentClient.id,
        startedAt: pastStart,
        activatedAt: pastStart,
        endedAt: new Date(pastStart.getTime() + 3 * HOUR_MS),
        submittedAt: new Date(pastStart.getTime() + 3 * HOUR_MS),
        dateOfService: pastStart,
        status: SHIFT_STATUS.APPROVED,
        draft: false,
        notes: QA_SEED_MARKER,
        serviceType: 'Personal Support',
        address: currentClient.address ?? undefined,
        createdBy: dspId,
      }),
    );
    created += 1;
  }

  return created;
}

/**
 * Seeds the QA test data for the accounts just upserted by
 * seedGuardianQaAccounts. Refuses to run on production; does nothing when no
 * account has an organisation.
 */
export async function seedGuardianQaTestData(
  dataSource: DataSource,
  accounts: GuardianQaAccountResult[],
  options: {
    env?: NodeJS.ProcessEnv;
    logger?: GuardianQaLogger;
    now?: Date;
  } = {},
): Promise<GuardianQaTestDataResult | null> {
  const env = options.env ?? process.env;
  const logger = options.logger ?? noopLogger;
  const now = options.now ?? new Date();

  if (isProductionEnvironment(env)) {
    throw new Error(
      'Refusing to seed Guardian QA test data on the production environment',
    );
  }

  const orgId = accounts.find((account) => account.orgId)?.orgId ?? null;
  if (!orgId) {
    logger.warn('No QA account has an organization; skipping QA test data');
    return null;
  }
  const inOrg = accounts.filter((account) => account.orgId === orgId);
  const dspId = firstUserIdWithRole(inOrg, UserRoleSlugs[Roles.DSP]);
  const coordinatorId = firstUserIdWithRole(
    inOrg,
    UserRoleSlugs[Roles.CARE_COORDINATOR],
  );
  const adminId = firstUserIdWithRole(inOrg, UserRoleSlugs[Roles.ADMIN]);

  return dataSource.transaction(async (manager) => {
    const clients = await upsertQaClients(
      manager,
      orgId,
      adminId ?? coordinatorId ?? dspId,
    );

    let dspAssignments = 0;
    let visitsCreated = 0;
    if (dspId) {
      dspAssignments = await assignClientsToDsp(manager, dspId, clients);
      visitsCreated = await seedDspShifts(manager, orgId, dspId, clients, now);
    }

    const coordinatorAssignments = coordinatorId
      ? await upsertCoordinatorProfile(manager, orgId, coordinatorId, clients)
      : 0;

    const result: GuardianQaTestDataResult = {
      clients: clients.length,
      dspAssignments,
      coordinatorAssignments,
      visitsCreated,
    };
    logger.log(
      `QA test data ready: ${result.clients} client(s), ${result.dspAssignments} DSP assignment(s), ${result.coordinatorAssignments} coordinator assignment(s), ${result.visitsCreated} new shift(s)`,
    );
    return result;
  });
}
