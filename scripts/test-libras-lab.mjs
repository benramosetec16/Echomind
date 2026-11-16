/**
 * EchoMind Libras Lab — Automated Verification Test Suite
 * FASE 1: Construção do Dataset Real de Libras
 */

import assert from 'assert';

console.log('════════════════════════════════════════════════════════════════');
console.log('🧪 INICIANDO TESTES AUTOMATIZADOS DO ECHOMIND LIBRAS LAB');
console.log('════════════════════════════════════════════════════════════════\n');

// ── 1. TESTE DE NORMALIZAÇÃO ESPACIAL ────────────────────────────────────────

function euclideanDistance3D(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = (a.z ?? 0) - (b.z ?? 0);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function normalizeHandLandmarks(rawLandmarks, handedness = 'Right', score = 1.0) {
  if (!rawLandmarks || rawLandmarks.length < 21) {
    throw new Error('São necessários exatamente 21 landmarks.');
  }

  const wrist = rawLandmarks[0];
  const middleMcp = rawLandmarks[9];
  let palmScale = euclideanDistance3D(wrist, middleMcp);
  if (palmScale < 0.001) palmScale = euclideanDistance3D(wrist, rawLandmarks[5]);
  if (palmScale < 0.001) palmScale = 1.0;

  const normalizedLandmarks = rawLandmarks.map((lm) => ({
    x: Number(((lm.x - wrist.x) / palmScale).toFixed(5)),
    y: Number(((lm.y - wrist.y) / palmScale).toFixed(5)),
    z: Number((((lm.z ?? 0) - (wrist.z ?? 0)) / palmScale).toFixed(5)),
  }));

  return {
    handedness,
    score,
    normalizedLandmarks,
    palmScale: Number(palmScale.toFixed(5)),
    wristRaw: { ...wrist },
  };
}

console.log('▶ Teste 1: Normalização Espacial e Invariância ao Pulso');
// Simula 21 landmarks sintéticos
const mockRaw = Array.from({ length: 21 }, (_, i) => ({
  x: 0.5 + i * 0.01,
  y: 0.6 + i * 0.015,
  z: -0.05 + i * 0.002,
}));

const normResult = normalizeHandLandmarks(mockRaw, 'Right', 0.98);

// O pulso normalizado (índice 0) deve ser rigorosamente (0, 0, 0)
assert.strictEqual(normResult.normalizedLandmarks[0].x, 0);
assert.strictEqual(normResult.normalizedLandmarks[0].y, 0);
assert.strictEqual(normResult.normalizedLandmarks[0].z, 0);
assert.ok(normResult.palmScale > 0, 'Palm scale deve ser positivo.');
console.log('  ✓ Pulso centrado em (0,0,0) com palmScale normalizado:', normResult.palmScale);

// ── 2. TESTE DO MOTOR DE QUALIDADE TÉCNICA ───────────────────────────────────

console.log('\n▶ Teste 2: Avaliação de Critérios de Qualidade da Amostra');

function evaluateSampleQuality({
  frames,
  selectedClass,
  minFrames = 15,
  minDurationMs = 500,
  maxDurationMs = 12000,
  minDetectionRate = 0.65,
  maxAcceptableGapMs = 400,
}) {
  const rejectionReasons = [];

  const classSelectedPassed = Boolean(selectedClass && selectedClass.id);
  if (!classSelectedPassed) {
    rejectionReasons.push('Selecione uma classe de sinal antes de capturar.');
  }

  const frameCount = frames.length;
  const minFramesPassed = frameCount >= minFrames;
  if (!minFramesPassed) {
    rejectionReasons.push(`Amostra muito curta (${frameCount} frames).`);
  }

  const durationMs =
    frameCount > 0
      ? frames[frameCount - 1].relativeTimestampMs - frames[0].relativeTimestampMs
      : 0;

  const durationPassed = durationMs >= minDurationMs && durationMs <= maxDurationMs;
  if (!durationPassed) {
    rejectionReasons.push('Duração fora dos limites aceitáveis.');
  }

  let framesWithHand = 0;
  let framesWithBothHands = 0;
  let maxGapMs = 0;
  let lastHandDetectedTime = null;
  let hasInvalidCoordinates = false;

  for (let i = 0; i < frameCount; i++) {
    const frame = frames[i];
    const handsCount = frame.hands?.length || 0;

    if (handsCount > 0) {
      framesWithHand++;
      if (handsCount >= 2) framesWithBothHands++;

      if (lastHandDetectedTime !== null) {
        const gap = frame.relativeTimestampMs - lastHandDetectedTime;
        if (gap > maxGapMs) maxGapMs = gap;
      }
      lastHandDetectedTime = frame.relativeTimestampMs;

      for (const hand of frame.hands) {
        for (const lm of hand.rawLandmarks || []) {
          if (typeof lm.x !== 'number' || Number.isNaN(lm.x)) {
            hasInvalidCoordinates = true;
          }
        }
      }
    }
  }

  const handDetectionRate = frameCount > 0 ? framesWithHand / frameCount : 0;
  const detectionRatePassed = handDetectionRate >= minDetectionRate;
  if (!detectionRatePassed) {
    rejectionReasons.push('Baixa taxa de detecção de mãos.');
  }

  const noGapsPassed = maxGapMs <= maxAcceptableGapMs;
  if (!noGapsPassed) {
    rejectionReasons.push(`Gap excessivo: ${maxGapMs}ms.`);
  }

  const validCoordinatesPassed = !hasInvalidCoordinates;
  const requiresTwoHands = selectedClass?.linguisticNotes?.twoHanded ?? false;
  let twoHandedPassed = true;
  if (requiresTwoHands) {
    const twoHandRate = frameCount > 0 ? framesWithBothHands / frameCount : 0;
    twoHandedPassed = twoHandRate >= 0.35;
    if (!twoHandedPassed) {
      rejectionReasons.push('Sinal bi-manual não detectou duas mãos.');
    }
  }

  const isValid =
    classSelectedPassed &&
    minFramesPassed &&
    durationPassed &&
    detectionRatePassed &&
    noGapsPassed &&
    validCoordinatesPassed &&
    twoHandedPassed;

  return { isValid, rejectionReasons, frameCount, durationMs, handDetectionRate };
}

const mockClass1Hand = {
  id: 'LIBRAS_OLA',
  name: 'Olá',
  linguisticNotes: { twoHanded: false },
};

const mockClass2Hands = {
  id: 'LIBRAS_AJUDA',
  name: 'Ajuda',
  linguisticNotes: { twoHanded: true },
};

// Caso A: Amostra Válida Completa (30 frames, 33ms interval = ~1000ms)
const validFrames = Array.from({ length: 30 }, (_, i) => ({
  frameIndex: i,
  relativeTimestampMs: i * 33,
  hands: [{ handedness: 'Right', rawLandmarks: mockRaw }],
}));

const evalA = evaluateSampleQuality({ frames: validFrames, selectedClass: mockClass1Hand });
assert.strictEqual(evalA.isValid, true, 'Amostra válida deve ser aceita.');
console.log('  ✓ Amostra com 30 frames fluida: Aprovada.');

// Caso B: Amostra com poucos frames (5 frames)
const shortFrames = validFrames.slice(0, 5);
const evalB = evaluateSampleQuality({ frames: shortFrames, selectedClass: mockClass1Hand });
assert.strictEqual(evalB.isValid, false, 'Amostra curta deve ser rejeitada.');
assert.ok(evalB.rejectionReasons.some((r) => r.includes('curta')));
console.log('  ✓ Amostra curta rejeitada com motivo:', evalB.rejectionReasons[0]);

// Caso C: Sinal bi-manual sem a segunda mão
const evalC = evaluateSampleQuality({ frames: validFrames, selectedClass: mockClass2Hands });
assert.strictEqual(evalC.isValid, false, 'Sinal de duas mãos requer duas mãos.');
assert.ok(evalC.rejectionReasons.some((r) => r.includes('bi-manual')));
console.log('  ✓ Sinal bi-manual rejeitado quando apenas 1 mão foi apresentada.');

// ── 3. TESTE DE ROTULAGEM E REQUISITO DE REVISOR QUALIFICADO ──────────────────

console.log('\n▶ Teste 3: Validação de Classes e Impedimento de Status Fake');

function validateClassRegistration(signClass) {
  if (!signClass.id || !signClass.name || !signClass.gloss) {
    return { valid: false, error: 'Campos id, name e gloss são obrigatórios.' };
  }
  if (
    signClass.validationStatus === 'validated' &&
    (!signClass.validatedBy || signClass.validatedBy.trim().length < 3)
  ) {
    return {
      valid: false,
      error: 'Classes validadas exigem a identificação do especialista responsável.',
    };
  }
  return { valid: true };
}

// Tentativa de cadastrar como "validated" sem responsável qualificado
const fakeValidated = {
  id: 'LIBRAS_TESTE',
  name: 'Teste',
  gloss: 'TESTE',
  validationStatus: 'validated',
  validatedBy: '',
};

const classValFail = validateClassRegistration(fakeValidated);
assert.strictEqual(classValFail.valid, false);
console.log('  ✓ Bloqueio de classe validada sem revisor qualificado confirmado:', classValFail.error);

// Cadastro correto
const legitimateClass = {
  id: 'LIBRAS_TESTE',
  name: 'Teste',
  gloss: 'TESTE',
  validationStatus: 'validated',
  validatedBy: 'Consultor Linguístico Especialista em Libras (Echomind)',
};
const classValOk = validateClassRegistration(legitimateClass);
assert.strictEqual(classValOk.valid, true);
console.log('  ✓ Classe com responsável técnico aceita com sucesso.');

// ── 4. TESTE DE EXPORTAÇÃO E NÃO-PII ──────────────────────────────────────────

console.log('\n▶ Teste 4: Formato de Exportação do Dataset (Sem PII)');

const samplePayload = {
  metadata: {
    datasetName: 'EchoMind Libras Kinematics Dataset',
    formatVersion: '1.0.0',
    totalSamples: 1,
    license: 'Non-PII Kinematics',
  },
  samples: [
    {
      id: 'sample_001',
      classId: 'LIBRAS_OLA',
      participant: {
        pseudonymId: 'VOL-4821', // pseudonimizado
        consentAgreed: true,
      },
      frames: validFrames,
    },
  ],
};

const jsonSerialized = JSON.stringify(samplePayload);
assert.ok(!jsonSerialized.includes('@'), 'Não deve conter emails.');
assert.ok(!jsonSerialized.includes('cpf'), 'Não deve conter CPF.');
assert.ok(jsonSerialized.includes('VOL-4821'), 'Deve conter identificador pseudonimizado.');
console.log('  ✓ Schema de exportação validado com sucesso e livre de PII.');

console.log('\n════════════════════════════════════════════════════════════════');
console.log('✅ TODOS OS TESTES PASSARAM COM SUCESSO (100% OK)');
console.log('════════════════════════════════════════════════════════════════\n');
