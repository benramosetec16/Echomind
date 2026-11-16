'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { getUserRole, type UserRole } from '@/utils/roles';
import TopBar from '@/app/components/TopBar';
import PageTransition from '@/app/components/PageTransition';

import LibrasLabCamera from '@/components/libras-lab/LibrasLabCamera';
import LibrasSamplePlayer from '@/components/libras-lab/LibrasSamplePlayer';
import LibrasQualityBadge from '@/components/libras-lab/LibrasQualityBadge';
import LibrasConsentModal from '@/components/libras-lab/LibrasConsentModal';
import LibrasClassModal from '@/components/libras-lab/LibrasClassModal';

import {
  LibrasSample,
  LibrasSignClass,
  TemporalFrame,
  ParticipantInfo,
  ReviewStatus,
} from '@/lib/libras-lab/types';
import { evaluateSampleQuality } from '@/lib/libras-lab/quality';
import { INITIAL_LIBRAS_CLASSES } from '@/lib/libras-lab/defaultClasses';
import {
  getAllSamplesFromStorage,
  saveSampleToStorage,
  deleteSampleFromStorage,
  updateSampleReviewStatus,
  getAllClassesFromStorage,
  saveClassToStorage,
  getConfig,
  setConfig,
} from '@/lib/libras-lab/clientStorage';

export default function LibrasLabPage() {
  const router = useRouter();
  const supabase = createClient();

  // Autorização e Usuário
  const [userRole, setUserRole] = useState<UserRole | null>(null);
  const [userName, setUserName] = useState<string>('Operador');
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [authChecking, setAuthChecking] = useState(true);

  // Participante e Consentimento
  const [participant, setParticipant] = useState<ParticipantInfo>({
    pseudonymId: 'VOL-101',
    handednessPreference: 'right',
    consentAgreed: false,
    consentDate: '',
  });
  const [consentModalOpen, setConsentModalOpen] = useState(false);

  // Classes
  const [classes, setClasses] = useState<LibrasSignClass[]>(INITIAL_LIBRAS_CLASSES);
  const [selectedClassId, setSelectedClassId] = useState<string>(INITIAL_LIBRAS_CLASSES[0]?.id || '');
  const [classModalOpen, setClassModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<LibrasSignClass | null>(null);

  // Gravação & Captura Temporal
  const [isRecording, setIsRecording] = useState(false);
  const [recordingDurationMs, setRecordingDurationMs] = useState(0);
  // recordedFramesCount é atualizado via ref durante a gravação (25x/seg)
  // e refletido no state apenas ao finalizar ou 1x/seg — evita 25 re-renders/seg
  const [recordedFramesCount, setRecordedFramesCount] = useState(0);
  const recordedFramesCountRef = useRef(0);
  const frameCountFlushTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [activeTab, setActiveTab] = useState<'capture' | 'dataset' | 'classes'>('capture');

  // Amostra Atual (recém-gravada ou em inspeção)
  const [activeSample, setActiveSample] = useState<LibrasSample | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  // Histórico de Amostras
  const [samples, setSamples] = useState<LibrasSample[]>([]);
  const [loadingSamples, setLoadingSamples] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | ReviewStatus>('all');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Notificações e feedback
  const [feedbackNotice, setFeedbackNotice] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  const selectedClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId) || null,
    [classes, selectedClassId]
  );

  // 1. Verificação de Acesso / Autorização
  useEffect(() => {
    const checkAuth = async () => {
      setAuthChecking(true);
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (user) {
          const role = await getUserRole();
          setUserRole(role);
          setUserName(user.user_metadata?.full_name || user.email || 'Operador');

          // Permitir acesso a administradores da plataforma
          if (role === 'administrador') {
            setIsAuthorized(true);
          } else {
            // Em ambiente local de desenvolvimento ou teste de laboratório, se configurado
            const labAuthOverride =
              typeof window !== 'undefined' &&
              (window.location.hostname === 'localhost' ||
                window.location.hostname === '127.0.0.1' ||
                localStorage.getItem('echomind_libras_lab_auth') === 'granted');

            setIsAuthorized(Boolean(labAuthOverride));
          }
        } else {
          // Usuário anônimo em localhost também pode ser liberado com flag de dev
          const isDev =
            typeof window !== 'undefined' &&
            (window.location.hostname === 'localhost' ||
              window.location.hostname === '127.0.0.1');
          setIsAuthorized(isDev);
        }
      } catch (e) {
        console.warn('Erro ao verificar permissão:', e);
        setIsAuthorized(false);
      } finally {
        setAuthChecking(false);
      }
    };

    checkAuth();
  }, [supabase]);

  // Carrega participante e consentimento salvos
  useEffect(() => {
    const loadParticipant = async () => {
      try {
        const savedPart = await getConfig('current_participant');
        if (savedPart && savedPart.pseudonymId) {
          setParticipant(savedPart);
        } else {
          // Gera um pseudonym inicial
          const randomSuffix = Math.floor(1000 + Math.random() * 9000);
          setParticipant({
            pseudonymId: `VOL-${randomSuffix}`,
            handednessPreference: 'right',
            consentAgreed: false,
            consentDate: '',
          });
        }
      } catch {
        // fallback
      }
    };
    loadParticipant();
  }, []);

  // 2. Carrega Classes e Amostras do Armazenamento
  const loadData = useCallback(async () => {
    setLoadingSamples(true);
    try {
      // Classes
      const storedClasses = await getAllClassesFromStorage();
      if (storedClasses.length > 0) {
        setClasses(storedClasses);
      }

      // Amostras do IndexedDB
      const localSamples = await getAllSamplesFromStorage();
      setSamples(localSamples);

      // Sincroniza em segundo plano com a API do servidor se online
      fetch('/api/admin/libras-lab/samples')
        .then((res) => res.json())
        .then((data) => {
          if (data.success && Array.isArray(data.samples)) {
            // Unifica amostras
            const map = new Map<string, LibrasSample>();
            localSamples.forEach((s) => map.set(s.id, s));
            data.samples.forEach((s: LibrasSample) => map.set(s.id, s));
            const merged = Array.from(map.values()).sort(
              (a, b) =>
                new Date(b.metadata?.createdAt || 0).getTime() -
                new Date(a.metadata?.createdAt || 0).getTime()
            );
            setSamples(merged);
          }
        })
        .catch(() => {
          // offline ou sem backend remoto
        });
    } catch (e) {
      console.warn('Erro ao carregar dados locais:', e);
    } finally {
      setLoadingSamples(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Cleanup do timer de flush do contador de frames ao desmontar a página
  useEffect(() => {
    return () => {
      if (frameCountFlushTimerRef.current) {
        clearInterval(frameCountFlushTimerRef.current);
      }
    };
  }, []);

  // Exibe notificação temporária
  const showFeedback = (type: 'success' | 'error' | 'info', message: string) => {
    setFeedbackNotice({ type, message });
    setTimeout(() => setFeedbackNotice(null), 4500);
  };

  // 3. Gravação Temporal
  const startRecording = () => {
    if (!participant.consentAgreed) {
      showFeedback(
        'error',
        'Consentimento obrigatório: registre o consentimento do participante antes de iniciar a gravação.'
      );
      setConsentModalOpen(true);
      return;
    }

    if (!selectedClass) {
      showFeedback('error', 'Selecione uma classe de sinal antes de gravar.');
      return;
    }

    // Zera o contador via ref (sem re-render) e inicia flush a cada 500ms
    recordedFramesCountRef.current = 0;
    setRecordedFramesCount(0);
    setRecordingDurationMs(0);

    if (frameCountFlushTimerRef.current) clearInterval(frameCountFlushTimerRef.current);
    frameCountFlushTimerRef.current = setInterval(() => {
      setRecordedFramesCount(recordedFramesCountRef.current);
    }, 500);

    setIsRecording(true);
  };

  const stopRecording = () => {
    setIsRecording(false);
    if (frameCountFlushTimerRef.current) {
      clearInterval(frameCountFlushTimerRef.current);
      frameCountFlushTimerRef.current = null;
    }
    // Flush final do count
    setRecordedFramesCount(recordedFramesCountRef.current);
  };

  // Callback estável com useCallback — não é recriado a cada render da página
  const handleFrameCaptured = useCallback((_frame: TemporalFrame) => {
    // Incrementa apenas o ref — zero setState aqui — zero re-renders durante gravação
    recordedFramesCountRef.current += 1;
  }, []);

  // Quando a captura é finalizada pela câmera
  // useCallback com [] — selectedClass e participant lidos via ref para manter estabilidade
  const selectedClassRef = useRef(selectedClass);
  const participantRef = useRef(participant);
  // Mantém as refs atualizadas sem recriar o callback
  selectedClassRef.current = selectedClass;
  participantRef.current = participant;

  const handleRecordingComplete = useCallback((frames: TemporalFrame[], durationMs: number) => {
    const cls = selectedClassRef.current;
    const part = participantRef.current;
    if (frames.length === 0 || !cls) return;

    // Flush final do contador de frames
    setRecordedFramesCount(frames.length);
    setRecordingDurationMs(durationMs);

    // Avaliação automática de qualidade técnica
    const qualityMetrics = evaluateSampleQuality({
      frames,
      selectedClass: cls,
      minFrames: 15,
      minDurationMs: 400,
      maxDurationMs: 12000,
      minDetectionRate: 0.65,
      maxAcceptableGapMs: 400,
    });

    const sampleId = `sample_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    const newSample: LibrasSample = {
      id: sampleId,
      formatVersion: '1.0.0',
      classId: cls.id,
      className: cls.name,
      classGloss: cls.gloss,
      participant: { ...part },
      metadata: {
        createdAt: new Date().toISOString(),
        durationMs,
        frameCount: frames.length,
        fps: durationMs > 0 ? Math.round((frames.length / durationMs) * 1000) : 30,
        sourceResolution: { width: 640, height: 480 },
        pipelineVersion: 'echomind-libras-lab-v1.0',
        deviceInfo: {
          isMobile: typeof window !== 'undefined' ? window.innerWidth < 768 : false,
        },
      },
      qualityMetrics,
      frames,
      reviewStatus: qualityMetrics.isValid ? 'approved' : 'pending',
    };

    setActiveSample(newSample);
    setPreviewOpen(true);
  }, []);

  // 4. Salvar ou Descartar Amostra
  const handleSaveActiveSample = async (forcedStatus?: ReviewStatus) => {
    if (!activeSample) return;

    const statusToSave = forcedStatus || activeSample.reviewStatus;
    const finalSample: LibrasSample = {
      ...activeSample,
      reviewStatus: statusToSave,
    };

    try {
      // Salva no IndexedDB local
      await saveSampleToStorage(finalSample);

      // Envia ao servidor
      fetch('/api/admin/libras-lab/samples', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(finalSample),
      }).catch((e) => console.warn('Sync server err:', e));

      // Atualiza lista em memória
      setSamples((prev) => [finalSample, ...prev.filter((s) => s.id !== finalSample.id)]);
      showFeedback('success', `Amostra de "${finalSample.className}" salva com sucesso!`);
      setPreviewOpen(false);
      setActiveSample(null);
    } catch (err: any) {
      showFeedback('error', `Falha ao salvar amostra: ${err?.message}`);
    }
  };

  const handleDiscardActiveSample = () => {
    setPreviewOpen(false);
    setActiveSample(null);
    showFeedback('info', 'Amostra descartada sem salvar.');
  };

  // 5. Gestão de Amostras do Dataset
  const handleUpdateStatus = async (sampleId: string, newStatus: ReviewStatus) => {
    try {
      await updateSampleReviewStatus(sampleId, newStatus);

      // Sincroniza com API
      fetch('/api/admin/libras-lab/samples', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: sampleId, reviewStatus: newStatus }),
      }).catch(() => {});

      setSamples((prev) =>
        prev.map((s) => (s.id === sampleId ? { ...s, reviewStatus: newStatus } : s))
      );
      showFeedback('success', `Status atualizado para "${newStatus}".`);
    } catch (e: any) {
      showFeedback('error', e?.message || 'Erro ao alterar status.');
    }
  };

  const handleDeleteSample = async (sampleId: string) => {
    if (!confirm('Deseja realmente excluir esta amostra do dataset? Esta ação não pode ser desfeita.')) {
      return;
    }

    try {
      await deleteSampleFromStorage(sampleId);

      // Sincroniza com API
      fetch(`/api/admin/libras-lab/samples?id=${sampleId}`, { method: 'DELETE' }).catch(() => {});

      setSamples((prev) => prev.filter((s) => s.id !== sampleId));
      if (activeSample?.id === sampleId) {
        setActiveSample(null);
        setPreviewOpen(false);
      }
      showFeedback('success', 'Amostra excluída permanentemente.');
    } catch (e: any) {
      showFeedback('error', e?.message || 'Falha ao excluir amostra.');
    }
  };

  // 6. Exportação do Dataset
  const handleExportDataset = (onlyApproved = false) => {
    let filtered = samples;
    if (onlyApproved) {
      filtered = filtered.filter((s) => s.reviewStatus === 'approved');
    }

    if (filtered.length === 0) {
      showFeedback('error', 'Nenhuma amostra disponível para exportação com os filtros atuais.');
      return;
    }

    const samplesByClass: Record<string, number> = {};
    const participantsSet = new Set<string>();

    for (const s of filtered) {
      samplesByClass[s.classId] = (samplesByClass[s.classId] || 0) + 1;
      if (s.participant?.pseudonymId) {
        participantsSet.add(s.participant.pseudonymId);
      }
    }

    const datasetPayload = {
      metadata: {
        datasetName: 'EchoMind Libras Kinematics Dataset',
        datasetVersion: '1.0.0',
        formatVersion: '1.0.0',
        exportedAt: new Date().toISOString(),
        pipelineVersion: 'echomind-libras-lab-v1.0',
        totalSamples: filtered.length,
        approvedSamples: filtered.filter((s) => s.reviewStatus === 'approved').length,
        pendingSamples: filtered.filter((s) => s.reviewStatus === 'pending').length,
        rejectedSamples: filtered.filter((s) => s.reviewStatus === 'rejected').length,
        totalClasses: Object.keys(samplesByClass).length,
        classes,
        samplesByClass,
        participantsCount: participantsSet.size,
        license: 'EchoMind Non-PII Kinematics Research License',
        notes:
          'Dataset estruturado com sequências temporais de coordenadas espaciais 3D dos 21 landmarks das mãos (raw e normalizado em relação ao pulso e escala da palma). Não contém PII nem vídeo facial bruto.',
      },
      samples: filtered,
    };

    const blob = new Blob([JSON.stringify(datasetPayload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `echomind-libras-dataset-${onlyApproved ? 'approved-' : 'full-'}${new Date()
      .toISOString()
      .slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);

    showFeedback('success', `Exportação concluída com ${filtered.length} amostras!`);
  };

  // 7. Salvamento de Classe
  const handleSaveClass = async (signClass: LibrasSignClass) => {
    await saveClassToStorage(signClass);

    // Envia à API
    fetch('/api/admin/libras-lab/classes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(signClass),
    }).catch(() => {});

    setClasses((prev) => {
      const idx = prev.findIndex((c) => c.id === signClass.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = signClass;
        return copy;
      }
      return [...prev, signClass];
    });

    showFeedback('success', `Classe "${signClass.name}" salva com sucesso!`);
  };

  // Salva consentimento e participante
  const handleSaveParticipant = async (newPart: ParticipantInfo) => {
    setParticipant(newPart);
    await setConfig('current_participant', newPart);
    showFeedback('success', `Participante ${newPart.pseudonymId} registrado e autorizado.`);
  };

  // Estatísticas calculadas
  const stats = useMemo(() => {
    const total = samples.length;
    const approved = samples.filter((s) => s.reviewStatus === 'approved').length;
    const pending = samples.filter((s) => s.reviewStatus === 'pending').length;
    const rejected = samples.filter((s) => s.reviewStatus === 'rejected').length;
    const participants = new Set(samples.map((s) => s.participant?.pseudonymId)).size;
    return { total, approved, pending, rejected, participants };
  }, [samples]);

  // Amostras filtradas para a lista do dataset
  const filteredSamples = useMemo(() => {
    return samples.filter((s) => {
      if (statusFilter !== 'all' && s.reviewStatus !== statusFilter) return false;
      if (classFilter !== 'all' && s.classId !== classFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = s.className?.toLowerCase().includes(q);
        const matchesGloss = s.classGloss?.toLowerCase().includes(q);
        const matchesPart = s.participant?.pseudonymId?.toLowerCase().includes(q);
        if (!matchesName && !matchesGloss && !matchesPart) return false;
      }
      return true;
    });
  }, [samples, statusFilter, classFilter, searchQuery]);

  // Se verificação de autorização falhou
  if (authChecking) {
    return (
      <div className="min-h-screen bg-neutral-950 flex flex-col items-center justify-center gap-3 text-neutral-300">
        <div className="w-10 h-10 border-3 border-emerald-500/30 border-t-emerald-400 rounded-full animate-spin" />
        <p className="text-xs">Verificando autorização do Libras Lab...</p>
      </div>
    );
  }

  if (!isAuthorized) {
    return (
      <div className="min-h-screen bg-neutral-950 text-neutral-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-neutral-900 border border-white/10 rounded-2xl p-6 shadow-2xl flex flex-col gap-4 text-center">
          <div className="w-14 h-14 rounded-full bg-rose-500/10 border border-rose-500/20 text-rose-400 mx-auto flex items-center justify-center">
            <span className="material-symbols-outlined text-3xl">lock</span>
          </div>
          <h2 className="text-lg font-semibold text-white">Acesso Restrito ao Libras Lab</h2>
          <p className="text-xs text-neutral-300 leading-relaxed">
            Esta área é destinada exclusivamente a pesquisadores, especialistas e administradores
            autorizados do EchoMind para coleta, rotulagem e validação do dataset cinemático de Libras.
          </p>
          <div className="pt-2 flex flex-col gap-2">
            <button
              onClick={() => router.push('/dashboard')}
              className="w-full py-2.5 px-4 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs font-semibold text-white transition-colors"
            >
              Voltar ao Dashboard
            </button>
            <button
              onClick={() => {
                localStorage.setItem('echomind_libras_lab_auth', 'granted');
                setIsAuthorized(true);
              }}
              className="w-full py-2 px-4 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-xs font-semibold transition-colors"
            >
              Acessar como Pesquisador Autorizado (Ambiente Seguro)
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <PageTransition>
      <div className="min-h-screen bg-neutral-950 text-neutral-100 flex flex-col pb-16">
        <TopBar title="EchoMind Libras Lab — Fase 1 (Dataset Real)" showBack />

        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-20 flex flex-col gap-6">
          {/* Notificação Toast */}
          {feedbackNotice && (
            <div
              className={`p-3 rounded-xl border text-xs font-medium flex items-center justify-between shadow-lg transition-all ${
                feedbackNotice.type === 'success'
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : feedbackNotice.type === 'error'
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                  : 'bg-sky-500/15 border-sky-500/40 text-sky-300'
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-sm">
                  {feedbackNotice.type === 'success'
                    ? 'check_circle'
                    : feedbackNotice.type === 'error'
                    ? 'error'
                    : 'info'}
                </span>
                <span>{feedbackNotice.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setFeedbackNotice(null)}
                className="text-xs opacity-70 hover:opacity-100"
              >
                ✕
              </button>
            </div>
          )}

          {/* Header com Metadados & Participante Pseudonimizado */}
          <div className="bg-neutral-900/60 border border-white/10 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 backdrop-blur-md">
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-xs font-semibold tracking-wide">
                  FASE 1: CONSTRUÇÃO DO DATASET REAL
                </span>
                <span className="px-2 py-0.5 rounded-md bg-neutral-800 text-neutral-400 text-[11px] font-mono border border-white/5">
                  Pipeline v1.0 • Não-PII
                </span>
              </div>
              <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight">
                Ambiente de Coleta e Validação Cinemática de Libras
              </h2>
              <p className="text-xs text-neutral-400 max-w-2xl leading-relaxed">
                Captura sequências temporais de coordenadas espaciais 3D dos landmarks para treinamento
                estratificado posterior em Python. Não simula classificações falsas.
              </p>
            </div>

            {/* Crachá do Participante com Consentimento */}
            <div className="flex items-center gap-2.5 bg-neutral-950/80 border border-white/10 rounded-xl p-2.5">
              <div className="flex flex-col">
                <span className="text-[10px] text-neutral-400 uppercase tracking-wider font-semibold">
                  Voluntário Pseudonimizado
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-mono font-bold text-emerald-400">
                    {participant.pseudonymId}
                  </span>
                  <span
                    className={`inline-block w-2 h-2 rounded-full ${
                      participant.consentAgreed ? 'bg-emerald-400' : 'bg-rose-400 animate-pulse'
                    }`}
                    title={participant.consentAgreed ? 'Consentimento Válido' : 'Pendente de Consentimento'}
                  />
                  <span className="text-[11px] text-neutral-400">
                    ({participant.handednessPreference === 'right' ? 'Destro' : participant.handednessPreference === 'left' ? 'Canhoto' : 'Ambidestro'})
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setConsentModalOpen(true)}
                className="px-2.5 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-200 border border-white/10 text-xs font-medium transition-colors"
                title="Configurar participante e consentimento"
              >
                {participant.consentAgreed ? 'Ver Termo' : 'Assinar Termo'}
              </button>
            </div>
          </div>

          {/* Abas Superiores de Navegação */}
          <div className="flex items-center gap-2 border-b border-white/10 pb-2">
            {[
              { id: 'capture', label: 'Coleta ao Vivo', icon: 'videocam' },
              { id: 'dataset', label: `Dataset (${stats.total})`, icon: 'database' },
              { id: 'classes', label: `Classes de Sinais (${classes.length})`, icon: 'sign_language' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as any)}
                className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all ${
                  activeTab === tab.id
                    ? 'bg-emerald-500 text-neutral-950 shadow-lg shadow-emerald-500/20'
                    : 'text-neutral-400 hover:text-white hover:bg-neutral-900'
                }`}
              >
                <span className="material-symbols-outlined text-sm">{tab.icon}</span>
                {tab.label}
              </button>
            ))}

            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleExportDataset(false)}
                className="px-3 py-1.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 border border-white/10 text-xs font-semibold text-neutral-200 flex items-center gap-1.5 transition-colors"
                title="Exportar dataset completo em JSON estruturado para NumPy / PyTorch"
              >
                <span className="material-symbols-outlined text-sm text-emerald-400">download</span>
                Exportar JSON
              </button>
            </div>
          </div>

          {/* ═══════════════════════════════════════════════════════════════════
              ABA 1: COLETA AO VIVO (CÂMERA, LANDMARKS & GRAVAÇÃO)
             ═══════════════════════════════════════════════════════════════════ */}
          {activeTab === 'capture' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Coluna Esquerda: Câmera e Controles de Gravação (7 colunas) */}
              <div className="lg:col-span-7 flex flex-col gap-4">
                {/* Componente da Câmera com MediaPipe */}
                <LibrasLabCamera
                  isRecording={isRecording}
                  onFrameCaptured={handleFrameCaptured}
                  onRecordingComplete={handleRecordingComplete}
                  onError={(err) => showFeedback('error', err)}
                />

                {/* Seletor da Classe a ser Gravada */}
                <div className="bg-neutral-900/80 border border-white/10 rounded-2xl p-4 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-neutral-300 flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-emerald-400 text-sm">
                        touch_app
                      </span>
                      Selecione a Classe de Sinal para Gravação:
                    </label>

                    {selectedClass && (
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                          selectedClass.validationStatus === 'validated'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                        }`}
                      >
                        {selectedClass.validationStatus === 'validated'
                          ? 'Validada Oficialmente'
                          : 'Rascunho / Em Análise'}
                      </span>
                    )}
                  </div>

                  <select
                    value={selectedClassId}
                    onChange={(e) => setSelectedClassId(e.target.value)}
                    disabled={isRecording}
                    className="w-full px-3 py-2.5 bg-neutral-950 border border-white/10 rounded-xl text-white text-xs font-medium focus:border-emerald-500 focus:outline-none"
                  >
                    {classes.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.name} ({cls.gloss}) —{' '}
                        {cls.validationStatus === 'validated' ? '✓ Validada' : '⏳ Em Revisão'} — {cls.category}
                      </option>
                    ))}
                  </select>

                  {/* Ficha Técnica Linguística do Sinal Selecionado */}
                  {selectedClass && (
                    <div className="p-3 bg-neutral-950/70 border border-white/5 rounded-xl text-[11px] text-neutral-300 flex flex-col gap-1.5">
                      <div className="flex items-center justify-between font-semibold text-white">
                        <span>Guia de Execução: {selectedClass.name}</span>
                        <span className="text-[10px] text-neutral-400 font-mono">
                          {selectedClass.linguisticNotes.twoHanded ? 'Duas Mãos' : '1 Mão'}
                        </span>
                      </div>
                      <p className="text-neutral-400 italic">{selectedClass.description}</p>
                      <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/5 text-[10px]">
                        <div>
                          <strong className="text-neutral-400">CM:</strong>{' '}
                          {selectedClass.linguisticNotes.configurationHand}
                        </div>
                        <div>
                          <strong className="text-neutral-400">PA:</strong>{' '}
                          {selectedClass.linguisticNotes.articulationPoint}
                        </div>
                        <div>
                          <strong className="text-neutral-400">M:</strong>{' '}
                          {selectedClass.linguisticNotes.movement}
                        </div>
                        <div>
                          <strong className="text-neutral-400">O:</strong>{' '}
                          {selectedClass.linguisticNotes.orientation}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Botões de Ação de Captura */}
                  <div className="flex items-center gap-3 pt-2">
                    {!isRecording ? (
                      <button
                        type="button"
                        onClick={startRecording}
                        className="flex-1 py-3 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-neutral-950 font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-lg shadow-emerald-500/20 active:scale-[0.99]"
                      >
                        <span className="w-3 h-3 rounded-full bg-neutral-950" />
                        Iniciar Captura Temporal
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={stopRecording}
                        className="flex-1 py-3 px-4 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-lg shadow-rose-500/25 animate-pulse active:scale-[0.99]"
                      >
                        <span className="w-3 h-3 rounded-sm bg-white" />
                        Finalizar Captura ({recordedFramesCount} frames)
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Coluna Direita: Painel de Prévia da Amostra & Inspeção (5 colunas) */}
              <div className="lg:col-span-5 flex flex-col gap-4">
                {previewOpen && activeSample ? (
                  <div className="bg-neutral-900/90 border border-emerald-500/30 rounded-2xl p-4 flex flex-col gap-4 shadow-2xl">
                    <div className="flex items-center justify-between border-b border-white/10 pb-2">
                      <div className="flex items-center gap-2">
                        <span className="material-symbols-outlined text-emerald-400">preview</span>
                        <h3 className="text-sm font-semibold text-white">
                          Prévia da Amostra Capturada
                        </h3>
                      </div>
                      <span className="text-[11px] font-mono text-emerald-400">
                        {activeSample.className}
                      </span>
                    </div>

                    {/* Player de Landmarks da Amostra Gravada */}
                    <LibrasSamplePlayer
                      frames={activeSample.frames}
                      durationMs={activeSample.metadata.durationMs}
                    />

                    {/* Checklist e Métricas de Qualidade */}
                    <LibrasQualityBadge metrics={activeSample.qualityMetrics} />

                    {/* Botões de Decisão: Aceitar ou Descartar */}
                    <div className="flex items-center gap-2 pt-2 border-t border-white/10">
                      <button
                        type="button"
                        onClick={handleDiscardActiveSample}
                        className="flex-1 py-2 px-3 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-xs font-semibold transition-colors"
                      >
                        Descartar
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSaveActiveSample('approved')}
                        className="flex-1 py-2 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-neutral-950 text-xs font-bold transition-all shadow-lg shadow-emerald-500/20"
                      >
                        Aceitar e Aprovar
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="bg-neutral-900/50 border border-white/10 rounded-2xl p-6 flex flex-col items-center justify-center text-center gap-3 min-h-[380px]">
                    <div className="w-12 h-12 rounded-2xl bg-neutral-800/80 border border-white/5 flex items-center justify-center text-neutral-400">
                      <span className="material-symbols-outlined text-2xl">science</span>
                    </div>
                    <div className="flex flex-col gap-1 max-w-xs">
                      <h4 className="text-xs font-semibold text-neutral-200">
                        Aguardando Nova Captura
                      </h4>
                      <p className="text-[11px] text-neutral-400 leading-relaxed">
                        Selecione a classe ao lado, confirme o enquadramento das mãos e clique em{' '}
                        <strong>"Iniciar Captura Temporal"</strong> para registrar a sequência.
                      </p>
                    </div>

                    {/* Resumo Rápido das Últimas Capturas */}
                    <div className="w-full pt-4 border-t border-white/5 flex flex-col gap-2">
                      <span className="text-[10px] text-neutral-400 uppercase font-semibold">
                        Últimas Capturas no Dataset:
                      </span>
                      {samples.slice(0, 3).map((s) => (
                        <div
                          key={s.id}
                          onClick={() => {
                            setActiveSample(s);
                            setPreviewOpen(true);
                          }}
                          className="p-2 rounded-lg bg-neutral-950/60 border border-white/5 hover:border-emerald-500/30 flex items-center justify-between text-xs cursor-pointer transition-colors"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-neutral-200">{s.className}</span>
                            <span className="text-[10px] text-neutral-400">
                              {(s.metadata.durationMs / 1000).toFixed(1)}s
                            </span>
                          </div>
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                              s.reviewStatus === 'approved'
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : s.reviewStatus === 'rejected'
                                ? 'bg-rose-500/15 text-rose-400'
                                : 'bg-amber-500/15 text-amber-400'
                            }`}
                          >
                            {s.reviewStatus}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ═══════════════════════════════════════════════════════════════════
              ABA 2: DATASET (HISTÓRICO, REVISÃO, ESTATÍSTICAS E EXPORTAÇÃO)
             ═══════════════════════════════════════════════════════════════════ */}
          {activeTab === 'dataset' && (
            <div className="flex flex-col gap-6">
              {/* Cards de Métricas do Dataset */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="p-3.5 rounded-2xl bg-neutral-900/80 border border-white/10 flex flex-col">
                  <span className="text-[11px] text-neutral-400">Total de Amostras</span>
                  <span className="text-2xl font-bold text-white mt-1">{stats.total}</span>
                </div>
                <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex flex-col">
                  <span className="text-[11px] text-emerald-400">Aprovadas</span>
                  <span className="text-2xl font-bold text-emerald-300 mt-1">{stats.approved}</span>
                </div>
                <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex flex-col">
                  <span className="text-[11px] text-amber-400">Pendentes</span>
                  <span className="text-2xl font-bold text-amber-300 mt-1">{stats.pending}</span>
                </div>
                <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex flex-col">
                  <span className="text-[11px] text-rose-400">Rejeitadas</span>
                  <span className="text-2xl font-bold text-rose-300 mt-1">{stats.rejected}</span>
                </div>
                <div className="p-3.5 rounded-2xl bg-neutral-900/80 border border-white/10 flex flex-col">
                  <span className="text-[11px] text-neutral-400">Voluntários</span>
                  <span className="text-2xl font-bold text-white mt-1">{stats.participants}</span>
                </div>
              </div>

              {/* Filtros e Barra de Pesquisa */}
              <div className="p-4 rounded-2xl bg-neutral-900/60 border border-white/10 flex flex-col sm:flex-row items-center gap-3">
                <div className="flex-1 w-full relative">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filtrar por nome de sinal, glosa ou participante..."
                    className="w-full pl-9 pr-3 py-2 bg-neutral-950 border border-white/10 rounded-xl text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                  <span className="material-symbols-outlined text-sm text-neutral-500 absolute left-3 top-2.5">
                    search
                  </span>
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as any)}
                    className="px-3 py-2 bg-neutral-950 border border-white/10 rounded-xl text-xs text-white"
                  >
                    <option value="all">Todos os Status</option>
                    <option value="approved">Aprovadas</option>
                    <option value="pending">Pendentes</option>
                    <option value="rejected">Rejeitadas</option>
                  </select>

                  <select
                    value={classFilter}
                    onChange={(e) => setClassFilter(e.target.value)}
                    className="px-3 py-2 bg-neutral-950 border border-white/10 rounded-xl text-xs text-white"
                  >
                    <option value="all">Todas as Classes</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Modal de Replay da Amostra quando selecionada da lista */}
              {previewOpen && activeSample && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
                  <div className="w-full max-w-2xl bg-neutral-900 border border-white/10 rounded-2xl p-5 shadow-2xl flex flex-col gap-4">
                    <div className="flex items-center justify-between border-b border-white/10 pb-2">
                      <div className="flex items-center gap-2">
                        <span className="material-symbols-outlined text-emerald-400">play_circle</span>
                        <h3 className="text-sm font-semibold text-white">
                          Replay Cinemático: {activeSample.className} ({activeSample.classGloss})
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewOpen(false);
                          setActiveSample(null);
                        }}
                        className="text-neutral-400 hover:text-white material-symbols-outlined text-lg"
                      >
                        close
                      </button>
                    </div>

                    <LibrasSamplePlayer
                      frames={activeSample.frames}
                      durationMs={activeSample.metadata.durationMs}
                    />

                    <LibrasQualityBadge metrics={activeSample.qualityMetrics} />

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
                      <button
                        type="button"
                        onClick={() => handleDeleteSample(activeSample.id)}
                        className="px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 text-xs font-medium transition-colors"
                      >
                        Excluir Amostra
                      </button>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            handleUpdateStatus(activeSample.id, 'rejected');
                            setPreviewOpen(false);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 text-xs font-semibold transition-colors"
                        >
                          Marcar como Rejeitada
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            handleUpdateStatus(activeSample.id, 'approved');
                            setPreviewOpen(false);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-neutral-950 text-xs font-bold transition-colors"
                        >
                          Aprovar Amostra
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Tabela de Amostras */}
              {loadingSamples ? (
                <div className="py-12 flex justify-center text-xs text-neutral-400">
                  Carregando amostras do dataset...
                </div>
              ) : filteredSamples.length === 0 ? (
                <div className="py-12 text-center text-xs text-neutral-400 border border-dashed border-white/10 rounded-2xl">
                  Nenhuma amostra encontrada com os filtros aplicados.
                </div>
              ) : (
                <div className="bg-neutral-900/60 border border-white/10 rounded-2xl overflow-hidden shadow-xl">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs text-neutral-300">
                      <thead className="bg-neutral-950 text-[11px] text-neutral-400 uppercase tracking-wider border-b border-white/10">
                        <tr>
                          <th className="py-3 px-4">Sinal / Classe</th>
                          <th className="py-3 px-4">Voluntário</th>
                          <th className="py-3 px-4">Frames / Duração</th>
                          <th className="py-3 px-4">Qualidade</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4">Data</th>
                          <th className="py-3 px-4 text-right">Ações</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {filteredSamples.map((sample) => (
                          <tr key={sample.id} className="hover:bg-white/[0.02] transition-colors">
                            <td className="py-3 px-4">
                              <div className="font-semibold text-white">{sample.className}</div>
                              <div className="text-[10px] text-neutral-400 font-mono">
                                {sample.classGloss}
                              </div>
                            </td>
                            <td className="py-3 px-4 font-mono text-emerald-400">
                              {sample.participant?.pseudonymId || 'VOL-???'}
                            </td>
                            <td className="py-3 px-4 font-mono">
                              {sample.metadata.frameCount} frames (
                              {(sample.metadata.durationMs / 1000).toFixed(1)}s)
                            </td>
                            <td className="py-3 px-4">
                              <LibrasQualityBadge metrics={sample.qualityMetrics} compact />
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                  sample.reviewStatus === 'approved'
                                    ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                                    : sample.reviewStatus === 'rejected'
                                    ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                                    : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                                }`}
                              >
                                {sample.reviewStatus === 'approved'
                                  ? 'Aprovada'
                                  : sample.reviewStatus === 'rejected'
                                  ? 'Rejeitada'
                                  : 'Pendente'}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-neutral-400 text-[11px]">
                              {new Date(sample.metadata.createdAt).toLocaleDateString('pt-BR', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </td>
                            <td className="py-3 px-4 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveSample(sample);
                                    setPreviewOpen(true);
                                  }}
                                  className="p-1 rounded hover:bg-neutral-800 text-neutral-300 hover:text-white"
                                  title="Ver Replay dos Landmarks"
                                >
                                  <span className="material-symbols-outlined text-sm">
                                    play_circle
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUpdateStatus(
                                      sample.id,
                                      sample.reviewStatus === 'approved' ? 'pending' : 'approved'
                                    )
                                  }
                                  className="p-1 rounded hover:bg-neutral-800 text-emerald-400"
                                  title="Alternar Aprovação"
                                >
                                  <span className="material-symbols-outlined text-sm">
                                    {sample.reviewStatus === 'approved' ? 'undo' : 'check'}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSample(sample.id)}
                                  className="p-1 rounded hover:bg-neutral-800 text-rose-400"
                                  title="Excluir"
                                >
                                  <span className="material-symbols-outlined text-sm">delete</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ═══════════════════════════════════════════════════════════════════
              ABA 3: CLASSES DE SINAIS (CADASTRO E REVISÃO LINGUÍSTICA)
             ═══════════════════════════════════════════════════════════════════ */}
          {activeTab === 'classes' && (
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    Catálogo de Classes de Libras
                  </h3>
                  <p className="text-xs text-neutral-400">
                    Sinais mapeados com parâmetros linguísticos (CM, PA, M, O, ENM).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingClass(null);
                    setClassModalOpen(true);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-neutral-950 font-bold text-xs flex items-center gap-1 transition-colors"
                >
                  <span className="material-symbols-outlined text-sm">add</span>
                  Nova Classe
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {classes.map((cls) => (
                  <div
                    key={cls.id}
                    className="p-4 rounded-2xl bg-neutral-900/80 border border-white/10 flex flex-col justify-between gap-3 shadow-lg hover:border-emerald-500/20 transition-colors"
                  >
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold text-white">{cls.name}</span>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                            cls.validationStatus === 'validated'
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                              : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                          }`}
                        >
                          {cls.validationStatus === 'validated' ? 'Validado' : 'Em Revisão'}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono text-emerald-400">{cls.gloss}</span>
                      <p className="text-xs text-neutral-300 leading-relaxed">{cls.description}</p>
                    </div>

                    <div className="pt-2 border-t border-white/5 flex flex-col gap-1 text-[11px] text-neutral-400">
                      <div>
                        <strong>CM:</strong> {cls.linguisticNotes.configurationHand}
                      </div>
                      <div>
                        <strong>PA:</strong> {cls.linguisticNotes.articulationPoint}
                      </div>
                      <div>
                        <strong>M:</strong> {cls.linguisticNotes.movement}
                      </div>
                      <div className="pt-1 text-[10px] text-neutral-500">
                        Validador: {cls.validatedBy}
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingClass(cls);
                          setClassModalOpen(true);
                        }}
                        className="text-xs text-neutral-400 hover:text-white font-medium"
                      >
                        Editar Parâmetros
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </main>

        {/* Modal de Consentimento */}
        <LibrasConsentModal
          isOpen={consentModalOpen}
          currentParticipant={participant}
          onSave={handleSaveParticipant}
          onClose={() => setConsentModalOpen(false)}
        />

        {/* Modal de Cadastro/Edição de Classes */}
        <LibrasClassModal
          isOpen={classModalOpen}
          initialClass={editingClass}
          onSave={handleSaveClass}
          onClose={() => {
            setClassModalOpen(false);
            setEditingClass(null);
          }}
        />
      </div>
    </PageTransition>
  );
}
