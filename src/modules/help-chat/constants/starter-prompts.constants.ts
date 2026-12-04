import { Roles } from '@common/constants';

const DEFAULT_STARTER_PROMPTS = [
  'How do I get started?',
  'Where can I find my assigned shifts?',
  'Who should I contact for support?',
];

const ROLE_STARTER_PROMPTS: Record<string, string[]> = {
  [Roles.DSP]: [
    'Show me the interactive DSP training',
    'How do I clock in offline?',
    'How do I complete shift documentation?',
    'What should I do if GPS is unavailable?',
  ],
  [Roles.ADMIN]: [
    'How do I review incomplete shift documentation?',
    'How do I approve completed shifts?',
    'Where do I manage user permissions?',
  ],
  [Roles.SUPERADMIN]: [
    'How do I configure organization settings?',
    'How do I manage roles and permissions?',
    'Where can I review system-wide reports?',
  ],
  [Roles.CARE_COORDINATOR]: [
    'How do I review client care plans?',
    'How do I follow up on incomplete documentation?',
    'Where do I view assigned clients?',
  ],
};

export function getStarterPromptsForRole(role?: string): string[] {
  if (!role) {
    return DEFAULT_STARTER_PROMPTS;
  }
  return ROLE_STARTER_PROMPTS[role] ?? DEFAULT_STARTER_PROMPTS;
}
