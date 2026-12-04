import { readFileSync } from 'fs';
import { join } from 'path';
import * as handlebars from 'handlebars';
import { INVITE_TOKEN_EXPIRY_HOURS } from '@common/constants';

describe('inviteUser template', () => {
  const source = readFileSync(
    join(__dirname, 'templates', 'inviteUser.hbs'),
    'utf8',
  );
  const html = handlebars.compile(source)({
    name: 'Riley Junkin',
    role: 'SuperAdmin',
    setPasswordLink: 'https://app.example.com/set-password/token',
    expiryHours: INVITE_TOKEN_EXPIRY_HOURS,
  });

  it('uses Unity wording, 96-hour expiry, and an Outlook-safe table layout', () => {
    expect(html).toContain('Welcome to Unity, Riley Junkin!');
    expect(html).not.toContain('Welcome to Home Visit Attestation');
    expect(html).toContain(`${INVITE_TOKEN_EXPIRY_HOURS} hours`);
    expect(html).not.toContain('10 minutes');
    expect(html).toContain('https://app.example.com/set-password/token');
    expect(html).toContain('width="100%"');
    expect(html).not.toMatch(/class="email-container"[^>]*width="600"/);
    expect(html).toContain('align="center"');
    expect(html).not.toMatch(/display:\s*flex/);
    expect(html).not.toContain('100dvh');
  });
});
