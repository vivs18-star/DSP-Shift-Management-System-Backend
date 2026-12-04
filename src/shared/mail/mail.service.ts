import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { AppLogger } from '@common/logger/app.logger';
import { INVITE_TOKEN_EXPIRY_HOURS, TEMPLATE_NAME } from '@common/constants';
import { promises as fs } from 'fs';
import * as handlebars from 'handlebars';
import type { TemplateDelegate as HandlebarsTemplateDelegate } from 'handlebars';
import * as path from 'path';
import { htmlToPlainText } from './html-to-plain-text';
import { MAIL_TRANSPORT } from './transports/mail-transport.interface';
import type { MailTransport } from './transports/mail-transport.interface';

@Injectable()
export class MailService {
  private readonly templateCache = new Map<
    string,
    HandlebarsTemplateDelegate
  >();

  constructor(
    @Inject(MAIL_TRANSPORT) private readonly transport: MailTransport,
    private readonly logger: AppLogger,
  ) {}

  /**
   * Always build HTML + plaintext; the transport decides how to deliver them
   * (SMTP sends multipart/alternative, Graph sends the HTML body).
   */
  private async sendMimeMail({
    to,
    subject,
    html,
    text,
    template,
    context,
  }: {
    to: string;
    subject: string;
    html?: string;
    text?: string;
    template?: string;
    context?: Record<string, unknown>;
  }) {
    const htmlBody =
      html ??
      (template
        ? await this.renderTemplate(template, context ?? {})
        : undefined);
    const textBody = this.resolvePlainText(htmlBody, text);
    const htmlPart =
      htmlBody ??
      (textBody
        ? `<p>${this.escapeHtml(textBody).replace(/\n/g, '<br/>')}</p>`
        : undefined);

    if (!htmlPart || !textBody) {
      throw new ServiceUnavailableException('Email service unavailable');
    }

    // The sender is owned by the transport (from configuration); callers
    // cannot override it.
    await this.transport.send({
      to,
      subject,
      html: htmlPart,
      text: textBody,
    });
  }

  private async renderTemplate(
    name: string,
    context: Record<string, unknown>,
  ): Promise<string> {
    let compiled = this.templateCache.get(name);
    if (!compiled) {
      const templatePath = path.join(__dirname, 'templates', `${name}.hbs`);
      const source = await fs.readFile(templatePath, 'utf-8');
      compiled = handlebars.compile(source, { strict: true });
      this.templateCache.set(name, compiled);
    }
    return compiled(context);
  }

  private escapeHtml(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async sendForgotPasswordMail(
    to: string,
    name: string,
    verificationCode: string,
  ) {
    try {
      await this.sendMimeMail({
        to,
        subject: 'Reset Your Password',
        template: TEMPLATE_NAME.FORGOT_PASSWORD,
        context: {
          name,
          verificationCode,
        },
        text: [
          `Hello ${name},`,
          '',
          `Your reset password verification code is: ${verificationCode}`,
          '',
          'This code will be active for 10 minutes from the time this email was sent. If you did not request to reset your password, please ignore this email and your account will not be affected.',
        ].join('\n'),
      });
      this.logger.log('✉️ Forgot Password Mail Sent Successfully');
      return 'Email Sent Successful';
    } catch (error) {
      console.log('logs mail', error);
      this.logger.error('❌ Forgot Password Send mail error', error);
      throw new ServiceUnavailableException('Email service unavailable');
    }
  }

  async sendLoginOtpMail(to: string, name: string, verificationCode: string) {
    try {
      await this.sendMimeMail({
        to,
        subject: 'Your Login Verification Code',
        template: TEMPLATE_NAME.LOGIN_OTP,
        context: {
          name,
          verificationCode,
        },
        text: [
          `Hello ${name},`,
          '',
          `Your login verification code is: ${verificationCode}`,
          '',
          'This code will be active for 10 minutes. If you did not try to sign in, contact your administrator.',
        ].join('\n'),
      });
      this.logger.log('Login verification email sent successfully');
      return 'Email Sent Successful';
    } catch (error) {
      this.logger.error(
        'Login verification email send error',
        error instanceof Error ? error.message : String(error),
      );
      throw new ServiceUnavailableException('Email service unavailable');
    }
  }

  async sendPasswordChangeMail(to: string, name: string, password: string) {
    try {
      await this.sendMimeMail({
        to,
        subject: 'Password Changed',
        template: TEMPLATE_NAME.ADMIN_RESET_PASSWORD,
        context: {
          email: to,
          name,
          password,
        },
        text: [
          `Hello ${name},`,
          '',
          'Your password has been updated by an administrator.',
          '',
          `You can sign in to ${to} using your new password: ${password}`,
        ].join('\n'),
      });
      this.logger.log('✉️ Password Changed Mail Sent Successfully');
      return 'Email Sent Successful';
    } catch (error) {
      console.log('logs mail', error);
      this.logger.error('❌ Password Changed Send mail error', error);
      throw new ServiceUnavailableException('Email service unavailable');
    }
  }

  async sendInviteMail(
    to: string,
    name: string,
    role: string,
    verificationCode: string,
    setPasswordLink: string,
  ) {
    try {
      await this.sendMimeMail({
        to,
        subject: "You've been invited to join Unity",
        template: TEMPLATE_NAME.INVITE_USER,
        context: {
          name,
          role,
          verificationCode,
          setPasswordLink,
          expiryHours: INVITE_TOKEN_EXPIRY_HOURS,
        },
        text: [
          `Welcome to Unity, ${name}!`,
          '',
          `You have been invited to join as a ${role}.`,
          '',
          'Please use this link to set up your password and activate your account:',
          setPasswordLink,
          '',
          `This link will be active for ${INVITE_TOKEN_EXPIRY_HOURS} hours from the time this email was sent. If you did not expect this invitation, please ignore this email.`,
        ].join('\n'),
      });
      this.logger.log('✉️ Invite Mail Sent Successfully');
      return 'Email Sent Successful';
    } catch (error) {
      console.log('logs mail', error);
      this.logger.error('❌ Invite Send mail error', error);
      throw new ServiceUnavailableException('Email service unavailable');
    }
  }

  async sendWeeklyRolePermissionAuditMail(
    to: string,
    name: string,
    roleChanges: Array<{
      roleName: string;
      modules: Array<{
        moduleName: string;
        permissionChanges: Array<{
          permissionType: string;
          before: string;
          after: string;
          beforeAllowed: boolean;
          afterAllowed: boolean;
        }>;
      }>;
    }>,
    startDate: string,
    endDate: string,
  ) {
    try {
      await this.sendMimeMail({
        to,
        subject: `Weekly Security Report: Role Permissions Audit`,
        template: TEMPLATE_NAME.ROLE_PERMISSION_CHANGED,
        context: {
          name,
          roleChanges,
          isWeeklyReport: true,
          hasChanges: roleChanges && roleChanges.length > 0,
          startDate,
          endDate,
        },
        text: [
          `Hello ${name},`,
          '',
          `This is your weekly security audit report summarizing access permission updates between ${startDate} and ${endDate}.`,
          '',
          roleChanges?.length
            ? `${roleChanges.length} role(s) had permission changes.`
            : 'No permission changes were recorded in this period.',
        ].join('\n'),
      });
      this.logger.log(
        ` Weekly Role Permission Audit Mail Sent Successfully to ${to}`,
      );
      return 'Email Sent Successful';
    } catch (error) {
      console.error(' Detailed SMTP Error for Weekly Mail:', error);
      this.logger.error(' Weekly Role Permission Audit Send mail error', error);
    }
  }

  async sendSupportTicketConclusionMail({
    to,
    subject,
    requesterName,
    ticketNumber,
    ticketSubject,
    statusLabel,
    conclusion,
  }: {
    to: string;
    subject: string;
    requesterName: string;
    ticketNumber: string;
    ticketSubject: string;
    statusLabel: string;
    conclusion: string;
  }): Promise<void> {
    try {
      await this.sendMimeMail({
        to,
        subject,
        template: TEMPLATE_NAME.SUPPORT_TICKET_CONCLUSION,
        context: {
          requesterName,
          ticketNumber,
          ticketSubject,
          statusLabel,
          conclusion,
        },
        text: [
          `Hello ${requesterName},`,
          '',
          `Your technical support ticket ${ticketNumber} has been marked as ${statusLabel}.`,
          '',
          ticketSubject,
          '',
          `Conclusion: ${conclusion}`,
        ].join('\n'),
      });
      this.logger.log(
        `Support ticket conclusion email sent successfully to ${to}`,
      );
    } catch (error) {
      this.logger.error(
        'Support ticket conclusion email send error',
        error instanceof Error ? error.message : String(error),
      );
      throw new ServiceUnavailableException('Email service unavailable');
    }
  }

  async sendSupportTicketUpdateMail({
    to,
    subject,
    recipientName,
    heading,
    message,
    ticketNumber,
    ticketSubject,
  }: {
    to: string;
    subject: string;
    recipientName: string;
    heading: string;
    message: string;
    ticketNumber: string;
    ticketSubject: string;
  }): Promise<void> {
    try {
      await this.sendMimeMail({
        to,
        subject,
        template: TEMPLATE_NAME.SUPPORT_TICKET_UPDATE,
        context: {
          recipientName,
          heading,
          message,
          ticketNumber,
          ticketSubject,
        },
        text: [
          `Hello ${recipientName},`,
          '',
          heading,
          '',
          message,
          '',
          `Ticket ${ticketNumber}`,
          ticketSubject,
        ].join('\n'),
      });
      this.logger.log(`Support ticket update email sent successfully to ${to}`);
    } catch (error) {
      this.logger.error(
        'Support ticket update email send error',
        error instanceof Error ? error.message : String(error),
      );
      throw new ServiceUnavailableException('Email service unavailable');
    }
  }

  /** Intentionally PHI-free: no client name, filename, or suggestion content. */
  async sendClientChecklistReadyMail({
    to,
    recipientName,
    reviewUrl,
  }: {
    to: string;
    recipientName: string;
    reviewUrl: string;
  }): Promise<void> {
    try {
      await this.sendMimeMail({
        to,
        subject: 'Checklist suggestions are ready',
        template: TEMPLATE_NAME.CLIENT_CHECKLIST_READY,
        context: { recipientName, reviewUrl },
        text: [
          `Hello ${recipientName},`,
          '',
          'The checklist suggestions you requested are ready to review.',
          reviewUrl,
        ]
          .filter(Boolean)
          .join('\n'),
      });
    } catch (error) {
      this.logger.error(
        'Client checklist ready email send error',
        error instanceof Error ? error.message : String(error),
      );
      throw new ServiceUnavailableException('Email service unavailable');
    }
  }

  async sendDspApplicationInviteMail({
    to,
    subject,
    contentHtml,
    applicationUrl,
    ctaLabel,
    text,
  }: {
    to: string;
    subject: string;
    contentHtml: string;
    applicationUrl: string;
    ctaLabel: string;
    text: string;
  }): Promise<void> {
    try {
      await this.sendMimeMail({
        to,
        subject,
        template: TEMPLATE_NAME.DSP_APPLICATION_INVITE,
        context: {
          contentHtml,
          applicationUrl,
          ctaLabel,
        },
        text,
      });
      this.logger.log(
        `DSP application invite email sent successfully to ${to}`,
      );
    } catch (error) {
      this.logger.error(
        'DSP application invite email send error',
        error instanceof Error ? error.message : String(error),
      );
      throw new ServiceUnavailableException('Email service unavailable');
    }
  }

  async sendGeofenceAlertMail({
    to,
    subject,
    recipientName,
    dspName,
    clientName,
    distanceKm,
    distanceMiles,
    actionCenterUrl,
  }: {
    to: string;
    subject: string;
    recipientName: string;
    dspName: string;
    clientName: string;
    distanceKm: string;
    distanceMiles: string;
    actionCenterUrl?: string;
  }): Promise<void> {
    try {
      const textBody = [
        `${dspName} clocked in outside the configured geofence for ${clientName}.`,
      ]
        .filter(Boolean)
        .join('\n\n');

      await this.sendMimeMail({
        to,
        subject,
        template: TEMPLATE_NAME.GEOFENCE_ALERT,
        context: {
          recipientName,
          dspName,
          clientName,
          distanceKm,
          distanceMiles,
          actionCenterUrl: actionCenterUrl ?? '',
        },
        text: textBody,
      });
      this.logger.log(`Geofence alert email sent successfully to ${to}`);
    } catch (error) {
      this.logger.error(
        'Geofence alert email send error',
        error instanceof Error ? error.message : String(error),
      );
      throw new ServiceUnavailableException('Email service unavailable');
    }
  }

  async sendDspMatchOfferMail({
    to,
    firstName,
    matchCount,
    offerUrl,
  }: {
    to: string;
    firstName: string;
    matchCount: number;
    offerUrl: string;
  }): Promise<void> {
    const matchLabel =
      matchCount === 1 ? 'potential match' : 'potential matches';
    const separator = offerUrl.includes('?') ? '&' : '?';
    // The links only preselect the answer on the landing page; the decision is
    // recorded by an explicit click there, so mail link scanners cannot act.
    const yesUrl = `${offerUrl}${separator}choice=yes`;
    const noUrl = `${offerUrl}${separator}choice=no`;
    try {
      await this.sendMimeMail({
        to,
        subject: 'Would you like to take on new clients?',
        template: TEMPLATE_NAME.DSP_MATCH_OFFER,
        context: {
          firstName,
          matchCount,
          matchLabel,
          offerUrl,
          yesUrl,
          noUrl,
        },
        text: [
          `Hello ${firstName},`,
          '',
          `You had ${matchCount} ${matchLabel} yesterday. Would you like to take on new clients?`,
          '',
          `Yes: ${yesUrl}`,
          `No: ${noUrl}`,
          '',
          'Yes turns on Accepting new clients. No stops this alert for 3 months.',
        ].join('\n'),
      });
      this.logger.log('DSP match offer email sent successfully');
    } catch (error) {
      this.logger.error(
        'DSP match offer email send error',
        error instanceof Error ? error.message : String(error),
      );
      throw new ServiceUnavailableException('Email service unavailable');
    }
  }

  async sendRawMail({
    to,
    subject,
    html,
    text,
  }: {
    to: string;
    subject: string;
    html?: string;
    text?: string;
  }) {
    try {
      await this.sendMimeMail({
        to,
        subject,
        html,
        text: this.resolvePlainText(html, text),
      });
      this.logger.log('Email alert sent successfully');
      return 'Email Sent Successful';
    } catch (error) {
      this.logger.error('Email alert send mail error', error);
      throw new ServiceUnavailableException('Email service unavailable');
    }
  }

  /** Prefer a real text part; if the caller duplicated HTML into `text`, strip tags. */
  private resolvePlainText(html?: string, text?: string): string | undefined {
    const trimmed = text?.trim();
    if (!trimmed) {
      return html ? htmlToPlainText(html) : undefined;
    }
    const htmlLooksLikeMarkup = Boolean(html && /<[a-z][\s\S]*>/i.test(html));
    if (htmlLooksLikeMarkup && trimmed === html?.trim()) {
      return htmlToPlainText(html);
    }
    return text;
  }

  async sendShiftFormMail({
    to,
    dspName,
    clientName,
    adminName,
    filename,
    downloadUrl,
  }: {
    to: string;
    dspName: string;
    clientName: string;
    adminName: string;
    filename: string;
    downloadUrl: string;
  }): Promise<void> {
    try {
      await this.sendMimeMail({
        to,
        subject: `Shift Time Entry Form — ${clientName}`,
        template: TEMPLATE_NAME.SHIFT_FORM_DISPATCH,
        context: {
          dspName,
          clientName,
          adminName,
          attachmentFilename: filename,
          downloadUrl,
        },
        text: [
          `Hello ${dspName},`,
          '',
          `${adminName} has sent you a shift time entry form for ${clientName}.`,
          '',
          `Download the PDF here: ${downloadUrl}`,
        ].join('\n'),
      });
      this.logger.log(`Shift form email sent successfully to ${to}`);
    } catch (error) {
      this.logger.error(
        'Shift form email send error',
        error instanceof Error ? error.message : String(error),
      );
      throw new ServiceUnavailableException('Email service unavailable');
    }
  }
}
