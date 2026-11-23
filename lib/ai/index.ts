/**
 * EchoMind AI Universal Provider Service
 * Suporta automaticamente:
 * - Google Gemini (aistudio.google.com / chave AQ. ou AIzaSy...)
 * - Groq Cloud (console.groq.com / chave gsk_...)
 * - OpenRouter / OpenAI (chave sk-or-... ou sk-...)
 *
 * Resiliência:
 * - Retry automático (1x, 1.5s delay) em 503 / 429
 * - Fallback automático de modelo Gemini se 503 persistir
 */

export interface AIMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AIRequestOptions {
  messages: AIMessage[];
  model?: string;
  temperature?: number;
  max_tokens?: number;
  jsonMode?: boolean;
  timeoutMs?: number;
}

export type AIProvider = 'gemini' | 'groq' | 'openrouter' | 'openai';

export interface ProviderConfig {
  provider: AIProvider;
  apiKey: string;
  model: string;
  endpoint: string;
}

/**
 * Detecta o provedor com base nas variáveis de ambiente e no formato da chave.
 */
export function resolveAIConfig(customModel?: string): ProviderConfig {
  // 1. Verificar chaves de ambiente
  const rawKey =
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.GROQ_API_KEY ||
    process.env.OPENROUTER_API_KEY ||
    process.env.OPENAI_API_KEY;

  if (!rawKey) {
    const error: any = new Error(
      'Nenhuma chave de API de IA configurada. Configure GEMINI_API_KEY ou GROQ_API_KEY no .env.local e na Vercel.'
    );
    error.code = 'MISSING_API_KEY';
    error.status = 500;
    throw error;
  }

  const apiKey = rawKey.trim().replace(/^["']|["']$/g, '');

  // 2. Detectar provedor pelo prefixo da chave ou variável explícita
  if (
    apiKey.startsWith('AQ.') ||
    apiKey.startsWith('AIzaSy') ||
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY
  ) {
    const rawModel = customModel || process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
    const model =
      rawModel.includes('/') || rawModel === 'gemini-2.5-flash' || rawModel === 'gemini-2.0-flash'
        ? 'gemini-3.5-flash-lite'
        : rawModel;

    return {
      provider: 'gemini',
      apiKey,
      model,
      endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    };
  }

  if (apiKey.startsWith('gsk_')) {
    const model = customModel || process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
    return {
      provider: 'groq',
      apiKey,
      model: model === 'openai/gpt-oss-20b' ? 'llama-3.3-70b-versatile' : model,
      endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    };
  }

  if (apiKey.startsWith('sk-or-') || process.env.OPENROUTER_API_KEY) {
    const model = customModel || process.env.OPENROUTER_MODEL || 'openai/gpt-oss-20b';
    return {
      provider: 'openrouter',
      apiKey,
      model,
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    };
  }

  // Fallback padrão: OpenAI compatível
  return {
    provider: 'openai',
    apiKey,
    model: customModel || 'gpt-4o-mini',
    endpoint: 'https://api.openai.com/v1/chat/completions',
  };
}

/**
 * Extrai e sanitiza JSON retornado pelo modelo.
 */
export function extractJson<T = any>(content: string): T {
  if (!content || typeof content !== 'string') {
    throw new Error('Conteúdo da resposta da IA está vazio.');
  }

  const clean = content
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();

  const match = clean.match(/\{[\s\S]*\}/);
  const target = match ? match[0] : clean;

  try {
    return JSON.parse(target) as T;
  } catch (err: any) {
    throw new Error('Falha ao interpretar JSON da IA: ' + err.message);
  }
}

/**
 * Modelos Gemini para fallback automático em caso de 503/429.
 * Ordem: mais rápido/barato primeiro, depois alternativas.
 */
const GEMINI_FALLBACK_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-3.6-flash',
  'gemini-3.7-flash',
];

/**
 * Aguarda ms milissegundos (usado no retry).
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Faz uma única tentativa de chamada HTTP à API do provedor.
 * Retorna { ok, status, data } sem lançar exceção para 503/429.
 */
async function fetchAIOnce(
  endpoint: string,
  headers: Record<string, string>,
  payload: any,
  timeoutMs: number
): Promise<{ ok: boolean; status: number; body: any }> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    let body: any = {};
    try { body = await response.json(); } catch { body = { message: response.statusText }; }

    return { ok: response.ok, status: response.status, body };
  } catch (err: any) {
    clearTimeout(timeoutId);
    if (err.name === 'AbortError' || err.message?.includes('aborted')) {
      const e: any = new Error('Tempo limite excedido na resposta da IA. Tente novamente.');
      e.status = 504;
      e.code = 'TIMEOUT';
      throw e;
    }
    throw err;
  }
}

/**
 * Executa a chamada à API de IA configurada com suporte a Gemini, Groq e OpenAI.
 * Para Gemini: faz retry automático (1x, 1.5s) em 503/429 e fallback de modelo.
 */
export async function callAI(options: AIRequestOptions): Promise<string> {
  const config = resolveAIConfig(options.model);
  const timeoutMs = options.timeoutMs || 30000;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${config.apiKey}`,
  };

  if (config.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://echomind-rho.vercel.app';
    headers['X-Title'] = 'EchoMind';
  }

  // Garantir que sempre haja pelo menos uma mensagem de usuário
  const sanitizedMessages = (options.messages || []).map((m) => ({
    role: m.role,
    content: typeof m.content === 'string' && m.content.trim().length > 0
      ? m.content
      : 'Continuar processamento.',
  }));

  const hasUser = sanitizedMessages.some((m) => m.role === 'user');
  if (!hasUser) {
    sanitizedMessages.push({
      role: 'user',
      content: 'Processe as diretrizes fornecidas e gere a análise/relatório solicitado estritamente no formato esperado.',
    });
  }

  const basePayload: any = {
    messages: sanitizedMessages,
    temperature: options.temperature ?? 0.2,
  };

  if (options.max_tokens) {
    basePayload.max_tokens = options.max_tokens;
  }

  if (options.jsonMode && config.provider !== 'gemini') {
    basePayload.response_format = { type: 'json_object' };
  }

  // Para Gemini: tenta múltiplos modelos em caso de 503/429
  const modelsToTry: string[] =
    config.provider === 'gemini'
      ? (() => {
          const idx = GEMINI_FALLBACK_MODELS.indexOf(config.model);
          return idx >= 0
            ? [...GEMINI_FALLBACK_MODELS.slice(idx), ...GEMINI_FALLBACK_MODELS.slice(0, idx)]
            : [config.model, ...GEMINI_FALLBACK_MODELS];
        })()
      : [config.model];

  let lastError: any = null;

  for (const model of modelsToTry) {
    const payload = { ...basePayload, model };

    // Tenta até 2 vezes por modelo (retry em 503/429)
    for (let attempt = 1; attempt <= 2; attempt++) {
      const result = await fetchAIOnce(config.endpoint, headers, payload, timeoutMs);

      if (result.ok) {
        const text = result.body?.choices?.[0]?.message?.content;
        if (!text) {
          throw new Error(`A resposta do provedor ${config.provider} (modelo: ${model}) veio vazia.`);
        }
        return text;
      }

      const status = result.status;
      const msg = result.body?.error?.message || result.body?.message || JSON.stringify(result.body);

      // 401 → erro permanente, não adianta tentar outro modelo
      if (status === 401) {
        const error: any = new Error(
          `Chave de API inválida (401) no provedor ${config.provider.toUpperCase()}. Atualize a chave no .env.local e na Vercel.`
        );
        error.status = 401;
        error.code = 'INVALID_API_KEY';
        throw error;
      }

      // 404 → modelo não encontrado, tenta próximo
      if (status === 404) {
        lastError = new Error(`Modelo ${model} não disponível (404). Tentando alternativa...`);
        break; // sai do loop de tentativas, vai ao próximo modelo
      }

      // 503 / 429 → temporário, faz retry com delay antes de tentar próximo modelo
      if (status === 503 || status === 429) {
        lastError = new Error(`Erro na API de IA (${config.provider}): ${msg}`);
        (lastError as any).status = status;
        if (attempt < 2) {
          await sleep(1500);
          continue; // repete a tentativa
        }
        // Após 2 tentativas com esse modelo → tenta próximo
        break;
      }

      // Qualquer outro erro → lança imediatamente
      const error: any = new Error(`Erro na API de IA (${config.provider}): ${msg}`);
      error.status = status;
      error.code = 'AI_PROVIDER_ERROR';
      throw error;
    }
  }

  // Todos os modelos falharam
  throw lastError || new Error(`Todos os modelos Gemini estão indisponíveis no momento. Tente novamente em instantes.`);
}

/**
 * Executa a chamada à IA e converte o retorno diretamente para JSON tipado.
 */
export async function callAIJson<T = any>(options: AIRequestOptions): Promise<T> {
  const text = await callAI({ ...options, jsonMode: true });
  return extractJson<T>(text);
}
