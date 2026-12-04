import { parseInt } from '@common/utils';

/**
 * AI provider used by "Create new client via document" (document → client
 * prefill). The endpoint speaks the OpenAI-compatible chat completions API,
 * so it works with self-hosted runtimes (Ollama, vLLM, LM Studio) as well as
 * hosted providers.
 *
 * PHI safety: the default provider is `local` (a self-hosted model inside our
 * own infrastructure). A cloud provider (`openai`) is only used when
 * `AI_ALLOW_EXTERNAL_PHI=true` is set explicitly; otherwise extraction is
 * reported as unconfigured and no document content leaves the API.
 */
export type ClientDocumentAiProvider = 'local' | 'openai' | 'disabled';

export interface ClientDocumentAiConfig {
  provider: ClientDocumentAiProvider;
  baseUrl: string;
  model: string;
  apiKey: string;
  timeoutMs: number;
  /** True when the provider sends data outside our infrastructure. */
  external: boolean;
  /** True when extraction can run (provider, base URL and model present). */
  configured: boolean;
  /** Why extraction is unavailable, when `configured` is false. */
  unavailableReason: string | null;
}

export const DEFAULT_LOCAL_AI_BASE_URL = 'http://localhost:11434/v1';
export const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';
export const DEFAULT_AI_TIMEOUT_MS = 120_000;

type EnvLike = Record<string, string | undefined>;

function resolveProvider(raw: string | undefined): ClientDocumentAiProvider {
  const value = (raw ?? '').trim().toLowerCase();
  if (value === 'openai' || value === 'cloud') return 'openai';
  if (value === 'disabled' || value === 'none' || value === 'off') {
    return 'disabled';
  }
  return 'local';
}

export function resolveClientDocumentAiConfig(
  env: EnvLike = process.env,
): ClientDocumentAiConfig {
  const provider = resolveProvider(env.AI_PROVIDER);
  const external = provider === 'openai';
  const baseUrl = (
    env.AI_BASE_URL?.trim() ||
    (external ? DEFAULT_OPENAI_BASE_URL : DEFAULT_LOCAL_AI_BASE_URL)
  ).replace(/\/+$/, '');
  const model = env.AI_MODEL?.trim() ?? '';
  const apiKey = env.AI_API_KEY?.trim() ?? '';
  const timeoutMs = parseInt(env.AI_TIMEOUT_MS) || DEFAULT_AI_TIMEOUT_MS;
  const allowExternalPhi = env.AI_ALLOW_EXTERNAL_PHI?.trim() === 'true';

  let unavailableReason: string | null = null;
  if (provider === 'disabled') {
    unavailableReason = 'Document extraction is disabled (AI_PROVIDER).';
  } else if (!model) {
    unavailableReason = 'No AI model is configured (AI_MODEL).';
  } else if (external && !apiKey) {
    unavailableReason = 'The cloud AI provider requires AI_API_KEY.';
  } else if (external && !allowExternalPhi) {
    unavailableReason =
      'The cloud AI provider is blocked for client documents (PHI). Use a local model or set AI_ALLOW_EXTERNAL_PHI=true.';
  }

  return {
    provider,
    baseUrl,
    model,
    apiKey,
    timeoutMs,
    external,
    configured: unavailableReason === null,
    unavailableReason,
  };
}
