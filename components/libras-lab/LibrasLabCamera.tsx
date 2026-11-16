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

// Conexões esqueléticas do MediaPipe Hand
const HAND_CONNECTIONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],       // Polegar
  [0, 5], [5, 6], [6, 7], [7, 8],       // Indicador
  [0, 9], [9, 10], [10, 11], [11, 12],  // Médio
  [0, 13], [13, 14], [14, 15], [15, 16],// Anelar
  [0, 17], [17, 18], [18, 19], [19, 20],// Mínimo
  [5, 9], [9, 13], [13, 17],            // Palma transversal
];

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

  const [cameraActive, setCameraActive] = useState(false);
  const [modelLoading, setModelLoading] = useState(true);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [currentFps, setCurrentFps] = useState(0);
  const [detectedHandsCount, setDetectedHandsCount] = useState(0);
  const [detectedHandSides, setDetectedHandSides] = useState<string[]>([]);

  // Gravação temporal
  const recordedFramesRef = useRef<TemporalFrame[]>([]);
  const recordingStartTimeRef = useRef<number>(0);
  const frameIndexRef = useRef<number>(0);
  const lastProcessTimeRef = useRef<number>(0);
  const fpsCountRef = useRef({ frames: 0, lastCheck: performance.now() });

  // Callbacks atualizados sem disparar useEffect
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

  // Interrompe streams ao desmontar
  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  // Inicia câmera
  const startCamera = useCallback(async () => {
    try {
      stopStream();

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Navegador não possui suporte para câmera WebRTC.');
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode,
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
        await video.play();
      }

      setCameraActive(true);
    } catch (err: any) {
      const msg = err?.message || 'Falha ao iniciar acesso à câmera.';
      onErrorRef.current?.(msg);
      setCameraActive(false);
    }
  }, [facingMode, stopStream]);

  // Transição de início/fim de gravação
  useEffect(() => {
    if (isRecording) {
      recordedFramesRef.current = [];
      recordingStartTimeRef.current = performance.now();
      frameIndexRef.current = 0;
    } else {
      if (recordedFramesRef.current.length > 0) {
        const totalDuration =
          performance.now() - recordingStartTimeRef.current;
        onRecordingCompleteRef.current?.(
          [...recordedFramesRef.current],
          Math.max(1, Math.round(totalDuration))
        );
      }
    }
  }, [isRecording]);

  // Loop de inferência MediaPipe e Desenho do Esqueleto
  useEffect(() => {
    let isDestroyed = false;

    const startDetectionLoop = async () => {
      try {
        setModelLoading(true);
        const recognizer = await getMediaPipeRecognizer();
        if (isDestroyed) return;
        setModelLoading(false);

        const loop = (timestamp: number) => {
          if (isDestroyed) return;

          const video = videoRef.current;
          const canvas = canvasRef.current;

          if (
            video &&
            canvas &&
            video.readyState >= 2 &&
            video.videoWidth > 0 &&
            video.videoHeight > 0 &&
            !video.paused &&
            !video.ended
          ) {
            const elapsed = timestamp - lastProcessTimeRef.current;

            // Limita a ~30 fps para estabilidade no dispositivo
            if (elapsed >= 32) {
              lastProcessTimeRef.current = timestamp;

              // FPS calculation
              fpsCountRef.current.frames++;
              const now = performance.now();
              if (now - fpsCountRef.current.lastCheck >= 1000) {
                const fps = Math.round(
                  (fpsCountRef.current.frames * 1000) / (now - fpsCountRef.current.lastCheck)
                );
                setCurrentFps(fps);
                fpsCountRef.current.frames = 0;
                fpsCountRef.current.lastCheck = now;
              }

              // Executa MediaPipe GestureRecognizer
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

                setDetectedHandsCount(rawLandmarksArray.length);

                for (let i = 0; i < rawLandmarksArray.length; i++) {
                  const lms = rawLandmarksArray[i] as HandLandmarkPoint[];
                  const handednessRaw = handednessArray[i]?.[0]?.categoryName;
                  const handedness: Handedness =
                    handednessRaw === 'Left' || handednessRaw === 'Right'
                      ? handednessRaw
                      : 'Right';
                  const score = handednessArray[i]?.[0]?.score ?? 1.0;

                  detectedSides.push(handedness === 'Left' ? 'Esquerda' : 'Direita');

                  // Normalização matemática
                  try {
                    const normalized = normalizeHandLandmarks(lms, handedness, score);
                    frameHandsData.push(normalized);
                  } catch (e) {
                    // Ignore landmark parsing error
                  }

                  // Desenha esqueleto no Canvas
                  if (ctx && canvas) {
                    const isLeft = handedness === 'Left';
                    const colorStroke = isLeft
                      ? 'rgba(56, 189, 248, 0.85)' // Sky blue para mão esquerda
                      : 'rgba(52, 211, 153, 0.85)'; // Emerald green para mão direita
                    const colorJoint = isLeft
                      ? 'rgba(186, 230, 253, 1)'
                      : 'rgba(167, 243, 208, 1)';

                    ctx.strokeStyle = colorStroke;
                    ctx.lineWidth = 3;
                    ctx.lineCap = 'round';
                    ctx.lineJoin = 'round';

                    // Linhas dos ossos
                    for (const [a, b] of HAND_CONNECTIONS) {
                      const ptA = lms[a];
                      const ptB = lms[b];
                      if (ptA && ptB) {
                        ctx.beginPath();
                        ctx.moveTo(ptA.x * canvas.width, ptA.y * canvas.height);
                        ctx.lineTo(ptB.x * canvas.width, ptB.y * canvas.height);
                        ctx.stroke();
                      }
                    }

                    // Articulações
                    for (let j = 0; j < lms.length; j++) {
                      const pt = lms[j];
                      ctx.beginPath();
                      ctx.arc(
                        pt.x * canvas.width,
                        pt.y * canvas.height,
                        j === 0 ? 6 : j === 4 || j === 8 || j === 12 || j === 16 || j === 20 ? 4.5 : 3,
                        0,
                        Math.PI * 2
                      );
                      ctx.fillStyle = j === 0 ? '#ffffff' : colorJoint;
                      ctx.shadowColor = colorStroke;
                      ctx.shadowBlur = 4;
                      ctx.fill();
                      ctx.shadowBlur = 0;
                    }
                  }
                }

                setDetectedHandSides(detectedSides);

                onCameraStatusChangeRef.current?.({
                  active: true,
                  handsCount: rawLandmarksArray.length,
                  detectedHands: detectedSides,
                  fps: currentFps,
                });

                // Se gravação ativa, adiciona frame ao buffer temporal
                if (isRecording && recordingStartTimeRef.current > 0) {
                  const nowRelative = performance.now() - recordingStartTimeRef.current;
                  const frameData: TemporalFrame = {
                    frameIndex: frameIndexRef.current++,
                    relativeTimestampMs: Math.round(nowRelative),
                    absoluteTimestamp: Date.now(),
                    hands: frameHandsData,
                  };

                  recordedFramesRef.current.push(frameData);
                  onFrameCapturedRef.current?.(frameData);
                }
              } catch (inferenceErr: any) {
                // Ignore transient frame error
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

    startCamera();
    startDetectionLoop();

    return () => {
      isDestroyed = true;
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
      stopStream();
    };
  }, [startCamera, stopStream, isRecording, currentFps]);

  const toggleFacingMode = () => {
    setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'));
  };

  return (
    <div className="relative w-full aspect-[4/3] bg-neutral-950 rounded-2xl overflow-hidden border border-white/10 shadow-2xl flex items-center justify-center">
      {/* Video element */}
      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        className={`w-full h-full object-cover ${
          facingMode === 'user' ? 'scale-x-[-1]' : ''
        }`}
      />

      {/* Canvas overlay para esqueletos e landmarks */}
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 w-full h-full pointer-events-none ${
          facingMode === 'user' ? 'scale-x-[-1]' : ''
        }`}
      />

      {/* Loading Overlay */}
      {modelLoading && (
        <div className="absolute inset-0 bg-neutral-950/80 backdrop-blur-md flex flex-col items-center justify-center gap-3 z-20">
          <div className="w-9 h-9 border-3 border-emerald-500/30 border-t-emerald-400 rounded-full animate-spin" />
          <p className="text-xs text-neutral-300 font-medium tracking-wide">
            Inicializando MediaPipe Vision...
          </p>
        </div>
      )}

      {/* Top Status Bar Over Video */}
      <div className="absolute top-3 left-3 right-3 flex items-center justify-between pointer-events-none z-10">
        <div className="flex items-center gap-2">
          {/* Hand Detection Badge */}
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
              ? `1 mão detectada (${detectedHandSides[0] || 'Mão'})`
              : `2 mãos detectadas (${detectedHandSides.join(' + ')})`}
          </div>
        </div>

        <div className="flex items-center gap-2 pointer-events-auto">
          {/* FPS Badge */}
          <div className="px-2 py-0.5 rounded-md bg-neutral-900/70 border border-white/10 text-[11px] font-mono text-neutral-300 backdrop-blur-sm">
            {currentFps} FPS
          </div>

          {/* Camera switcher button */}
          <button
            type="button"
            onClick={toggleFacingMode}
            className="p-1.5 rounded-full bg-neutral-900/80 hover:bg-neutral-800 text-neutral-300 border border-white/10 backdrop-blur-md transition-colors text-xs"
            title="Alternar Câmera"
          >
            <span className="material-symbols-outlined text-sm leading-none">flip_camera_ios</span>
          </button>
        </div>
      </div>

      {/* Recording indicator badge */}
      {isRecording && (
        <div className="absolute bottom-4 left-4 z-10 flex items-center gap-2 px-3 py-1.5 rounded-full bg-red-500/20 border border-red-500/40 backdrop-blur-md text-red-200 text-xs font-medium animate-pulse">
          <span className="w-2.5 h-2.5 rounded-full bg-red-500 shadow-[0_0_8px_#ef4444]" />
          Gravando sequência temporal...
        </div>
      )}
    </div>
  );
}
