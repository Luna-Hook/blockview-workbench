'use strict';
(function (G) {
  const TAG = 'blockview-link-v1/',
    CAP = 4 * 1024 * 1024;
  function parse(hash) {
    if (!hash.startsWith('#view=')) return null;
    const m = /^#view=([a-f0-9]{32})\.([A-Za-z0-9_-]{43})$/.exec(hash);
    if (!m) throw Error('This build link is incomplete or invalid.');
    const value = m[2].replace(/-/g, '+').replace(/_/g, '/');
    const key = Uint8Array.from(atob(value + '='), (c) => c.charCodeAt(0));
    if (
      key.length !== 32 ||
      btoa(String.fromCharCode(...key))
        .replace(/=+$/, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_') !== m[2]
    )
      throw Error('This build key is invalid.');
    return { id: m[1], key };
  }
  async function download(id, fetcher) {
    const r = await fetcher('views/' + id + '.bin', {
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    });
    if (!r.ok) throw Error('This build is unavailable from the viewer.');
    const reader = r.body?.getReader();
    if (!reader) throw Error('This browser could not read the linked build.');
    const parts = [];
    let len = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        len += value.length;
        if (len > CAP) {
          await reader.cancel();
          throw Error('This build exceeds the browser limit.');
        }
        parts.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const all = new Uint8Array(len);
    let p = 0;
    for (const c of parts) {
      all.set(c, p);
      p += c.length;
    }
    return all;
  }
  async function open(hash, fetcher = G.fetch, subtle = G.crypto?.subtle) {
    const link = parse(hash);
    if (!link) return null;
    if (!subtle) throw Error('This private link needs a modern browser on HTTPS.');
    const { id, key } = link;
    const encrypted = await download(id, fetcher);
    if (encrypted.length < 30) throw Error('This build did not download completely.');
    const cryptoKey = await subtle.importKey('raw', key, 'AES-GCM', false, ['decrypt']);
    key.fill(0);
    let raw;
    try {
      raw = await subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: encrypted.subarray(0, 12),
          additionalData: new TextEncoder().encode(TAG + id),
          tagLength: 128,
        },
        cryptoKey,
        encrypted.subarray(12),
      );
    } catch {
      throw Error('This build could not be unlocked. Open the complete link.');
    }
    return new Blob([raw], { type: 'application/gzip' });
  }
  const api = { open };
  if (typeof module === 'object') module.exports = api;
  else G.BlockviewLink = api;
})(typeof globalThis === 'object' ? globalThis : this);
