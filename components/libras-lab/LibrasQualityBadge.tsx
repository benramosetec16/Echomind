'use client';

import React, { useState } from 'react';
import { QualityMetrics } from '@/lib/libras-lab/types';

interface LibrasQualityBadgeProps {
  metrics: QualityMetrics;
  compact?: boolean;
}

export default function LibrasQualityBadge({
  metrics,
  compact = false,
}: LibrasQualityBadgeProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);

  const { isValid, checks, rejectionReasons, handDetectionRate, durationMs, frameCount } =
    metrics;

  if (compact) {
    return (
      <div className="flex items-center gap-2">
        <span
          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
            isValid
              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
              : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
          }`}
        >
          <span className="material-symbols-outlined text-[14px]">
            {isValid ? 'check_circle' : 'warning'}
          </span>
          {isValid ? 'Qualidade Validada' : 'Atenção aos Critérios'}
        </span>
        <span className="text-[11px] text-neutral-400 font-mono">
          {(handDetectionRate * 100).toFixed(0)}% detecção • {frameCount} frames • {(durationMs / 1000).toFixed(1)}s
        </span>
      </div>
    );
  }

  return (
    <div className="w-full bg-neutral-900/80 border border-white/10 rounded-xl p-3.5 flex flex-col gap-3">
      {/* Resumo do Status de Qualidade */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div
            className={`w-7 h-7 rounded-lg flex items-center justify-center ${
              isValid
                ? 'bg-emerald-500/20 text-emerald-400'
                : 'bg-amber-500/20 text-amber-400'
            }`}
          >
            <span className="material-symbols-outlined text-lg">
              {isValid ? 'verified' : 'report'}
            </span>
          </div>
          <div>
            <h4 className="text-xs font-semibold text-neutral-200">
              {isValid ? 'Critérios de Qualidade Aprovados' : 'Amostra Requer Atenção'}
            </h4>
            <p className="text-[11px] text-neutral-400">
              {isValid
                ? 'A sequência atende a todos os parâmetros técnicos mínimos.'
                : 'Alguns critérios técnicos recomendados não foram atingidos.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setDetailsOpen((prev) => !prev)}
          className="text-xs text-neutral-400 hover:text-neutral-200 underline font-medium"
        >
          {detailsOpen ? 'Ocultar detalhes' : 'Ver checklist completo'}
        </button>
      </div>

      {/* Motivos de Rejeição (se houver) */}
      {!isValid && rejectionReasons && rejectionReasons.length > 0 && (
        <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs flex flex-col gap-1">
          <span className="font-semibold flex items-center gap-1">
            <span className="material-symbols-outlined text-sm">info</span>
            Problemas detectados na captura:
          </span>
          <ul className="list-disc list-inside space-y-0.5 text-[11px] text-amber-200/90 pl-1">
            {rejectionReasons.map((reason, idx) => (
              <li key={idx}>{reason}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Checklist Expansível */}
      {detailsOpen && (
        <div className="pt-2 border-t border-white/5 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
          {Object.entries(checks).map(([key, check]) => (
            <div
              key={key}
              className={`p-2 rounded-lg border flex items-start gap-2 ${
                check.passed
                  ? 'bg-emerald-500/5 border-emerald-500/20 text-neutral-300'
                  : 'bg-amber-500/5 border-amber-500/20 text-amber-300'
              }`}
            >
              <span
                className={`material-symbols-outlined text-sm mt-0.5 ${
                  check.passed ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                {check.passed ? 'check_circle' : 'cancel'}
              </span>
              <div className="flex-1">
                <p className="font-medium">{check.message}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
