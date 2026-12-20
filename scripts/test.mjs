import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeWavArrayBufferFromChannels } from '../src/core/wav-encoder.js';
import { HermiteRingBuffer, hermite4, softClipTanh } from '../src/core/ring-buffer-hermite.js';

test('wav-encoder: PCM 16/24-bit e Float 32-bit com sanitização e remoção de DC', () => {
  const ch = new Float32Array([0.5, 0.7, 0.3, NaN, Infinity, 0.5]);
  for (const bitDepth of [16, 24, 32]) {
    const ab = encodeWavArrayBufferFromChannels([ch, ch], 48000, {
      bitDepth, removeDcOffset: true, normalize: true
    });
    assert.equal(ab.byteLength, 44 + ch.length * 2 * (bitDepth / 8));
  }
});

test('ring-buffer-hermite: interpolação cúbica, reverso e saturação tanh', () => {
  const len = 64;
  const rb = new HermiteRingBuffer(len);
  for (let i = 0; i < len; i++) rb.write(Math.sin((2 * Math.PI * i) / len));
  const mid = rb.readAt(10.5, len);
  assert.ok(Math.abs(mid - Math.sin((2 * Math.PI * 10.5) / len)) < 1e-3);
  const rev = rb.readAt(-1.5, len);
  assert.ok(Math.abs(rev - Math.sin((2 * Math.PI * (len - 1.5)) / len)) < 1e-3);
  assert.equal(hermite4(0, 0.5, 1, 1.5, 0), 0.5);
  assert.ok(softClipTanh(10, 2) <= 1 && softClipTanh(-10, 2) >= -1);
});
