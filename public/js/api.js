// Cliente da API local.
export class ApiError extends Error {
  constructor(message, status, data) { super(message); this.status = status; this.data = data; }
}

export async function api(path, { method = 'GET', body, signal } = {}) {
  let res;
  try {
    res = await fetch(path, { method, headers: body !== undefined ? { 'content-type': 'application/json' } : undefined, body: body !== undefined ? JSON.stringify(body) : undefined, signal, credentials: 'same-origin' });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new ApiError('Não consegui falar com o servidor. Ele ainda está aberto? (a janela preta do INICIAR.bat precisa continuar aberta)', 0);
  }
  let data = null;
  const text = await res.text();
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    if (res.status === 401 && data?.login) window.dispatchEvent(new Event('vs:login-required'));
    throw new ApiError(data?.error || `Erro ${res.status}`, res.status, data);
  }
  return data;
}

export function uploadFile(file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/media/upload');
    xhr.setRequestHeader('x-filename', encodeURIComponent(file.name));
    xhr.setRequestHeader('content-type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
    xhr.onerror = () => reject(new ApiError('Falha de conexão durante o envio.', 0));
    xhr.onload = () => {
      let data = null; try { data = JSON.parse(xhr.responseText); } catch { /* */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data.media);
      else reject(new ApiError(data?.error || `Erro ${xhr.status} no envio`, xhr.status, data));
    };
    xhr.send(file);
  });
}

// Acompanha uma tarefa (exportação ou campanha) até terminar.
export async function pollJob(id, onUpdate, { intervalMs = 700, signal } = {}) {
  for (;;) {
    if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
    const { job } = await api(`/api/jobs/${id}`, { signal });
    onUpdate?.(job);
    if (['done', 'error', 'canceled'].includes(job.status)) return job;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

export const mediaUrl = (id) => `/api/media/${id}/file`;
export const thumbUrl = (id) => `/api/media/${id}/thumb`;
