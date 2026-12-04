import {
  describeSchedulerOwnership,
  isSchedulerOwner,
} from './scheduler-owner.util';

describe('scheduler-owner.util', () => {
  const original = process.env.NODE_APP_INSTANCE;

  afterEach(() => {
    if (original === undefined) delete process.env.NODE_APP_INSTANCE;
    else process.env.NODE_APP_INSTANCE = original;
  });

  describe('isSchedulerOwner', () => {
    it('owns the schedule when NODE_APP_INSTANCE is unset', () => {
      // Dev, Docker, the e2e suite and the CLI scripts all run unset. They must
      // keep their crons, so an absent variable has to mean "owner".
      delete process.env.NODE_APP_INSTANCE;
      expect(isSchedulerOwner()).toBe(true);
    });

    it('owns the schedule when NODE_APP_INSTANCE is blank', () => {
      process.env.NODE_APP_INSTANCE = '   ';
      expect(isSchedulerOwner()).toBe(true);
    });

    it('owns the schedule on PM2 worker 0', () => {
      process.env.NODE_APP_INSTANCE = '0';
      expect(isSchedulerOwner()).toBe(true);
    });

    it('tolerates surrounding whitespace on worker 0', () => {
      process.env.NODE_APP_INSTANCE = ' 0 ';
      expect(isSchedulerOwner()).toBe(true);
    });

    it.each(['1', '2', '15'])(
      'does not own the schedule on PM2 worker %s',
      (instance) => {
        process.env.NODE_APP_INSTANCE = instance;
        expect(isSchedulerOwner()).toBe(false);
      },
    );
  });

  describe('describeSchedulerOwnership', () => {
    it('reports an unclustered process as enabled', () => {
      delete process.env.NODE_APP_INSTANCE;
      const message = describeSchedulerOwnership();
      expect(message).toMatch(/enabled/i);
      expect(message).toMatch(/single-process/i);
    });

    it('names the owning worker', () => {
      process.env.NODE_APP_INSTANCE = '0';
      const message = describeSchedulerOwnership();
      expect(message).toMatch(/enabled/i);
      expect(message).toContain('NODE_APP_INSTANCE=0');
    });

    it('reports a non-owner worker as disabled', () => {
      process.env.NODE_APP_INSTANCE = '3';
      const message = describeSchedulerOwnership();
      expect(message).toMatch(/disabled/i);
      expect(message).toContain('NODE_APP_INSTANCE=3');
    });
  });
});
