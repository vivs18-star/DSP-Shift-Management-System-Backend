import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { resolveEmailBaseUrl } from '@config/app.config';
import { Organization } from '@modules/organization/entities/organization.entity';
import { MailService } from '../../shared/mail/mail.service';
import {
  DEFAULT_DSP_APPLICATION_INVITE_BODY,
  DEFAULT_DSP_APPLICATION_INVITE_CTA_LABEL,
  DEFAULT_DSP_APPLICATION_INVITE_SUBJECT,
  collectInvalidDspApplicationInvitePlaceholders,
  resolveDspApplicationInviteTemplateText,
} from './dsp-application-invite-email.constants';
import { UpdateDspApplicationInviteEmailTemplateDto } from './dto/dsp-application-invite-email.dto';

@Injectable()
export class DspApplicationInviteEmailService {
  constructor(
    @InjectRepository(Organization)
    private readonly orgRepository: Repository<Organization>,
    private readonly mailService: MailService,
  ) {}

  async getTemplate(orgId: string) {
    const org = await this.requireOrg(orgId);
    return {
      key: 'DSP_APPLICATION_INVITE',
      name: 'New DSP Invitation',
      subject: resolveDspApplicationInviteTemplateText(
        org.dspApplicationInviteEmailSubject,
        DEFAULT_DSP_APPLICATION_INVITE_SUBJECT,
      ),
      body: resolveDspApplicationInviteTemplateText(
        org.dspApplicationInviteEmailBody,
        DEFAULT_DSP_APPLICATION_INVITE_BODY,
      ),
      placeholders: ['applicationUrl'],
    };
  }

  async updateTemplate(
    orgId: string,
    dto: UpdateDspApplicationInviteEmailTemplateDto,
  ) {
    const subject = dto.subject.trim();
    const body = dto.body.trim();
    if (!subject || !body) {
      throw new BadRequestException('Subject and body are required');
    }

    const invalid = collectInvalidDspApplicationInvitePlaceholders(
      subject,
      body,
    );
    if (invalid.length) {
      throw new BadRequestException(
        `Unsupported placeholders: ${invalid.join(', ')}`,
      );
    }

    const org = await this.requireOrg(orgId);
    org.dspApplicationInviteEmailSubject = subject;
    org.dspApplicationInviteEmailBody = body;
    await this.orgRepository.save(org);
    return this.getTemplate(orgId);
  }

  async sendBulkInvites(
    orgId: string,
    emails: string[],
    requestOrigin?: string,
  ) {
    const org = await this.requireOrg(orgId);
    const applicationUrl = this.buildApplicationUrl(org, requestOrigin);
    const template = await this.getTemplate(orgId);
    const uniqueEmails = [
      ...new Set(emails.map((email) => email.trim().toLowerCase())),
    ];

    let sent = 0;
    const failures: Array<{ email: string; error: string }> = [];

    for (const email of uniqueEmails) {
      try {
        await this.sendInviteEmail({
          to: email,
          subjectTemplate: template.subject,
          bodyTemplate: template.body,
          applicationUrl,
        });
        sent += 1;
      } catch (error) {
        failures.push({
          email,
          error:
            error instanceof Error ? error.message : 'Unknown email send error',
        });
      }
    }

    return {
      sent,
      failed: failures.length,
      total: uniqueEmails.length,
      failures,
    };
  }

  /**
   * Sends the invite to one address. The link is built on the server from
   * FRONTEND_BASE_URL and the org's token, exactly like bulk invite, so a
   * caller cannot make the email point anywhere else (FE-17).
   */
  async sendSingleInvite(
    orgId: string,
    to: string,
    requestOrigin?: string,
  ): Promise<void> {
    if (!to?.trim()) {
      throw new BadRequestException('Missing email recipient');
    }

    const org = await this.requireOrg(orgId);
    const applicationUrl = this.buildApplicationUrl(org, requestOrigin);
    const template = await this.getTemplate(orgId);
    await this.sendInviteEmail({
      to: to.trim(),
      subjectTemplate: template.subject,
      bodyTemplate: template.body,
      applicationUrl,
    });
  }

  private buildApplicationUrl(
    org: Organization,
    requestOrigin?: string,
  ): string {
    if (!org.dspApplicationToken || !org.dspApplicationEnabled) {
      throw new BadRequestException(
        'Application link is not active. Generate and enable the link first.',
      );
    }

    const frontendBase = resolveEmailBaseUrl(requestOrigin);
    if (!frontendBase) {
      throw new BadRequestException(
        'Application URL could not be resolved. Configure FRONTEND_BASE_URL or retry from the app.',
      );
    }

    return `${frontendBase}/apply/${org.dspApplicationToken}`;
  }

  private async sendInviteEmail({
    to,
    subjectTemplate,
    bodyTemplate,
    applicationUrl,
  }: {
    to: string;
    subjectTemplate: string;
    bodyTemplate: string;
    applicationUrl: string;
  }) {
    const context = { applicationUrl };
    const subject = this.renderTemplate(subjectTemplate, context);
    const bodyText = this.renderTemplate(bodyTemplate, context);
    const contentHtml = this.buildInviteContentHtml(bodyText, applicationUrl);

    await this.mailService.sendDspApplicationInviteMail({
      to,
      subject,
      contentHtml,
      applicationUrl,
      ctaLabel: DEFAULT_DSP_APPLICATION_INVITE_CTA_LABEL,
      text: [
        bodyText,
        '',
        `${DEFAULT_DSP_APPLICATION_INVITE_CTA_LABEL}: ${applicationUrl}`,
      ].join('\n'),
    });
  }

  private renderTemplate(
    template: string,
    context: Record<string, string>,
  ): string {
    return template.replace(
      /\{\{\s*(\w+)\s*\}\}/g,
      (_, key: string) => context[key] ?? '',
    );
  }

  private escapeHtml(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  private buildInviteContentHtml(
    bodyText: string,
    applicationUrl: string,
  ): string {
    const normalizedUrl = applicationUrl.trim();

    return bodyText
      .split('\n\n')
      .map((paragraph) => paragraph.trim())
      .filter(Boolean)
      .filter((paragraph) => paragraph !== normalizedUrl)
      .map((paragraph) => {
        const withBreaks = this.escapeHtml(paragraph).replace(/\n/g, '<br />');
        return `<p style="margin: 0 0 16px; font-size: 16px; line-height: 25px; color: #7a675d;">${withBreaks}</p>`;
      })
      .join('');
  }

  private async requireOrg(orgId: string): Promise<Organization> {
    const org = await this.orgRepository.findOneBy({ id: orgId });
    if (!org) throw new NotFoundException('Organization not found');
    return org;
  }
}
