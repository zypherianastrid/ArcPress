/// [OPTIMASI-08] Shared Tauri runtime detector replacing per-file duplicates.
export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}
