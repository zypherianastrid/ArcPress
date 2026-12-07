import { create } from 'zustand';
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification';
import type { JobProgressEvent } from '@/ipc/archive';
import { isTauriRuntime } from '@/utils/env';

export interface ActiveJobRecord extends JobProgressEvent {
  priority: 'normal' | 'high';
  detailSubtitle?: string;
  updatedAt: number;
  createdAt: number;
}

export interface HistoryEntry {
  id: string;
  jobId: string;
  kind: JobProgressEvent['kind'];
  title: string;
  status: 'completed' | 'failed' | 'cancelled';
  totalBytes: number;
  outputPath: string | null;
  errorMessage: string | null;
  finishedAt: number;
}

const HISTORY_STORAGE_KEY = 'arcpress.history.v1';
const LEGACY_HISTORY_STORAGE_KEY = 'archivepeak.history.v1';
const MAX_ACTIVE_QUEUE_RECORDS = 120;

function loadPersistedHistory(): HistoryEntry[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    let raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (raw === null) {
      raw = window.localStorage.getItem(LEGACY_HISTORY_STORAGE_KEY);
      if (raw !== null) {
        try {
          window.localStorage.setItem(HISTORY_STORAGE_KEY, raw);
        } catch {
          // Ignore storage quota errors cleanly
        }
      }
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as HistoryEntry[]) : [];
  } catch {
    return [];
  }
}

function savePersistedHistory(entries: HistoryEntry[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(entries.slice(0, 200)));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export async function notifyJobTerminal(title: string, body: string): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    let granted = await isPermissionGranted();
    if (!granted) {
      const perm = await requestPermission();
      granted = perm === 'granted';
    }
    if (granted) {
      sendNotification({ title, body });
    }
  } catch {
    // Notification failure must never interrupt archive flow
  }
}

interface JobStoreState {
  jobs: Record<string, ActiveJobRecord>;
  jobOrder: string[];
  history: HistoryEntry[];
  maxConcurrency: number;
  upsertEvent: (event: JobProgressEvent, detailSubtitle?: string) => void;
  setJobStatusLocal: (jobId: string, status: JobProgressEvent['status']) => void;
  togglePriority: (jobId: string) => void;
  retryJobLocal: (jobId: string) => void;
  removeJob: (jobId: string) => void;
  setConcurrencySetting: (n: number) => void;
  clearCompleted: () => void;
  removeHistoryItem: (id: string) => void;
  clearHistory: () => void;
  seedDemoQueue: () => void;
}

export const useJobStore = create<JobStoreState>((set, get) => ({
  jobs: {},
  jobOrder: [],
  history: loadPersistedHistory(),
  maxConcurrency: 2,
  upsertEvent: (event, detailSubtitle) => {
    // [OPTIMASI-PERF] Coalesce rapid non-terminal progress updates (~15 Hz) to prevent UI thrashing
    const now = Date.now();
    const existing = get().jobs[event.jobId];
    const isTerminal =
      event.status === 'completed' ||
      event.status === 'failed' ||
      event.status === 'cancelled';
    if (
      existing &&
      !isTerminal &&
      existing.status === event.status &&
      (detailSubtitle === undefined || existing.detailSubtitle === detailSubtitle) &&
      now - existing.updatedAt < 66
    ) {
      return;
    }

    set((state) => {
      const prev = state.jobs[event.jobId];
      const updatedRecord: ActiveJobRecord = {
        ...event,
        priority: prev?.priority ?? 'normal',
        detailSubtitle: detailSubtitle ?? prev?.detailSubtitle,
        createdAt: prev?.createdAt ?? now,
        updatedAt: now,
      };

      const wasTerminal =
        prev &&
        (prev.status === 'completed' ||
          prev.status === 'failed' ||
          prev.status === 'cancelled');

      let nextHistory = state.history;
      if (isTerminal && !wasTerminal) {
        const entry: HistoryEntry = {
          id: `hist-${now}-${Math.random().toString(36).slice(2, 6)}`,
          jobId: event.jobId,
          kind: event.kind,
          title: event.title,
          status: event.status as 'completed' | 'failed' | 'cancelled',
          totalBytes: event.totalBytes || event.processedBytes,
          outputPath: event.outputPath,
          errorMessage: event.error?.message ?? null,
          finishedAt: now,
        };
        nextHistory = [entry, ...state.history].slice(0, 200);
        savePersistedHistory(nextHistory);
        if (event.status === 'completed' || event.status === 'failed') {
          void notifyJobTerminal(
            event.status === 'completed' ? 'ArcPress ✓' : 'ArcPress !',
            event.outputPath ?? event.title
          );
        }
      }

      // [OPTIMASI-08] Cap retained queue records cleanly to prevent unbounded UI store growth
      const rawOrder = prev ? state.jobOrder : [event.jobId, ...state.jobOrder];
      const nextJobs: Record<string, ActiveJobRecord> = {
        ...state.jobs,
        [event.jobId]: updatedRecord,
      };
      const nextOrder: string[] = [];
      for (const id of rawOrder) {
        const rec = nextJobs[id];
        if (!rec) continue;
        if (nextOrder.length >= MAX_ACTIVE_QUEUE_RECORDS && rec.status !== 'running' && rec.status !== 'queued' && rec.status !== 'paused') {
          delete nextJobs[id];
          continue;
        }
        nextOrder.push(id);
      }

      return {
        jobs: nextJobs,
        jobOrder: nextOrder,
        history: nextHistory,
      };
    });
  },
  setJobStatusLocal: (jobId, status) =>
    set((state) => {
      const existing = state.jobs[jobId];
      if (!existing) return state;
      return {
        jobs: {
          ...state.jobs,
          [jobId]: { ...existing, status, updatedAt: Date.now() },
        },
      };
    }),
  togglePriority: (jobId) =>
    set((state) => {
      const existing = state.jobs[jobId];
      if (!existing) return state;
      const nextPriority = existing.priority === 'high' ? 'normal' : 'high';
      const reordered =
        nextPriority === 'high'
          ? [jobId, ...state.jobOrder.filter((id) => id !== jobId)]
          : state.jobOrder;
      return {
        jobs: {
          ...state.jobs,
          [jobId]: { ...existing, priority: nextPriority, updatedAt: Date.now() },
        },
        jobOrder: reordered,
      };
    }),
  retryJobLocal: (jobId) =>
    set((state) => {
      const existing = state.jobs[jobId];
      if (!existing) return state;
      return {
        jobs: {
          ...state.jobs,
          [jobId]: {
            ...existing,
            status: 'running',
            percent: 15,
            error: null,
            updatedAt: Date.now(),
          },
        },
      };
    }),
  removeJob: (jobId) =>
    set((state) => {
      const nextJobs = { ...state.jobs };
      delete nextJobs[jobId];
      return {
        jobs: nextJobs,
        jobOrder: state.jobOrder.filter((id) => id !== jobId),
      };
    }),
  setConcurrencySetting: (n) => set({ maxConcurrency: n }),
  clearCompleted: () =>
    set((state) => {
      const nextJobs: Record<string, ActiveJobRecord> = {};
      const nextOrder: string[] = [];
      for (const id of state.jobOrder) {
        const job = state.jobs[id];
        if (job && (job.status === 'queued' || job.status === 'running' || job.status === 'paused')) {
          nextJobs[id] = job;
          nextOrder.push(id);
        }
      }
      return { jobs: nextJobs, jobOrder: nextOrder };
    }),
  removeHistoryItem: (id) =>
    set((state) => {
      const next = state.history.filter((h) => h.id !== id);
      savePersistedHistory(next);
      return { history: next };
    }),
  clearHistory: () => {
    savePersistedHistory([]);
    set({ history: [] });
  },
  seedDemoQueue: () => {
    const state = get();
    if (state.jobOrder.length > 0) return;
    const now = Date.now();
    const demo: ActiveJobRecord[] = [
      {
        jobId: 'demo-1',
        kind: 'create',
        title: 'Kompres proyek-desain.7z',
        detailSubtitle: 'Buat · 7z · LZMA2',
        status: 'running',
        percent: 62,
        processedBytes: 400 * 1024 * 1024,
        totalBytes: 651 * 1024 * 1024,
        speedBytesPerSec: 48 * 1024 * 1024,
        etaSeconds: 14,
        currentFile: 'assets/hero-banner.png',
        outputPath: null,
        error: null,
        priority: 'high',
        createdAt: now - 5000,
        updatedAt: now,
      },
      {
        jobId: 'demo-2',
        kind: 'extract',
        title: 'Ekstrak foto-liburan.zip',
        detailSubtitle: 'Ekstrak · ke D:\\Foto',
        status: 'running',
        percent: 28,
        processedBytes: 70 * 1024 * 1024,
        totalBytes: 248 * 1024 * 1024,
        speedBytesPerSec: 112 * 1024 * 1024,
        etaSeconds: 41,
        currentFile: 'IMG_2026_01.jpg',
        outputPath: null,
        error: null,
        priority: 'normal',
        createdAt: now - 4000,
        updatedAt: now,
      },
      {
        jobId: 'demo-3',
        kind: 'convert',
        title: 'Konversi laporan-2025.rar ke ZIP',
        detailSubtitle: 'Konversi · 1,1 GB',
        status: 'paused',
        percent: 74,
        processedBytes: 814 * 1024 * 1024,
        totalBytes: 1100 * 1024 * 1024,
        speedBytesPerSec: 0,
        etaSeconds: null,
        currentFile: null,
        outputPath: null,
        error: null,
        priority: 'normal',
        createdAt: now - 3000,
        updatedAt: now,
      },
      {
        jobId: 'demo-4',
        kind: 'create',
        title: 'Kompres backup-db.sql',
        detailSubtitle: 'Buat · TAR.ZST',
        status: 'queued',
        percent: 0,
        processedBytes: 0,
        totalBytes: 312 * 1024 * 1024,
        speedBytesPerSec: 0,
        etaSeconds: null,
        currentFile: null,
        outputPath: null,
        error: null,
        priority: 'normal',
        createdAt: now - 2000,
        updatedAt: now,
      },
      {
        jobId: 'demo-5',
        kind: 'test',
        title: 'Uji integritas arsip-lama.7z',
        detailSubtitle: 'Uji · 2,3 GB',
        status: 'completed',
        percent: 100,
        processedBytes: 2300 * 1024 * 1024,
        totalBytes: 2300 * 1024 * 1024,
        speedBytesPerSec: 210 * 1024 * 1024,
        etaSeconds: 0,
        currentFile: null,
        outputPath: 'D:\\Arsip\\arsip-lama.7z',
        error: null,
        priority: 'normal',
        createdAt: now - 1000,
        updatedAt: now,
      },
    ];

    const jobs: Record<string, ActiveJobRecord> = {};
    const jobOrder: string[] = [];
    for (const item of demo) {
      jobs[item.jobId] = item;
      jobOrder.push(item.jobId);
    }
    set({ jobs, jobOrder });
  },
}));
