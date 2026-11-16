/**
 * EchoMind Libras Lab — Client-side IndexedDB Storage
 * FASE 1: Construção do Dataset Real de Libras
 *
 * Utiliza IndexedDB para persistência offline ilimitada de amostras e classes
 * no navegador do operador, com sincronização transparente com a API do servidor.
 */

import { LibrasSample, LibrasSignClass, ReviewStatus } from './types';
import { INITIAL_LIBRAS_CLASSES } from './defaultClasses';

const DB_NAME = 'EchoMindLibrasLabDB';
const DB_VERSION = 1;

const STORE_SAMPLES = 'samples';
const STORE_CLASSES = 'classes';
const STORE_CONFIG = 'config';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB não suportado neste ambiente.'));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;

      if (!db.objectStoreNames.contains(STORE_SAMPLES)) {
        const sampleStore = db.createObjectStore(STORE_SAMPLES, { keyPath: 'id' });
        sampleStore.createIndex('classId', 'classId', { unique: false });
        sampleStore.createIndex('reviewStatus', 'reviewStatus', { unique: false });
        sampleStore.createIndex('participantId', 'participant.pseudonymId', { unique: false });
        sampleStore.createIndex('createdAt', 'metadata.createdAt', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_CLASSES)) {
        const classStore = db.createObjectStore(STORE_CLASSES, { keyPath: 'id' });
        classStore.createIndex('validationStatus', 'validationStatus', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_CONFIG)) {
        db.createObjectStore(STORE_CONFIG, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// ── SAMPLES ─────────────────────────────────────────────────────────────────

export async function saveSampleToStorage(sample: LibrasSample): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SAMPLES, 'readwrite');
    const store = tx.objectStore(STORE_SAMPLES);
    const req = store.put(sample);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function getAllSamplesFromStorage(): Promise<LibrasSample[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SAMPLES, 'readonly');
    const store = tx.objectStore(STORE_SAMPLES);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

export async function getSampleById(id: string): Promise<LibrasSample | null> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SAMPLES, 'readonly');
    const store = tx.objectStore(STORE_SAMPLES);
    const req = store.get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function updateSampleReviewStatus(
  id: string,
  status: ReviewStatus,
  reviewerNotes?: string,
  reviewedBy?: string
): Promise<LibrasSample | null> {
  const sample = await getSampleById(id);
  if (!sample) return null;

  sample.reviewStatus = status;
  sample.reviewerNotes = reviewerNotes ?? sample.reviewerNotes;
  sample.reviewedBy = reviewedBy ?? 'Revisor EchoMind';
  sample.reviewedAt = new Date().toISOString();

  await saveSampleToStorage(sample);
  return sample;
}

export async function deleteSampleFromStorage(id: string): Promise<boolean> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SAMPLES, 'readwrite');
    const store = tx.objectStore(STORE_SAMPLES);
    const req = store.delete(id);
    req.onsuccess = () => resolve(true);
    req.onerror = () => reject(req.error);
  });
}

// ── CLASSES ─────────────────────────────────────────────────────────────────

export async function getAllClassesFromStorage(): Promise<LibrasSignClass[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CLASSES, 'readwrite');
    const store = tx.objectStore(STORE_CLASSES);
    const req = store.getAll();
    req.onsuccess = async () => {
      let classes: LibrasSignClass[] = req.result || [];
      if (classes.length === 0) {
        // Inicializa com as classes padrão
        for (const cls of INITIAL_LIBRAS_CLASSES) {
          store.put(cls);
        }
        classes = INITIAL_LIBRAS_CLASSES;
      }
      resolve(classes);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveClassToStorage(signClass: LibrasSignClass): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CLASSES, 'readwrite');
    const store = tx.objectStore(STORE_CLASSES);
    const req = store.put(signClass);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function deleteClassFromStorage(classId: string): Promise<boolean> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CLASSES, 'readwrite');
    const store = tx.objectStore(STORE_CLASSES);
    const req = store.delete(classId);
    req.onsuccess = () => resolve(true);
    req.onerror = () => reject(req.error);
  });
}

// ── CONFIG & PARTICIPANT ─────────────────────────────────────────────────────

export async function getConfig(key: string): Promise<any> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CONFIG, 'readonly');
    const store = tx.objectStore(STORE_CONFIG);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result ? req.result.value : null);
    req.onerror = () => reject(req.error);
  });
}

export async function setConfig(key: string, value: any): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CONFIG, 'readwrite');
    const store = tx.objectStore(STORE_CONFIG);
    const req = store.put({ key, value });
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}
