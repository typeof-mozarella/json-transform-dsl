// Playground state lives in the URL hash: JSON -> deflate-raw -> base64url. No server involved.

export interface SharedState {
  program: string;
  input: string;
  schema: string;
}

export const HASH_PREFIX = '#s=';

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

interface Transform {
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
}

// A link is untrusted input: a few KB of deflate can expand to gigabytes. Programs and inputs
// that people actually share are far below this.
export const MAX_DECODED_BYTES = 2 * 1024 * 1024;

async function pipe(
  bytes: Uint8Array,
  transform: Transform,
  limit = Infinity,
): Promise<Uint8Array> {
  const writer = transform.writable.getWriter();
  // errors surface on the reading side
  writer
    .write(bytes)
    .then(() => writer.close())
    .catch(() => undefined);
  const reader = transform.readable.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new Error('shared state is too large');
    }
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

export async function encodeState(state: SharedState): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(state));
  return toBase64Url(await pipe(json, new CompressionStream('deflate-raw')));
}

export async function decodeState(encoded: string): Promise<SharedState | null> {
  try {
    const bytes = await pipe(
      fromBase64Url(encoded),
      new DecompressionStream('deflate-raw'),
      MAX_DECODED_BYTES,
    );
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof value !== 'object' || value === null) return null;
    const { program, input, schema } = value as Record<string, unknown>;
    if (typeof program !== 'string' || typeof input !== 'string') return null;
    return { program, input, schema: typeof schema === 'string' ? schema : '' };
  } catch {
    return null;
  }
}
