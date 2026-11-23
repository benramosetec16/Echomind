/**
 * EchoMind AI Universal Provider Service
 * Suporta automaticamente:
 * - Google Gemini (aistudio.google.com / chave AIzaSy...)
 * - Groq Cloud (console.groq.com / chave gsk_...)
 * - OpenRouter / OpenAI (chave sk-or-... ou sk-...)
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
 * Executa a chamada à API de IA configurada com suporte a Gemini, Groq e OpenAI.
 */
export async function callAI(options: AIRequestOptions): Promise<string> {
  const config = resolveAIConfig(options.model);
  const timeoutMs = options.timeoutMs || 30000;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${config.apiKey}`,
  };

  if (config.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://echomind-rho.vercel.app';
    headers['X-Title'] = 'EchoMind';
  }

  // Garantir que sempre haja pelo menos uma mensagem de usuário para provedores como Gemini
  let sanitizedMessages = (options.messages || []).map((m) => ({
    role: m.role,
    content: typeof m.content === 'string' && m.content.trim().length > 0 ? m.content : 'Continuar processamento.',
  }));

  const hasUser = sanitizedMessages.some((m) => m.role === 'user');
  if (!hasUser) {
    sanitizedMessages.push({
      role: 'user',
      content: 'Processe as diretrizes fornecidas e gere a análise/relatório solicitado estritamente no formato esperado.',
    });
  }

  const payload: any = {
    model: config.model,
    messages: sanitizedMessages,
    temperature: options.temperature ?? 0.2,
  };

  if (options.max_tokens) {
    payload.max_tokens = options.max_tokens;
  }

  if (options.jsonMode && config.provider !== 'gemini') {
    payload.response_format = { type: 'json_object' };
  }

  try {
    const response = await fetch(config.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      let errBody: any = {};
      try {
        errBody = await response.json();
      } catch {
        errBody = { message: response.statusText };
      }

      const msg = errBody?.error?.message || errBody?.message || JSON.stringify(errBody);

      if (response.status === 401) {
        const error: any = new Error(
          `Chave de API inválida (401) no provedor ${config.provider.toUpperCase()}. Atualize a chave da IA no .env.local e na Vercel.`
        );
        error.status = 401;
        error.code = 'INVALID_API_KEY';
        throw error;
      }

      if (response.status === 429) {
        const error: any = new Error(
          `Limite de requisições excedido (429) no provedor ${config.provider.toUpperCase()}. Tente novamente em instantes.`
        );
        error.status = 429;
        error.code = 'RATE_LIMIT';
        throw error;
      }

      const error: any = new Error(`Erro na API de IA (${config.provider}): ${msg}`);
      error.status = response.status;
      error.code = 'AI_PROVIDER_ERROR';
      throw error;
    }

    const data = await response.json();
    const text = data?.choices?.[0]?.message?.content;

    if (!text) {
      throw new Error(`A resposta do provedor ${config.provider} veio vazia.`);
    }

    return text;
  } catch (error: any) {
    clearTimeout(timeoutId);

    if (error.name === 'AbortError' || error.message?.includes('aborted')) {
      const err: any = new Error('Tempo limite excedido na resposta da IA. Tente novamente.');
      err.status = 504;
      err.code = 'TIMEOUT';
      throw err;
    }

    throw error;
  }
}

/**
 * Executa a chamada à IA e converte o retorno diretamente para JSON tipado.
 */
export async function callAIJson<T = any>(options: AIRequestOptions): Promise<T> {
  const text = await callAI({ ...options, jsonMode: true });
  return extractJson<T>(text);
}
