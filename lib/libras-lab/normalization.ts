/**
 * EchoMind Libras Lab — Normalization & Landmark Kinematics
 * FASE 1: Construção do Dataset Real de Libras
 *
 * Normalização invariante à escala corporal e distância da câmera:
 * 1. Translação: Centra todos os 21 landmarks no ponto do pulso (landmark 0).
 *    x'_i = x_i - x_0
 *    y'_i = y_i - y_0
 *    z'_i = z_i - z_0
 * 2. Escala: Divide todas as coordenadas pela distância euclidiana da palma
 *    (pulso ao MCP do dedo médio - landmark 9). Se landmark 9 for degenerado,
 *    usa o MCP do indicador (landmark 5).
 * 3. Preserva tanto as coordenadas raw normalizadas pelo MediaPipe (0..1)
 *    quanto as coordenadas centradas no pulso (wrist-centered) para flexibilidade
 *    do pipeline de treinamento.
 */

import { Point3D, HandDetectionData, Handedness } from './types';

export function euclideanDistance3D(a: Point3D, b: Point3D): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = (a.z ?? 0) - (b.z ?? 0);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function normalizeHandLandmarks(
  rawLandmarks: Point3D[],
  handedness: Handedness = 'Right',
  score = 1.0
): HandDetectionData {
  if (!rawLandmarks || rawLandmarks.length < 21) {
    throw new Error('São necessários exatamente 21 landmarks para normalizar a mão.');
  }

  const wrist = rawLandmarks[0];
  const middleMcp = rawLandmarks[9];
  const indexMcp = rawLandmarks[5];

  // Escala da palma = distância do pulso ao nódulo médio (MCP 9)
  let palmScale = euclideanDistance3D(wrist, middleMcp);
  if (palmScale < 0.001) {
    palmScale = euclideanDistance3D(wrist, indexMcp);
  }
  if (palmScale < 0.001) {
    palmScale = 1.0;
  }

  const normalizedLandmarks: Point3D[] = rawLandmarks.map((lm) => ({
    x: Number(((lm.x - wrist.x) / palmScale).toFixed(5)),
    y: Number(((lm.y - wrist.y) / palmScale).toFixed(5)),
    z: Number((((lm.z ?? 0) - (wrist.z ?? 0)) / palmScale).toFixed(5)),
  }));

  return {
    handedness,
    score,
    rawLandmarks: rawLandmarks.map((lm) => ({
      x: Number(lm.x.toFixed(5)),
      y: Number(lm.y.toFixed(5)),
      z: Number((lm.z ?? 0).toFixed(5)),
    })),
    normalizedLandmarks,
    palmScale: Number(palmScale.toFixed(5)),
    wristRaw: {
      x: Number(wrist.x.toFixed(5)),
      y: Number(wrist.y.toFixed(5)),
      z: Number((wrist.z ?? 0).toFixed(5)),
    },
  };
}

/**
 * Interpola linearmente dois pontos 3D
 */
export function interpolatePoint3D(a: Point3D, b: Point3D, alpha: number): Point3D {
  return {
    x: a.x + (b.x - a.x) * alpha,
    y: a.y + (b.y - a.y) * alpha,
    z: (a.z ?? 0) + ((b.z ?? 0) - (a.z ?? 0)) * alpha,
  };
}
