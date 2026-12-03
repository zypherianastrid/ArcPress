import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppStore } from '@/stores/useAppStore';

export type TransitionPhase = 'entering' | 'entered' | 'exiting' | 'exited';

export function useReducedMotion(): boolean {
  const userReducedMotion = useAppStore((s) => s.reducedMotion);
  const [osReducedMotion, setOsReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent) => {
      setOsReducedMotion(event.matches);
    };
    setOsReducedMotion(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return userReducedMotion || osReducedMotion;
}

export interface TransitionStateResult {
  mounted: boolean;
  phase: TransitionPhase;
  onAnimationEnd: (event?: React.AnimationEvent<HTMLElement>) => void;
}

/**
 * Keeps an element mounted during its exit animation and unmounts cleanly once finished.
 * Respects reduced-motion by completing transitions immediately without waiting on animation events.
 */
export function useTransitionState(open: boolean, fallbackMs = 220): TransitionStateResult {
  const reducedMotion = useReducedMotion();
  const [mounted, setMounted] = useState<boolean>(open);
  const [phase, setPhase] = useState<TransitionPhase>(open ? 'entered' : 'exited');
  // [OPTIMASI-08] Track mounted in a ref so toggling mounted does not re-trigger the effect/timer
  const mountedRef = useRef<boolean>(mounted);
  mountedRef.current = mounted;
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    clearTimer();

    if (open) {
      setMounted(true);
      if (reducedMotion) {
        setPhase('entered');
        return;
      }
      setPhase('entering');
      timerRef.current = window.setTimeout(() => {
        setPhase('entered');
      }, fallbackMs);
      return clearTimer;
    }

    if (!mountedRef.current) {
      setPhase('exited');
      return;
    }

    if (reducedMotion) {
      setPhase('exited');
      setMounted(false);
      return;
    }

    setPhase('exiting');
    timerRef.current = window.setTimeout(() => {
      setPhase('exited');
      setMounted(false);
    }, fallbackMs);

    return clearTimer;
  }, [open, reducedMotion, fallbackMs, clearTimer]);

  const onAnimationEnd = useCallback(
    (event?: React.AnimationEvent<HTMLElement>) => {
      // [OPTIMASI-08] Ignore bubbled animationend events from nested child components
      if (event && event.target !== event.currentTarget) return;
      clearTimer();
      if (phase === 'entering') {
        setPhase('entered');
      } else if (phase === 'exiting') {
        setPhase('exited');
        setMounted(false);
      }
    },
    [phase, clearTimer]
  );

  return { mounted, phase, onAnimationEnd };
}

/**
 * Alias matching the architecture specification for presence-controlled overlays.
 */
export function usePresence(present: boolean, exitDurationMs = 200): {
  isPresent: boolean;
  phase: TransitionPhase;
  onAnimationEnd: (event?: React.AnimationEvent<HTMLElement>) => void;
} {
  const { mounted, phase, onAnimationEnd } = useTransitionState(present, exitDurationMs);
  return { isPresent: mounted, phase, onAnimationEnd };
}
