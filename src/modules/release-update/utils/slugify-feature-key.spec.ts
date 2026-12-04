import { slugifyFeatureKey } from './slugify-feature-key';

describe('slugifyFeatureKey', () => {
  it('normalizes case, punctuation, and whitespace', () => {
    expect(slugifyFeatureKey("What's New In-App")).toBe('whats-new-in-app');
    expect(slugifyFeatureKey('  Faster---Scheduling! ')).toBe(
      'faster-scheduling',
    );
  });
});
