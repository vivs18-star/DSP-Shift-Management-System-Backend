import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isSupportTicketExcludedFromGitHub } from './utils/support-ticket-github-exclusion.util';

export type GitHubIssueResult = {
  number: number;
  htmlUrl: string;
};

@Injectable()
export class SupportTicketGitHubService {
  private readonly logger = new Logger(SupportTicketGitHubService.name);

  constructor(private readonly configService: ConfigService) {}

  /**
   * Opens a GitHub issue for a technical support ticket.
   * No-ops when GITHUB_TOKEN / GITHUB_REPO are unset (safe for all envs).
   */
  async createIssueForTicket(params: {
    ticketNumber: string;
    subject: string;
    description: string | null;
    classification?: string | null;
    requesterEmail?: string | null;
    source?: string | null;
  }): Promise<GitHubIssueResult | null> {
    if (isSupportTicketExcludedFromGitHub({ source: params.source })) {
      this.logger.log(
        `Skipping GitHub issue for ${params.ticketNumber} — ${params.source} tickets stay inside UnityDSP`,
      );
      return null;
    }

    const token = (
      this.configService.get<string>('GITHUB_TOKEN') ||
      process.env.GITHUB_TOKEN ||
      ''
    ).trim();
    const repo = (
      this.configService.get<string>('GITHUB_REPO') ||
      process.env.GITHUB_REPO ||
      '503cm/RiverGrandAPI'
    ).trim();

    if (!token || !repo) {
      this.logger.log(
        `Skipping GitHub issue for ${params.ticketNumber} — GITHUB_TOKEN or GITHUB_REPO not configured`,
      );
      return null;
    }

    const classification = (params.classification || 'TECHNICAL').toUpperCase();
    const label =
      classification === 'BUG'
        ? 'bug'
        : classification === 'FEATURE'
          ? 'enhancement'
          : 'technical-support';

    const bodyParts = [
      `**Technical support ticket:** \`${params.ticketNumber}\``,
      `**Classification:** ${classification}`,
      '**Assigned to:** Technical Support group',
    ];
    if (params.requesterEmail) {
      bodyParts.push(`**Requester:** ${params.requesterEmail}`);
    }
    bodyParts.push('', (params.description || '').trim() || '(no description)');

    const url = `https://api.github.com/repos/${repo}/issues`;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: `[${params.ticketNumber}] ${params.subject.slice(0, 180)}`,
          body: bodyParts.join('\n'),
          labels: [label],
        }),
      });

      if (!response.ok) {
        const text = await response.text();
        this.logger.error(
          `GitHub issue create failed for ${params.ticketNumber}: ${response.status} ${text.slice(0, 500)}`,
        );
        return null;
      }

      const data = (await response.json()) as {
        number: number;
        html_url: string;
      };
      this.logger.log(
        `Created GitHub issue #${data.number} for ticket ${params.ticketNumber} → ${data.html_url}`,
      );
      return { number: data.number, htmlUrl: data.html_url };
    } catch (error) {
      const cause =
        error instanceof Error && error.cause != null
          ? error.cause instanceof Error
            ? error.cause.message
            : typeof error.cause === 'string'
              ? error.cause
              : JSON.stringify(error.cause)
          : null;
      const detail =
        error instanceof Error
          ? `${error.message}${cause ? ` | cause: ${cause}` : ''}`
          : String(error);
      this.logger.error(
        `GitHub issue create raised for ticket ${params.ticketNumber}: ${detail}`,
      );
      return null;
    }
  }
}
