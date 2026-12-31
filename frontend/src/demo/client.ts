let worker: Worker | undefined;
let sequence = 0;
const waiting = new Map<
  number,
  { resolve: (r: Response) => void; reject: (e: Error) => void }
>();
function engine() {
  if (worker) return worker;
  worker = new Worker(new URL('./runtime/worker.js', import.meta.url), {
    type: 'module',
  });
  worker.onmessage = ({ data }) => {
    const request = waiting.get(data.id);
    if (!request) return;
    waiting.delete(data.id);
    request.resolve(
      new Response(data.body, { status: data.status, headers: data.headers }),
    );
  };
  worker.onerror = () => {
    for (const task of waiting.values())
      task.reject(new Error('Unable to open the practice workspace.'));
    waiting.clear();
    worker?.terminate();
    worker = undefined;
  };
  return worker;
}
export async function practiceRequest(
  path: string,
  options: RequestInit,
  headers: Headers,
) {
  const signal = options.signal;
  signal?.throwIfAborted();
  let body: unknown;
  if (typeof options.body === 'string') body = JSON.parse(options.body);
  if (options.body instanceof Blob)
    body = new Uint8Array(await options.body.arrayBuffer());
  signal?.throwIfAborted();
  const target = engine(),
    id = ++sequence;
  const abort = () => {
    waiting.get(id)?.reject(new DOMException('Aborted', 'AbortError'));
    waiting.delete(id);
  };
  const result = new Promise<Response>((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    signal?.addEventListener('abort', abort, { once: true });
    target.postMessage({
      id,
      path,
      method: options.method ?? 'GET',
      headers: Object.fromEntries(headers),
      body,
    });
  });
  return result.finally(() => signal?.removeEventListener('abort', abort));
}
