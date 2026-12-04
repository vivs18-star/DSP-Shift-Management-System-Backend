import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import {
  normalizePreferredLanguage,
  type PreferredLanguage,
} from '@common/constants/preferred-language';

export type TrainingTtsGender = 'female' | 'male';

type GoogleTtsVoice = {
  languageCode: string;
  name: string;
};

/**
 * Prefer Chirp 3 HD (human intonation) and Studio (voice-actor narration),
 * then Neural2 only if the project does not offer those voices.
 */
const VOICE_CANDIDATES: Record<
  PreferredLanguage,
  Record<TrainingTtsGender, GoogleTtsVoice[]>
> = {
  en: {
    female: [
      { languageCode: 'en-US', name: 'en-US-Chirp3-HD-Aoede' },
      { languageCode: 'en-US', name: 'en-US-Studio-O' },
      { languageCode: 'en-US', name: 'en-US-Neural2-F' },
    ],
    male: [
      { languageCode: 'en-US', name: 'en-US-Chirp3-HD-Charon' },
      { languageCode: 'en-US', name: 'en-US-Studio-Q' },
      { languageCode: 'en-US', name: 'en-US-Neural2-J' },
    ],
  },
  es: {
    female: [
      { languageCode: 'es-US', name: 'es-US-Chirp3-HD-Aoede' },
      { languageCode: 'es-US', name: 'es-US-Neural2-A' },
    ],
    male: [
      { languageCode: 'es-US', name: 'es-US-Chirp3-HD-Charon' },
      { languageCode: 'es-US', name: 'es-US-Neural2-B' },
    ],
  },
  ru: {
    female: [
      { languageCode: 'ru-RU', name: 'ru-RU-Wavenet-A' },
      { languageCode: 'ru-RU', name: 'ru-RU-Standard-A' },
    ],
    male: [
      { languageCode: 'ru-RU', name: 'ru-RU-Wavenet-B' },
      { languageCode: 'ru-RU', name: 'ru-RU-Standard-B' },
    ],
  },
};

type GoogleSynthesizeResponse = {
  audioContent?: string;
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
};

@Injectable()
export class TrainingTtsService {
  private readonly logger = new Logger(TrainingTtsService.name);
  private readonly cache = new Map<string, string>();
  private readonly selectedVoice = new Map<string, GoogleTtsVoice>();
  private readonly maxCacheEntries = 200;
  private googleAuthFailedAt: number | null = null;
  private googleAuthFailedKey: string | null = null;
  private warnedMissingApiKey = false;

  /**
   * After Google rejects the key, stop calling it for a while instead of for
   * the rest of the process lifetime: once the key is fixed or the Cloud
   * Text-to-Speech API is enabled, narration recovers without a redeploy
   * (issue #1289). A different key is tried at once.
   */
  private static readonly AUTH_FAILURE_COOLDOWN_MS = 5 * 60 * 1000;

  /**
   * Sent with the 503 (the error filter replaces 5xx messages with a generic
   * one but forwards extra fields of a coded exception), so whoever sees the
   * response knows it is a deployment setting, not a code failure (#1289).
   */
  static readonly REJECTED_REMEDIATION =
    'Google rejected GOOGLE_TRANSLATE_API_KEY: enable the Cloud Text-to-Speech API for the key in its Google Cloud project (and allow it if the key is restricted).';
  static readonly NOT_CONFIGURED_REMEDIATION =
    'Set GOOGLE_TRANSLATE_API_KEY in this environment to a Google Cloud API key with the Cloud Text-to-Speech API enabled.';

  private rejectedException(): ServiceUnavailableException {
    return new ServiceUnavailableException({
      message: 'Natural training voice is not configured.',
      code: 'TRAINING_TTS_REJECTED',
      remediation: TrainingTtsService.REJECTED_REMEDIATION,
    });
  }

  private isGoogleAuthBlocked(): boolean {
    if (this.googleAuthFailedAt === null) return false;
    const sameKey = this.googleAuthFailedKey === this.resolveGoogleApiKey();
    const coolingDown =
      Date.now() - this.googleAuthFailedAt <
      TrainingTtsService.AUTH_FAILURE_COOLDOWN_MS;
    if (sameKey && coolingDown) return true;
    this.googleAuthFailedAt = null;
    this.googleAuthFailedKey = null;
    return false;
  }

  async synthesize(params: {
    text: string;
    gender: TrainingTtsGender;
    language?: string | null;
  }): Promise<{
    audioContent: string;
    mimeType: 'audio/mpeg';
    voice: string;
  }> {
    const text = params.text.trim();
    if (!text) {
      // The DTO already refuses this; keep the provider call unreachable for
      // any other caller too (issue #1289: empty text must be a 400, not 503).
      throw new BadRequestException('text should not be empty');
    }
    const gender = params.gender;
    const language = normalizePreferredLanguage(params.language);
    const cacheKey = this.cacheKey(text, gender, language);
    const slot = `${language}:${gender}`;

    const cached = this.cache.get(cacheKey);
    if (cached) {
      const voice =
        this.selectedVoice.get(slot) ?? VOICE_CANDIDATES[language][gender][0];
      return {
        audioContent: cached,
        mimeType: 'audio/mpeg',
        voice: voice.name,
      };
    }

    const { audioContent, voice } = await this.synthesizeWithGoogle(
      text,
      language,
      gender,
    );
    this.remember(cacheKey, audioContent);

    return {
      audioContent,
      mimeType: 'audio/mpeg',
      voice: voice.name,
    };
  }

  private async synthesizeWithGoogle(
    text: string,
    language: PreferredLanguage,
    gender: TrainingTtsGender,
  ): Promise<{ audioContent: string; voice: GoogleTtsVoice }> {
    const apiKey = this.resolveGoogleApiKey();
    if (!apiKey) {
      if (!this.warnedMissingApiKey) {
        this.warnedMissingApiKey = true;
        this.logger.warn(
          'GOOGLE_TRANSLATE_API_KEY is not configured; DSP training will use the browser voice.',
        );
      }
      throw new ServiceUnavailableException({
        message: 'Natural training voice is not configured.',
        code: 'TRAINING_TTS_NOT_CONFIGURED',
        remediation: TrainingTtsService.NOT_CONFIGURED_REMEDIATION,
      });
    }
    if (this.isGoogleAuthBlocked()) {
      throw this.rejectedException();
    }

    const slot = `${language}:${gender}`;
    const preferred = this.selectedVoice.get(slot);
    const candidates = VOICE_CANDIDATES[language][gender];
    const voices = preferred
      ? [
          preferred,
          ...candidates.filter((voice) => voice.name !== preferred.name),
        ]
      : candidates;

    let lastMessage = 'no voices attempted';
    for (const voice of voices) {
      const result = await this.requestGoogle(apiKey, text, voice);
      if (result.audioContent) {
        this.selectedVoice.set(slot, voice);
        return { audioContent: result.audioContent, voice };
      }
      lastMessage = result.message;
      if (result.authFailed) {
        this.googleAuthFailedAt = Date.now();
        this.googleAuthFailedKey = apiKey;
        this.logger.warn(
          `Google TTS was rejected (${result.message}). Enable Cloud Text-to-Speech API for GOOGLE_TRANSLATE_API_KEY.`,
        );
        throw this.rejectedException();
      }
      if (result.unknownVoice) {
        this.logger.warn(
          `Google voice ${voice.name} is unavailable (${result.message}); trying the next human-like voice.`,
        );
        continue;
      }
      this.logger.warn(`Google TTS failed: ${result.message}`);
      throw new BadGatewayException(
        'Natural training voice is temporarily unavailable.',
      );
    }

    throw new BadGatewayException(
      `Natural training voice is temporarily unavailable (${lastMessage}).`,
    );
  }

  private async requestGoogle(
    apiKey: string,
    text: string,
    voice: GoogleTtsVoice,
  ): Promise<{
    audioContent?: string;
    message: string;
    authFailed: boolean;
    unknownVoice: boolean;
  }> {
    let response: Response;
    try {
      response = await fetch(
        `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            input: { text },
            voice: {
              languageCode: voice.languageCode,
              name: voice.name,
            },
            audioConfig: {
              audioEncoding: 'MP3',
              speakingRate: 1,
            },
          }),
          signal: AbortSignal.timeout(15_000),
        },
      );
    } catch (error) {
      return {
        message: String(error),
        authFailed: false,
        unknownVoice: false,
      };
    }

    let body: GoogleSynthesizeResponse = {};
    try {
      body = (await response.json()) as GoogleSynthesizeResponse;
    } catch {
      body = {};
    }

    if (response.ok && body.audioContent) {
      return {
        audioContent: body.audioContent,
        message: 'ok',
        authFailed: false,
        unknownVoice: false,
      };
    }

    const message = body.error?.message || `HTTP ${response.status}`;
    return {
      message,
      authFailed: this.isGoogleAuthFailure(response.status, message),
      unknownVoice: this.isUnknownVoice(response.status, message),
    };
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

  private isGoogleAuthFailure(status: number, message: string): boolean {
    return (
      status === 403 ||
      message.includes('API_KEY_INVALID') ||
      message.includes('API key not valid') ||
      message.includes('has not been used') ||
      message.includes('PERMISSION_DENIED')
    );
  }

  private isUnknownVoice(status: number, message: string): boolean {
    return (
      status === 400 &&
      (/voice/i.test(message) ||
        /does not exist/i.test(message) ||
        /INVALID_ARGUMENT/i.test(message))
    );
  }

  private cacheKey(
    text: string,
    gender: TrainingTtsGender,
    language: PreferredLanguage,
  ): string {
    return createHash('sha256')
      .update(`${language}:${gender}:${text}`)
      .digest('hex');
  }

  private remember(key: string, audioContent: string) {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    }
    this.cache.set(key, audioContent);
    while (this.cache.size > this.maxCacheEntries) {
      const oldest = this.cache.keys().next().value;
      if (typeof oldest !== 'string') break;
      this.cache.delete(oldest);
    }
  }
}
