import type { PreferredLanguage } from './preferred-language';

export const CHAT_ATTACHMENT_PREVIEW_LABELS: Record<
  PreferredLanguage,
  { photo: string; document: string }
> = {
  en: { photo: 'Photo', document: 'Document' },
  es: { photo: 'Foto', document: 'Documento' },
  ru: { photo: 'Фото', document: 'Документ' },
};
