import { RbacModule } from '@common/constants';
import { ActionAccess, ActionToolContext } from '../action-agent.types';
import { ShiftRow } from '../action.repository';
import { GetMyShiftsTool } from './get-my-shifts.tool';
import { GetMyClientsTool } from './get-my-clients.tool';
import { GetShiftDetailsTool } from './get-shift-details.tool';
import { GetShiftCarePlanStatusTool } from './get-shift-care-plan-status.tool';
import { GetIncompleteShiftsTool } from './get-incomplete-shifts.tool';
import { GetMySupportTicketsTool } from './get-my-support-tickets.tool';
import { GetPendingFormsTool } from './get-pending-forms.tool';
import { GetActiveAlertsTool } from './get-active-alerts.tool';
import { GetDspListTool } from './get-dsp-list.tool';
import { GetReportSummaryTool } from './get-report-summary.tool';
import { GetClientSummaryTool } from './get-client-summary.tool';

const SHIFT_ID = '3f2b8c1e-9a4d-4e2b-8f61-0c5d7a9b1e23';
const CLIENT_ID = '7a1c2d3e-4f50-4a6b-9c7d-8e9f0a1b2c3d';
const NOW = new Date('2026-03-04T12:00:00Z');

const access = (overrides: Partial<ActionAccess> = {}): ActionAccess => ({
  roleId: 'role-1',
  roleSlug: 'DSP',
  isSuperAdmin: false,
  isDsp: true,
  isFamilyPortal: false,
  viewableModules: new Set<string>(),
  ...overrides,
});

const dspContext = (): ActionToolContext => ({
  caller: { orgId: 'org-1', userId: 'dsp-1', sessionId: 'session-1' },
  access: access(),
  now: NOW,
});

const adminContext = (modules: string[] = []): ActionToolContext => ({
  caller: { orgId: 'org-1', userId: 'admin-1', sessionId: 'session-1' },
  access: access({
    roleSlug: 'ADMIN',
    isDsp: false,
    viewableModules: new Set(modules),
  }),
  now: NOW,
});

const shiftRow = (overrides: Partial<ShiftRow> = {}): ShiftRow => ({
  id: SHIFT_ID,
  status: 'SCHEDULED',
  scheduled_start_at: new Date('2026-03-04T15:00:00Z'),
  scheduled_end_at: new Date('2026-03-04T19:00:00Z'),
  started_at: null,
  ended_at: null,
  service_type: 'Respite',
  documentation_status: 'COMPLETE',
  caregiver_id: 'dsp-1',
  patient_id: CLIENT_ID,
  client_first_name: 'Jane',
  client_last_name: 'Doe',
  dsp_first_name: 'Sam',
  dsp_last_name: 'Lee',
  ...overrides,
});

const makeRepository = () => ({
  findShifts: jest.fn().mockResolvedValue([]),
  fetchShiftById: jest.fn().mockResolvedValue(null),
  findCurrentShiftForDsp: jest.fn().mockResolvedValue(null),
  findIncompleteShifts: jest.fn().mockResolvedValue([]),
  summarizeShifts: jest.fn().mockResolvedValue([]),
  summarizeCarePlanItems: jest.fn().mockResolvedValue([]),
  findClients: jest.fn().mockResolvedValue([]),
  isClientAssignedToDsp: jest.fn().mockResolvedValue(false),
  findClientDetail: jest.fn().mockResolvedValue(null),
  countClientsByStatus: jest.fn().mockResolvedValue([]),
  findSupportTickets: jest.fn().mockResolvedValue([]),
  findPendingForms: jest.fn().mockResolvedValue([]),
  findActiveAlerts: jest.fn().mockResolvedValue([]),
  findDsps: jest.fn().mockResolvedValue([]),
});

type MockRepository = ReturnType<typeof makeRepository>;

describe('Action Agent tools', () => {
  let repository: MockRepository;

  beforeEach(() => {
    repository = makeRepository();
  });

  describe('get_my_shifts (phase 1)', () => {
    it("scopes a DSP to their own shifts for today and hides the client's full name", async () => {
      repository.findShifts.mockResolvedValue([shiftRow()]);
      const tool = new GetMyShiftsTool(repository as never);

      const result = await tool.execute(dspContext(), {
        range: 'today',
        scope: 'org',
      });

      expect(repository.findShifts).toHaveBeenCalledWith({
        orgId: 'org-1',
        dspId: 'dsp-1',
        from: new Date('2026-03-04T00:00:00Z'),
        to: new Date('2026-03-05T00:00:00Z'),
        order: 'ASC',
      });
      expect(result.outcome).toBe('ok');
      expect(result.answer).toContain('You have 1 shift today');
      expect(result.answer).toContain('client J.D.');
      expect(result.answer).toContain(SHIFT_ID);
      expect(result.answer).not.toContain('Jane');
      expect(result.answer).not.toContain('Doe');
    });

    it('gives admins with WORK view permission org-wide shifts', async () => {
      repository.findShifts.mockResolvedValue([shiftRow()]);
      const tool = new GetMyShiftsTool(repository as never);

      const result = await tool.execute(adminContext([RbacModule.WORK]), {
        scope: 'org',
      });

      expect(repository.findShifts).toHaveBeenCalledWith(
        expect.objectContaining({ orgId: 'org-1', dspId: null }),
      );
      expect(result.answer).toContain('Your organization has 1 shift');
      expect(result.answer).toContain('DSP Sam Lee');
    });

    it('denies an explicit org-wide request without WORK permission', async () => {
      const tool = new GetMyShiftsTool(repository as never);

      const result = await tool.execute(adminContext(), { scope: 'org' });

      expect(result.outcome).toBe('denied');
      expect(repository.findShifts).not.toHaveBeenCalled();
    });

    it('falls back to self scope for staff without permission when no scope is asked', async () => {
      const tool = new GetMyShiftsTool(repository as never);

      const result = await tool.execute(adminContext(), {});

      expect(repository.findShifts).toHaveBeenCalledWith(
        expect.objectContaining({ dspId: 'admin-1', to: null }),
      );
      expect(result.answer).toBe('You have no shifts from today onward.');
    });
  });

  describe('get_my_clients (phase 1)', () => {
    it('only lists clients assigned to the DSP, by initials', async () => {
      repository.findClients.mockResolvedValue([
        {
          id: CLIENT_ID,
          first_name: 'Jane',
          last_name: 'Doe',
          status: 'ACTIVE',
        },
      ]);
      const tool = new GetMyClientsTool(repository as never);

      const result = await tool.execute(dspContext(), { scope: 'org' });

      expect(repository.findClients).toHaveBeenCalledWith({
        orgId: 'org-1',
        dspId: 'dsp-1',
      });
      expect(result.answer).toContain('You are assigned to 1 client');
      expect(result.answer).toContain('J.D.');
      expect(result.answer).not.toContain('Jane');
    });

    it('lists org clients for admins with CLIENTS view permission', async () => {
      const tool = new GetMyClientsTool(repository as never);

      await tool.execute(adminContext([RbacModule.CLIENTS]), {});

      expect(repository.findClients).toHaveBeenCalledWith({
        orgId: 'org-1',
        dspId: null,
      });
    });
  });

  describe('get_shift_details (phase 1)', () => {
    it('returns details for the DSP’s own shift without notes', async () => {
      repository.fetchShiftById.mockResolvedValue(shiftRow());
      const tool = new GetShiftDetailsTool(repository as never);

      const result = await tool.execute(dspContext(), { shiftId: SHIFT_ID });

      expect(repository.fetchShiftById).toHaveBeenCalledWith(
        'org-1',
        SHIFT_ID,
      );
      expect(result.outcome).toBe('ok');
      expect(result.answer).toContain('Client: J.D.');
      expect(result.answer).toContain('DSP: you');
      expect(result.answer).toContain('Shift notes are not shown');
    });

    it("enforces ownership: a DSP cannot read another DSP's shift", async () => {
      repository.fetchShiftById.mockResolvedValue(
        shiftRow({ caregiver_id: 'dsp-2' }),
      );
      const tool = new GetShiftDetailsTool(repository as never);

      const result = await tool.execute(dspContext(), { shiftId: SHIFT_ID });

      expect(result.outcome).toBe('not_found');
      expect(result.answer).not.toContain('J.D.');
    });

    it("lets admins with WORK view permission read any org shift", async () => {
      repository.fetchShiftById.mockResolvedValue(
        shiftRow({ caregiver_id: 'dsp-2' }),
      );
      const tool = new GetShiftDetailsTool(repository as never);

      const result = await tool.execute(adminContext([RbacModule.WORK]), {
        shiftId: SHIFT_ID,
      });

      expect(result.outcome).toBe('ok');
      expect(result.answer).toContain('DSP: Sam Lee');
    });

    it('rejects malformed shift IDs without querying', async () => {
      const tool = new GetShiftDetailsTool(repository as never);

      const result = await tool.execute(dspContext(), {
        shiftId: "1' OR '1'='1",
      });

      expect(result.outcome).toBe('not_found');
      expect(repository.fetchShiftById).not.toHaveBeenCalled();
    });

    it("uses the DSP's current shift when no ID is given", async () => {
      repository.findCurrentShiftForDsp.mockResolvedValue(shiftRow());
      const tool = new GetShiftDetailsTool(repository as never);

      const result = await tool.execute(dspContext(), {});

      expect(repository.findCurrentShiftForDsp).toHaveBeenCalledWith(
        'org-1',
        'dsp-1',
        NOW,
      );
      expect(result.outcome).toBe('ok');
    });
  });

  describe('phase 2 tools', () => {
    it('get_shift_care_plan_status summarises checklist counts', async () => {
      repository.fetchShiftById.mockResolvedValue(shiftRow());
      repository.summarizeCarePlanItems.mockResolvedValue([
        { status: 'COMPLETED', total: 3, required_total: 2 },
        { status: 'PENDING', total: 2, required_total: 1 },
      ]);
      const tool = new GetShiftCarePlanStatusTool(repository as never);

      const result = await tool.execute(dspContext(), { shiftId: SHIFT_ID });

      expect(repository.summarizeCarePlanItems).toHaveBeenCalledWith(SHIFT_ID);
      expect(result.answer).toContain('Completed: 3 of 5');
      expect(result.answer).toContain('Still pending: 2 (1 required)');
    });

    it('get_shift_care_plan_status enforces shift ownership', async () => {
      repository.fetchShiftById.mockResolvedValue(
        shiftRow({ caregiver_id: 'dsp-2' }),
      );
      const tool = new GetShiftCarePlanStatusTool(repository as never);

      const result = await tool.execute(dspContext(), { shiftId: SHIFT_ID });

      expect(result.outcome).toBe('not_found');
      expect(repository.summarizeCarePlanItems).not.toHaveBeenCalled();
    });

    it('get_incomplete_shifts is self-scoped for DSPs', async () => {
      repository.findIncompleteShifts.mockResolvedValue([
        shiftRow({ documentation_status: 'INCOMPLETE' }),
      ]);
      const tool = new GetIncompleteShiftsTool(repository as never);

      const result = await tool.execute(dspContext(), {});

      expect(repository.findIncompleteShifts).toHaveBeenCalledWith({
        orgId: 'org-1',
        dspId: 'dsp-1',
      });
      expect(result.answer).toContain('documentation incomplete');
    });

    it('get_my_support_tickets only reads the caller’s tickets and redacts subjects', async () => {
      repository.findSupportTickets.mockResolvedValue([
        {
          ticket_number: 'RG-12',
          subject: 'Call me at 503-555-1234 about login',
          status: 'IN_PROGRESS',
          priority: 'HIGH',
          updated_at: NOW,
        },
      ]);
      const tool = new GetMySupportTicketsTool(repository as never);

      const result = await tool.execute(
        adminContext([RbacModule.SUPPORT_TICKETS]),
        { scope: 'org' },
      );

      expect(repository.findSupportTickets).toHaveBeenCalledWith({
        orgId: 'org-1',
        userId: 'admin-1',
        openOnly: false,
      });
      expect(result.answer).toContain('RG-12');
      expect(result.answer).toContain('[phone]');
      expect(result.answer).not.toContain('555-1234');
    });
  });

  describe('phase 3 tools', () => {
    it('get_pending_forms uses the caller role and user', async () => {
      repository.findPendingForms.mockResolvedValue([
        { template_id: 't-1', name: 'Annual training', submission_status: 'DRAFT' },
      ]);
      const tool = new GetPendingFormsTool(repository as never);

      const result = await tool.execute(dspContext(), {});

      expect(repository.findPendingForms).toHaveBeenCalledWith({
        orgId: 'org-1',
        userId: 'dsp-1',
        roleId: 'role-1',
      });
      expect(result.answer).toContain('Annual training — draft saved');
    });

    it('get_active_alerts is self-scoped for DSPs and org-wide with ALERTS permission', async () => {
      const tool = new GetActiveAlertsTool(repository as never);

      await tool.execute(dspContext(), { scope: 'org' });
      expect(repository.findActiveAlerts).toHaveBeenLastCalledWith({
        orgId: 'org-1',
        userId: 'dsp-1',
      });

      await tool.execute(adminContext([RbacModule.ALERTS]), {});
      expect(repository.findActiveAlerts).toHaveBeenLastCalledWith({
        orgId: 'org-1',
        userId: null,
      });
    });

    it('get_dsp_list requires DSP_MANAGEMENT permission', async () => {
      const tool = new GetDspListTool(repository as never);

      const denied = await tool.execute(dspContext(), {});
      expect(denied.outcome).toBe('denied');
      expect(repository.findDsps).not.toHaveBeenCalled();

      repository.findDsps.mockResolvedValue([
        {
          id: 'dsp-1',
          first_name: 'Sam',
          last_name: 'Lee',
          status: 'ACTIVE',
          client_count: 2,
        },
      ]);
      const allowed = await tool.execute(
        adminContext([RbacModule.DSP_MANAGEMENT]),
        {},
      );
      expect(repository.findDsps).toHaveBeenCalledWith('org-1');
      expect(allowed.answer).toContain('Sam Lee · Active · 2 assigned clients');
    });

    it('get_dsp_list is available to super admins', async () => {
      const tool = new GetDspListTool(repository as never);
      const context = adminContext();
      context.access = { ...context.access, isSuperAdmin: true };

      const result = await tool.execute(context, {});

      expect(result.outcome).toBe('ok');
      expect(repository.findDsps).toHaveBeenCalledWith('org-1');
    });

    it('get_report_summary totals shifts and hours for the caller', async () => {
      repository.summarizeShifts.mockResolvedValue([
        { status: 'COMPLETED', total: 3, hours: 12.5, incomplete_docs: 1 },
        { status: 'SCHEDULED', total: 2, hours: 0, incomplete_docs: 0 },
      ]);
      const tool = new GetReportSummaryTool(repository as never);

      const result = await tool.execute(dspContext(), {});

      expect(repository.summarizeShifts).toHaveBeenCalledWith({
        orgId: 'org-1',
        dspId: 'dsp-1',
        from: new Date('2026-02-25T12:00:00Z'),
        to: NOW,
      });
      expect(result.answer).toContain('Shifts: 5');
      expect(result.answer).toContain('Hours worked: 12.5');
      expect(result.answer).toContain('incomplete documentation: 1');
    });

    it('get_client_summary hides unassigned clients from DSPs', async () => {
      const tool = new GetClientSummaryTool(repository as never);

      const result = await tool.execute(dspContext(), { clientId: CLIENT_ID });

      expect(repository.isClientAssignedToDsp).toHaveBeenCalledWith(
        'org-1',
        CLIENT_ID,
        'dsp-1',
      );
      expect(result.outcome).toBe('not_found');
      expect(repository.findClientDetail).not.toHaveBeenCalled();
    });

    it('get_client_summary summarises an assigned client by initials', async () => {
      repository.isClientAssignedToDsp.mockResolvedValue(true);
      repository.findClientDetail.mockResolvedValue({
        id: CLIENT_ID,
        first_name: 'Jane',
        last_name: 'Doe',
        status: 'ACTIVE',
        available_hours: '20.00',
        monthly_hours_allocation: '40.00',
        available_miles: null,
        shifts_last_30_days: 6,
        upcoming_shifts: 2,
        open_alerts: 1,
      });
      const tool = new GetClientSummaryTool(repository as never);

      const result = await tool.execute(dspContext(), { clientId: CLIENT_ID });

      expect(result.answer).toContain('Client J.D.');
      expect(result.answer).toContain('Available hours: 20.0 of 40.0 monthly');
      expect(result.answer).toContain('Open alerts: 1');
      expect(result.answer).not.toContain('Jane');
    });
  });
});
