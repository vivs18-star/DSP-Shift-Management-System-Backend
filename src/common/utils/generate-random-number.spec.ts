import { randomInt } from 'crypto';
import { generateRandomNumber } from './index';

jest.mock('crypto', () => ({
  ...jest.requireActual<typeof import('crypto')>('crypto'),
  randomInt: jest.fn(),
}));

describe('generateRandomNumber', () => {
  const mockedRandomInt = randomInt as jest.MockedFunction<typeof randomInt>;

  beforeEach(() => {
    mockedRandomInt.mockReset();
  });

  it('uses crypto.randomInt for OTP generation', () => {
    mockedRandomInt.mockReturnValue(123456);

    expect(generateRandomNumber()).toBe(123456);
    expect(mockedRandomInt).toHaveBeenCalledWith(100_000, 1_000_000);
  });

  it('supports custom digit lengths', () => {
    mockedRandomInt.mockReturnValue(98765);

    expect(generateRandomNumber(5)).toBe(98765);
    expect(mockedRandomInt).toHaveBeenCalledWith(10_000, 100_000);
  });
});
