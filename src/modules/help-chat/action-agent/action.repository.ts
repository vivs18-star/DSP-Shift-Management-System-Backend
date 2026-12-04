import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

/**
 * Read-only Postgres access for the Help Chat Action Agent (issue #509).
 *
 * Every statement here is a parameterised SELECT. Every query is scoped by
 * org_id, and per-user queries additionally by the caller's user id; both come
 * from the verified JWT, never from the chat message. Shift notes, addresses,
 * signatures, GPS and other PHI-heavy columns are deliberately not selected.
 *
 * Tables used (checked against the TypeORM entities / migrations):
 *  - visits (shifts), patients (clients), caregiver_patient (DSP ↔ client
 *    assignments), shift_care_plan_items, support_tickets, form_templates +
 *    form_submissions (forms), action_items (alerts), users / org_users /
 *    roles / role_permissions (caller role + permission matrix).
 */

export const ACTION_QUERY_LIMIT = 10;

export type CallerRoleRow = {
  role_id: string;
  role_slug: string;
  in_org: boolean;
};

export type ShiftRow = {
  id: string;
  status: string | null;
  scheduled_start_at: Date | null;
  scheduled_end_at: Date | null;
  started_at: Date | null;
  ended_at: Date | null;
  service_type: string | null;
  documentation_status: string | null;
  caregiver_id: string;
  patient_id: string;
  client_first_name: string | null;
  client_last_name: string | null;
  dsp_first_name: string | null;
  dsp_last_name: string | null;
};

export type ClientRow = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  status: string | null;
};

export type CarePlanStatusRow = {
  status: string;
  total: number;
  required_total: number;
};

export type SupportTicketRow = {
  ticket_number: string;
  subject: string;
  status: string;
  priority: string;
  updated_at: Date;
};

export type PendingFormRow = {
  template_id: string;
  name: string;
  submission_status: string | null;
};

export type AlertRow = {
  id: string;
  alert_type: string | null;
  title: string;
  priority: string;
  status: string;
  created_at: Date;
};

export type DspRow = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  status: string | null;
  client_count: number;
};

export type ShiftStatusSummaryRow = {
  status: string | null;
  total: number;
  hours: number;
  incomplete_docs: number;
};

export type ClientDetailRow = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  status: string | null;
  available_hours: string | number | null;
  monthly_hours_allocation: string | number | null;
  available_miles: string | number | null;
  shifts_last_30_days: number;
  upcoming_shifts: number;
  open_alerts: number;
};

export type ClientStatusCountRow = {
  status: string | null;
  total: number;
};

const SHIFT_TIME = 'COALESCE(v.scheduled_start_at, v.started_at, v.created_at)';

const SHIFT_COLUMNS = `
  v.id,
  v.status,
  v.scheduled_start_at,
  v.scheduled_end_at,
  v.started_at,
  v.ended_at,
  v.service_type,
  v.documentation_status,
  v.caregiver_id,
  v.patient_id,
  p.first_name AS client_first_name,
  p.last_name AS client_last_name,
  u.first_name AS dsp_first_name,
  u.last_name AS dsp_last_name`;

const SHIFT_FROM = `
  FROM visits v
  LEFT JOIN patients p ON p.id = v.patient_id
  LEFT JOIN users u ON u.id = v.caregiver_id`;

const ACTIVE_ALERT_STATUSES = ['PENDING', 'OPEN', 'IN_PROGRESS', 'REOPENED'];

/** Small helper that numbers positional parameters as conditions are added. */
class SqlParams {
  readonly values: unknown[] = [];

  add(value: unknown): string {
    this.values.push(value);
    return `$${this.values.length}`;
  }
}

function clampLimit(limit: number | undefined): number {
  const value = Number(limit ?? ACTION_QUERY_LIMIT);
  if (!Number.isFinite(value) || value < 1) {
    return ACTION_QUERY_LIMIT;
  }
  return Math.min(Math.floor(value), 50);
}

@Injectable()
export class ActionRepository {
  constructor(private readonly dataSource: DataSource) {}

  private async select<T>(sql: string, params: unknown[]): Promise<T[]> {
    const rows: unknown = await this.dataSource.query(sql, params);
    return Array.isArray(rows) ? (rows as T[]) : [];
  }

  // ---------- caller role / permissions (get_user_role_permissions) ----------

  async findCallerRole(
    userId: string,
    orgId: string,
  ): Promise<CallerRoleRow | null> {
    const rows = await this.select<CallerRoleRow>(
      `SELECT r.id AS role_id,
              r.slug AS role_slug,
              (ou.user_id IS NOT NULL) AS in_org
         FROM users u
         JOIN roles r ON r.id = u.role_id
         LEFT JOIN org_users ou ON ou.user_id = u.id AND ou.org_id = $2
        WHERE u.id = $1
          AND u.deleted_at IS NULL
        LIMIT 1`,
      [userId, orgId],
    );
    return rows[0] ?? null;
  }

  async findViewableModules(roleId: string): Promise<string[]> {
    const rows = await this.select<{ module: string }>(
      `SELECT rp.module
         FROM role_permissions rp
        WHERE rp.role_id = $1
          AND rp.can_view = true`,
      [roleId],
    );
    return rows.map((row) => row.module);
  }

  // ---------- shifts ----------

  async findShifts(options: {
    orgId: string;
    dspId: string | null;
    from: Date | null;
    to: Date | null;
    order: 'ASC' | 'DESC';
    limit?: number;
  }): Promise<ShiftRow[]> {
    const params = new SqlParams();
    const conditions = [
      `v.org_id = ${params.add(options.orgId)}`,
      'v.deleted_at IS NULL',
    ];
    if (options.dspId) {
      conditions.push(`v.caregiver_id = ${params.add(options.dspId)}`);
    }
    if (options.from) {
      conditions.push(`${SHIFT_TIME} >= ${params.add(options.from)}`);
    }
    if (options.to) {
      conditions.push(`${SHIFT_TIME} < ${params.add(options.to)}`);
    }
    const order = options.order === 'DESC' ? 'DESC' : 'ASC';
    const limit = params.add(clampLimit(options.limit));

    return this.select<ShiftRow>(
      `SELECT ${SHIFT_COLUMNS}
       ${SHIFT_FROM}
        WHERE ${conditions.join(' AND ')}
        ORDER BY ${SHIFT_TIME} ${order}
        LIMIT ${limit}`,
      params.values,
    );
  }

  /** fetch_shift_by_id(): one org-scoped shift; ownership is checked by the caller. */
  async fetchShiftById(orgId: string, shiftId: string): Promise<ShiftRow | null> {
    const rows = await this.select<ShiftRow>(
      `SELECT ${SHIFT_COLUMNS}
       ${SHIFT_FROM}
        WHERE v.org_id = $1
          AND v.id = $2
          AND v.deleted_at IS NULL
        LIMIT 1`,
      [orgId, shiftId],
    );
    return rows[0] ?? null;
  }

  /** The DSP's running shift, else their most recent one started up to now. */
  async findCurrentShiftForDsp(
    orgId: string,
    dspId: string,
    now: Date,
  ): Promise<ShiftRow | null> {
    const rows = await this.select<ShiftRow>(
      `SELECT ${SHIFT_COLUMNS}
       ${SHIFT_FROM}
        WHERE v.org_id = $1
          AND v.caregiver_id = $2
          AND v.deleted_at IS NULL
          AND ${SHIFT_TIME} <= $3
        ORDER BY (v.status = 'RUNNING') DESC, ${SHIFT_TIME} DESC
        LIMIT 1`,
      [orgId, dspId, now],
    );
    return rows[0] ?? null;
  }

  async findIncompleteShifts(options: {
    orgId: string;
    dspId: string | null;
    limit?: number;
  }): Promise<ShiftRow[]> {
    const params = new SqlParams();
    const conditions = [
      `v.org_id = ${params.add(options.orgId)}`,
      'v.deleted_at IS NULL',
      `(v.documentation_status = 'INCOMPLETE' OR v.status IN ('DRAFT', 'REJECTED'))`,
    ];
    if (options.dspId) {
      conditions.push(`v.caregiver_id = ${params.add(options.dspId)}`);
    }
    const limit = params.add(clampLimit(options.limit));

    return this.select<ShiftRow>(
      `SELECT ${SHIFT_COLUMNS}
       ${SHIFT_FROM}
        WHERE ${conditions.join(' AND ')}
        ORDER BY ${SHIFT_TIME} DESC
        LIMIT ${limit}`,
      params.values,
    );
  }

  async summarizeShifts(options: {
    orgId: string;
    dspId: string | null;
    from: Date;
    to: Date;
  }): Promise<ShiftStatusSummaryRow[]> {
    const params = new SqlParams();
    const conditions = [
      `v.org_id = ${params.add(options.orgId)}`,
      'v.deleted_at IS NULL',
      `${SHIFT_TIME} >= ${params.add(options.from)}`,
      `${SHIFT_TIME} < ${params.add(options.to)}`,
    ];
    if (options.dspId) {
      conditions.push(`v.caregiver_id = ${params.add(options.dspId)}`);
    }

    return this.select<ShiftStatusSummaryRow>(
      `SELECT v.status,
              COUNT(*)::int AS total,
              COALESCE(SUM(
                CASE WHEN v.started_at IS NOT NULL AND v.ended_at IS NOT NULL
                     THEN EXTRACT(EPOCH FROM (v.ended_at - v.started_at)) / 3600
                     ELSE 0 END
              ), 0)::float AS hours,
              COUNT(*) FILTER (WHERE v.documentation_status = 'INCOMPLETE')::int AS incomplete_docs
         FROM visits v
        WHERE ${conditions.join(' AND ')}
        GROUP BY v.status`,
      params.values,
    );
  }

  // ---------- care plan ----------

  async summarizeCarePlanItems(shiftId: string): Promise<CarePlanStatusRow[]> {
    return this.select<CarePlanStatusRow>(
      `SELECT i.status,
              COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE i.is_required = true)::int AS required_total
         FROM shift_care_plan_items i
        WHERE i.visit_id = $1
          AND i.deleted_at IS NULL
        GROUP BY i.status`,
      [shiftId],
    );
  }

  // ---------- clients ----------

  async findClients(options: {
    orgId: string;
    dspId: string | null;
    limit?: number;
  }): Promise<ClientRow[]> {
    const params = new SqlParams();
    const orgParam = params.add(options.orgId);
    const join = options.dspId
      ? `JOIN caregiver_patient cp
           ON cp.patient_id = p.id
          AND cp.deleted_at IS NULL
          AND cp.user_id = ${params.add(options.dspId)}`
      : '';
    const limit = params.add(clampLimit(options.limit));

    return this.select<ClientRow>(
      `SELECT DISTINCT p.id, p.first_name, p.last_name, p.status
         FROM patients p
         ${join}
        WHERE p.org_id = ${orgParam}
          AND p.deleted_at IS NULL
        ORDER BY p.first_name, p.last_name, p.id
        LIMIT ${limit}`,
      params.values,
    );
  }

  async isClientAssignedToDsp(
    orgId: string,
    clientId: string,
    dspId: string,
  ): Promise<boolean> {
    const rows = await this.select<{ id: string }>(
      `SELECT cp.id
         FROM caregiver_patient cp
         JOIN patients p ON p.id = cp.patient_id
        WHERE p.org_id = $1
          AND cp.patient_id = $2
          AND cp.user_id = $3
          AND cp.deleted_at IS NULL
          AND p.deleted_at IS NULL
        LIMIT 1`,
      [orgId, clientId, dspId],
    );
    return rows.length > 0;
  }

  async findClientDetail(
    orgId: string,
    clientId: string,
    now: Date,
  ): Promise<ClientDetailRow | null> {
    const rows = await this.select<ClientDetailRow>(
      `SELECT p.id,
              p.first_name,
              p.last_name,
              p.status,
              p.available_hours,
              p.monthly_hours_allocation,
              p.available_miles,
              (SELECT COUNT(*)::int FROM visits v
                WHERE v.patient_id = p.id AND v.org_id = $1 AND v.deleted_at IS NULL
                  AND ${SHIFT_TIME} >= ($3::timestamp - interval '30 days')
                  AND ${SHIFT_TIME} < $3) AS shifts_last_30_days,
              (SELECT COUNT(*)::int FROM visits v
                WHERE v.patient_id = p.id AND v.org_id = $1 AND v.deleted_at IS NULL
                  AND ${SHIFT_TIME} >= $3) AS upcoming_shifts,
              (SELECT COUNT(*)::int FROM action_items a
                WHERE a.client_id = p.id AND a.org_id = $1
                  AND a.type = 'ALERT'
                  AND a.status IN ('PENDING', 'OPEN', 'IN_PROGRESS', 'REOPENED')) AS open_alerts
         FROM patients p
        WHERE p.org_id = $1
          AND p.id = $2
          AND p.deleted_at IS NULL
        LIMIT 1`,
      [orgId, clientId, now],
    );
    return rows[0] ?? null;
  }

  async countClientsByStatus(
    orgId: string,
    dspId: string | null,
  ): Promise<ClientStatusCountRow[]> {
    const params = new SqlParams();
    const orgParam = params.add(orgId);
    const join = dspId
      ? `JOIN caregiver_patient cp
           ON cp.patient_id = p.id
          AND cp.deleted_at IS NULL
          AND cp.user_id = ${params.add(dspId)}`
      : '';

    return this.select<ClientStatusCountRow>(
      `SELECT p.status, COUNT(DISTINCT p.id)::int AS total
         FROM patients p
         ${join}
        WHERE p.org_id = ${orgParam}
          AND p.deleted_at IS NULL
        GROUP BY p.status`,
      params.values,
    );
  }

  // ---------- support tickets ----------

  async findSupportTickets(options: {
    orgId: string;
    userId: string | null;
    openOnly: boolean;
    limit?: number;
  }): Promise<SupportTicketRow[]> {
    const params = new SqlParams();
    const conditions = [
      `t.org_id = ${params.add(options.orgId)}`,
      't.deleted_at IS NULL',
    ];
    if (options.userId) {
      const userParam = params.add(options.userId);
      conditions.push(
        `(t.requester_user_id = ${userParam} OR t.created_by_user_id = ${userParam})`,
      );
    }
    if (options.openOnly) {
      conditions.push(`t.status NOT IN ('RESOLVED', 'CLOSED')`);
    }
    const limit = params.add(clampLimit(options.limit));

    return this.select<SupportTicketRow>(
      `SELECT t.ticket_number, t.subject, t.status, t.priority, t.updated_at
         FROM support_tickets t
        WHERE ${conditions.join(' AND ')}
        ORDER BY t.updated_at DESC
        LIMIT ${limit}`,
      params.values,
    );
  }

  // ---------- forms ----------

  /**
   * Published generic forms assigned to the caller (by role, or individually)
   * that the caller has not submitted yet, including ones saved as a draft.
   */
  async findPendingForms(options: {
    orgId: string;
    userId: string;
    roleId: string;
    limit?: number;
  }): Promise<PendingFormRow[]> {
    return this.select<PendingFormRow>(
      `SELECT t.id AS template_id,
              t.name,
              latest.status AS submission_status
         FROM form_templates t
         LEFT JOIN LATERAL (
           SELECT s.status
             FROM form_submissions s
            WHERE s.template_id = t.id
              AND s.org_id = $1
              AND s.submitted_by = $2
              AND s.deleted_at IS NULL
            ORDER BY (s.status = 'SUBMITTED') DESC, s.updated_at DESC
            LIMIT 1
         ) latest ON true
        WHERE t.org_id = $1
          AND t.deleted_at IS NULL
          AND t.status = 'PUBLISHED'
          AND t.template_type = 'GENERIC_FORM'
          AND $3 = ANY(t.user_roles)
          AND (t.target_audience <> 'INDIVIDUAL_USER' OR $2 = ANY(t.target_entity_ids))
          AND (latest.status IS NULL OR latest.status <> 'SUBMITTED')
        ORDER BY t.name
        LIMIT $4`,
      [options.orgId, options.userId, options.roleId, clampLimit(options.limit)],
    );
  }

  // ---------- alerts ----------

  async findActiveAlerts(options: {
    orgId: string;
    userId: string | null;
    limit?: number;
  }): Promise<AlertRow[]> {
    const params = new SqlParams();
    const conditions = [
      `a.org_id = ${params.add(options.orgId)}`,
      `a.type = 'ALERT'`,
      `a.status = ANY(${params.add(ACTIVE_ALERT_STATUSES)})`,
    ];
    if (options.userId) {
      const userParam = params.add(options.userId);
      conditions.push(
        `(a.dsp_id = ${userParam} OR a.assigned_to_id = ${userParam})`,
      );
    }
    const limit = params.add(clampLimit(options.limit));

    return this.select<AlertRow>(
      `SELECT a.id, a.alert_type, a.title, a.priority, a.status, a.created_at
         FROM action_items a
        WHERE ${conditions.join(' AND ')}
        ORDER BY CASE a.priority WHEN 'HIGH' THEN 0 WHEN 'MEDIUM' THEN 1 ELSE 2 END,
                 a.created_at DESC
        LIMIT ${limit}`,
      params.values,
    );
  }

  // ---------- DSPs ----------

  async findDsps(orgId: string, limit?: number): Promise<DspRow[]> {
    return this.select<DspRow>(
      `SELECT u.id,
              u.first_name,
              u.last_name,
              u.status::text AS status,
              (SELECT COUNT(DISTINCT cp.patient_id)::int
                 FROM caregiver_patient cp
                 JOIN patients p ON p.id = cp.patient_id
                WHERE cp.user_id = u.id
                  AND cp.deleted_at IS NULL
                  AND p.org_id = $1
                  AND p.deleted_at IS NULL) AS client_count
         FROM users u
         JOIN org_users ou ON ou.user_id = u.id AND ou.org_id = $1
         JOIN roles r ON r.id = u.role_id
        WHERE r.slug = 'DSP'
          AND u.deleted_at IS NULL
        ORDER BY u.first_name, u.last_name, u.id
        LIMIT $2`,
      [orgId, clampLimit(limit)],
    );
  }
}
