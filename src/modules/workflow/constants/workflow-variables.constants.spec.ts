import { TargetObject } from '@modules/workflow/types';
import {
  getWorkflowVariablesForTarget,
  normalizeVariableTargetObject,
} from './workflow-variables.constants';

describe('workflow variables constants', () => {
  it('normalizes CLIENT alias to PATIENT target object', () => {
    expect(normalizeVariableTargetObject('CLIENT')).toBe(TargetObject.PATIENT);
  });

  it('returns patient/client variable list', () => {
    const variables = getWorkflowVariablesForTarget(TargetObject.PATIENT);
    expect(
      variables.some((variable) => variable.key === 'client.firstName'),
    ).toBe(true);
  });
});
