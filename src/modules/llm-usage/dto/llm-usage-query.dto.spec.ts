import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { expandFeatureAreas, featureAreaOf } from '../llm-usage.constants';
import { LlmUsageQueryDto } from './llm-usage-query.dto';

describe('LlmUsageQueryDto', () => {
  it('coerces a single feature param to an array', async () => {
    const dto = plainToInstance(LlmUsageQueryDto, { feature: 'rephrase' });
    expect(dto.feature).toEqual(['rephrase']);
    expect(await validate(dto)).toHaveLength(0);
  });

  it('rejects unknown status', async () => {
    const dto = plainToInstance(LlmUsageQueryDto, { status: ['bogus'] });
    expect(await validate(dto)).not.toHaveLength(0);
  });

  it('validates the optional orgId as a UUID', async () => {
    const bad = plainToInstance(LlmUsageQueryDto, { orgId: 'not-a-uuid' });
    expect(await validate(bad)).not.toHaveLength(0);
    const good = plainToInstance(LlmUsageQueryDto, {
      orgId: '00000000-0000-4000-8000-000000000001',
    });
    expect(await validate(good)).toHaveLength(0);
  });
});

describe('llm-usage constants', () => {
  it('expands areas', () => {
    expect(expandFeatureAreas(['Help chat'])).toContain('knowledge_agent');
    expect(expandFeatureAreas(['Nope'])).toEqual([]);
    expect(expandFeatureAreas(undefined)).toBeUndefined();
    expect(featureAreaOf('unknown_x')).toBe('Other');
    expect(featureAreaOf('rephrase')).toBe('Writing assist');
  });
});
