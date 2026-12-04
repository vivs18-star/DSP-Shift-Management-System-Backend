import { ConflictException } from '@nestjs/common';
import { resolveProfileHoursChange } from './profile-hours-save.util';

describe('profile save hours balance (MED-BUG-10)', () => {
  it('MED-BUG-10: ignores a stale availableHours sent without expectedAvailableHours', async () => {
    const loadBalance = jest.fn().mockResolvedValue(32);
    // The form loaded 40 h; a clock-out has since deducted 8 h.
    await expect(
      resolveProfileHoursChange(40, undefined, loadBalance),
    ).resolves.toBeNull();
    expect(loadBalance).not.toHaveBeenCalled();
  });

  it('rejects the save with 409 when the balance changed since the form loaded', async () => {
    await expect(
      resolveProfileHoursChange(50, 40, () => Promise.resolve(32)),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('applies the new balance when the expected balance matches', async () => {
    await expect(
      resolveProfileHoursChange(50, 32, () => Promise.resolve(32)),
    ).resolves.toEqual({ before: 32, after: 50 });
  });

  it('writes nothing when the requested balance equals the current one', async () => {
    await expect(
      resolveProfileHoursChange(32, 32.001, () => Promise.resolve(32)),
    ).resolves.toBeNull();
  });
});
