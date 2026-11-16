/**
 * EchoMind Libras Lab — Types & Data Contracts
 * FASE 1: Construção do Dataset Real de Libras
 */

export type ValidationStatus = 'draft' | 'under_review' | 'validated';
export type ReviewStatus = 'pending' | 'approved' | 'rejected';
export type Handedness = 'Left' | 'Right';

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

export interface HandLandmarkPoint extends Point3D {
  visibility?: number;
}

export interface HandDetectionData {
  handedness: Handedness;
  score: number;
  rawLandmarks: Point3D[]; // 21 landmarks
  normalizedLandmarks: Point3D[]; // 21 landmarks (wrist centered & palm scaled)
  palmScale: number;
  wristRaw: Point3D;
}

export interface TemporalFrame {
  frameIndex: number;
  relativeTimestampMs: number; // ms since recording start (t=0)
  absoluteTimestamp: number;
  hands: HandDetectionData[];
}

export interface LinguisticNotes {
  configurationHand: string; // CM: ex "Mão aberta em B ou 5"
  articulationPoint: string; // PA: ex "Espaço neutro à frente do tronco / têmpora"
  movement: string; // M: ex "Movimento oscilatório lateral"
  orientation: string; // O: ex "Palma voltada para frente"
  nonManualExpressions?: string; // ENM: ex "Expressão facial neutra ou amigável"
  twoHanded: boolean; // Requer duas mãos
}

export interface LibrasSignClass {
  id: string; // ex "LIBRAS_OLA"
  name: string; // ex "Olá"
  gloss: string; // ex "OI / OLÁ"
  description: string;
  linguisticNotes: LinguisticNotes;
  validatedBy: string; // Especialista / consultor qualificado
  validationStatus: ValidationStatus;
  category: 'cumprimentos' | 'respostas' | 'emocional' | 'emergencia' | 'geral';
  createdAt: string;
  updatedAt: string;
}

export interface QualityCheckDetail {
  passed: boolean;
  message: string;
  metricValue?: number | string;
}

export interface QualityMetrics {
  handDetectionRate: number; // 0.0 - 1.0 (percentual de frames com pelo menos 1 mão)
  hasBothHands: boolean; // se ambas as mãos foram vistas simultaneamente
  durationMs: number;
  frameCount: number;
  estimatedFps: number;
  maxGapDurationMs: number; // maior intervalo contínuo sem detecção
  isValid: boolean;
  checks: {
    classSelected: QualityCheckDetail;
    minFramesMet: QualityCheckDetail;
    durationAcceptable: QualityCheckDetail;
    detectionRateAcceptable: QualityCheckDetail;
    noExcessiveGaps: QualityCheckDetail;
    validCoordinates: QualityCheckDetail;
    twoHandedRequirement: QualityCheckDetail;
  };
  rejectionReasons: string[];
}

export interface ParticipantInfo {
  pseudonymId: string; // ex "PART-001" (sem PII)
  handednessPreference: 'right' | 'left' | 'ambidextrous';
  consentAgreed: boolean;
  consentDate: string;
}

export interface LibrasSample {
  id: string; // UUID
  formatVersion: '1.0.0';
  classId: string;
  className: string;
  classGloss: string;
  participant: ParticipantInfo;
  metadata: {
    createdAt: string;
    durationMs: number;
    frameCount: number;
    fps: number;
    sourceResolution: {
      width: number;
      height: number;
    };
    pipelineVersion: string;
    deviceInfo?: {
      isMobile: boolean;
      userAgentShort?: string;
    };
  };
  qualityMetrics: QualityMetrics;
  frames: TemporalFrame[];
  reviewStatus: ReviewStatus;
  reviewerNotes?: string;
  reviewedBy?: string;
  reviewedAt?: string;
}

export interface DatasetExportMetadata {
  datasetName: string;
  datasetVersion: string;
  formatVersion: '1.0.0';
  exportedAt: string;
  pipelineVersion: string;
  totalSamples: number;
  approvedSamples: number;
  pendingSamples: number;
  rejectedSamples: number;
  totalClasses: number;
  classes: LibrasSignClass[];
  samplesByClass: Record<string, number>;
  participantsCount: number;
  license: string;
  notes: string;
}

export interface DatasetExportPayload {
  metadata: DatasetExportMetadata;
  samples: LibrasSample[];
}
