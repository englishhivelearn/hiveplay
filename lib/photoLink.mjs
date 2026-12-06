// Penghubung foto HP -> laptop. Foto hanya singgah sebentar di memori server (tidak disimpan di disk
// atau database) dan dihapus begitu laptop mengonfirmasi sudah menerimanya atau sesi habis.
import crypto from 'node:crypto';

const ALPHA = 'abcdefghjkmnpqrstuvwxyz23456789';
const TTL = 45 * 60e3;             // sesi mati 45 menit setelah laptop terakhir menanyakan foto
export const MAX_PHOTO = 5 * 1024 * 1024;
const MAX_SESSIONS = 60, MAX_PENDING = 12, MAX_PER_SESSION = 80, MAX_TOTAL_BYTES = 120 * 1024 * 1024;

const store = (globalThis.__hpPhotoLinks ||= new Map());   // kode -> sesi
const hits = (globalThis.__hpPhotoHits ||= new Map());     // ip -> { n, at }

function sweep() { const now = Date.now(); for (const [k, s] of store) if (s.exp < now) store.delete(k); }
const norm = (c) => String(c || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20);

export function createSession() {
  sweep();
  if (store.size >= MAX_SESSIONS) return null;
  let code;
  do { code = Array.from(crypto.randomBytes(10), (b) => ALPHA[b % ALPHA.length]).join(''); } while (store.has(code));
  store.set(code, { exp: Date.now() + TTL, seq: 0, pending: [], count: 0 });
  return { code, ttl: TTL / 1000 };
}
export function getSession(code) { sweep(); return store.get(norm(code)) || null; }
export const touch = (s) => { s.exp = Date.now() + TTL; };
export function dropSession(code) { store.delete(norm(code)); }

// jenis berkas dikenali dari byte awalnya, bukan dari nama atau header kiriman
export function imageType(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}
function pendingBytes() { let n = 0; for (const s of store.values()) for (const p of s.pending) n += p.buf.length; return n; }

export function addPhoto(s, buf) {
  const type = imageType(buf);
  if (!type) return { error: 'Only JPEG, PNG or WebP photos are accepted.', status: 415 };
  if (buf.length > MAX_PHOTO) return { error: 'That photo is too large.', status: 413 };
  if (s.count >= MAX_PER_SESSION) return { error: 'This code has reached its photo limit. Ask for a new code.', status: 429 };
  if (s.pending.length >= MAX_PENDING || pendingBytes() + buf.length > MAX_TOTAL_BYTES)
    return { error: 'The laptop is still receiving photos. Wait a moment and try again.', status: 429, retry: true };
  s.count++; s.seq++;
  s.pending.push({ seq: s.seq, type, buf });
  return { ok: true, n: s.seq };
}
// laptop menyebut "after" = nomor foto terakhir yang sudah diterima; yang lama dihapus, sisanya dikirim
export function collect(s, after) {
  s.pending = s.pending.filter((p) => p.seq > after);
  return s.pending.map((p) => ({ seq: p.seq, type: p.type, data: p.buf.toString('base64') }));
}
export function rateOk(ip, max = 90) {
  const now = Date.now(), t = hits.get(ip) || { n: 0, at: now };
  if (now - t.at > 60e3) { t.n = 0; t.at = now; }
  t.n++; hits.set(ip, t);
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v.at > 60e3) hits.delete(k);
  return t.n <= max;
}
