'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { TemporalFrame, Point3D } from '@/lib/libras-lab/types';

interface LibrasSamplePlayerProps {
  frames: TemporalFrame[];
  durationMs: number;
  width?: number;
  height?: number;
  autoPlay?: boolean;
}

const HAND_CONNECTIONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],       // Polegar
  [0, 5], [5, 6], [6, 7], [7, 8],       // Indicador
  [0, 9], [9, 10], [10, 11], [11, 12],  // Médio
  [0, 13], [13, 14], [14, 15], [15, 16],// Anelar
  [0, 17], [17, 18], [18, 19], [19, 20],// Mínimo
  [5, 9], [9, 13], [13, 17],            // Palma transversal
];

export default function LibrasSamplePlayer({
  frames,
  durationMs,
  width = 480,
  height = 360,
  autoPlay = true,
}: LibrasSamplePlayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [currentFrameIndex, setCurrentFrameIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(autoPlay);
  const [playbackSpeed, setPlaybackSpeed] = useState<0.5 | 1 | 1.5>(1);
  const [viewMode, setViewMode] = useState<'raw' | 'normalized'>('raw');
  const [showTrails, setShowTrails] = useState(true);

  const animTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  const currentFrame = frames[currentFrameIndex] || null;

  // Renderiza frame no Canvas
  const drawFrame = useCallback(
    (frameIdx: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const w = canvas.width;
      const h = canvas.height;

      // Fundo escuro com grid sutil
      ctx.fillStyle = '#0a0a0f';
      ctx.fillRect(0, 0, w, h);

      // Grid sutil
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
      ctx.lineWidth = 1;
      const step = 40;
      for (let x = 0; x < w; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y < h; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      if (frames.length === 0) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
        ctx.font = '13px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Nenhum frame para exibir', w / 2, h / 2);
        return;
      }

      const frame = frames[frameIdx];
      if (!frame || !frame.hands || frame.hands.length === 0) {
        ctx.fillStyle = 'rgba(251, 191, 36, 0.7)';
        ctx.font = '12px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('⚠️ Nenhuma mão detectada neste frame', w / 2, h / 2);
        return;
      }

      // Rastro / Trajectory Trail dos dedos indicadores nos últimos 5 frames
      if (showTrails && frameIdx > 0) {
        const trailStart = Math.max(0, frameIdx - 6);
        for (let t = trailStart; t < frameIdx; t++) {
          const pastFrame = frames[t];
          if (!pastFrame) continue;
          const alpha = 0.15 + ((t - trailStart) / (frameIdx - trailStart)) * 0.35;

          for (const hand of pastFrame.hands) {
            const isLeft = hand.handedness === 'Left';
            const color = isLeft
              ? `rgba(56, 189, 248, ${alpha})`
              : `rgba(52, 211, 153, ${alpha})`;

            // Dedo indicador (8) e polegar (4)
            const tip = viewMode === 'raw' ? hand.rawLandmarks[8] : hand.normalizedLandmarks[8];
            if (tip) {
              const px = viewMode === 'raw' ? tip.x * w : w / 2 + tip.x * (w * 0.3);
              const py = viewMode === 'raw' ? tip.y * h : h / 2 + tip.y * (h * 0.3);

              ctx.beginPath();
              ctx.arc(px, py, 3, 0, Math.PI * 2);
              ctx.fillStyle = color;
              ctx.fill();
            }
          }
        }
      }

      // Desenha as mãos do frame atual
      for (const hand of frame.hands) {
        const isLeft = hand.handedness === 'Left';
        const colorStroke = isLeft
          ? 'rgba(56, 189, 248, 0.95)' // Sky
          : 'rgba(52, 211, 153, 0.95)'; // Emerald
        const colorJoint = isLeft ? '#bae6fd' : '#a7f3d0';

        const lms = viewMode === 'raw' ? hand.rawLandmarks : hand.normalizedLandmarks;
        if (!lms || lms.length < 21) continue;

        // Função de mapeamento de coordenadas (raw vs wrist-normalized)
        const mapPt = (pt: Point3D) => {
          if (viewMode === 'raw') {
            return { x: pt.x * w, y: pt.y * h };
          }
          // Modo normalizado (centralizado no canvas e ampliado)
          return {
            x: w / 2 + (isLeft ? -w * 0.22 : w * 0.22) + pt.x * (w * 0.35),
            y: h / 2 + pt.y * (h * 0.35),
          };
        };

        // Conexões ósseas
        ctx.strokeStyle = colorStroke;
        ctx.lineWidth = 2.8;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        for (const [a, b] of HAND_CONNECTIONS) {
          const ptA = lms[a];
          const ptB = lms[b];
          if (ptA && ptB) {
            const p1 = mapPt(ptA);
            const p2 = mapPt(ptB);
            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.stroke();
          }
        }

        // Articulações
        for (let j = 0; j < lms.length; j++) {
          const pt = lms[j];
          const mapped = mapPt(pt);
          const isTip = j === 4 || j === 8 || j === 12 || j === 16 || j === 20;
          const isWrist = j === 0;

          ctx.beginPath();
          ctx.arc(
            mapped.x,
            mapped.y,
            isWrist ? 6 : isTip ? 4.5 : 3,
            0,
            Math.PI * 2
          );
          ctx.fillStyle = isWrist ? '#ffffff' : colorJoint;
          ctx.shadowColor = colorStroke;
          ctx.shadowBlur = 4;
          ctx.fill();
          ctx.shadowBlur = 0;
        }
      }
    },
    [frames, viewMode, showTrails]
  );

  // Efeito de reprodução frame a frame
  useEffect(() => {
    if (frames.length === 0) return;

    drawFrame(currentFrameIndex);

    if (!isPlaying) {
      if (animTimerRef.current) clearTimeout(animTimerRef.current);
      return;
    }

    const nextIndex = (currentFrameIndex + 1) % frames.length;
    const currentFrameTime = frames[currentFrameIndex]?.relativeTimestampMs ?? 0;
    const nextFrameTime = frames[nextIndex]?.relativeTimestampMs ?? currentFrameTime + 33;
    
    // Intervalo respeitando o timestamp relativo real gravado
    let delay = Math.abs(nextFrameTime - currentFrameTime);
    if (delay <= 0 || delay > 150) delay = 33; // Fallback ~30fps
    delay = Math.round(delay / playbackSpeed);

    animTimerRef.current = setTimeout(() => {
      if (isPlayingRef.current) {
        setCurrentFrameIndex(nextIndex);
      }
    }, delay);

    return () => {
      if (animTimerRef.current) clearTimeout(animTimerRef.current);
    };
  }, [isPlaying, currentFrameIndex, frames, playbackSpeed, drawFrame]);

  const togglePlay = () => {
    setIsPlaying((prev) => !prev);
  };

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const idx = Number(e.target.value);
    setCurrentFrameIndex(idx);
    setIsPlaying(false);
  };

  return (
    <div className="w-full bg-neutral-900/90 border border-white/10 rounded-2xl overflow-hidden shadow-xl flex flex-col">
      {/* Visualizador Canvas */}
      <div className="relative w-full aspect-[4/3] bg-neutral-950 flex items-center justify-center">
        <canvas
          ref={canvasRef}
          width={width}
          height={height}
          className="w-full h-full object-contain"
        />

        {/* Overlay informativo do frame */}
        <div className="absolute top-2 left-2 right-2 flex items-center justify-between text-[11px] pointer-events-none">
          <div className="px-2 py-0.5 rounded bg-black/60 border border-white/10 text-neutral-300 font-mono backdrop-blur-sm">
            Frame: {currentFrameIndex + 1}/{frames.length}
          </div>
          <div className="px-2 py-0.5 rounded bg-black/60 border border-white/10 text-neutral-300 font-mono backdrop-blur-sm">
            {currentFrame ? `${currentFrame.relativeTimestampMs} ms` : '0 ms'}
          </div>
        </div>

        {/* View Mode Tag */}
        <div className="absolute bottom-2 left-2 flex items-center gap-1.5 text-[10px]">
          <span className="px-2 py-0.5 rounded-full bg-neutral-800/80 text-neutral-300 border border-white/5 backdrop-blur-sm">
            Modo: {viewMode === 'raw' ? 'Coordenadas Câmera' : 'Invariante ao Pulso'}
          </span>
        </div>
      </div>

      {/* Controles de Reprodução e Timeline */}
      <div className="p-3 bg-neutral-900 flex flex-col gap-2.5 border-t border-white/5">
        {/* Scrubber Slider */}
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-neutral-400 font-mono w-10 text-right">
            {currentFrame ? `${(currentFrame.relativeTimestampMs / 1000).toFixed(2)}s` : '0.00s'}
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(0, frames.length - 1)}
            value={currentFrameIndex}
            onChange={handleSliderChange}
            className="flex-1 h-1.5 bg-neutral-700 rounded-lg appearance-none cursor-pointer accent-emerald-400"
          />
          <span className="text-[11px] text-neutral-400 font-mono w-10">
            {(durationMs / 1000).toFixed(2)}s
          </span>
        </div>

        {/* Ações e Alternadores */}
        <div className="flex items-center justify-between flex-wrap gap-2 pt-1">
          <div className="flex items-center gap-2">
            {/* Play/Pause Button */}
            <button
              type="button"
              onClick={togglePlay}
              className="px-3 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-xs font-medium flex items-center gap-1 transition-colors"
            >
              <span className="material-symbols-outlined text-sm leading-none">
                {isPlaying ? 'pause' : 'play_arrow'}
              </span>
              {isPlaying ? 'Pausar' : 'Reproduzir'}
            </button>

            {/* Velocidade de Playback */}
            <div className="flex items-center bg-neutral-800/80 rounded-lg p-0.5 border border-white/10 text-[10px]">
              {([0.5, 1, 1.5] as const).map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => setPlaybackSpeed(spd)}
                  className={`px-2 py-0.5 rounded transition-colors ${
                    playbackSpeed === spd
                      ? 'bg-emerald-500 text-neutral-950 font-bold'
                      : 'text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Alternar Rastro de Movimento */}
            <button
              type="button"
              onClick={() => setShowTrails((p) => !p)}
              className={`px-2 py-1 rounded text-[11px] border transition-colors ${
                showTrails
                  ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                  : 'bg-neutral-800 text-neutral-400 border-white/5'
              }`}
            >
              Rastro 3D: {showTrails ? 'Ativo' : 'Inativo'}
            </button>

            {/* Alternar Visualização Normalizada vs Raw */}
            <button
              type="button"
              onClick={() => setViewMode((m) => (m === 'raw' ? 'normalized' : 'raw'))}
              className={`px-2 py-1 rounded text-[11px] border transition-colors ${
                viewMode === 'normalized'
                  ? 'bg-purple-500/20 text-purple-300 border-purple-500/40'
                  : 'bg-neutral-800 text-neutral-400 border-white/5'
              }`}
              title="Exibir coordenadas normalizadas invariantes ao pulso"
            >
              {viewMode === 'raw' ? 'Ver Normalizado' : 'Ver Câmera'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
