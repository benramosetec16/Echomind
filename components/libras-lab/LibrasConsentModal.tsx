'use client';

import React, { useState } from 'react';
import { ParticipantInfo } from '@/lib/libras-lab/types';

interface LibrasConsentModalProps {
  isOpen: boolean;
  currentParticipant: ParticipantInfo;
  onSave: (participant: ParticipantInfo) => void;
  onClose: () => void;
}

export default function LibrasConsentModal({
  isOpen,
  currentParticipant,
  onSave,
  onClose,
}: LibrasConsentModalProps) {
  const [pseudonymId, setPseudonymId] = useState(currentParticipant.pseudonymId);
  const [handednessPreference, setHandednessPreference] = useState(
    currentParticipant.handednessPreference
  );
  const [consentAgreed, setConsentAgreed] = useState(currentParticipant.consentAgreed);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  const generateNewPseudonym = () => {
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    setPseudonymId(`VOL-${randomSuffix}`);
  };

  const handleConfirm = () => {
    setErrorMessage(null);

    // Validação estrita de não-PII
    const cleanId = pseudonymId.trim();
    if (!cleanId) {
      setErrorMessage('Por favor, informe um identificador pseudonimizado.');
      return;
    }
    if (cleanId.includes('@') || /^\d{11}$/.test(cleanId.replace(/\D/g, ''))) {
      setErrorMessage('Não utilize emails, CPFs ou dados pessoais. Use códigos como VOL-001.');
      return;
    }
    if (!consentAgreed) {
      setErrorMessage('O consentimento é obrigatório para registrar amostras no dataset.');
      return;
    }

    onSave({
      pseudonymId: cleanId,
      handednessPreference,
      consentAgreed: true,
      consentDate: currentParticipant.consentDate || new Date().toISOString(),
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
      <div className="w-full max-w-lg bg-neutral-900 border border-white/10 rounded-2xl p-6 shadow-2xl flex flex-col gap-4 text-neutral-200">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-emerald-400 text-2xl">privacy_tip</span>
            <h3 className="text-base font-semibold text-white">
              Consentimento e Pseudonimização do Coletor
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-neutral-400 hover:text-white material-symbols-outlined text-lg"
          >
            close
          </button>
        </div>

        {/* Termo e Política de Privacidade */}
        <div className="text-xs text-neutral-300 bg-neutral-950/70 p-3 rounded-xl border border-white/5 space-y-2 leading-relaxed">
          <p className="font-semibold text-emerald-300">
            Termo de Participação no EchoMind Libras Lab (Dataset de Libras):
          </p>
          <p>
            1. <strong>Natureza dos Dados:</strong> Coletamos apenas sequências de coordenadas espaciais 3D (landmarks) das articulações das mãos. <em>Nenhum vídeo facial bruto ou imagem de câmera é salvo permanentemente em nossos servidores.</em>
          </p>
          <p>
            2. <strong>Pseudonimização (LGPD):</strong> Sua identidade real não é vinculada aos dados cinemáticos. O participante é identificado exclusivamente por um identificador anônimo (ex: <code>VOL-1042</code>).
          </p>
          <p>
            3. <strong>Finalidade Exclusiva:</strong> Treinamento, validação e avaliação de modelos de inteligência artificial voltados à acessibilidade para a comunidade surda no EchoMind.
          </p>
          <p>
            4. <strong>Direito de Exclusão:</strong> Você ou o operador pode excluir quaisquer amostras a qualquer momento através do painel de administração.
          </p>
        </div>

        {/* Identificador Pseudonimizado */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-neutral-300 flex items-center justify-between">
            <span>Identificador Pseudonimizado do Voluntário:</span>
            <button
              type="button"
              onClick={generateNewPseudonym}
              className="text-[11px] text-emerald-400 hover:underline flex items-center gap-1"
            >
              <span className="material-symbols-outlined text-xs">autorenew</span>
              Gerar novo código
            </button>
          </label>
          <input
            type="text"
            value={pseudonymId}
            onChange={(e) => setPseudonymId(e.target.value)}
            placeholder="Ex: VOL-1042"
            className="w-full px-3 py-2 bg-neutral-950 border border-white/10 rounded-lg text-sm text-white focus:outline-none focus:border-emerald-500 font-mono"
          />
        </div>

        {/* Preferência de Mão Dominante */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-neutral-300">
            Lateralidade / Mão Dominante:
          </label>
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: 'right', label: 'Destro (Direita)' },
              { id: 'left', label: 'Canhoto (Esquerda)' },
              { id: 'ambidextrous', label: 'Ambidestro' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setHandednessPreference(opt.id as any)}
                className={`py-2 px-2 rounded-lg text-xs font-medium border text-center transition-colors ${
                  handednessPreference === opt.id
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-neutral-950 border-white/5 text-neutral-400 hover:bg-neutral-800'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Checkbox de Aceite Obrigatório */}
        <label className="flex items-start gap-2.5 pt-2 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={consentAgreed}
            onChange={(e) => setConsentAgreed(e.target.checked)}
            className="mt-0.5 w-4 h-4 rounded border-neutral-700 text-emerald-500 focus:ring-emerald-400 bg-neutral-950"
          />
          <span className="text-xs text-neutral-300 leading-tight">
            Confirmo que o participante é voluntário, compreende a finalidade científica de acessibilidade e autorizou a gravação das sequências cinemáticas de Libras sob pseudonimização.
          </span>
        </label>

        {errorMessage && (
          <p className="text-xs text-rose-400 bg-rose-500/10 p-2 rounded-lg border border-rose-500/20">
            {errorMessage}
          </p>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-neutral-400 hover:text-white transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-500 hover:bg-emerald-400 text-neutral-950 transition-colors shadow-lg shadow-emerald-500/20"
          >
            Salvar e Confirmar Consentimento
          </button>
        </div>
      </div>
    </div>
  );
}
