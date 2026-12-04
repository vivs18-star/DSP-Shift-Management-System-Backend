import {
  buildEmergencyPlanMatchText,
  matchEmergencyPlanByKeywords,
} from './emergency-plan-match.util';
import { EmergencyPlanScope } from '@modules/emergency-plan/entities/emergency-plan.entity';

describe('emergency-plan-match.util', () => {
  it('matches statement tokens to plan name and form content', () => {
    const result = matchEmergencyPlanByKeywords('fell down the stairs', [
      {
        id: 'plan-fall',
        name: 'Fall Back Emergency Plan',
        scope: EmergencyPlanScope.GLOBAL,
        matchText: buildEmergencyPlanMatchText({
          name: 'Fall Back Emergency Plan',
          templateName: 'fall down stairs',
          formData: { immediateSteps: 'Keep client still on stairs landing' },
        }),
      },
      {
        id: 'plan-fire',
        name: 'Fire Evacuation',
        scope: EmergencyPlanScope.GLOBAL,
        matchText: 'fire alarm evacuate',
      },
    ]);
    expect(result.planId).toBe('plan-fall');
    expect(result.matchPercent).toBeGreaterThanOrEqual(75);
  });

  it('auto-selects highest percent when multiple plans qualify', () => {
    const result = matchEmergencyPlanByKeywords('severe bleeding hemorrhage', [
      {
        id: 'plan-fall',
        name: 'Fall Emergency Plan',
        scope: EmergencyPlanScope.GLOBAL,
        matchText: 'fall stairs injury',
      },
      {
        id: 'plan-bleed',
        name: 'Severe Bleeding Plan',
        scope: EmergencyPlanScope.GLOBAL,
        matchText: 'severe bleeding hemorrhage',
      },
    ]);
    expect(result.planId).toBe('plan-bleed');
    expect(result.matchPercent).toBeGreaterThanOrEqual(75);
    expect(result.rankedMatches.length).toBe(2);
  });

  it('returns null when nothing matches', () => {
    const result = matchEmergencyPlanByKeywords('weather is nice', [
      {
        id: 'plan-fall',
        name: 'Fall Plan',
        scope: EmergencyPlanScope.GLOBAL,
        matchText: 'fall injury',
      },
    ]);
    expect(result.planId).toBeNull();
  });
});
