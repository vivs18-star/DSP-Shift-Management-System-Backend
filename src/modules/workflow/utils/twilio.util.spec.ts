import {
  buildSayTwiml,
  canPlaceTwilioCalls,
  getTwilioConfig,
  placeTwilioCall,
  sendTwilioSms,
} from './twilio.util';

const reader =
  (values: Record<string, string | undefined>) =>
  (key: string): unknown =>
    values[key];

describe('twilio util', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('returns null when Twilio is not configured', () => {
    expect(getTwilioConfig(reader({}))).toBeNull();
    expect(
      getTwilioConfig(
        reader({ TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 'tok' }),
      ),
    ).toBeNull();
    expect(
      getTwilioConfig(
        reader({
          TWILIO_ACCOUNT_SID: ' ',
          TWILIO_AUTH_TOKEN: 'tok',
          TWILIO_FROM_PHONE: '+15550000000',
        }),
      ),
    ).toBeNull();
    expect(canPlaceTwilioCalls(null)).toBe(false);
  });

  it('requires a from phone for voice calls', () => {
    const messagingOnly = getTwilioConfig(
      reader({
        TWILIO_ACCOUNT_SID: 'AC1',
        TWILIO_AUTH_TOKEN: 'tok',
        TWILIO_MESSAGING_SERVICE_SID: 'MG1',
      }),
    );
    expect(messagingOnly).not.toBeNull();
    expect(canPlaceTwilioCalls(messagingOnly)).toBe(false);

    const withPhone = getTwilioConfig(
      reader({
        TWILIO_ACCOUNT_SID: 'AC1',
        TWILIO_AUTH_TOKEN: 'tok',
        TWILIO_FROM_PHONE: '+15550000000',
      }),
    );
    expect(canPlaceTwilioCalls(withPhone)).toBe(true);
  });

  it('escapes the message inside the TwiML <Say>', () => {
    expect(buildSayTwiml('Notes <due> & "now"')).toBe(
      '<?xml version="1.0" encoding="UTF-8"?><Response><Say>Notes &lt;due&gt; &amp; &quot;now&quot;</Say></Response>',
    );
  });

  it('sends SMS through the messaging service when set', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ sid: 'SM123' }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const sid = await sendTwilioSms(
      {
        accountSid: 'AC1',
        authToken: 'tok',
        messagingServiceSid: 'MG1',
        fromPhone: '+15550000000',
      },
      '+15551112222',
      'Hello',
    );

    expect(sid).toBe('SM123');
    const [url, init] = fetchMock.mock.calls[0] as [
      string,
      { body: URLSearchParams },
    ];
    expect(url).toBe(
      'https://api.twilio.com/2010-04-01/Accounts/AC1/Messages.json',
    );
    expect(init.body.get('MessagingServiceSid')).toBe('MG1');
    expect(init.body.get('From')).toBeNull();
    expect(init.body.get('To')).toBe('+15551112222');
  });

  it('places voice calls with TwiML and surfaces HTTP errors', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: () => Promise.resolve({}),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      placeTwilioCall(
        {
          accountSid: 'AC1',
          authToken: 'tok',
          messagingServiceSid: null,
          fromPhone: '+15550000000',
        },
        '+15551112222',
        'Please fill out your notes',
      ),
    ).rejects.toThrow('Twilio responded with 401');

    const [url, init] = fetchMock.mock.calls[0] as [
      string,
      { body: URLSearchParams },
    ];
    expect(url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC1/Calls.json');
    expect(init.body.get('From')).toBe('+15550000000');
    expect(init.body.get('Twiml')).toContain(
      '<Say>Please fill out your notes</Say>',
    );
  });
});
