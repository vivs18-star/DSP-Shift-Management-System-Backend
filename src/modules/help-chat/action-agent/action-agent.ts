import { Injectable, Logger } from '@nestjs/common';
import { Roles, isFamilyPortalRole } from '@common/constants';
import {
  ActionAccess,
  ActionAgentReply,
  ActionCallerContext,
  ActionToolInvocation,
} from './action-agent.types';
import { ActionRepository } from './action.repository';
import { ToolRegistry } from './tool-registry';

export const ACTION_AGENT_NAME = 'action';

export const ACTION_AGENT_ERROR_ANSWER =
  "Sorry, I couldn't look that up right now. Please try again in a moment, or check the app directly.";

export const ACTION_AGENT_FORBIDDEN_ANSWER =
  'Live data lookups in Help Chat are only available to staff accounts in this organization.';

/**
 * Read-only Action Agent for Help Chat (issue #509).
 *
 * Resolves the caller's role and RBAC view permissions from Postgres
 * (get_user_role_permissions), then runs exactly one registered lookup tool.
 * Logs carry only tool name, outcome, row count and opaque ids — never the
 * message, the answer or any PHI.
 */
@Injectable()
export class ActionAgent {
  private readonly logger = new Logger(ActionAgent.name);

  constructor(
    private readonly repository: ActionRepository,
    private readonly registry: ToolRegistry,
  ) {}

  /** get_user_role_permissions(): role + viewable RBAC modules for the caller in this org. */
  async getUserRolePermissions(
    caller: ActionCallerContext,
  ): Promise<ActionAccess | null> {
    const role = await this.repository.findCallerRole(
      caller.userId,
      caller.orgId,
    );
    if (!role) {
      return null;
    }
    const roleSlug = (role.role_slug ?? '').trim().toUpperCase();
    const isSuperAdmin = roleSlug === (Roles.SUPERADMIN as string);
    if (!isSuperAdmin && !role.in_org) {
      return null;
    }

    const modules = isSuperAdmin
      ? []
      : await this.repository.findViewableModules(role.role_id);
    return {
      roleId: role.role_id,
      roleSlug,
      isSuperAdmin,
      isDsp: roleSlug === (Roles.DSP as string),
      isFamilyPortal: isFamilyPortalRole(roleSlug),
      viewableModules: new Set(modules),
    };
  }

  async handle(
    invocation: ActionToolInvocation,
    caller: ActionCallerContext,
    now: Date = new Date(),
  ): Promise<ActionAgentReply> {
    const tool = this.registry.get(invocation.tool);
    if (!tool) {
      return this.reply(
        ACTION_AGENT_ERROR_ANSWER,
        [],
        false,
        'action_tool_unknown',
      );
    }

    try {
      const access = await this.getUserRolePermissions(caller);
      if (!access || access.isFamilyPortal) {
        this.logger.log(
          `Action tool ${tool.name} denied (no staff access) session=${caller.sessionId ?? 'n/a'}`,
        );
        return this.reply(
          ACTION_AGENT_FORBIDDEN_ANSWER,
          [tool.name],
          true,
          'action_denied',
        );
      }

      const result = await tool.execute(
        { caller, access, now },
        invocation.args,
      );
      this.logger.log(
        `Action tool ${tool.name} outcome=${result.outcome} rows=${result.rowCount} session=${caller.sessionId ?? 'n/a'}`,
      );
      return this.reply(
        result.answer,
        [tool.name],
        true,
        result.outcome === 'ok' ? null : `action_${result.outcome}`,
      );
    } catch (error) {
      // Error name only: driver messages can echo query parameters.
      const errorName = error instanceof Error ? error.name : 'UnknownError';
      this.logger.warn(
        `Action tool ${tool.name} failed (${errorName}) session=${caller.sessionId ?? 'n/a'}`,
      );
      return this.reply(
        ACTION_AGENT_ERROR_ANSWER,
        [tool.name],
        false,
        'action_tool_error',
      );
    }
  }

  private reply(
    answer: string,
    toolsUsed: string[],
    grounded: boolean,
    fallbackReason: string | null,
  ): ActionAgentReply {
    return {
      agent: ACTION_AGENT_NAME,
      answer,
      toolsUsed,
      grounded,
      fallbackReason,
    };
  }
}
