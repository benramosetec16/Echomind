/**
 * EchoMind Libras Lab — Quality Assessment Engine
 * FASE 1: Construção do Dataset Real de Libras
 *
 * Avalia os critérios obrigatórios de qualidade de uma amostra antes
 * de permitir a sua gravação/aprovação no dataset.
 */

import { TemporalFrame, LibrasSignClass, QualityMetrics, QualityCheckDetail } from './types';

export interface QualityEvaluationParams {
  frames: TemporalFrame[];
  selectedClass: LibrasSignClass | null;
  minFrames?: number;
  minDurationMs?: number;
  maxDurationMs?: number;
  minDetectionRate?: number;
  maxAcceptableGapMs?: number;
}

export function evaluateSampleQuality({
  frames,
  selectedClass,
  minFrames = 15,
  minDurationMs = 500,
  maxDurationMs = 12000,
  minDetectionRate = 0.65,
  maxAcceptableGapMs = 400,
}: QualityEvaluationParams): QualityMetrics {
  const rejectionReasons: string[] = [];

  // 1. Checagem de Classe Selecionada
  const classSelectedPassed = Boolean(selectedClass && selectedClass.id);
  const classSelectedCheck: QualityCheckDetail = {
    passed: classSelectedPassed,
    message: classSelectedPassed
      ? `Classe selecionada: ${selectedClass?.name} (${selectedClass?.gloss})`
      : 'Nenhuma classe de sinal foi selecionada antes da captura.',
    metricValue: selectedClass?.id || 'nenhuma',
  };
  if (!classSelectedPassed) {
    rejectionReasons.push('Selecione uma classe de sinal antes de capturar.');
  }

  const frameCount = frames.length;

  // 2. Quantidade de Frames
  const minFramesPassed = frameCount >= minFrames;
  const minFramesCheck: QualityCheckDetail = {
    passed: minFramesPassed,
    message: minFramesPassed
      ? `${frameCount} frames capturados (mínimo de ${minFrames}).`
      : `Poucos frames capturados: ${frameCount} frames (mínimo exigido: ${minFrames}).`,
    metricValue: frameCount,
  };
  if (!minFramesPassed) {
    rejectionReasons.push(`Amostra muito curta (${frameCount} frames). Realize o sinal de forma fluida e completa.`);
  }

  // Duração total
  const durationMs =
    frameCount > 0
      ? frames[frameCount - 1].relativeTimestampMs - frames[0].relativeTimestampMs
      : 0;

  // 3. Duração Aceitável
  const durationPassed = durationMs >= minDurationMs && durationMs <= maxDurationMs;
  const durationCheck: QualityCheckDetail = {
    passed: durationPassed,
    message: durationPassed
      ? `Duração: ${(durationMs / 1000).toFixed(2)}s (intervalo permitido: ${minDurationMs / 1000}s a ${maxDurationMs / 1000}s).`
      : durationMs < minDurationMs
      ? `Duração insuficiente: ${(durationMs / 1000).toFixed(2)}s (mínimo: ${minDurationMs / 1000}s).`
      : `Duração excessiva: ${(durationMs / 1000).toFixed(2)}s (máximo: ${maxDurationMs / 1000}s).`,
    metricValue: durationMs,
  };
  if (!durationPassed) {
    rejectionReasons.push(
      durationMs < minDurationMs
        ? 'Duração do sinal abaixo de 500ms. Sinais em Libras requerem tempo para articulação e movimento.'
        : 'Gravação excessivamente longa. Tente delimitar início e fim do sinal.'
    );
  }

  // 4. Taxa de Detecção de Mãos
  let framesWithHand = 0;
  let framesWithBothHands = 0;
  let maxGapMs = 0;
  let lastHandDetectedTime: number | null = null;
  let hasInvalidCoordinates = false;

  for (let i = 0; i < frameCount; i++) {
    const frame = frames[i];
    const handsCount = frame.hands?.length || 0;

    if (handsCount > 0) {
      framesWithHand++;
      if (handsCount >= 2) {
        framesWithBothHands++;
      }

      // Checa gap desde a última detecção de mão
      if (lastHandDetectedTime !== null) {
        const gap = frame.relativeTimestampMs - lastHandDetectedTime;
        if (gap > maxGapMs) {
          maxGapMs = gap;
        }
      }
      lastHandDetectedTime = frame.relativeTimestampMs;

      // Validação de coordenadas
      for (const hand of frame.hands) {
        for (const lm of hand.rawLandmarks) {
          if (
            typeof lm.x !== 'number' ||
            typeof lm.y !== 'number' ||
            Number.isNaN(lm.x) ||
            Number.isNaN(lm.y) ||
            !Number.isFinite(lm.x) ||
            !Number.isFinite(lm.y) ||
            lm.x < -0.5 ||
            lm.x > 1.5 ||
            lm.y < -0.5 ||
            lm.y > 1.5
          ) {
            hasInvalidCoordinates = true;
          }
        }
      }
    }
  }

  const handDetectionRate = frameCount > 0 ? Number((framesWithHand / frameCount).toFixed(3)) : 0;
  const detectionRatePassed = handDetectionRate >= minDetectionRate;
  const detectionRateCheck: QualityCheckDetail = {
    passed: detectionRatePassed,
    message: detectionRatePassed
      ? `Mãos detectadas em ${(handDetectionRate * 100).toFixed(1)}% dos frames gravados.`
      : `Detecção de mãos instável: apenas ${(handDetectionRate * 100).toFixed(1)}% dos frames contêm mãos (mínimo: ${(minDetectionRate * 100).toFixed(0)}%).`,
    metricValue: handDetectionRate,
  };
  if (!detectionRatePassed) {
    rejectionReasons.push('Mãos não foram detectadas na maior parte do tempo. Posicione as mãos no campo de visão iluminado.');
  }

  // 5. Interrupções / Gaps excessivos
  const noGapsPassed = maxGapMs <= maxAcceptableGapMs;
  const noGapsCheck: QualityCheckDetail = {
    passed: noGapsPassed,
    message: noGapsPassed
      ? `Sequência fluida sem gaps excessivos (maior salto sem detecção: ${maxGapMs}ms).`
      : `Interrupção excessiva de rastreamento: perda de mãos por ${maxGapMs}ms consecutivos (máximo aceito: ${maxAcceptableGapMs}ms).`,
    metricValue: maxGapMs,
  };
  if (!noGapsPassed) {
    rejectionReasons.push(`A sequência sofreu cortes ou oclusão abrupta (${maxGapMs}ms sem detecção).`);
  }

  // 6. Integridade de Coordenadas
  const validCoordinatesPassed = !hasInvalidCoordinates;
  const validCoordinatesCheck: QualityCheckDetail = {
    passed: validCoordinatesPassed,
    message: validCoordinatesPassed
      ? 'Todas as coordenadas de landmarks são numéricas e válidas.'
      : 'Foram detectadas coordenadas corrompidas ou fora dos limites do espaço de visualização.',
    metricValue: hasInvalidCoordinates ? 'corrompido' : 'valido',
  };
  if (!validCoordinatesPassed) {
    rejectionReasons.push('Coordenadas com valores anômalos detectadas.');
  }

  // 7. Requisito de Duas Mãos se a classe exigir
  const requiresTwoHands = selectedClass?.linguisticNotes?.twoHanded ?? false;
  let twoHandedPassed = true;
  let twoHandedMessage = 'Sinal de uma mão ou livre.';

  if (requiresTwoHands) {
    const twoHandRate = frameCount > 0 ? framesWithBothHands / frameCount : 0;
    twoHandedPassed = twoHandRate >= 0.35; // ao menos 35% com ambas as mãos
    twoHandedMessage = twoHandedPassed
      ? `Sinal bi-manual detectado com ambas as mãos em ${(twoHandRate * 100).toFixed(0)}% dos frames.`
      : `A classe "${selectedClass?.name}" é bi-manual, mas ambas as mãos só foram vistas em ${(twoHandRate * 100).toFixed(0)}% dos frames.`;
    if (!twoHandedPassed) {
      rejectionReasons.push(`O sinal "${selectedClass?.name}" requer o uso de ambas as mãos no enquadramento.`);
    }
  }

  const twoHandedCheck: QualityCheckDetail = {
    passed: twoHandedPassed,
    message: twoHandedMessage,
    metricValue: framesWithBothHands,
  };

  const estimatedFps = durationMs > 0 ? Math.round((frameCount / durationMs) * 1000) : 0;

  const isValid =
    classSelectedPassed &&
    minFramesPassed &&
    durationPassed &&
    detectionRatePassed &&
    noGapsPassed &&
    validCoordinatesPassed &&
    twoHandedPassed;

  return {
    handDetectionRate,
    hasBothHands: framesWithBothHands > 0,
    durationMs,
    frameCount,
    estimatedFps,
    maxGapDurationMs: maxGapMs,
    isValid,
    checks: {
      classSelected: classSelectedCheck,
      minFramesMet: minFramesCheck,
      durationAcceptable: durationCheck,
      detectionRateAcceptable: detectionRateCheck,
      noExcessiveGaps: noGapsCheck,
      validCoordinates: validCoordinatesCheck,
      twoHandedRequirement: twoHandedCheck,
    },
    rejectionReasons,
  };
}
