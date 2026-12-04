import { Injectable, Logger } from '@nestjs/common';

export type SpeechEncoding = 'WEBM_OPUS' | 'OGG_OPUS' | 'LINEAR16';

export type RecognizeSpeechParams = {
  audioBase64: string;
  encoding?: SpeechEncoding;
  sampleRateHertz?: number;
  languageCode?: string;
};

export type RecognizeSpeechResult = {
  transcript: string;
  confidence?: number;
};

const MAX_AUDIO_BYTES = 2 * 1024 * 1024;
const HEADERED_ENCODINGS: SpeechEncoding[] = ['WEBM_OPUS', 'OGG_OPUS'];

type GoogleSpeechRecognizeResponse = {
  results?: Array<{
    alternatives?: Array<{ transcript?: string; confidence?: number }>;
  }>;
};

export function flattenGoogleSpeechTranscript(
  payload: GoogleSpeechRecognizeResponse,
): { transcript: string; confidence?: number } {
  const results = payload.results ?? [];
  const transcripts = results
    .map((result) => result.alternatives?.[0]?.transcript?.trim() ?? '')
    .filter(Boolean);

  return {
    transcript: transcripts.join(' ').trim(),
    confidence: results[0]?.alternatives?.[0]?.confidence,
  };
}

@Injectable()
export class SpeechService {
  private readonly logger = new Logger(SpeechService.name);
  private warnedMissingApiKey = false;

  isConfigured(): boolean {
    return Boolean(process.env.GOOGLE_TRANSLATE_API_KEY?.trim());
  }

  async recognize(
    params: RecognizeSpeechParams,
  ): Promise<RecognizeSpeechResult> {
    const apiKey = process.env.GOOGLE_TRANSLATE_API_KEY?.trim();
    if (!apiKey) {
      if (!this.warnedMissingApiKey) {
        this.warnedMissingApiKey = true;
        this.logger.warn(
          'GOOGLE_TRANSLATE_API_KEY is not configured; speech recognition unavailable.',
        );
      }
      throw new Error('Speech recognition is not configured');
    }

    const audioBase64 = params.audioBase64.trim();
    if (!audioBase64) {
      return { transcript: '' };
    }

    const estimatedBytes = Math.floor((audioBase64.length * 3) / 4);
    if (estimatedBytes > MAX_AUDIO_BYTES) {
      throw new Error('Audio chunk too large');
    }

    const encoding = params.encoding ?? 'WEBM_OPUS';
    const languageCode = params.languageCode ?? 'en-US';
    const config: Record<string, unknown> = {
      encoding,
      languageCode,
      enableAutomaticPunctuation: true,
      model: 'latest_long',
    };
    if (!HEADERED_ENCODINGS.includes(encoding)) {
      config.sampleRateHertz = params.sampleRateHertz ?? 16000;
    }

    const response = await fetch(
      `https://speech.googleapis.com/v1/speech:recognize?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          config,
          audio: {
            content: audioBase64,
          },
        }),
      },
    );

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(
        `Google Speech API failed (${response.status}): ${detail}`,
      );
    }

    const payload = (await response.json()) as GoogleSpeechRecognizeResponse;
    return flattenGoogleSpeechTranscript(payload);
  }
}
