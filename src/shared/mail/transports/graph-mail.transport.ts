import type { AppLogger } from '@common/logger/app.logger';
import type { GraphProviderConfig } from '@config/mail-provider.config';
import {
  MailAttachment,
  MailMessage,
  MailTransport,
  toAddressList,
} from './mail-transport.interface';
import {
  defaultFetch,
  FetchLike,
  GraphTokenProvider,
} from './graph-token.provider';

const GRAPH_BASE_URL = 'https://graph.microsoft.com/v1.0';

export interface GraphMailTransportDeps {
  tokenProvider?: Pick<GraphTokenProvider, 'getToken'>;
  fetchImpl?: FetchLike;
}

type GraphRecipient = { emailAddress: { address: string } };

export type GraphSendMailPayload = {
  message: {
    subject: string;
    body: { contentType: 'HTML'; content: string };
    from: { emailAddress: { name: string; address: string } };
    replyTo: GraphRecipient[];
    toRecipients: GraphRecipient[];
    ccRecipients?: GraphRecipient[];
    bccRecipients?: GraphRecipient[];
    attachments?: Array<{
      '@odata.type': '#microsoft.graph.fileAttachment';
      name: string;
      contentType: string;
      contentBytes: string;
    }>;
    internetMessageHeaders?: Array<{ name: string; value: string }>;
  };
  saveToSentItems: boolean;
};

function recipients(list: string[]): GraphRecipient[] {
  return list.map((address) => ({ emailAddress: { address } }));
}

function toAttachment(attachment: MailAttachment) {
  const bytes =
    typeof attachment.content === 'string'
      ? Buffer.from(attachment.content, 'utf-8')
      : attachment.content;
  return {
    '@odata.type': '#microsoft.graph.fileAttachment' as const,
    name: attachment.filename,
    contentType: attachment.contentType ?? 'application/octet-stream',
    contentBytes: bytes.toString('base64'),
  };
}

/**
 * Sends mail through Microsoft Graph `POST /users/{sender}/sendMail` using an
 * app-only token. The sender mailbox is fixed by configuration
 * (MAIL_SENDER_ADDRESS); Exchange Online Application RBAC should scope the app
 * to that one mailbox.
 *
 * Graph sendMail only accepts HTML *or* text as the body, so the HTML part is
 * sent (MailService always builds one).
 */
export class GraphMailTransport implements MailTransport {
  readonly name = 'graph';
  private readonly tokenProvider: Pick<GraphTokenProvider, 'getToken'>;
  private readonly fetchImpl: FetchLike;

  constructor(
    private readonly config: GraphProviderConfig,
    private readonly logger: Pick<AppLogger, 'error'>,
    deps: GraphMailTransportDeps = {},
  ) {
    this.fetchImpl = deps.fetchImpl ?? defaultFetch;
    this.tokenProvider =
      deps.tokenProvider ??
      new GraphTokenProvider({
        tenantId: config.tenantId,
        clientId: config.clientId,
        credential: config.credential,
        fetchImpl: this.fetchImpl,
      });
  }

  buildPayload(message: MailMessage): GraphSendMailPayload {
    const to = toAddressList(message.to);
    if (!to.length) {
      throw new Error('Graph sendMail requires at least one recipient');
    }
    const cc = toAddressList(message.cc);
    const bcc = toAddressList(message.bcc);
    const sender = this.config.senderAddress;

    const payload: GraphSendMailPayload = {
      message: {
        subject: message.subject,
        body: { contentType: 'HTML', content: message.html },
        from: {
          emailAddress: { name: this.config.senderName, address: sender },
        },
        replyTo: recipients([sender]),
        toRecipients: recipients(to),
        internetMessageHeaders: [
          { name: 'X-Auto-Response-Suppress', value: 'OOF, AutoReply' },
        ],
      },
      saveToSentItems: false,
    };
    if (cc.length) payload.message.ccRecipients = recipients(cc);
    if (bcc.length) payload.message.bccRecipients = recipients(bcc);
    if (message.attachments?.length) {
      payload.message.attachments = message.attachments.map(toAttachment);
    }
    return payload;
  }

  async send(message: MailMessage): Promise<void> {
    const payload = this.buildPayload(message);
    const token = await this.tokenProvider.getToken();
    const url = `${GRAPH_BASE_URL}/users/${encodeURIComponent(
      this.config.senderAddress,
    )}/sendMail`;

    const response = await this.fetchImpl(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    // Graph returns 202 Accepted with an empty body on success.
    if (response.ok) return;

    let code: string | undefined;
    try {
      const body = (await response.json()) as { error?: { code?: string } };
      code = body?.error?.code;
    } catch {
      code = undefined;
    }
    this.logger.error('Microsoft Graph sendMail failed', {
      status: response.status,
      code,
    });
    throw new Error(
      `Microsoft Graph sendMail failed (status ${response.status}${
        code ? `, code ${code}` : ''
      })`,
    );
  }
}
