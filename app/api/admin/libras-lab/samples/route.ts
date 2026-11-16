import { NextRequest, NextResponse } from 'next/server';
import { promises as fs } from 'fs';
import path from 'path';
import { LibrasSample, ReviewStatus } from '@/lib/libras-lab/types';

const DATA_DIR = path.join(process.cwd(), 'data', 'libras_lab');
const SAMPLES_DIR = path.join(DATA_DIR, 'samples');

async function ensureSamplesDir() {
  try {
    await fs.mkdir(SAMPLES_DIR, { recursive: true });
  } catch {
    // Ignore already exists
  }
}

async function readAllSamples(): Promise<LibrasSample[]> {
  await ensureSamplesDir();
  try {
    const files = await fs.readdir(SAMPLES_DIR);
    const jsonFiles = files.filter((f) => f.endsWith('.json'));

    const samples: LibrasSample[] = [];
    for (const file of jsonFiles) {
      try {
        const filePath = path.join(SAMPLES_DIR, file);
        const content = await fs.readFile(filePath, 'utf-8');
        const parsed = JSON.parse(content);
        samples.push(parsed);
      } catch (e) {
        console.warn(`Erro ao ler amostra ${file}:`, e);
      }
    }

    // Ordena do mais recente para o mais antigo
    return samples.sort(
      (a, b) =>
        new Date(b.metadata?.createdAt || 0).getTime() -
        new Date(a.metadata?.createdAt || 0).getTime()
    );
  } catch {
    return [];
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const classId = searchParams.get('classId');
    const status = searchParams.get('status') as ReviewStatus | null;
    const participantId = searchParams.get('participantId');
    const limit = Number(searchParams.get('limit') || 200);

    let samples = await readAllSamples();

    if (classId) {
      samples = samples.filter((s) => s.classId === classId);
    }
    if (status) {
      samples = samples.filter((s) => s.reviewStatus === status);
    }
    if (participantId) {
      samples = samples.filter((s) => s.participant?.pseudonymId === participantId);
    }

    return NextResponse.json({
      success: true,
      total: samples.length,
      samples: samples.slice(0, limit),
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Falha ao recuperar amostras.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    await ensureSamplesDir();
    const sample: LibrasSample = await req.json();

    if (!sample.id || !sample.classId || !sample.frames || sample.frames.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Amostra inválida: id, classId e frames são obrigatórios.' },
        { status: 400 }
      );
    }

    // 5. Consentimento e Pseudonimização (Requisito 5 da especificação)
    if (!sample.participant?.consentAgreed) {
      return NextResponse.json(
        {
          success: false,
          error: 'Consentimento não registrado. A coleta requer consentimento explícito do participante.',
        },
        { status: 403 }
      );
    }

    // Validação de PII: garantir que pseudonymId não contém dados identificáveis como email ou CPF
    const pid = sample.participant.pseudonymId || '';
    if (pid.includes('@') || /^\d{11}$/.test(pid.replace(/\D/g, ''))) {
      return NextResponse.json(
        {
          success: false,
          error: 'Identificador do participante não é pseudonimizado. Não informe emails, nomes reais ou CPFs.',
        },
        { status: 422 }
      );
    }

    const filePath = path.join(SAMPLES_DIR, `${sample.id}.json`);
    await fs.writeFile(filePath, JSON.stringify(sample, null, 2), 'utf-8');

    return NextResponse.json({ success: true, sampleId: sample.id });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao persistir amostra.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    await ensureSamplesDir();
    const body = await req.json();
    const { id, reviewStatus, reviewerNotes, reviewedBy } = body;

    if (!id || !reviewStatus) {
      return NextResponse.json(
        { success: false, error: 'Parâmetros "id" e "reviewStatus" são obrigatórios.' },
        { status: 400 }
      );
    }

    const filePath = path.join(SAMPLES_DIR, `${id}.json`);
    const content = await fs.readFile(filePath, 'utf-8');
    const sample: LibrasSample = JSON.parse(content);

    sample.reviewStatus = reviewStatus;
    sample.reviewerNotes = reviewerNotes ?? sample.reviewerNotes;
    sample.reviewedBy = reviewedBy ?? 'Revisor EchoMind';
    sample.reviewedAt = new Date().toISOString();

    await fs.writeFile(filePath, JSON.stringify(sample, null, 2), 'utf-8');

    return NextResponse.json({ success: true, sample });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao atualizar status da amostra.' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ success: false, error: 'ID da amostra é obrigatório.' }, { status: 400 });
    }

    const filePath = path.join(SAMPLES_DIR, `${id}.json`);
    try {
      await fs.unlink(filePath);
      return NextResponse.json({ success: true, deletedId: id });
    } catch {
      return NextResponse.json({ success: false, error: 'Amostra não encontrada.' }, { status: 404 });
    }
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message }, { status: 500 });
  }
}
