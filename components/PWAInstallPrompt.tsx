'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import Image from 'next/image';
import { motion, AnimatePresence } from 'framer-motion';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const MAX_PROMPTS = 3;
const INTERVAL_MS = 150_000; // 2 minutos e 30 segundos entre aparições
const INITIAL_DELAY_DEFAULT_MS = 15_000;
const INITIAL_DELAY_IOS_MS = 25_000;

const STORAGE_KEYS = {
  dismissCount: 'echomind_pwa_dismiss_count',
  shownCount: 'echomind_pwa_shown_count',
  lastEventAt: 'echomind_pwa_last_event_at',
  installed: 'echomind_pwa_installed',
} as const;

function readStorageInt(key: string): number {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return 0;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignora falhas de armazenamento (ex.: navegação privada restrita)
  }
}

export default function PWAInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showPrompt, setShowPrompt] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [showIOSInstructions, setShowIOSInstructions] = useState(false);

  const deferredPromptRef = useRef<BeforeInstallPromptEvent | null>(null);
  const isIOSRef = useRef(false);
  const showPromptRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearScheduledTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const isPromptBlocked = useCallback((): boolean => {
    if (typeof window === 'undefined') return true;

    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;

    if (isStandalone) return true;

    try {
      if (window.localStorage.getItem(STORAGE_KEYS.installed) === 'true') {
        return true;
      }
    } catch {
      // Ignora erro de leitura
    }

    const dismissCount = readStorageInt(STORAGE_KEYS.dismissCount);
    const shownCount = readStorageInt(STORAGE_KEYS.shownCount);

    return dismissCount >= MAX_PROMPTS || shownCount >= MAX_PROMPTS;
  }, []);

  const scheduleNextAppearance = useCallback(
    (initialDelayMs: number) => {
      clearScheduledTimer();
      if (isPromptBlocked()) return;

      const lastEventAt = readStorageInt(STORAGE_KEYS.lastEventAt);
      const shownCount = readStorageInt(STORAGE_KEYS.shownCount);
      const dismissCount = readStorageInt(STORAGE_KEYS.dismissCount);
      const hasHistory = lastEventAt > 0 || shownCount > 0 || dismissCount > 0;

      let waitMs = initialDelayMs;
      if (hasHistory && lastEventAt > 0) {
        const remainingCooldown = Math.max(0, INTERVAL_MS - (Date.now() - lastEventAt));
        waitMs = Math.max(initialDelayMs, remainingCooldown);
      }

      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        if (showPromptRef.current || isPromptBlocked()) return;
        if (!isIOSRef.current && !deferredPromptRef.current) return;

        const nextShown = readStorageInt(STORAGE_KEYS.shownCount) + 1;
        writeStorage(STORAGE_KEYS.shownCount, String(nextShown));
        writeStorage(STORAGE_KEYS.lastEventAt, String(Date.now()));

        if (isIOSRef.current) {
          setIsIOS(true);
        }
        showPromptRef.current = true;
        setShowPrompt(true);
      }, waitMs);
    },
    [clearScheduledTimer, isPromptBlocked]
  );

  useEffect(() => {
    if (isPromptBlocked()) return;

    const handleAppInstalled = () => {
      clearScheduledTimer();
      writeStorage(STORAGE_KEYS.installed, 'true');
      showPromptRef.current = false;
      setShowPrompt(false);
      setShowIOSInstructions(false);
      deferredPromptRef.current = null;
      setDeferredPrompt(null);
    };

    window.addEventListener('appinstalled', handleAppInstalled);

    // Detecção iOS Safari
    const ua = window.navigator.userAgent.toLowerCase();
    const isIOSDevice = /iphone|ipad|ipod/.test(ua) && !(window as unknown as { MSStream?: unknown }).MSStream;
    const isSafari = /safari/.test(ua) && !/chrome|crios|fxios/.test(ua);

    if (isIOSDevice && isSafari) {
      isIOSRef.current = true;
      scheduleNextAppearance(INITIAL_DELAY_IOS_MS);
      return () => {
        clearScheduledTimer();
        window.removeEventListener('appinstalled', handleAppInstalled);
      };
    }

    // Detecção Chromium / Android / Desktop (beforeinstallprompt)
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      if (isPromptBlocked()) return;
      const installEvent = e as BeforeInstallPromptEvent;
      deferredPromptRef.current = installEvent;
      setDeferredPrompt(installEvent);
      scheduleNextAppearance(INITIAL_DELAY_DEFAULT_MS);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);

    return () => {
      clearScheduledTimer();
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, [clearScheduledTimer, isPromptBlocked, scheduleNextAppearance]);

  const handleDismiss = useCallback(() => {
    showPromptRef.current = false;
    setShowPrompt(false);
    setShowIOSInstructions(false);

    const nextDismissCount = readStorageInt(STORAGE_KEYS.dismissCount) + 1;
    writeStorage(STORAGE_KEYS.dismissCount, String(nextDismissCount));
    writeStorage(STORAGE_KEYS.lastEventAt, String(Date.now()));

    if (nextDismissCount < MAX_PROMPTS && readStorageInt(STORAGE_KEYS.shownCount) < MAX_PROMPTS) {
      scheduleNextAppearance(INTERVAL_MS);
    } else {
      clearScheduledTimer();
    }
  }, [clearScheduledTimer, scheduleNextAppearance]);

  const handleInstallClick = async () => {
    if (isIOS) {
      setShowIOSInstructions(true);
      return;
    }

    const promptEvent = deferredPrompt ?? deferredPromptRef.current;
    if (!promptEvent) return;

    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      deferredPromptRef.current = null;
      setDeferredPrompt(null);

      if (choice.outcome === 'accepted') {
        writeStorage(STORAGE_KEYS.installed, 'true');
        showPromptRef.current = false;
        setShowPrompt(false);
        clearScheduledTimer();
      } else {
        handleDismiss();
      }
    } catch (err) {
      console.warn('[PWA] Erro na instalação:', err);
    }
  };

  return (
    <AnimatePresence>
      {showPrompt && (
        <motion.aside
          initial={{ opacity: 0, y: 50 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 50 }}
          transition={{ duration: 0.3 }}
          aria-label="Sugestão de instalação do aplicativo"
          className="fixed bottom-20 md:bottom-6 left-4 right-4 md:left-auto md:right-6 md:max-w-md z-40"
        >
          <div className="aetheric-glass rounded-2xl p-4 md:p-5 border border-secondary/30 shadow-[0_12px_40px_rgba(0,0,0,0.5)]">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl overflow-hidden bg-surface-container-high flex-shrink-0 border border-white/10 flex items-center justify-center p-1">
                <Image src="/echomind-logo.png" alt="EchoMind" width={40} height={40} className="w-full h-full object-contain" />
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-xs font-semibold text-secondary uppercase tracking-wider">
                    Aplicativo PWA
                  </span>
                  <button
                    onClick={handleDismiss}
                    className="text-on-surface-variant hover:text-on-surface p-1 text-sm rounded-lg"
                    aria-label="Fechar aviso de instalação"
                  >
                    <span className="material-symbols-outlined text-base">close</span>
                  </button>
                </div>

                <p className="text-xs text-on-surface-variant leading-snug mb-3">
                  Instale o EchoMind no seu dispositivo para acessar mais rapidamente.
                </p>

                {showIOSInstructions ? (
                  <div className="bg-surface-container/60 rounded-xl p-3 border border-white/5 text-[11px] text-on-surface-variant space-y-1 mb-2">
                    <p className="font-semibold text-on-surface flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-sm text-secondary">ios_share</span>
                      Como instalar no iPhone:
                    </p>
                    <p>1. Toque no botão de <strong>Compartilhar</strong> na barra do Safari.</p>
                    <p>2. Role para baixo e selecione <strong>Adicionar à Tela de Início</strong>.</p>
                  </div>
                ) : null}

                <div className="flex items-center gap-2">
                  <button
                    onClick={handleInstallClick}
                    className="flex-1 py-2 px-3 bg-secondary/15 hover:bg-secondary/25 border border-secondary/40 text-secondary text-xs font-semibold rounded-xl tracking-wide uppercase transition-all active:scale-95 text-center flex items-center justify-center gap-1.5 min-h-[38px]"
                  >
                    <span className="material-symbols-outlined text-sm">download</span>
                    Instalar EchoMind
                  </button>
                  <button
                    onClick={handleDismiss}
                    className="py-2 px-3 text-on-surface-variant/70 hover:text-on-surface text-xs rounded-xl transition-colors min-h-[38px]"
                  >
                    Agora não
                  </button>
                </div>
              </div>
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
