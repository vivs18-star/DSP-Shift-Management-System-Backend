import { Injectable } from '@nestjs/common';
import {
  ActionScope,
  ActionToolArgs,
  ActionToolInvocation,
  ActionToolName,
  ShiftRange,
} from './action-agent.types';

export enum AgentRoute {
  /** Support issues / live-support requests → external SupportAgent. */
  SUPPORT = 'support',
  /** Live data lookups → local, read-only ActionAgent. */
  ACTION = 'action',
  /** Everything else → external KnowledgeAgent (which escalates to SupportAgent when unresolved). */
  KNOWLEDGE = 'knowledge',
}

export type AgentRouteDecision =
  | { route: AgentRoute.SUPPORT | AgentRoute.KNOWLEDGE; invocation: null }
  | { route: AgentRoute.ACTION; invocation: ActionToolInvocation };

const UUID_IN_TEXT =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;

const SUPPORT_PATTERNS: RegExp[] = [
  /\b(live|human|real)\s+(support|agent|person|help)\b/,
  /\b(talk|speak|chat)\s+(to|with)\s+(a|an|someone|somebody|support|human|person|staff|admin)\b/,
  /\b(open|create|file|submit|raise|start|log)\s+(a|an|new|another)\s+(support\s+)?(ticket|case)\b/,
  /\b(create|file|submit|raise|log)\s+(support\s+)?(ticket|case)\b/,
  /\b(report|reporting)\s+(a|an)\s+(bug|problem|issue|outage)\b/,
  /\b(isn't|isnt|is\s+not|not|stopped|keeps?)\s+(working|crashing|loading)\b/,
  /\b(contact|reach)\s+support\b/,
  /\bconnect\s+me\b/,
  /\bescalate\b/,
];

/** How-to / navigation questions stay with the KnowledgeAgent. */
const KNOWLEDGE_GUARD =
  /\b(how\s+(do|can|should|would|to|does)|where\s+(can|do|should|would)\s+i\s+(find|see|view|go|look|manage|access|review|check|edit|change)|why\b|what\s+should\b|explain\b|steps?\s+to\b|instructions?\b|tutorial\b|training\b)/;

type IntentRule = {
  tool: ActionToolName;
  test: (text: string, hasUuid: boolean) => boolean;
};

const has = (text: string, pattern: RegExp) => pattern.test(text);

const INTENT_RULES: IntentRule[] = [
  {
    tool: 'get_my_support_tickets',
    test: (t) =>
      has(t, /\b(my|open|existing|recent|status\s+of(\s+my)?|any)\s+(support\s+)?tickets?\b/) ||
      has(t, /\b(support\s+)?tickets?\b.*\b(status|update|progress)\b/),
  },
  {
    tool: 'get_pending_forms',
    test: (t) =>
      has(t, /\b(pending|outstanding|incomplete|assigned|due|my|unfinished|unsubmitted|any|open)\s+(\w+\s+)?forms?\b/) ||
      has(t, /\bforms?\b.*\b(pending|due|to\s+(fill|complete|submit)|assigned|need)/),
  },
  {
    tool: 'get_active_alerts',
    test: (t) =>
      !has(t, /\b(email|settings?|configure|set\s*up|notifications?\s+settings)\b/) &&
      (has(t, /\b(my|active|open|current|any|show|list|pending|unresolved|new|high|org|our|all)\b.*\balerts?\b/) ||
        has(t, /\balerts?\b.*\b(today|open|active|for\s+me|pending)\b/)),
  },
  {
    tool: 'get_shift_care_plan_status',
    test: (t) =>
      has(t, /\bcare\s*plan\b.*\b(status|progress|complete|completed|done|left|remaining|pending|finished)\b/) ||
      has(t, /\b(status|progress|left|remaining|pending|done)\b.*\bcare\s*plan\b/),
  },
  {
    tool: 'get_incomplete_shifts',
    test: (t) =>
      has(t, /\b(incomplete|unfinished|missing|unsubmitted|not\s+submitted|rejected|draft)\s+(\w+\s+)?(shifts?|documentation|docs|notes|visits?|time\s*sheets?)\b/) ||
      has(t, /\b(shifts?|documentation|visits?)\b.*\b(incomplete|unfinished|need(s)?\s+(attention|work|fixing)|not\s+(submitted|complete))\b/),
  },
  {
    tool: 'get_dsp_list',
    test: (t) =>
      has(t, /\b(list|show|all|our|which|how\s+many|active)\b.*\b(dsps|caregivers|direct\s+support\s+professionals)\b/) ||
      has(t, /\bdsp\s+(list|roster|directory)\b/),
  },
  {
    tool: 'get_client_summary',
    test: (t, hasUuid) =>
      has(t, /\bclients?\b.*\b(summary|overview|stats|statistics|breakdown)\b/) ||
      has(t, /\b(summary|overview|stats)\b.*\bclients?\b/) ||
      (hasUuid && has(t, /\bclient\b/) && !has(t, /\b(shift|visit)\b/)),
  },
  {
    tool: 'get_report_summary',
    test: (t, hasUuid) =>
      !hasUuid &&
      has(
        t,
        /\b(summary|stats|statistics|metrics|overview|totals?)\b|\b(weekly|daily|shift|hours|my|org|organization|team)\s+reports?\b|\breports?\s+summary\b/,
      ) &&
      has(t, /\b(shifts?|hours|week|weekly|today|my|org|organization|team)\b/),
  },
  {
    tool: 'get_shift_details',
    test: (t, hasUuid) =>
      (hasUuid && has(t, /\b(shift|visit)\b/)) ||
      has(t, /\b(shift|visit)\s+(details?|info|information)\b/) ||
      has(t, /\b(details?|info|information)\s+(about|on|for)\s+(my\s+|this\s+|the\s+|current\s+)*(shift|visit)\b/),
  },
  {
    tool: 'get_my_clients',
    test: (t) =>
      has(t, /\b(my|assigned|our|all|which|list)\s+(\w+\s+)?clients?\b/) ||
      has(t, /\bclients?\b.*\b(assigned|i\s+(have|support|work\s+with|care\s+for))\b/) ||
      has(t, /\bwho\s+(am\s+i|are\s+my)\b.*\b(assigned|clients?)\b/),
  },
  {
    tool: 'get_my_shifts',
    test: (t, hasUuid) =>
      hasUuid ||
      has(t, /\b(my|upcoming|next|today'?s|tomorrow'?s|scheduled|this\s+week'?s|our|all|org|organization'?s|any)\s+(\w+\s+)?(shifts?|schedule|visits?)\b/) ||
      has(t, /\b(shifts?|schedule)\b.*\b(today|tonight|tomorrow|this\s+week|upcoming|next|later)\b/) ||
      has(t, /\bwhen\s+(is|am)\s+(my|i)\b.*\b(shift|working|work|scheduled)\b/) ||
      has(t, /\bam\s+i\s+(working|scheduled)\b/),
  },
];

function normalize(message: string): string {
  return message.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
}

function detectRange(text: string): ShiftRange | undefined {
  if (/\btomorrow\b/.test(text)) return 'tomorrow';
  if (/\b(today|tonight|this\s+morning|this\s+afternoon)\b/.test(text)) {
    return 'today';
  }
  if (/\b(last|past|previous|recent)\b/.test(text)) return 'recent';
  if (/\b(this\s+week|next\s+7\s+days|week)\b/.test(text)) return 'week';
  if (/\b(upcoming|next|future|coming)\b/.test(text)) return 'upcoming';
  return undefined;
}

function detectScope(text: string): ActionScope | undefined {
  if (
    /\b(all|org|organization|organisation|team|everyone|everybody|company|agency|our)\b/.test(
      text,
    )
  ) {
    return 'org';
  }
  if (/\b(my|mine|me|i|i'm|am\s+i)\b/.test(text)) {
    return 'self';
  }
  return undefined;
}

/**
 * Deterministic Help Chat router (issue #509). Priority:
 *  1. support issues → SupportAgent (external)
 *  2. live data queries → ActionAgent (local, read-only)
 *  3. knowledge questions → KnowledgeAgent (external; unresolved → SupportAgent)
 */
@Injectable()
export class AgentRouter {
  route(
    message: string,
    options: { escalate?: boolean; confirm?: boolean } = {},
  ): AgentRouteDecision {
    if (options.escalate) {
      return { route: AgentRoute.SUPPORT, invocation: null };
    }
    // Pending confirmations belong to the external agent's own flow.
    if (options.confirm) {
      return { route: AgentRoute.KNOWLEDGE, invocation: null };
    }

    const text = normalize(message ?? '');
    if (!text) {
      return { route: AgentRoute.KNOWLEDGE, invocation: null };
    }

    if (SUPPORT_PATTERNS.some((pattern) => pattern.test(text))) {
      return { route: AgentRoute.SUPPORT, invocation: null };
    }

    const invocation = this.detectActionIntent(text);
    if (invocation) {
      return { route: AgentRoute.ACTION, invocation };
    }

    return { route: AgentRoute.KNOWLEDGE, invocation: null };
  }

  detectActionIntent(text: string): ActionToolInvocation | null {
    const uuidMatch = UUID_IN_TEXT.exec(text);
    const uuid = uuidMatch ? uuidMatch[0] : undefined;

    if (!uuid && KNOWLEDGE_GUARD.test(text)) {
      return null;
    }

    const rule = INTENT_RULES.find((candidate) =>
      candidate.test(text, Boolean(uuid)),
    );
    if (!rule) {
      return null;
    }

    let tool = rule.tool;
    // A bare shift ID (no other intent) means "tell me about this shift".
    if (tool === 'get_my_shifts' && uuid) {
      tool = 'get_shift_details';
    }

    const args: ActionToolArgs = {};
    const range = detectRange(text);
    if (range) args.range = range;
    const scope = detectScope(text);
    if (scope) args.scope = scope;
    if (uuid) {
      if (tool === 'get_client_summary') {
        args.clientId = uuid;
      } else if (
        tool === 'get_shift_details' ||
        tool === 'get_shift_care_plan_status'
      ) {
        args.shiftId = uuid;
      }
    }

    return { tool, args };
  }
}
