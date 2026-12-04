import {
  FormTemplateType,
  isClientAudienceTemplateType,
  isEmergencyPlanTemplateType,
  supportsSelectableClientAudience,
} from './form-template.entity';

describe('form template audience helpers', () => {
  it('treats care and emergency plans as client-audience types (no roles)', () => {
    expect(isClientAudienceTemplateType(FormTemplateType.CARE_PLAN)).toBe(true);
    expect(isClientAudienceTemplateType(FormTemplateType.EMERGENCY_PLAN)).toBe(
      true,
    );
    expect(isClientAudienceTemplateType(FormTemplateType.GENERIC_FORM)).toBe(
      false,
    );
  });

  it('only care supports may select Specific Clients', () => {
    expect(supportsSelectableClientAudience(FormTemplateType.CARE_PLAN)).toBe(
      true,
    );
    expect(
      supportsSelectableClientAudience(FormTemplateType.EMERGENCY_PLAN),
    ).toBe(false);
    expect(
      supportsSelectableClientAudience(FormTemplateType.GENERIC_FORM),
    ).toBe(false);
  });

  it('identifies emergency plan template type', () => {
    expect(isEmergencyPlanTemplateType(FormTemplateType.EMERGENCY_PLAN)).toBe(
      true,
    );
    expect(isEmergencyPlanTemplateType(FormTemplateType.CARE_PLAN)).toBe(false);
  });
});
