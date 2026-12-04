import {
  truncateAnalyticsConversationHistory,
  AI_ANALYTICS_HISTORY_MAX_CHARS,
  AI_ANALYTICS_HISTORY_TURN_MAX_CHARS,
} from './conversation-history.util';

describe('truncateAnalyticsConversationHistory', () => {
  it('drops empty turns and keeps user/assistant only', () => {
    expect(
      truncateAnalyticsConversationHistory([
        { role: 'user', content: '  hello  ' },
        { role: 'system', content: 'ignored' },
        { role: 'assistant', content: '' },
      ]),
    ).toEqual([{ role: 'user', content: 'hello' }]);
  });

  it('keeps newest turns within the character budget', () => {
    const long = 'x'.repeat(2500);
    const history = [
      { role: 'user' as const, content: long },
      { role: 'assistant' as const, content: 'short reply' },
      { role: 'user' as const, content: 'latest question' },
    ];
    const trimmed = truncateAnalyticsConversationHistory(history);
    expect(trimmed[trimmed.length - 1].content).toBe('latest question');
    const total = trimmed.reduce((sum, t) => sum + t.content.length, 0);
    expect(total).toBeLessThanOrEqual(AI_ANALYTICS_HISTORY_MAX_CHARS);
  });

  it('MED-BUG-29: clips one long stored answer so the thread keeps working', () => {
    const trimmed = truncateAnalyticsConversationHistory([
      { role: 'user', content: 'first question' },
      { role: 'assistant', content: 'y'.repeat(9000) },
    ]);
    expect(trimmed.length).toBeGreaterThan(0);
    for (const turn of trimmed) {
      expect(turn.content.length).toBeLessThanOrEqual(
        AI_ANALYTICS_HISTORY_TURN_MAX_CHARS,
      );
    }
    const total = trimmed.reduce((sum, t) => sum + t.content.length, 0);
    expect(total).toBeLessThanOrEqual(AI_ANALYTICS_HISTORY_MAX_CHARS);
  });

  it('drops turns whose content is not a string', () => {
    expect(
      truncateAnalyticsConversationHistory([
        { role: 'user', content: undefined as unknown as string },
        { role: 'assistant', content: 'ok' },
      ]),
    ).toEqual([{ role: 'assistant', content: 'ok' }]);
  });
});
