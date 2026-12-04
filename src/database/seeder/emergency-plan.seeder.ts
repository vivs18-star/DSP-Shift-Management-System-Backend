import { DEFAULT_ORGANIZATION_NAME } from '@common/constants';
import {
  EmergencyPlan,
  EmergencyPlanScope,
  EmergencyPlanSourceType,
} from '@modules/emergency-plan/entities/emergency-plan.entity';
import {
  FormSubmission,
  FormSubmissionStatus,
} from '@modules/form-submission/entities/form-submission.entity';
import {
  FormEntityScope,
  FormTemplate,
  FormTemplateStatus,
  FormTemplateTargetAudience,
  FormTemplateType,
} from '@modules/form-template/entities/form-template.entity';
import {
  FormTemplateVersion,
  FormTemplateVersionStatus,
} from '@modules/form-template/entities/form-template-version.entity';
import type { FormTemplateSchema } from '@modules/form-template/form-template.types';
import { Organization } from '@modules/organization/entities/organization.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { DataSource, IsNull } from 'typeorm';
import { SeederLogger } from '.';
import { Seeder } from './seeder.interface';

const SEED_FOLDER_NAME = '[SEED] Emergency Plans';
const SEED_TEMPLATE_NAME = '[SEED] Medical Emergency Response';

type SeedPlanDef = {
  name: string;
  scope: EmergencyPlanScope;
  emergencyType: 'medical' | 'behavioral' | 'environmental' | 'other';
  immediateSteps: string;
  whoToCall: string;
};

/** At least 20 demo plans (mix of global + client-specific). */
const SEED_PLANS: SeedPlanDef[] = [
  {
    name: '[SEED] Global Medical Emergency Plan',
    scope: EmergencyPlanScope.GLOBAL,
    emergencyType: 'medical',
    immediateSteps:
      'Call 911 if needed, secure the scene, notify on-call admin, document vitals and timeline.',
    whoToCall: 'On-call Admin / 911',
  },
  {
    name: '[SEED] Global Fire Evacuation',
    scope: EmergencyPlanScope.GLOBAL,
    emergencyType: 'environmental',
    immediateSteps:
      'Activate alarm, evacuate via nearest exit, account for all clients and staff at muster point.',
    whoToCall: 'Facilities lead / 911',
  },
  {
    name: '[SEED] Global Severe Weather Shelter',
    scope: EmergencyPlanScope.GLOBAL,
    emergencyType: 'environmental',
    immediateSteps:
      'Move indoors away from windows, gather emergency kits, monitor weather alerts.',
    whoToCall: 'On-call Supervisor',
  },
  {
    name: '[SEED] Global Missing Person Protocol',
    scope: EmergencyPlanScope.GLOBAL,
    emergencyType: 'other',
    immediateSteps:
      'Search last known areas, notify admin immediately, do not leave site until cleared.',
    whoToCall: 'On-call Admin',
  },
  {
    name: '[SEED] Global Medication Error Response',
    scope: EmergencyPlanScope.GLOBAL,
    emergencyType: 'medical',
    immediateSteps:
      'Stop further meds, assess client, contact poison control/nurse as directed, document.',
    whoToCall: 'Nurse on-call / Poison Control',
  },
  {
    name: '[SEED] Global Power Outage Continuity',
    scope: EmergencyPlanScope.GLOBAL,
    emergencyType: 'environmental',
    immediateSteps:
      'Switch to flashlight kits, check medical devices needing power, notify facilities.',
    whoToCall: 'Facilities / On-call Admin',
  },
  {
    name: '[SEED] Global Aggressive Behavior De-escalation',
    scope: EmergencyPlanScope.GLOBAL,
    emergencyType: 'behavioral',
    immediateSteps:
      'Create space, use calm voice, remove hazards, call for backup if needed.',
    whoToCall: 'Care Coordinator on-call',
  },
  {
    name: '[SEED] Global Choking Response',
    scope: EmergencyPlanScope.GLOBAL,
    emergencyType: 'medical',
    immediateSteps:
      'Assess breathing, perform approved first-aid maneuvers, call 911 if unresolved.',
    whoToCall: '911 / On-call Nurse',
  },
  {
    name: '[SEED] Global Allergic Reaction / Anaphylaxis',
    scope: EmergencyPlanScope.GLOBAL,
    emergencyType: 'medical',
    immediateSteps:
      'Administer prescribed epinephrine if ordered, call 911, monitor breathing.',
    whoToCall: '911 / On-call Nurse',
  },
  {
    name: '[SEED] Global Vehicle Accident On Shift',
    scope: EmergencyPlanScope.GLOBAL,
    emergencyType: 'other',
    immediateSteps:
      'Ensure safety, call 911 if injuries, notify admin, do not move injured unless unsafe.',
    whoToCall: 'On-call Admin / 911',
  },
  {
    name: '[SEED] Client Seizure Response',
    scope: EmergencyPlanScope.CLIENTS,
    emergencyType: 'medical',
    immediateSteps:
      'Stay calm, clear the area, time the seizure, follow client-specific protocol.',
    whoToCall: 'Care Coordinator on-call',
  },
  {
    name: '[SEED] Client Elopement Response',
    scope: EmergencyPlanScope.CLIENTS,
    emergencyType: 'behavioral',
    immediateSteps:
      'Check preferred destinations, notify admin, stay in contact while searching safely.',
    whoToCall: 'On-call Admin',
  },
  {
    name: '[SEED] Client Fall Response',
    scope: EmergencyPlanScope.CLIENTS,
    emergencyType: 'medical',
    immediateSteps:
      'Do not move if injury suspected, assess consciousness, call for medical help as needed.',
    whoToCall: 'On-call Nurse / 911',
  },
  {
    name: '[SEED] Client Aspiration Precautions',
    scope: EmergencyPlanScope.CLIENTS,
    emergencyType: 'medical',
    immediateSteps:
      'Follow mealtime positioning rules, stop feeding if coughing worsens, seek help.',
    whoToCall: 'On-call Nurse',
  },
  {
    name: '[SEED] Client Behavioral Escalation Plan',
    scope: EmergencyPlanScope.CLIENTS,
    emergencyType: 'behavioral',
    immediateSteps:
      'Use preferred calming strategies, reduce stimulation, document triggers.',
    whoToCall: 'Care Coordinator on-call',
  },
  {
    name: '[SEED] Client Overnight Medical Watch',
    scope: EmergencyPlanScope.CLIENTS,
    emergencyType: 'medical',
    immediateSteps:
      'Increase checks per care plan, note breathing/color changes, escalate early.',
    whoToCall: 'On-call Nurse',
  },
  {
    name: '[SEED] Client Sensory Overload Protocol',
    scope: EmergencyPlanScope.CLIENTS,
    emergencyType: 'behavioral',
    immediateSteps:
      'Move to quiet space, offer preferred sensory tools, reduce verbal demands.',
    whoToCall: 'Care Coordinator on-call',
  },
  {
    name: '[SEED] Client Diabetes Low Blood Sugar',
    scope: EmergencyPlanScope.CLIENTS,
    emergencyType: 'medical',
    immediateSteps:
      'Check glucose if trained, give prescribed fast sugar, recheck and escalate if needed.',
    whoToCall: 'On-call Nurse / 911',
  },
  {
    name: '[SEED] Client Wheelchair Transfer Emergency',
    scope: EmergencyPlanScope.CLIENTS,
    emergencyType: 'other',
    immediateSteps:
      'Stop unsafe transfer, stabilize client, get second staff if required, report injury risk.',
    whoToCall: 'On-call Supervisor',
  },
  {
    name: '[SEED] Client Community Outing Contingency',
    scope: EmergencyPlanScope.CLIENTS,
    emergencyType: 'other',
    immediateSteps:
      'Return to safe location, contact admin, follow transport contingency steps.',
    whoToCall: 'On-call Admin',
  },
  {
    name: '[SEED] Client Respiratory Distress',
    scope: EmergencyPlanScope.CLIENTS,
    emergencyType: 'medical',
    immediateSteps:
      'Sit upright if appropriate, use prescribed rescue support, call 911 if worsening.',
    whoToCall: '911 / On-call Nurse',
  },
  {
    name: '[SEED] Client Water Safety Incident',
    scope: EmergencyPlanScope.CLIENTS,
    emergencyType: 'environmental',
    immediateSteps:
      'Remove from water if safe, begin first aid/CPR as trained, call 911 immediately.',
    whoToCall: '911 / On-call Admin',
  },
];

const SEED_SCHEMA: FormTemplateSchema = {
  fields: [
    {
      id: 'emergency_type',
      type: 'select',
      label: 'Emergency type',
      required: true,
      order: 1,
      options: [
        { label: 'Medical', value: 'medical' },
        { label: 'Behavioral', value: 'behavioral' },
        { label: 'Environmental', value: 'environmental' },
        { label: 'Other', value: 'other' },
      ],
    },
    {
      id: 'immediate_steps',
      type: 'textarea',
      label: 'Immediate steps',
      required: true,
      order: 2,
      placeholder: 'What should staff do first?',
    },
    {
      id: 'who_to_call',
      type: 'text',
      label: 'Who to call',
      required: true,
      order: 3,
      placeholder: 'Name / phone / role',
    },
    {
      id: 'follow_up',
      type: 'textarea',
      label: 'Follow-up notes',
      required: false,
      order: 4,
    },
  ],
};

/**
 * Opt-in seeder for emergency-plan demo data.
 * Run: npm run seed:emergency-plans
 */
export class EmergencyPlanSeeder implements Seeder {
  name = 'EmergencyPlanSeeder';

  async run(dataSource: DataSource): Promise<void> {
    const queryRunner = dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      SeederLogger.log('Seeding emergency plan demo data...');

      const orgRepo = queryRunner.manager.getRepository(Organization);
      const templateRepo = queryRunner.manager.getRepository(FormTemplate);
      const versionRepo =
        queryRunner.manager.getRepository(FormTemplateVersion);
      const submissionRepo = queryRunner.manager.getRepository(FormSubmission);
      const planRepo = queryRunner.manager.getRepository(EmergencyPlan);
      const patientRepo = queryRunner.manager.getRepository(Patient);
      const userRepo = queryRunner.manager.getRepository(User);

      const ensureFolderId = async (orgId: string): Promise<string> => {
        const existing: Array<{ id: string }> = await queryRunner.query(
          `SELECT id FROM form_folders
           WHERE org_id = $1 AND name = $2 AND is_active = true
           LIMIT 1`,
          [orgId, SEED_FOLDER_NAME],
        );
        if (existing[0]?.id) return existing[0].id;

        const anyFolder: Array<{ id: string }> = await queryRunner.query(
          `SELECT id FROM form_folders
           WHERE org_id = $1 AND is_active = true
           ORDER BY sort_order ASC, created_at ASC
           LIMIT 1`,
          [orgId],
        );
        if (anyFolder[0]?.id) return anyFolder[0].id;

        const inserted: Array<{ id: string }> = await queryRunner.query(
          `INSERT INTO form_folders
             (id, org_id, name, parent_id, depth, role_ids, is_system, is_active, sort_order, created_at, updated_at)
           VALUES
             (uuid_generate_v4(), $1, $2, NULL, 1, '{}', false, true, 0, NOW(), NOW())
           RETURNING id`,
          [orgId, SEED_FOLDER_NAME],
        );
        return inserted[0].id;
      };

      let organizations = await orgRepo.find({ select: ['id', 'name'] });
      if (!organizations.length) {
        SeederLogger.log(
          'No organizations found; skipping emergency plan seed.',
        );
        await queryRunner.rollbackTransaction();
        return;
      }

      // Prefer default org when present; otherwise seed every org.
      const defaultOrg = organizations.find(
        (org) => org.name === DEFAULT_ORGANIZATION_NAME,
      );
      if (defaultOrg) {
        organizations = [defaultOrg];
      }

      let createdPlans = 0;
      let createdTemplates = 0;

      for (const org of organizations) {
        const admin = await userRepo
          .createQueryBuilder('user')
          .innerJoin('user.userOrgs', 'userOrg', 'userOrg.orgId = :orgId', {
            orgId: org.id,
          })
          .orderBy('user.created_at', 'ASC')
          .getOne();

        const folderId = await ensureFolderId(org.id);

        let template = await templateRepo.findOne({
          where: {
            orgId: org.id,
            name: SEED_TEMPLATE_NAME,
            templateType: FormTemplateType.EMERGENCY_PLAN,
            deletedAt: IsNull(),
          },
        });

        let version: FormTemplateVersion | null = null;

        if (!template) {
          template = await templateRepo.save(
            templateRepo.create({
              orgId: org.id,
              name: SEED_TEMPLATE_NAME,
              description:
                'Seeded emergency response form for System Settings / Client demos.',
              folderId,
              entityScope: null,
              templateType: FormTemplateType.EMERGENCY_PLAN,
              targetAllEntities: true,
              targetAudience: FormTemplateTargetAudience.USER_ROLES,
              targetEntityIds: [],
              userRoles: [],
              status: FormTemplateStatus.PUBLISHED,
              currentVersion: 1,
              draftSchema: null,
              createdById: admin?.id ?? null,
            }),
          );

          version = await versionRepo.save(
            versionRepo.create({
              templateId: template.id,
              version: 1,
              schema: SEED_SCHEMA,
              targetAudience: FormTemplateTargetAudience.USER_ROLES,
              targetAllEntities: true,
              targetEntityIds: [],
              userRoles: [],
              status: FormTemplateVersionStatus.PUBLISHED,
              notes: 'Seeded emergency plan template v1',
              createdById: admin?.id ?? null,
              publishedById: admin?.id ?? null,
              publishedAt: new Date(),
            }),
          );
          createdTemplates += 1;
        } else {
          version = await versionRepo.findOne({
            where: {
              templateId: template.id,
              version: template.currentVersion || 1,
            },
          });
          if (!version) {
            version = await versionRepo.save(
              versionRepo.create({
                templateId: template.id,
                version: Math.max(template.currentVersion, 1),
                schema: SEED_SCHEMA,
                targetAudience: FormTemplateTargetAudience.USER_ROLES,
                targetAllEntities: true,
                targetEntityIds: [],
                userRoles: [],
                status: FormTemplateVersionStatus.PUBLISHED,
                notes: 'Seeded emergency plan template (repaired)',
                createdById: admin?.id ?? null,
                publishedById: admin?.id ?? null,
                publishedAt: new Date(),
              }),
            );
            if (template.currentVersion < 1) {
              template.currentVersion = 1;
              template.status = FormTemplateStatus.PUBLISHED;
              await templateRepo.save(template);
            }
          }
        }

        const patients = await patientRepo.find({
          where: { orgId: org.id, deletedAt: IsNull() },
          select: ['id', 'firstName', 'lastName'],
          take: 8,
          order: { createdAt: 'ASC' },
        });

        if (
          patients.length === 0 &&
          SEED_PLANS.some((p) => p.scope === EmergencyPlanScope.CLIENTS)
        ) {
          SeederLogger.log(
            `Org ${org.name}: no clients found; client-specific plans will be skipped.`,
          );
        }

        for (let index = 0; index < SEED_PLANS.length; index += 1) {
          const def = SEED_PLANS[index];
          const existingPlan = await planRepo.findOne({
            where: {
              orgId: org.id,
              name: def.name,
              deletedAt: IsNull(),
            },
          });
          if (existingPlan) continue;

          let clientIds: string[] = [];
          let entityId: string | null = null;
          if (def.scope === EmergencyPlanScope.CLIENTS) {
            if (patients.length === 0) continue;
            // Spread client plans across available patients (1–2 each).
            const primary = patients[index % patients.length];
            const secondary = patients[(index + 1) % patients.length];
            clientIds =
              secondary.id === primary.id
                ? [primary.id]
                : [primary.id, secondary.id];
            entityId = primary.id;
          }

          const submission = await submissionRepo.save(
            submissionRepo.create({
              orgId: org.id,
              templateId: template.id,
              templateVersionId: version.id,
              entityType: entityId ? FormEntityScope.CLIENT : null,
              entityId,
              data: {
                emergency_type: def.emergencyType,
                immediate_steps: def.immediateSteps,
                who_to_call: def.whoToCall,
                follow_up: `Seeded for "${def.name}". Safe to delete.`,
              },
              status: FormSubmissionStatus.SUBMITTED,
              submittedById: admin?.id ?? null,
              submittedAt: new Date(),
            }),
          );

          await planRepo.save(
            planRepo.create({
              orgId: org.id,
              name: def.name,
              scope: def.scope,
              clientIds,
              sourceType: EmergencyPlanSourceType.FORM,
              templateId: template.id,
              formSubmissionId: submission.id,
              fileId: null,
              createdBy: admin?.id ?? null,
              updatedBy: admin?.id ?? null,
            }),
          );
          createdPlans += 1;
        }
      }

      await queryRunner.commitTransaction();
      SeederLogger.log(
        `Emergency plan seed complete (templates created: ${createdTemplates}, plans created: ${createdPlans}).`,
      );
    } catch (error) {
      await queryRunner.rollbackTransaction();
      SeederLogger.error('Error seeding emergency plans:', error);
      throw error;
    } finally {
      await queryRunner.release();
    }
  }
}
