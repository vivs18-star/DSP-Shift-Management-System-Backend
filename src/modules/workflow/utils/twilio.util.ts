/**
 * Minimal Twilio REST client for workflow Text and Phone Call delivery.
 * Uses fetch so no SDK dependency is needed. All settings are optional:
 * when they are missing the callers record a "skipped" delivery log instead
 * of failing the workflow.
 */

export type TwilioConfig = {
  accountSid: string;
  authToken: string;
  messagingServiceSid: string | null;
  fromPhone: string | null;
};

type ConfigReader = (key: string) => unknown;

const TWILIO_API_BASE = 'https://api.twilio.com/2010-04-01/Accounts';

function readTrimmed(config: ConfigReader, key: string): string | null {
  const value = config(key);
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** Returns null when Twilio is not configured enough to send messages. */
export function getTwilioConfig(config: ConfigReader): TwilioConfig | null {
  const accountSid = readTrimmed(config, 'TWILIO_ACCOUNT_SID');
  const authToken = readTrimmed(config, 'TWILIO_AUTH_TOKEN');
  const messagingServiceSid = readTrimmed(
    config,
    'TWILIO_MESSAGING_SERVICE_SID',
  );
  const fromPhone = readTrimmed(config, 'TWILIO_FROM_PHONE');
  if (!accountSid || !authToken) return null;
  if (!messagingServiceSid && !fromPhone) return null;
  return { accountSid, authToken, messagingServiceSid, fromPhone };
}

/** Voice calls need a real caller number; a messaging service is not enough. */
export function canPlaceTwilioCalls(config: TwilioConfig | null): boolean {
  return !!config?.fromPhone;
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** TwiML that reads the message aloud (text-to-speech). */
export function buildSayTwiml(message: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Say>${escapeXml(
    message,
  )}</Say></Response>`;
}

function authHeader(config: TwilioConfig): string {
  return `Basic ${Buffer.from(
    `${config.accountSid}:${config.authToken}`,
  ).toString('base64')}`;
}

async function postForm(
  config: TwilioConfig,
  resource: 'Messages' | 'Calls',
  params: URLSearchParams,
): Promise<string | null> {
  const response = await fetch(
    `${TWILIO_API_BASE}/${config.accountSid}/${resource}.json`,
    {
      method: 'POST',
      headers: {
        Authorization: authHeader(config),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params,
    },
  );
  if (!response.ok) {
    throw new Error(`Twilio responded with ${response.status}`);
  }
  try {
    const json = (await response.json()) as { sid?: unknown };
    return typeof json?.sid === 'string' ? json.sid : null;
  } catch {
    return null;
  }
}

export async function sendTwilioSms(
  config: TwilioConfig,
  to: string,
  body: string,
): Promise<string | null> {
  const params = new URLSearchParams({ To: to, Body: body });
  if (config.messagingServiceSid) {
    params.set('MessagingServiceSid', config.messagingServiceSid);
  } else if (config.fromPhone) {
    params.set('From', config.fromPhone);
  }
  return postForm(config, 'Messages', params);
}

export async function placeTwilioCall(
  config: TwilioConfig,
  to: string,
  message: string,
): Promise<string | null> {
  if (!config.fromPhone) {
    throw new Error('TWILIO_FROM_PHONE is required for phone calls');
  }
  const params = new URLSearchParams({
    To: to,
    From: config.fromPhone,
    Twiml: buildSayTwiml(message),
  });
  return postForm(config, 'Calls', params);
}
