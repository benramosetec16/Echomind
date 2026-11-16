import { NextRequest, NextResponse } from 'next/server';
import { promises as fs } from 'fs';
import path from 'path';
import { LibrasSample, DatasetExportPayload, LibrasSignClass } from '@/lib/libras-lab/types';
import { INITIAL_LIBRAS_CLASSES } from '@/lib/libras-lab/defaultClasses';

const DATA_DIR = path.join(process.cwd(), 'data', 'libras_lab');
const SAMPLES_DIR = path.join(DATA_DIR, 'samples');
const CLASSES_FILE = path.join(DATA_DIR, 'classes.json');

async function getClasses(): Promise<LibrasSignClass[]> {
  try {
    const data = await fs.readFile(CLASSES_FILE, 'utf-8');
    return JSON.parse(data);
  } catch {
    return INITIAL_LIBRAS_CLASSES;
  }
}

async function getAllSamples(): Promise<LibrasSample[]> {
  try {
    const files = await fs.readdir(SAMPLES_DIR);
    const jsonFiles = files.filter((f) => f.endsWith('.json'));

    const samples: LibrasSample[] = [];
    for (const file of jsonFiles) {
      try {
        const filePath = path.join(SAMPLES_DIR, file);
        const content = await fs.readFile(filePath, 'utf-8');
        samples.push(JSON.parse(content));
      } catch {
        // Skip corrupted
      }
    }
    return samples;
  } catch {
    return [];
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const onlyApproved = searchParams.get('onlyApproved') === 'true';
    const classFilter = searchParams.get('classId');

    const allClasses = await getClasses();
    let samples = await getAllSamples();

    if (onlyApproved) {
      samples = samples.filter((s) => s.reviewStatus === 'approved');
    }
    if (classFilter) {
      samples = samples.filter((s) => s.classId === classFilter);
    }

    // Calcula estatísticas
    const samplesByClass: Record<string, number> = {};
    const participantsSet = new Set<string>();

    let approvedCount = 0;
    let pendingCount = 0;
    let rejectedCount = 0;

    for (const s of samples) {
      samplesByClass[s.classId] = (samplesByClass[s.classId] || 0) + 1;
      if (s.participant?.pseudonymId) {
        participantsSet.add(s.participant.pseudonymId);
      }
      if (s.reviewStatus === 'approved') approvedCount++;
      else if (s.reviewStatus === 'pending') pendingCount++;
      else if (s.reviewStatus === 'rejected') rejectedCount++;
    }

    const payload: DatasetExportPayload = {
      metadata: {
        datasetName: 'EchoMind Libras Kinematics Dataset',
        datasetVersion: '1.0.0',
        formatVersion: '1.0.0',
        exportedAt: new Date().toISOString(),
        pipelineVersion: 'echomind-libras-lab-v1.0',
        totalSamples: samples.length,
        approvedSamples: approvedCount,
        pendingSamples: pendingCount,
        rejectedSamples: rejectedCount,
        totalClasses: Object.keys(samplesByClass).length,
        classes: allClasses,
        samplesByClass,
        participantsCount: participantsSet.size,
        license: 'EchoMind Educational & Accessibility Research License - Non-PII Kinematics',
        notes:
          'Este dataset contém coordenadas espaciais 3D e sequências temporais de landmarks de mãos. Nenhum dado pessoal identificável ou vídeo facial bruto está presente.',
      },
      samples,
    };

    const jsonString = JSON.stringify(payload, null, 2);

    return new NextResponse(jsonString, {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Content-Disposition': `attachment; filename="echomind-libras-dataset-${new Date().toISOString().slice(0, 10)}.json"`,
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Falha ao gerar exportação do dataset.' },
      { status: 500 }
    );
  }
}
