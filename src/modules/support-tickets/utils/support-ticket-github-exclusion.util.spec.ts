import { SupportTicketSource } from '../constants/support-ticket.constants';
import { SupportTicketGitHubService } from '../support-ticket-github.service';
import { isSupportTicketExcludedFromGitHub } from './support-ticket-github-exclusion.util';

describe('isSupportTicketExcludedFromGitHub', () => {
  it('excludes account deletion requests', () => {
    expect(
      isSupportTicketExcludedFromGitHub({
        source: SupportTicketSource.ACCOUNT_DELETION,
      }),
    ).toBe(true);
  });

  it('keeps manual and help chat tickets eligible', () => {
    expect(
      isSupportTicketExcludedFromGitHub({ source: SupportTicketSource.MANUAL }),
    ).toBe(false);
    expect(
      isSupportTicketExcludedFromGitHub({
        source: SupportTicketSource.HELP_CHAT_ESCALATION,
      }),
    ).toBe(false);
    expect(isSupportTicketExcludedFromGitHub({ source: null })).toBe(false);
  });
});

describe('SupportTicketGitHubService privacy exclusion', () => {
  const originalFetch = global.fetch;
  const fetchMock = jest.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('never sends account deletion tickets to GitHub, even when configured', async () => {
    const configService = {
      get: jest.fn((key: string) =>
        key === 'GITHUB_TOKEN' ? 'token' : 'org/repo',
      ),
    };
    const service = new SupportTicketGitHubService(configService as never);

    const result = await service.createIssueForTicket({
      ticketNumber: 'RG-9',
      subject: 'Account deletion request — Dana Caregiver',
      description: 'dana@example.com asked for deletion',
      requesterEmail: 'dana@example.com',
      source: SupportTicketSource.ACCOUNT_DELETION,
    });

    expect(result).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
