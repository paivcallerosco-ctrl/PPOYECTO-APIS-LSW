// Las esperas por rate-limit y los reintentos no deben mantener viva una consulta cancelada.
export function esperarAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new DOMException('Solicitud cancelada', 'AbortError'));
  return new Promise((resolve, reject) => {
    const cancelar = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancelar);
      reject(new DOMException('Solicitud cancelada', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', cancelar);
      resolve();
    }, Math.max(0, ms));
    signal?.addEventListener('abort', cancelar, { once: true });
  });
}
