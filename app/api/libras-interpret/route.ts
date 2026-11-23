import { NextResponse } from 'next/server';
import { resolveAIConfig } from '@/lib/ai';

export const maxDuration = 30;

// ─── Structured Response Types ───────────────────────────────────────────────

export type LibrasErrorType =
  | 'NO_AI_MODEL'
  | 'AI_PROCESSING_FAILED'
  | 'NOT_RECOGNIZED'
  | 'LOW_CONFIDENCE'
  | 'NO_DATA';

export interface LibrasSuccessResponse {
  success: true;
  result: string;
  confidence: 'high' | 'medium' | 'low';
}

export interface LibrasErrorResponse {
  success: false;
  errorType: LibrasErrorType;
  message?: string;
}

export type LibrasResponse = LibrasSuccessResponse | LibrasErrorResponse;

// ─── GET — Diagnostic endpoint ───────────────────────────────────────────────

export async function GET() {
  try {
    const config = resolveAIConfig();
    return NextResponse.json({
      status: 'online',
      provider: config.provider,
      model: config.model,
    });
  } catch (err: any) {
    return NextResponse.json({
      status: 'offline',
      message: 'Nenhum provedor de IA configurado (o reconhecimento principal opera localmente no navegador)',
    });
  }
}

// ─── POST — Optional AI semantic contextualization ───────────────────────────

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const { signText, signLabel } = body;

    // If client already recognized a sign via local LibrasRecognizer
    if (signText || signLabel) {
      return NextResponse.json<LibrasSuccessResponse>({
        success: true,
        result: signText || signLabel,
        confidence: 'high',
      });
    }

    try {
      resolveAIConfig();
    } catch {
      return NextResponse.json<LibrasErrorResponse>({
        success: false,
        errorType: 'NO_AI_MODEL',
        message: 'Serviço de IA não configurado no servidor',
      });
    }

    // Return safe structured response
    return NextResponse.json<LibrasErrorResponse>({
      success: false,
      errorType: 'NOT_RECOGNIZED',
      message: 'Reconhecimento deve ser realizado prioritariamente pelo classificador local.',
    });
  } catch (error: any) {
    return NextResponse.json<LibrasErrorResponse>({
      success: false,
      errorType: 'AI_PROCESSING_FAILED',
      message: error?.message || 'Falha no processamento',
    });
  }
}

