'use strict';
/*
 * HopeNoLie Vault — ephemeral, in-memory encryption for uploaded file bytes.
 *
 * Files never leave the device (the Content-Security-Policy forbids every
 * network connection). As defence in depth, raw file bytes are sealed with a
 * fresh AES-256-GCM key the moment they are read. The key is generated as
 * non-extractable, lives only in this tab's memory, and is discarded together
 * with the ciphertext when processing ends. Plaintext buffers are zero-filled
 * as soon as they are no longer needed.
 */
window.Candor = window.Candor || {};

Candor.Vault = (() => {
  const available = !!(globalThis.crypto && crypto.subtle && globalThis.isSecureContext !== false);

  function wipe(u8) {
    try { if (u8 && typeof u8.fill === 'function') u8.fill(0); } catch (_) { /* detached buffer */ }
  }

  async function seal(u8) {
    if (!available) return { sealed: false, plain: u8 };
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, u8));
    wipe(u8);
    return { sealed: true, key, iv, ct };
  }

  async function open(box) {
    if (!box) throw new Error('Nothing to open.');
    if (!box.sealed) return box.plain;
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: box.iv }, box.key, box.ct));
  }

  function destroy(box) {
    if (!box) return;
    wipe(box.ct); wipe(box.plain); wipe(box.iv);
    box.key = null; box.ct = null; box.plain = null; box.iv = null;
  }

  /** Decrypt, run fn(plaintext), then wipe plaintext and destroy the sealed box. */
  async function withOpened(box, fn) {
    const pt = await open(box);
    try { return await fn(pt); } finally { wipe(pt); destroy(box); }
  }

  return { available, seal, open, destroy, wipe, withOpened };
})();
