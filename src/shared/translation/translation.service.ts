import { Injectable, Logger } from '@nestjs/common';
import {
  DEFAULT_PREFERRED_LANGUAGE,
  normalizePreferredLanguage,
  type PreferredLanguage,
} from '@common/constants/preferred-language';

type TranslateSource = PreferredLanguage | 'auto';

/** Overall time budget for one translateMany call (env: TRANSLATION_TIMEOUT_MS). */
export const DEFAULT_TRANSLATION_TIMEOUT_MS = 2000;

/** How many MyMemory requests run at the same time (it takes one text per call). */
const MY_MEMORY_CONCURRENCY = 6;

type BatchOptions = {
  signal?: AbortSignal;
  /** Filled in per text as translations arrive, so a timeout keeps them. */
  partial?: Array<string | undefined>;
};

type TranslateRequest = {
  text: string;
  from: TranslateSource;
  to: PreferredLanguage;
};

@Injectable()
export class TranslationService {
  private readonly logger = new Logger(TranslationService.name);
  private readonly cache = new Map<string, string>();
  private readonly maxCacheEntries = 500;
  private warnedMissingApiKey = false;
  private googleAuthFailed = false;

  /**
   * Chat bodies are localized for the viewer language (including the viewer's
   * own messages). Source language is auto-detected so switching preferred
   * language still rewrites older threads correctly.
   */
  shouldTranslateMessage(params: {
    body: string;
    senderId?: string;
    viewerId?: string;
    senderLanguage?: string | null;
    viewerLanguage: PreferredLanguage;
  }): boolean {
    return Boolean(params.body?.trim());
  }

  async localizeMessageBodyForViewer(params: {
    body: string;
    senderId?: string;
    viewerId?: string;
    senderLanguage?: string | null;
    viewerLanguage: PreferredLanguage;
  }): Promise<string> {
    const body = params.body ?? '';
    if (
      !this.shouldTranslateMessage({
        body,
        viewerLanguage: params.viewerLanguage,
      })
    ) {
      return body;
    }

    return this.translate({
      text: body,
      from: 'auto',
      to: params.viewerLanguage,
      fallbackFrom: params.senderLanguage,
    });
  }

  async localizeTextForViewer(params: {
    text: string;
    viewerLanguage: PreferredLanguage;
    sourceLanguage?: PreferredLanguage;
  }): Promise<string> {
    const text = params.text?.trim() ?? '';
    if (!text) {
      return params.text ?? '';
    }

    const from = params.sourceLanguage ?? DEFAULT_PREFERRED_LANGUAGE;
    const to = params.viewerLanguage;
    if (from === to) {
      return params.text;
    }

    return this.translate({ text, from, to });
  }

  async localizeNotificationFieldsForViewer(params: {
    title: string;
    message: string;
    viewerLanguage: PreferredLanguage;
    sourceLanguage?: PreferredLanguage;
  }): Promise<{ title: string; message: string }> {
    const from = params.sourceLanguage ?? DEFAULT_PREFERRED_LANGUAGE;
    const to = params.viewerLanguage;

    if (from === to) {
      return { title: params.title, message: params.message };
    }

    const title = params.title?.trim() ?? '';
    const message = params.message?.trim() ?? '';
    const requests: TranslateRequest[] = [];

    if (title) {
      requests.push({ text: title, from, to });
    }
    if (message) {
      requests.push({ text: message, from, to });
    }

    if (requests.length === 0) {
      return { title: params.title, message: params.message };
    }

    const translatedByKey = await this.translateMany(requests);
    const titleKey = this.cacheKey(from, to, title);
    const messageKey = this.cacheKey(from, to, message);

    return {
      title: translatedByKey.get(titleKey) ?? params.title,
      message: translatedByKey.get(messageKey) ?? params.message,
    };
  }

  /**
   * Translates many texts at once. The whole call is capped by an overall
   * deadline (`options.timeoutMs`, else `TRANSLATION_TIMEOUT_MS`, else 2000ms);
   * texts not translated in time come back as their original copy.
   */
  async translateMany(
    requests: Array<TranslateRequest & { fallbackFrom?: string | null }>,
    options: { timeoutMs?: number } = {},
  ): Promise<Map<string, string>> {
    const results = new Map<string, string>();
    const pending: Array<TranslateRequest & { fallbackFrom?: string | null }> =
      [];

    for (const request of requests) {
      const text = request.text?.trim() ?? '';
      if (!text) {
        continue;
      }
      if (request.from !== 'auto' && request.from === request.to) {
        continue;
      }

      const cacheKey = this.cacheKey(request.from, request.to, text);
      const cached = this.cache.get(cacheKey);
      if (cached) {
        results.set(cacheKey, cached);
        continue;
      }

      pending.push(request);
    }

    if (pending.length === 0) {
      return results;
    }

    const uniqueByKey = new Map<
      string,
      TranslateRequest & { fallbackFrom?: string | null }
    >();
    for (const request of pending) {
      const cacheKey = this.cacheKey(request.from, request.to, request.text);
      if (!uniqueByKey.has(cacheKey)) {
        uniqueByKey.set(cacheKey, request);
      }
    }

    const grouped = new Map<
      string,
      Array<TranslateRequest & { fallbackFrom?: string | null }>
    >();
    for (const request of uniqueByKey.values()) {
      const groupKey = `${request.from}:${request.to}`;
      const bucket = grouped.get(groupKey) ?? [];
      bucket.push(request);
      grouped.set(groupKey, bucket);
    }

    // All groups run in parallel under one overall deadline. Whatever is not
    // translated when the deadline hits falls back to the original text, so a
    // slow translation provider can never hold a response for long.
    const timeoutMs = this.resolveTimeoutMs(options.timeoutMs);
    const controller = new AbortController();
    const groups = [...grouped.entries()].map(([groupKey, bucket]) => {
      const [fromRaw, to] = groupKey.split(':') as [
        TranslateSource,
        PreferredLanguage,
      ];
      const partial = new Array<string | undefined>(bucket.length);
      const group: {
        bucket: typeof bucket;
        partial: Array<string | undefined>;
        translated?: string[];
        work?: Promise<void>;
      } = { bucket, partial };
      group.work = this.translateBatch(
        bucket.map((item) => item.text),
        fromRaw,
        to,
        bucket[0]?.fallbackFrom,
        { signal: controller.signal, partial },
      ).then(
        (translated) => {
          group.translated = translated;
        },
        () => undefined,
      );
      return group;
    });

    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), timeoutMs);
    });
    const allDone = Promise.all(groups.map((group) => group.work)).then(
      () => 'done' as const,
    );
    const outcome = await Promise.race([allDone, deadline]);
    if (timer) {
      clearTimeout(timer);
    }
    if (outcome === 'timeout') {
      controller.abort();
      this.logger.warn(
        `Translation exceeded ${timeoutMs}ms; returning original text for unfinished items.`,
      );
    }

    for (const group of groups) {
      group.bucket.forEach((request, index) => {
        const cacheKey = this.cacheKey(request.from, request.to, request.text);
        const translatedText = group.translated?.[index] ?? group.partial[index];
        if (translatedText !== undefined) {
          this.remember(cacheKey, translatedText);
          results.set(cacheKey, translatedText);
        } else {
          // Timed out: use the original copy, but do not cache it so a later
          // request can still get the real translation.
          results.set(cacheKey, request.text);
        }
      });
    }

    return results;
  }

  private resolveTimeoutMs(override?: number): number {
    if (typeof override === 'number' && Number.isFinite(override)) {
      if (override > 0) return override;
    }
    const raw = Number(process.env.TRANSLATION_TIMEOUT_MS);
    if (Number.isFinite(raw) && raw > 0) {
      return raw;
    }
    return DEFAULT_TRANSLATION_TIMEOUT_MS;
  }

  async translate(
    request: TranslateRequest & { fallbackFrom?: string | null },
  ): Promise<string> {
    const text = request.text?.trim() ?? '';
    if (!text) {
      return request.text;
    }
    if (request.from !== 'auto' && request.from === request.to) {
      return request.text;
    }

    const cacheKey = this.cacheKey(request.from, request.to, text);
    const cached = this.cache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const [translated] = await this.translateBatch(
      [text],
      request.from,
      request.to,
      request.fallbackFrom,
    );
    const resolved = translated ?? text;
    this.remember(cacheKey, resolved);
    return resolved;
  }

  cacheKey(from: TranslateSource, to: PreferredLanguage, text: string): string {
    return `${from}:${to}:${text}`;
  }

  private remember(cacheKey: string, translatedText: string): void {
    if (this.cache.size >= this.maxCacheEntries) {
      const firstKey = this.cache.keys().next().value;
      if (typeof firstKey === 'string') {
        this.cache.delete(firstKey);
      }
    }
    this.cache.set(cacheKey, translatedText);
  }

  private resolveFallbackSource(
    to: PreferredLanguage,
    hint?: string | null,
  ): PreferredLanguage {
    if (hint != null && String(hint).trim() !== '') {
      const normalized = normalizePreferredLanguage(hint);
      if (normalized !== to) {
        return normalized;
      }
    }
    return to === DEFAULT_PREFERRED_LANGUAGE
      ? 'es'
      : DEFAULT_PREFERRED_LANGUAGE;
  }

  /**
   * Google API keys start with `AIzaSy`. `AizaSy` is a common paste typo of
   * that prefix (lowercase i instead of capital I).
   */
  private resolveGoogleApiKey(): string | undefined {
    const raw = process.env.GOOGLE_TRANSLATE_API_KEY?.trim();
    if (!raw) return undefined;
    if (raw.startsWith('AizaSy')) {
      return `AIzaSy${raw.slice('AizaSy'.length)}`;
    }
    return raw;
  }

  private isGoogleAuthFailure(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error);
    return (
      message.includes('API_KEY_INVALID') ||
      message.includes('API key not valid')
    );
  }

  private async translateBatch(
    texts: string[],
    from: TranslateSource,
    to: PreferredLanguage,
    fallbackFromHint?: string | null,
    options: BatchOptions = {},
  ): Promise<string[]> {
    if (texts.length === 0) {
      return [];
    }
    const { signal } = options;

    const apiKey = this.resolveGoogleApiKey();
    if (apiKey && !this.googleAuthFailed) {
      try {
        const translated = await this.translateWithGoogle(
          texts,
          from,
          to,
          apiKey,
          signal,
        );
        if (options.partial) {
          const partial = options.partial;
          translated.forEach((value, index) => {
            partial[index] = value;
          });
        }
        return translated;
      } catch (error) {
        if (signal?.aborted) {
          return texts;
        }
        if (this.isGoogleAuthFailure(error)) {
          this.googleAuthFailed = true;
          this.logger.warn(
            'GOOGLE_TRANSLATE_API_KEY was rejected by Google; using MyMemory fallback for translation.',
          );
        } else {
          this.logger.warn(
            `Google translation failed (${from}->${to}): ${error}`,
          );
        }
      }
    } else if (!apiKey && !this.warnedMissingApiKey) {
      this.warnedMissingApiKey = true;
      this.logger.warn(
        'GOOGLE_TRANSLATE_API_KEY is not configured; using MyMemory fallback for translation.',
      );
    }

    const fallbackFrom =
      from === 'auto' ? this.resolveFallbackSource(to, fallbackFromHint) : from;

    if (fallbackFrom === to) {
      return texts;
    }

    if (signal?.aborted) {
      return texts;
    }

    return this.translateWithMyMemory(texts, fallbackFrom, to, options);
  }

  private async translateWithGoogle(
    texts: string[],
    from: TranslateSource,
    to: PreferredLanguage,
    apiKey: string,
    signal?: AbortSignal,
  ): Promise<string[]> {
    // format must stay "text" — Google defaults to "html" and HTML-escapes output
    // (e.g. I'm -> I&#39;m). Plain text mode returns UTF-8 characters directly.
    // Omit `source` when from === 'auto' so Google detects the message language.
    const response = await fetch(
      `https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          q: texts,
          ...(from !== 'auto' ? { source: from } : {}),
          target: to,
          format: 'text',
        }),
        ...(signal ? { signal } : {}),
      },
    );

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`HTTP ${response.status}${detail ? ` — ${detail}` : ''}`);
    }

    const body = (await response.json()) as {
      data?: {
        translations?: Array<{
          translatedText?: string;
          detectedSourceLanguage?: string;
        }>;
      };
    };

    const translations = body.data?.translations ?? [];
    return texts.map((text, index) => {
      const entry = translations[index];
      const translated = entry?.translatedText?.trim();
      if (!translated) {
        return text;
      }
      // Already in the target language — keep original text.
      const detected = entry?.detectedSourceLanguage?.toLowerCase();
      if (detected === to || detected?.startsWith(`${to}-`)) {
        return text;
      }
      return translated;
    });
  }

  private async translateWithMyMemory(
    texts: string[],
    from: PreferredLanguage,
    to: PreferredLanguage,
    options: BatchOptions = {},
  ): Promise<string[]> {
    const { signal, partial } = options;
    // MyMemory takes one text per request: run a small pool in parallel
    // instead of one at a time. A failed text keeps its original copy.
    const results: string[] = [...texts];
    let next = 0;
    let warned = false;

    const worker = async (): Promise<void> => {
      while (next < texts.length) {
        if (signal?.aborted) {
          return;
        }
        const index = next++;
        const text = texts[index];
        try {
          const url = new URL('https://api.mymemory.translated.net/get');
          url.searchParams.set('q', text);
          url.searchParams.set('langpair', `${from}|${to}`);

          const response = signal
            ? await fetch(url, { signal })
            : await fetch(url);
          if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
          }

          const body = (await response.json()) as {
            responseData?: { translatedText?: string };
          };

          const translated = body.responseData?.translatedText?.trim();
          results[index] = translated || text;
        } catch (error) {
          results[index] = text;
          if (!warned && !signal?.aborted) {
            warned = true;
            this.logger.warn(
              `Translation fallback failed (${from}->${to}): ${error}`,
            );
          }
        }
        if (partial && !signal?.aborted) {
          partial[index] = results[index];
        }
      }
    };

    const workers = Array.from(
      { length: Math.min(MY_MEMORY_CONCURRENCY, texts.length) },
      () => worker(),
    );
    await Promise.all(workers);

    return results;
  }

  resolveViewerLanguage(value?: string | null): PreferredLanguage {
    return normalizePreferredLanguage(value ?? DEFAULT_PREFERRED_LANGUAGE);
  }
}
