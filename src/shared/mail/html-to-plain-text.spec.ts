import { htmlToPlainText } from './html-to-plain-text';

describe('htmlToPlainText', () => {
  it('strips tags and keeps link URLs for the MIME text part', () => {
    const html = `
      <html><body>
        <h3>Welcome to Unity, Riley!</h3>
        <p>You have been invited to join as a <strong>SuperAdmin</strong>.</p>
        <a href="https://app.example.com/set-password/abc">Set Your Password</a>
      </body></html>
    `;

    expect(htmlToPlainText(html)).toBe(
      [
        'Welcome to Unity, Riley!',
        '',
        'You have been invited to join as a SuperAdmin.',
        '',
        'Set Your Password (https://app.example.com/set-password/abc)',
      ].join('\n'),
    );
  });
});
