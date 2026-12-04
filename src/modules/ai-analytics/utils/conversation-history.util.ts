import type { AiAnalyticsChatMessageDto } from '../dto/chat.dto';

export const AI_ANALYTICS_HISTORY_MAX_CHARS = 4000;
export const AI_ANALYTICS_HISTORY_MAX_TURNS = 8;

/** Longest single turn the AI service's history schema accepts. */
export const AI_ANALYTICS_HISTORY_TURN_MAX_CHARS = 4000;

function clipTurnContent(content: string): string {
  const trimmed = content.trim();
  if (trimmed.length <= AI_ANALYTICS_HISTORY_TURN_MAX_CHARS) {
    return trimmed;
  }
  return `${trimmed.slice(0, AI_ANALYTICS_HISTORY_TURN_MAX_CHARS - 1).trimEnd()}…`;
}

/** Drop empty turns and keep the newest messages within a character budget. */
export function truncateAnalyticsConversationHistory(
  history: AiAnalyticsChatMessageDto[] | undefined,
): AiAnalyticsChatMessageDto[] {
  if (!history?.length) {
    return [];
  }

  // MED-BUG-29: the AI service rejects any turn longer than its 4,000-char
  // schema limit, so one long stored answer used to break every later
  // question in the thread. Clip each turn before it is sent.
  const normalized = history
    .map((item) => ({
      role: item.role,
      content: clipTurnContent(
        typeof item.content === 'string' ? item.content : '',
      ),
    }))
    .filter(
      (item) =>
        (item.role === 'user' || item.role === 'assistant') &&
        item.content.length > 0,
    );

  if (!normalized.length) {
    return [];
  }

  const recent = normalized.slice(-AI_ANALYTICS_HISTORY_MAX_TURNS);
  const selected: AiAnalyticsChatMessageDto[] = [];
  let total = 0;

  for (let index = recent.length - 1; index >= 0; index -= 1) {
    const turn = recent[index];
    const length = turn.content.length;
    if (
      selected.length > 0 &&
      total + length > AI_ANALYTICS_HISTORY_MAX_CHARS
    ) {
      break;
    }
    selected.unshift(turn);
    total += length;
  }

  return selected;
}
