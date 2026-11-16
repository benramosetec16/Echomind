/**
 * EchoMind Libras Lab — End-to-End API Logic Verification
 * FASE 1: Construção do Dataset Real de Libras
 */

import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import assert from 'assert';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.join(__dirname, '..', 'data', 'libras_lab');
const SAMPLES_DIR = path.join(DATA_DIR, 'samples');
const EXPORT_SAMPLE_FILE = path.join(DATA_DIR, 'echomind-libras-dataset-sample.json');

console.log('════════════════════════════════════════════════════════════════');
console.log('🧪 TESTE E2E DE LEITURA, FILTROS E EXPORTAÇÃO DO DATASET');
console.log('════════════════════════════════════════════════════════════════\n');

async function runE2ETests() {
  // 1. Verifica integridade do arquivo exportado
  const exportDataRaw = await fs.readFile(EXPORT_SAMPLE_FILE, 'utf-8');
  const dataset = JSON.parse(exportDataRaw);

  assert.ok(dataset.metadata, 'Dataset deve conter campo metadata.');
  assert.strictEqual(dataset.metadata.formatVersion, '1.0.0');
  assert.strictEqual(dataset.metadata.totalSamples, 10);
  assert.strictEqual(dataset.samples.length, 10);
  console.log('▶ Teste 1: Dataset de calibração validado com 10 amostras.');

  // 2. Verifica ausência de PII em todo o arquivo
  const textContent = JSON.stringify(dataset);
  assert.ok(!textContent.includes('@'), 'Não deve conter endereços de e-mail.');
  assert.ok(!textContent.includes('cpf'), 'Não deve conter menção a CPF.');
  assert.ok(textContent.includes('VOL-101'), 'Deve conter identificadores pseudonimizados.');
  console.log('▶ Teste 2: Integridade de privacidade e Não-PII confirmada.');

  // 3. Testa leitura individual de arquivos de amostra em disco
  const sampleFiles = await fs.readdir(SAMPLES_DIR);
  assert.strictEqual(sampleFiles.length, 10, 'Devem existir 10 arquivos JSON em data/libras_lab/samples');

  const firstSampleRaw = await fs.readFile(path.join(SAMPLES_DIR, sampleFiles[0]), 'utf-8');
  const firstSample = JSON.parse(firstSampleRaw);

  assert.ok(firstSample.id, 'Amostra deve ter ID.');
  assert.ok(firstSample.classId, 'Amostra deve ter classId.');
  assert.ok(firstSample.frames.length >= 15, 'Amostra deve ter pelo menos 15 frames.');
  assert.ok(firstSample.qualityMetrics.isValid, 'Métricas de qualidade devem ser válidas.');

  // Testa coordenadas do frame 0
  const frame0 = firstSample.frames[0];
  assert.strictEqual(frame0.frameIndex, 0);
  assert.strictEqual(frame0.relativeTimestampMs, 0);
  assert.ok(frame0.hands.length >= 1, 'Deve ter ao menos uma mão detectada.');

  const hand0 = frame0.hands[0];
  assert.strictEqual(hand0.rawLandmarks.length, 21, 'Devem existir 21 raw landmarks.');
  assert.strictEqual(hand0.normalizedLandmarks.length, 21, 'Devem existir 21 normalized landmarks.');
  assert.strictEqual(hand0.normalizedLandmarks[0].x, 0, 'Pulso normalizado deve ser x=0.');
  assert.strictEqual(hand0.normalizedLandmarks[0].y, 0, 'Pulso normalizado deve ser y=0.');
  assert.strictEqual(hand0.normalizedLandmarks[0].z, 0, 'Pulso normalizado deve ser z=0.');
  console.log('▶ Teste 3: Leitura e normalização de landmarks da amostra confirmada.');

  // 4. Teste de filtros por classe e participante
  const olaSamples = dataset.samples.filter((s) => s.classId === 'LIBRAS_OLA');
  assert.strictEqual(olaSamples.length, 2, 'Devem existir 2 amostras de LIBRAS_OLA.');

  const vol101Samples = dataset.samples.filter((s) => s.participant.pseudonymId === 'VOL-101');
  assert.strictEqual(vol101Samples.length, 4, 'Devem existir 4 amostras do participante VOL-101.');
  console.log('▶ Teste 4: Filtros analíticos por classe e participante OK.');

  // 5. Teste de bi-manualidade no sinal LIBRAS_AJUDA
  const ajudaSamples = dataset.samples.filter((s) => s.classId === 'LIBRAS_AJUDA');
  assert.strictEqual(ajudaSamples.length, 2, 'Devem existir 2 amostras de AJUDA.');
  for (const s of ajudaSamples) {
    assert.strictEqual(s.frames[0].hands.length, 2, 'LIBRAS_AJUDA deve possuir 2 mãos em cada frame.');
    assert.strictEqual(s.qualityMetrics.hasBothHands, true);
  }
  console.log('▶ Teste 5: Requisito de sinal bi-manual verificado para LIBRAS_AJUDA.');

  console.log('\n════════════════════════════════════════════════════════════════');
  console.log('✅ TESTES E2E EXECUTADOS COM SUCESSO (100% OK)');
  console.log('════════════════════════════════════════════════════════════════\n');
}

runE2ETests().catch((err) => {
  console.error('Erro nos testes E2E:', err);
  process.exit(1);
});
