import { EntityManager } from 'typeorm';
import {
  BadRequestException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import {
  assertDspClockInAllowed,
  DSP_CLOCK_IN_REJECTION,
} from './dsp-clock-in-gate';
import { User } from '@modules/user/entities/user.entity';

function makeManager(allowed: boolean, clientIds: string[]) {
  const query = {
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    getMany: jest
      .fn()
      .mockResolvedValue(
        clientIds.map((clientId) => ({ clientId, id: `visit-${clientId}` })),
      ),
  };
  return {
    findOne: jest.fn().mockResolvedValue({ allowOneToTwoCare: allowed }),
    createQueryBuilder: jest.fn().mockReturnValue(query),
  };
}

async function captureError(promise: Promise<unknown>): Promise<HttpException> {
  try {
    await promise;
  } catch (error) {
    return error as HttpException;
  }
  throw new Error('Expected clock-in to be rejected');
}

describe('DSP concurrent clock-in gate', () => {
  it('returns a coded 404 when the DSP does not exist', async () => {
    const manager = makeManager(false, []);
    manager.findOne.mockResolvedValue(null);
    const error = await captureError(
      assertDspClockInAllowed(manager as unknown as EntityManager, 'dsp', 'A'),
    );
    expect(error).toBeInstanceOf(NotFoundException);
    expect(error.message).toBe('DSP not found');
    expect(error.getResponse()).toEqual(
      expect.objectContaining({ code: DSP_CLOCK_IN_REJECTION.DSP_NOT_FOUND }),
    );
  });
  it('reports the blocking visit when the open-shift limit is reached', async () => {
    const error = await captureError(
      assertDspClockInAllowed(
        makeManager(false, ['A']) as unknown as EntityManager,
        'dsp',
        'B',
      ),
    );
    expect(error).toBeInstanceOf(BadRequestException);
    expect(error.getResponse()).toEqual(
      expect.objectContaining({
        code: DSP_CLOCK_IN_REJECTION.OPEN_SHIFT_LIMIT,
        blockingVisitId: 'visit-A',
        blockingVisitIds: ['visit-A'],
      }),
    );
  });
  it('reports the blocking visit for a duplicate same-client shift', async () => {
    const error = await captureError(
      assertDspClockInAllowed(
        makeManager(true, ['A', 'B']) as unknown as EntityManager,
        'dsp',
        'B',
      ),
    );
    expect(error).toBeInstanceOf(BadRequestException);
    expect(error.getResponse()).toEqual(
      expect.objectContaining({
        code: DSP_CLOCK_IN_REJECTION.OPEN_SHIFT_SAME_CLIENT,
        blockingVisitId: 'visit-B',
        blockingVisitIds: ['visit-B'],
      }),
    );
  });
  it('allows the first client without permission', async () => {
    const manager = makeManager(false, []);
    await expect(
      assertDspClockInAllowed(manager as unknown as EntityManager, 'dsp', 'A'),
    ).resolves.toBeUndefined();
    expect(manager.findOne).toHaveBeenCalledWith(
      User,
      expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
    );
  });
  it('blocks a second client without permission', async () => {
    await expect(
      assertDspClockInAllowed(
        makeManager(false, ['A']) as unknown as EntityManager,
        'dsp',
        'B',
      ),
    ).rejects.toThrow('Allow 1 to 2 Care');
  });
  it('allows a distinct second client with permission', async () => {
    await expect(
      assertDspClockInAllowed(
        makeManager(true, ['A']) as unknown as EntityManager,
        'dsp',
        'B',
      ),
    ).resolves.toBeUndefined();
  });
  it('blocks a third client even with permission', async () => {
    await expect(
      assertDspClockInAllowed(
        makeManager(true, ['A', 'B']) as unknown as EntityManager,
        'dsp',
        'C',
      ),
    ).rejects.toThrow('two open client shifts');
  });
  it('blocks a duplicate visit for the same client', async () => {
    await expect(
      assertDspClockInAllowed(
        makeManager(true, ['A']) as unknown as EntityManager,
        'dsp',
        'A',
      ),
    ).rejects.toThrow('already an open shift');
  });
  it('excludes the visit being activated from the count', async () => {
    const manager = makeManager(true, ['A']);
    await assertDspClockInAllowed(
      manager as unknown as EntityManager,
      'dsp',
      'B',
      'visit-B',
    );
    const query = manager.createQueryBuilder();
    expect(query.andWhere).toHaveBeenCalledWith('visit.id != :excludeVisitId', {
      excludeVisitId: 'visit-B',
    });
  });
});
