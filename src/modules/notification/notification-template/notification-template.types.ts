export enum NotificationTemplateChannel {
  IN_APP = 'IN_APP',
  TEXT = 'TEXT',
  EMAIL = 'EMAIL',
  PHONE_CALL = 'PHONE_CALL',
}

export type NotificationTemplateChannelContent = {
  body: string;
  subject?: string | null;
};

export type NotificationTemplateContentByChannel = Partial<
  Record<NotificationTemplateChannel, NotificationTemplateChannelContent>
>;
