import {
  getReminderStopConfig,
  isFieldValueFilled,
  isReminderStopConditionMet,
  normalizeTagOverrides,
  ReminderStopCondition,
  resolveTagOverride,
  validateReminderStopConfig,
  validateTagOverrides,
} from './notification-reminder.util';

const TAG_NEW_HIRE = '11111111-1111-4111-8111-111111111111';
const TAG_SENIOR = '22222222-2222-4222-8222-222222222222';
const TEMPLATE_WELCOME = '33333333-3333-4333-8333-333333333333';

describe('notification reminder utils', () => {
  describe('tag overrides', () => {
    it('normalizes overrides and drops entries without a tag', () => {
      expect(
        normalizeTagOverrides([
          {
            tagId: ` ${TAG_NEW_HIRE} `,
            templateId: TEMPLATE_WELCOME,
            repeatIntervalMinutes: '2',
          },
          { templateId: TEMPLATE_WELCOME },
          null,
          { tagId: TAG_SENIOR, repeatIntervalMinutes: -5 },
        ]),
      ).toEqual([
        {
          tagId: TAG_NEW_HIRE,
          templateId: TEMPLATE_WELCOME,
          repeatIntervalMinutes: 2,
        },
        { tagId: TAG_SENIOR },
      ]);
      expect(normalizeTagOverrides('nope')).toEqual([]);
    });

    it('applies the first matching override in configured order', () => {
      const overrides = normalizeTagOverrides([
        { tagId: TAG_NEW_HIRE, repeatIntervalMinutes: 2 },
        { tagId: TAG_SENIOR, repeatIntervalMinutes: 30 },
      ]);
      expect(
        resolveTagOverride(overrides, [TAG_SENIOR, TAG_NEW_HIRE])?.tagId,
      ).toBe(TAG_NEW_HIRE);
      expect(resolveTagOverride(overrides, [TAG_SENIOR])?.tagId).toBe(
        TAG_SENIOR,
      );
      expect(resolveTagOverride(overrides, [])).toBeNull();
      expect(resolveTagOverride(overrides, ['other'])).toBeNull();
    });

    it('validates override shape', () => {
      expect(validateTagOverrides(undefined)).toBeNull();
      expect(
        validateTagOverrides([
          { tagId: TAG_NEW_HIRE, templateId: TEMPLATE_WELCOME },
        ]),
      ).toBeNull();
      expect(validateTagOverrides({})).toMatch(/list/);
      expect(validateTagOverrides([{ tagId: 'bad' }])).toMatch(/valid tag/);
      expect(
        validateTagOverrides([{ tagId: TAG_NEW_HIRE, templateId: 'bad' }]),
      ).toMatch(/template/);
      expect(
        validateTagOverrides([
          { tagId: TAG_NEW_HIRE, repeatIntervalMinutes: 0 },
        ]),
      ).toMatch(/repeat interval/);
    });
  });

  describe('stop conditions', () => {
    it('treats empty values as not filled', () => {
      expect(isFieldValueFilled(null)).toBe(false);
      expect(isFieldValueFilled('   ')).toBe(false);
      expect(isFieldValueFilled([])).toBe(false);
      expect(isFieldValueFilled(false)).toBe(false);
      expect(isFieldValueFilled('Client was happy')).toBe(true);
      expect(isFieldValueFilled(true)).toBe(true);
      expect(isFieldValueFilled(0)).toBe(true);
    });

    it('stops UNTIL_FIELD_FILLED reminders once the field has a value', () => {
      const config = getReminderStopConfig({
        stopCondition: 'until_field_filled',
        stopField: 'notes',
      });
      expect(config.stopCondition).toBe(
        ReminderStopCondition.UNTIL_FIELD_FILLED,
      );
      expect(isReminderStopConditionMet(config, { notes: '' })).toBe(false);
      expect(isReminderStopConditionMet(config, { notes: 'Done' })).toBe(true);
      expect(isReminderStopConditionMet(config, null)).toBe(false);
    });

    it('stops AT_DATETIME reminders after the configured time', () => {
      const config = getReminderStopConfig({
        stopCondition: ReminderStopCondition.AT_DATETIME,
        stopAt: '2030-01-01T10:00:00.000Z',
      });
      expect(
        isReminderStopConditionMet(
          config,
          {},
          new Date('2030-01-01T09:59:00.000Z'),
        ),
      ).toBe(false);
      expect(
        isReminderStopConditionMet(
          config,
          {},
          new Date('2030-01-01T10:00:00.000Z'),
        ),
      ).toBe(true);
    });

    it('never stops AFTER_N_TIMES at runtime (handled by maxAttempts)', () => {
      const config = getReminderStopConfig({
        stopCondition: ReminderStopCondition.AFTER_N_TIMES,
        stopAfterCount: 3,
      });
      expect(config.stopAfterCount).toBe(3);
      expect(isReminderStopConditionMet(config, { notes: 'x' })).toBe(false);
    });

    it('validates stop condition config', () => {
      expect(validateReminderStopConfig({})).toBeNull();
      expect(
        validateReminderStopConfig({
          stopCondition: 'UNTIL_FIELD_FILLED',
          stopField: 'notes',
        }),
      ).toBeNull();
      expect(
        validateReminderStopConfig({ stopCondition: 'UNTIL_FIELD_FILLED' }),
      ).toMatch(/requires a field/);
      expect(
        validateReminderStopConfig({
          stopCondition: 'AT_DATETIME',
          stopAt: 'nope',
        }),
      ).toMatch(/date\/time/);
      expect(
        validateReminderStopConfig({ stopCondition: 'AFTER_N_TIMES' }),
      ).toMatch(/count/);
      expect(
        validateReminderStopConfig({
          stopCondition: 'AFTER_N_TIMES',
          maxAttempts: 4,
        }),
      ).toBeNull();
      expect(validateReminderStopConfig({ stopCondition: 'FOREVER' })).toMatch(
        /unsupported/,
      );
    });
  });
});
