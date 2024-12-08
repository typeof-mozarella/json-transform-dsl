import { describe, expect, it } from 'vitest';
import { MAX_DECODED_BYTES, decodeState, encodeState } from '../playground/src/share.js';

describe('share links', () => {
  it('round trips', async () => {
    const state = {
      program: '.a | map(x => x * 2) // ünïcödé ✓',
      input: '{"a": [1, 2]}',
      schema: '',
    };
    const encoded = await encodeState(state);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(await decodeState(encoded)).toEqual(state);
  });

  it('compresses', async () => {
    const program = '.items | map(i => i.price)\n'.repeat(50);
    const encoded = await encodeState({ program, input: '{}', schema: '' });
    expect(encoded.length).toBeLessThan(program.length / 5);
  });

  it('returns null for garbage', async () => {
    expect(await decodeState('not base64 at all!!')).toBe(null);
    expect(await decodeState('AAAA')).toBe(null);
    expect(await decodeState('')).toBe(null);
  });

  it('defaults a missing schema', async () => {
    const encoded = await encodeState({ program: '1', input: 'null' } as never);
    expect(await decodeState(encoded)).toEqual({ program: '1', input: 'null', schema: '' });
  });

  it('refuses links that inflate to something huge', async () => {
    const bomb = await encodeState({
      program: ' '.repeat(MAX_DECODED_BYTES * 4),
      input: '',
      schema: '',
    });
    // tiny link, enormous payload
    expect(bomb.length).toBeLessThan(20_000);
    expect(await decodeState(bomb)).toBe(null);
  });
});
