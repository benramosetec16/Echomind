'use client';

import React, { useState } from 'react';
import { LibrasSignClass, ValidationStatus } from '@/lib/libras-lab/types';

interface LibrasClassModalProps {
  isOpen: boolean;
  initialClass?: LibrasSignClass | null;
  onSave: (signClass: LibrasSignClass) => Promise<void>;
  onClose: () => void;
}

export default function LibrasClassModal({
  isOpen,
  initialClass,
  onSave,
  onClose,
}: LibrasClassModalProps) {
  const [id, setId] = useState(initialClass?.id || '');
  const [name, setName] = useState(initialClass?.name || '');
  const [gloss, setGloss] = useState(initialClass?.gloss || '');
  const [description, setDescription] = useState(initialClass?.description || '');
  const [category, setCategory] = useState<LibrasSignClass['category']>(
    initialClass?.category || 'geral'
  );

  // Parâmetros Linguísticos da Libras
  const [configHand, setConfigHand] = useState(
    initialClass?.linguisticNotes?.configurationHand || ''
  );
  const [articulationPoint, setArticulationPoint] = useState(
    initialClass?.linguisticNotes?.articulationPoint || ''
  );
  const [movement, setMovement] = useState(
    initialClass?.linguisticNotes?.movement || ''
  );
  const [orientation, setOrientation] = useState(
    initialClass?.linguisticNotes?.orientation || ''
  );
  const [nonManualExpressions, setNonManualExpressions] = useState(
    initialClass?.linguisticNotes?.nonManualExpressions || ''
  );
  const [twoHanded, setTwoHanded] = useState(
    initialClass?.linguisticNotes?.twoHanded || false
  );

  // Validação
  const [validatedBy, setValidatedBy] = useState(initialClass?.validatedBy || '');
  const [validationStatus, setValidationStatus] = useState<ValidationStatus>(
    initialClass?.validationStatus || 'draft'
  );

  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const cleanId = id.trim().toUpperCase().replace(/\s+/g, '_');
    const cleanName = name.trim();
    const cleanGloss = gloss.trim().toUpperCase();

    if (!cleanId || !cleanName || !cleanGloss) {
      setErrorMessage('Identificador, Nome e Glosa são campos obrigatórios.');
      return;
    }

    // Regra linguística restrita: não permitir status "validated" sem responsável qualificado
    if (validationStatus === 'validated') {
      if (!validatedBy || validatedBy.trim().length < 4) {
        setErrorMessage(
          'Para marcar o sinal como "Validado Oficialmente", informe obrigatoriamente o nome e a credencial da pessoa qualificada / especialista responsável pela revisão.'
        );
        return;
      }
    }

    setSaving(true);
    try {
      const payload: LibrasSignClass = {
        id: cleanId,
        name: cleanName,
        gloss: cleanGloss,
        description: description.trim(),
        category,
        linguisticNotes: {
          configurationHand: configHand.trim() || 'A definir',
          articulationPoint: articulationPoint.trim() || 'Espaço neutro',
          movement: movement.trim() || 'A definir',
          orientation: orientation.trim() || 'Para frente',
          nonManualExpressions: nonManualExpressions.trim(),
          twoHanded,
        },
        validatedBy: validatedBy.trim() || 'Pendente de validação técnica',
        validationStatus,
        createdAt: initialClass?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await onSave(payload);
      onClose();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Erro ao salvar classe.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md overflow-y-auto">
      <div className="w-full max-w-2xl bg-neutral-900 border border-white/10 rounded-2xl p-6 shadow-2xl flex flex-col gap-4 text-neutral-200 my-8">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-emerald-400 text-2xl">
              sign_language
            </span>
            <h3 className="text-base font-semibold text-white">
              {initialClass ? 'Editar Classe de Sinal' : 'Cadastrar Nova Classe em Libras'}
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

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 text-xs">
          {/* Linha 1: ID, Nome e Glosa */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="flex flex-col gap-1">
              <label className="font-medium text-neutral-300">Identificador Único:</label>
              <input
                type="text"
                value={id}
                onChange={(e) => setId(e.target.value)}
                placeholder="Ex: LIBRAS_BOM_DIA"
                disabled={Boolean(initialClass)}
                className="w-full px-3 py-2 bg-neutral-950 border border-white/10 rounded-lg text-white font-mono focus:border-emerald-500 disabled:opacity-50"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="font-medium text-neutral-300">Nome em Português:</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Bom dia"
                className="w-full px-3 py-2 bg-neutral-950 border border-white/10 rounded-lg text-white focus:border-emerald-500"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="font-medium text-neutral-300">Glosa da Libras:</label>
              <input
                type="text"
                value={gloss}
                onChange={(e) => setGloss(e.target.value)}
                placeholder="Ex: BOM + DIA"
                className="w-full px-3 py-2 bg-neutral-950 border border-white/10 rounded-lg text-white font-mono uppercase focus:border-emerald-500"
              />
            </div>
          </div>

          {/* Descrição e Categoria */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 flex flex-col gap-1">
              <label className="font-medium text-neutral-300">Descrição / Contexto de Uso:</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ex: Saudação matinal comumente utilizada no início do turno escolar"
                className="w-full px-3 py-2 bg-neutral-950 border border-white/10 rounded-lg text-white focus:border-emerald-500"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="font-medium text-neutral-300">Categoria:</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as any)}
                className="w-full px-3 py-2 bg-neutral-950 border border-white/10 rounded-lg text-white focus:border-emerald-500"
              >
                <option value="cumprimentos">Cumprimentos</option>
                <option value="respostas">Respostas</option>
                <option value="emocional">Emocional</option>
                <option value="emergencia">Emergência</option>
                <option value="geral">Geral</option>
              </select>
            </div>
          </div>

          {/* Parâmetros Fonológicos da Libras */}
          <div className="p-3.5 rounded-xl bg-neutral-950/60 border border-white/10 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-emerald-300 flex items-center gap-1.5">
                <span className="material-symbols-outlined text-sm">menu_book</span>
                Parâmetros Linguísticos da Libras (Obrigatórios para Pesquisa)
              </span>
              <label className="flex items-center gap-1.5 cursor-pointer text-neutral-300 select-none">
                <input
                  type="checkbox"
                  checked={twoHanded}
                  onChange={(e) => setTwoHanded(e.target.checked)}
                  className="rounded border-neutral-700 text-emerald-500 focus:ring-emerald-400 bg-neutral-900"
                />
                <span className="text-[11px] font-medium">Requer Duas Mãos (Bi-manual)</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label className="text-neutral-400">1. Configuração de Mão (CM):</label>
                <input
                  type="text"
                  value={configHand}
                  onChange={(e) => setConfigHand(e.target.value)}
                  placeholder="Ex: Mão aberta em B ou 5"
                  className="w-full px-2.5 py-1.5 bg-neutral-900 border border-white/5 rounded-lg text-white focus:border-emerald-500"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-neutral-400">2. Ponto de Articulação (PA):</label>
                <input
                  type="text"
                  value={articulationPoint}
                  onChange={(e) => setArticulationPoint(e.target.value)}
                  placeholder="Ex: Têmpora / Espaço neutro à frente do peito"
                  className="w-full px-2.5 py-1.5 bg-neutral-900 border border-white/5 rounded-lg text-white focus:border-emerald-500"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-neutral-400">3. Movimento (M):</label>
                <input
                  type="text"
                  value={movement}
                  onChange={(e) => setMovement(e.target.value)}
                  placeholder="Ex: Oscilação lateral ou flexão descendente"
                  className="w-full px-2.5 py-1.5 bg-neutral-900 border border-white/5 rounded-lg text-white focus:border-emerald-500"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-neutral-400">4. Orientação da Palma (O):</label>
                <input
                  type="text"
                  value={orientation}
                  onChange={(e) => setOrientation(e.target.value)}
                  placeholder="Ex: Palma para frente / voltada para o rosto"
                  className="w-full px-2.5 py-1.5 bg-neutral-900 border border-white/5 rounded-lg text-white focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-neutral-400">5. Expressão Não-Manual (ENM):</label>
              <input
                type="text"
                value={nonManualExpressions}
                onChange={(e) => setNonManualExpressions(e.target.value)}
                placeholder="Ex: Movimento de cabeça afirmativo, sobrancelhas levantadas"
                className="w-full px-2.5 py-1.5 bg-neutral-900 border border-white/5 rounded-lg text-white focus:border-emerald-500"
              />
            </div>
          </div>

          {/* Validação Técnica e Responsável */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="flex flex-col gap-1">
              <label className="font-medium text-neutral-300">Status de Validação:</label>
              <select
                value={validationStatus}
                onChange={(e) => setValidationStatus(e.target.value as any)}
                className="w-full px-3 py-2 bg-neutral-950 border border-white/10 rounded-lg text-white focus:border-emerald-500"
              >
                <option value="draft">Rascunho (Não validada para treino)</option>
                <option value="under_review">Em Análise Técnica</option>
                <option value="validated">Validada Oficialmente por Especialista</option>
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="font-medium text-neutral-300">
                Responsável Técnico pela Validação:
              </label>
              <input
                type="text"
                value={validatedBy}
                onChange={(e) => setValidatedBy(e.target.value)}
                placeholder="Ex: Nome do Especialista / Instrutor Surdo / Registro"
                className="w-full px-3 py-2 bg-neutral-950 border border-white/10 rounded-lg text-white focus:border-emerald-500"
              />
            </div>
          </div>

          {errorMessage && (
            <p className="text-xs text-rose-400 bg-rose-500/10 p-2.5 rounded-lg border border-rose-500/20">
              {errorMessage}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 text-xs font-medium text-neutral-400 hover:text-white transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-500 hover:bg-emerald-400 text-neutral-950 transition-colors shadow-lg shadow-emerald-500/20 flex items-center gap-1.5"
            >
              {saving && <span className="w-3 h-3 border-2 border-neutral-950 border-t-transparent rounded-full animate-spin" />}
              {initialClass ? 'Atualizar Classe' : 'Cadastrar Classe'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
