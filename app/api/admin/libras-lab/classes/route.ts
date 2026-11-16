import { NextRequest, NextResponse } from 'next/server';
import { promises as fs } from 'fs';
import path from 'path';
import { INITIAL_LIBRAS_CLASSES } from '@/lib/libras-lab/defaultClasses';
import { LibrasSignClass } from '@/lib/libras-lab/types';

const DATA_DIR = path.join(process.cwd(), 'data', 'libras_lab');
const CLASSES_FILE = path.join(DATA_DIR, 'classes.json');

async function ensureDataDir() {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
  } catch {
    // Ignore already exists
  }
}

async function readClassesFromFile(): Promise<LibrasSignClass[]> {
  await ensureDataDir();
  try {
    const data = await fs.readFile(CLASSES_FILE, 'utf-8');
    const classes = JSON.parse(data);
    if (Array.isArray(classes) && classes.length > 0) {
      return classes;
    }
  } catch {
    // Arquivo não existe ainda
  }

  // Inicializa com as classes padrão
  await fs.writeFile(CLASSES_FILE, JSON.stringify(INITIAL_LIBRAS_CLASSES, null, 2), 'utf-8');
  return INITIAL_LIBRAS_CLASSES;
}

async function writeClassesToFile(classes: LibrasSignClass[]): Promise<void> {
  await ensureDataDir();
  await fs.writeFile(CLASSES_FILE, JSON.stringify(classes, null, 2), 'utf-8');
}

export async function GET() {
  try {
    const classes = await readClassesFromFile();
    return NextResponse.json({ success: true, classes });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Falha ao carregar classes de Libras.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { id, name, gloss, description, linguisticNotes, validatedBy, validationStatus, category } = body;

    if (!id || !name || !gloss) {
      return NextResponse.json(
        { success: false, error: 'Campos obrigatórios ausentes: id, name, gloss.' },
        { status: 400 }
      );
    }

    // Regra linguística de validação:
    // Não permitir que classes sejam marcadas como 'validated' sem responsável técnico qualificado
    if (validationStatus === 'validated' && (!validatedBy || validatedBy.trim().length < 3)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Classes validadas exigem obrigatoriamente a identificação do especialista/revisor qualificado.',
        },
        { status: 422 }
      );
    }

    const currentClasses = await readClassesFromFile();
    const existingIndex = currentClasses.findIndex((c) => c.id === id);

    const now = new Date().toISOString();
    const newClass: LibrasSignClass = {
      id: String(id).toUpperCase().trim().replace(/\s+/g, '_'),
      name: String(name).trim(),
      gloss: String(gloss).toUpperCase().trim(),
      description: description || '',
      linguisticNotes: {
        configurationHand: linguisticNotes?.configurationHand || 'A definir',
        articulationPoint: linguisticNotes?.articulationPoint || 'Espaço neutro',
        movement: linguisticNotes?.movement || 'A definir',
        orientation: linguisticNotes?.orientation || 'Para frente',
        nonManualExpressions: linguisticNotes?.nonManualExpressions || '',
        twoHanded: Boolean(linguisticNotes?.twoHanded),
      },
      validatedBy: validatedBy || 'Em processo de validação',
      validationStatus: validationStatus || 'draft',
      category: category || 'geral',
      createdAt: existingIndex >= 0 ? currentClasses[existingIndex].createdAt : now,
      updatedAt: now,
    };

    if (existingIndex >= 0) {
      currentClasses[existingIndex] = newClass;
    } else {
      currentClasses.push(newClass);
    }

    await writeClassesToFile(currentClasses);

    return NextResponse.json({ success: true, signClass: newClass });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Erro ao salvar classe.' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ success: false, error: 'ID da classe não fornecido.' }, { status: 400 });
    }

    const currentClasses = await readClassesFromFile();
    const filtered = currentClasses.filter((c) => c.id !== id);

    if (filtered.length === currentClasses.length) {
      return NextResponse.json({ success: false, error: 'Classe não encontrada.' }, { status: 404 });
    }

    await writeClassesToFile(filtered);
    return NextResponse.json({ success: true, deletedId: id });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message }, { status: 500 });
  }
}
