'use client';

import React, { useEffect, useRef, useState, useCallback, useLayoutEffect } from 'react';
import { TemporalFrame, HandLandmarkPoint, Handedness } from '@/lib/libras-lab/types';
import { normalizeHandLandmarks } from '@/lib/libras-lab/normalization';

interface LibrasLabCameraProps {
  isRecording: boolean;
  onFrameCaptured?: (frame: TemporalFrame) => void;
  onRecordingComplete?: (frames: TemporalFrame[], durationMs: number) => void;
  onCameraStatusChange?: (status: {
    active: boolean;
    handsCount: number;
    detectedHands: string[];
    fps: number;
  }) => void;
  onError?: (err: string) => void;
}

const HAND_CONNECTIONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [0, 9], [9, 10], [10, 11], [11, 12],
  [0, 13], [13, 14], [14, 15], [15, 16],
  [0, 17], [17, 18], [18, 19], [19, 20],
  [5, 9], [9, 13], [13, 17],
];

// Singleton do modelo — compartilhado entre re-renders, nunca recarregado
let recognizerSingleton: any = null;
let recognizerPromise: Promise<any> | null = null;

async function getMediaPipeRecognizer() {
  if (recognizerSingleton) return recognizerSingleton;
  if (recognizerPromise) return recognizerPromise;

  recognizerPromise = (async () => {
    const { GestureRecognizer, FilesetResolver } = await import('@mediapipe/tasks-vision');
    const wasmBase = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
    const vision = await FilesetResolver.forVisionTasks(wasmBase);
    const recognizer = await GestureRecognizer.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath:
          'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task',
        delegate: 'CPU',
      },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    recognizerSingleton = recognizer;
    return recognizer;
  })();

  return recognizerPromise;
}

export default function LibrasLabCamera({
  isRecording,
  onFrameCaptured,
  onRecordingComplete,
  onCameraStatusChange,
  onError,
}: LibrasLabCameraProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animFrameRef = useRef<number | null>(null);

  // Estado da câmera — controlado por refs para não disparar re-renders desnecessários
  const [modelLoading, setModelLoading] = useState(true);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [currentFps, setCurrentFps] = useState(0);
  const [detectedHandsCount, setDetectedHandsCount] = useState(0);
  const [detectedHandSides, setDetectedHandSides] = useState<string[]>([]);

  // ─── TODAS as variáveis mutáveis são refs (não disparam re-renders) ──────────
  const recordedFramesRef = useRef<TemporalFrame[]>([]);
  const recordingStartTimeRef = useRef<number>(0);
  const frameIndexRef = useRef<number>(0);
  const lastProcessTimeRef = useRef<number>(0);
  const fpsCountRef = useRef({ frames: 0, lastCheck: 0 });
  const isRecordingRef = useRef(isRecording); // Ref "espelho" de isRecording
  const facingModeRef = useRef(facingMode);   // Ref "espelho" de facingMode

  // Callbacks em refs — nunca entram em dependências de useEffect
  const onFrameCapturedRef = useRef(onFrameCaptured);
  const onRecordingCompleteRef = useRef(onRecordingComplete);
  const onCameraStatusChangeRef = useRef(onCameraStatusChange);
  const onErrorRef = useRef(onError);

  useLayoutEffect(() => {
    onFrameCapturedRef.current = onFrameCaptured;
    onRecordingCompleteRef.current = onRecordingComplete;
    onCameraStatusChangeRef.current = onCameraStatusChange;
    onErrorRef.current = onError;
  });

  // Mantém a ref espelho de isRecording sincronizada
  // SEM disparar restarts do useEffect principal
  useLayoutEffect(() => {
    isRecordingRef.current = isRecording;

    if (isRecording) {
      // Início da gravação: limpa buffer e inicializa contadores
      recordedFramesRef.current = [];
      recordingStartTimeRef.current = performance.now();
      frameIndexRef.current = 0;
    } else {
      // Fim da gravação: entrega frames coletados ao caller
      const frames = recordedFramesRef.current;
      if (frames.length > 0 && recordingStartTimeRef.current > 0) {
        const totalDuration = Math.max(1, Math.round(
          performance.now() - recordingStartTimeRef.current
        ));
        recordingStartTimeRef.current = 0;
        onRecordingCompleteRef.current?.([...frames], totalDuration);
      }
    }
  }, [isRecording]);

  // ─── CÂMERA + MEDIAPIPE LOOP ─────────────────────────────────────────────────
  // Dependências vazias []: inicia UMA vez, nunca reinicia automaticamente.
  // A troca de câmera é tratada INTERNAMENTE via facingModeRef.
  useEffect(() => {
    let isDestroyed = false;
    let currentStream: MediaStream | null = null;

    const stopCurrentStream = () => {
      if (currentStream) {
        currentStream.getTracks().forEach((t) => { try { t.stop(); } catch { } });
        currentStream = null;
        streamRef.current = null;
      }
    };

    const startCameraAndLoop = async () => {
      try {
        stopCurrentStream();

        if (!navigator.mediaDevices?.getUserMedia) {
          onErrorRef.current?.('Navegador não suporta câmera WebRTC.');
          return;
        }

        // Carrega câmera com facingModeRef (não react state) para evitar re-render
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: facingModeRef.current,
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 30 },
          },
          audio: false,
        });

        if (isDestroyed) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        currentStream = stream;
        streamRef.current = stream;

        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          video.onloadedmetadata = () => {
            video.play().catch(() => {});
          };
        }
      } catch (err: any) {
        if (!isDestroyed) {
          onErrorRef.current?.(err?.message || 'Falha ao acessar câmera.');
        }
      }

      // Carrega o modelo MediaPipe (singleton, sem re-download se já carregado)
      try {
        setModelLoading(true);
        const recognizer = await getMediaPipeRecognizer();
        if (isDestroyed) return;
        setModelLoading(false);

        // Inicializa o counter de FPS com o timestamp atual
        fpsCountRef.current = { frames: 0, lastCheck: performance.now() };

        // ─── RAF LOOP ────────────────────────────────────────────────────────
        const loop = (timestamp: number) => {
          if (isDestroyed) return;

          const video = videoRef.current;
          const canvas = canvasRef.current;

          if (
            video && canvas &&
            video.readyState >= 2 &&
            video.videoWidth > 0 &&
            video.videoHeight > 0 &&
            !video.paused &&
            !video.ended
          ) {
            const elapsed = timestamp - lastProcessTimeRef.current;

            // Throttle a ~25 FPS para estabilidade em hardware variado
            if (elapsed >= 40) {
              lastProcessTimeRef.current = timestamp;

              // ── Cálculo de FPS via ref (não dispara setState a cada frame) ──
              fpsCountRef.current.frames++;
              const now = performance.now();
              if (now - fpsCountRef.current.lastCheck >= 1000) {
                const fps = Math.round(
                  (fpsCountRef.current.frames * 1000) /
                  (now - fpsCountRef.current.lastCheck)
                );
                setCurrentFps(fps); // Atualiza display uma vez por segundo
                fpsCountRef.current.frames = 0;
                fpsCountRef.current.lastCheck = now;
              }

              try {
                const results = recognizer.recognizeForVideo(video, performance.now());

                const ctx = canvas.getContext('2d');
                if (ctx) {
                  canvas.width = video.videoWidth;
                  canvas.height = video.videoHeight;
                  ctx.clearRect(0, 0, canvas.width, canvas.height);
                }

                const rawLandmarksArray = results.landmarks || [];
                const handednessArray = results.handedness || [];
                const detectedSides: string[] = [];
                const frameHandsData: any[] = [];

                for (let i = 0; i < rawLandmarksArray.length; i++) {
                  const lms = rawLandmarksArray[i] as HandLandmarkPoint[];
                  const handednessRaw = handednessArray[i]?.[0]?.categoryName;
                  const handedness: Handedness =
                    handednessRaw === 'Left' || handednessRaw === 'Right'
                      ? handednessRaw : 'Right';
                  const score = handednessArray[i]?.[0]?.score ?? 1.0;

                  detectedSides.push(handedness === 'Left' ? 'Esquerda' : 'Direita');

                  try {
                    const normalized = normalizeHandLandmarks(lms, handedness, score);
                    frameHandsData.push(normalized);
                  } catch { }

                  if (ctx && canvas) {
                    const isLeft = handedness === 'Left';
                    const colorStroke = isLeft
                      ? 'rgba(56, 189, 248, 0.85)'
                      : 'rgba(52, 211, 153, 0.85)';
                    const colorJoint = isLeft ? 'rgba(186, 230, 253, 1)' : 'rgba(167, 243, 208, 1)';

                    ctx.strokeStyle = colorStroke;
                    ctx.lineWidth = 3;
                    ctx.lineCap = 'round';
                    ctx.lineJoin = 'round';

                    for (const [a, b] of HAND_CONNECTIONS) {
                      const ptA = lms[a]; const ptB = lms[b];
                      if (ptA && ptB) {
                        ctx.beginPath();
                        ctx.moveTo(ptA.x * canvas.width, ptA.y * canvas.height);
                        ctx.lineTo(ptB.x * canvas.width, ptB.y * canvas.height);
                        ctx.stroke();
                      }
                    }

                    for (let j = 0; j < lms.length; j++) {
                      const pt = lms[j];
                      ctx.beginPath();
                      ctx.arc(
                        pt.x * canvas.width, pt.y * canvas.height,
                        j === 0 ? 6 : (j === 4 || j === 8 || j === 12 || j === 16 || j === 20) ? 4.5 : 3,
                        0, Math.PI * 2
                      );
                      ctx.fillStyle = j === 0 ? '#ffffff' : colorJoint;
                      ctx.shadowColor = colorStroke;
                      ctx.shadowBlur = 4;
                      ctx.fill();
                      ctx.shadowBlur = 0;
                    }
                  }
                }

                // Atualiza estados de detecção (renderiza badge do heads-up display)
                setDetectedHandsCount(rawLandmarksArray.length);
                setDetectedHandSides(detectedSides);

                onCameraStatusChangeRef.current?.({
                  active: true,
                  handsCount: rawLandmarksArray.length,
                  detectedHands: detectedSides,
                  fps: fpsCountRef.current.frames,
                });

                // ── Grava frame se isRecordingRef (não react state) for true ──
                if (isRecordingRef.current && recordingStartTimeRef.current > 0) {
                  const relativeMs = Math.round(
                    performance.now() - recordingStartTimeRef.current
                  );
                  const frameData: TemporalFrame = {
                    frameIndex: frameIndexRef.current++,
                    relativeTimestampMs: relativeMs,
                    absoluteTimestamp: Date.now(),
                    hands: frameHandsData,
                  };
                  recordedFramesRef.current.push(frameData);
                  onFrameCapturedRef.current?.(frameData);
                }
              } catch {
                // Ignora erros transitórios de frame
              }
            }
          }

          if (!isDestroyed) {
            animFrameRef.current = requestAnimationFrame(loop);
          }
        };

        animFrameRef.current = requestAnimationFrame(loop);
      } catch (err: any) {
        if (!isDestroyed) {
          setModelLoading(false);
          onErrorRef.current?.(err?.message || 'Falha ao carregar MediaPipe.');
        }
      }
    };

    startCameraAndLoop();

    return () => {
      isDestroyed = true;
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
      stopCurrentStream();
    };
  }, []); // <-- Dependências VAZIAS: câmera + loop iniciam UMA VEZ e nunca reiniciam

  // ─── TROCA DE CÂMERA (frontal / traseira) ────────────────────────────────────
  // Reinicia apenas o stream de vídeo, mantendo o loop MediaPipe ativo
  const switchCamera = useCallback(async () => {
    const newMode = facingModeRef.current === 'user' ? 'environment' : 'user';
    facingModeRef.current = newMode;
    setFacingMode(newMode);

    if (!streamRef.current) return;

    // Para o stream atual
    streamRef.current.getTracks().forEach((t) => { try { t.stop(); } catch { } });
    streamRef.current = null;

    // Inicia novo stream com a câmera alternada
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: newMode,
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 30 },
        },
        audio: false,
      });

      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        video.onloadedmetadata = () => { video.play().catch(() => {}); };
      }
    } catch (err: any) {
      onErrorRef.current?.(err?.message || 'Falha ao trocar câmera.');
    }
  }, []);

  return (
    <div className="relative w-full aspect-[4/3] bg-neutral-950 rounded-2xl overflow-hidden border border-white/10 shadow-2xl flex items-center justify-center">
      {/* Video element */}
      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        className={`w-full h-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
      />

      {/* Canvas overlay — esqueletos e landmarks */}
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 w-full h-full pointer-events-none ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
      />

      {/* Loading overlay — aparece somente na carga inicial do modelo */}
      {modelLoading && (
        <div className="absolute inset-0 bg-neutral-950/85 backdrop-blur-sm flex flex-col items-center justify-center gap-3 z-20">
          <div className="w-9 h-9 border-[3px] border-emerald-500/30 border-t-emerald-400 rounded-full animate-spin" />
          <p className="text-xs text-neutral-300 font-medium tracking-wide">
            Inicializando MediaPipe Vision...
          </p>
        </div>
      )}

      {/* Heads-Up Display: Badge de detecção de mãos + FPS + botão de câmera */}
      {!modelLoading && (
        <div className="absolute top-3 left-3 right-3 flex items-center justify-between pointer-events-none z-10">
          <div
            className={`px-2.5 py-1 rounded-full text-xs font-semibold backdrop-blur-md border flex items-center gap-1.5 transition-colors ${
              detectedHandsCount > 0
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                detectedHandsCount > 0 ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
              }`}
            />
            {detectedHandsCount === 0
              ? 'Posicione as mãos no enquadramento'
              : detectedHandsCount === 1
              ? `1 mão — ${detectedHandSides[0] || 'Mão'}`
              : `2 mãos — ${detectedHandSides.join(' + ')}`}
          </div>

          <div className="flex items-center gap-2 pointer-events-auto">
            <div className="px-2 py-0.5 rounded-md bg-neutral-900/70 border border-white/10 text-[11px] font-mono text-neutral-300 backdrop-blur-sm">
              {currentFps} FPS
            </div>
            <button
              type="button"
              onClick={switchCamera}
              className="p-1.5 rounded-full bg-neutral-900/80 hover:bg-neutral-800 text-neutral-300 border border-white/10 backdrop-blur-md transition-colors"
              title="Alternar Câmera"
            >
              <span className="material-symbols-outlined text-sm leading-none">flip_camera_ios</span>
            </button>
          </div>
        </div>
      )}

      {/* Indicador de Gravação Ativa */}
      {isRecording && (
        <div className="absolute bottom-4 left-4 z-10 flex items-center gap-2 px-3 py-1.5 rounded-full bg-red-500/20 border border-red-500/40 backdrop-blur-md text-red-200 text-xs font-medium">
          <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-ping absolute opacity-60" />
          <span className="w-2.5 h-2.5 rounded-full bg-red-500 relative" />
          Gravando sequência temporal...
        </div>
      )}
    </div>
  );
}
