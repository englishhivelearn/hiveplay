import { isStaff, clientIp } from '@/lib/auth';
import { getSession, touch, collect, addPhoto, dropSession, rateOk, MAX_PHOTO } from '@/lib/photoLink.mjs';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const H = { 'Cache-Control': 'no-store' };
const out = (body, status = 200) => Response.json(body, { status, headers: H });

// GET ?check=1  -> siapa pun yang punya kode boleh memeriksa apakah kode masih berlaku (tanpa melihat foto).
// GET ?after=N  -> hanya guru (laptop): ambil foto baru dan konfirmasi foto sampai nomor N.
export async function GET(req, { params }) {
  const { code } = await params;
  const u = new URL(req.url).searchParams, s = getSession(code);
  if (u.get('check')) {
    if (!rateOk(clientIp(req), 120)) return out({ error: 'slow down' }, 429);
    return s ? out({ alive: true }) : out({ alive: false }, 404);
  }
  if (!(await isStaff())) return out({ error: 'unauthorized' }, 401);
  if (!s) return out({ gone: true }, 404);
  touch(s);
  return out({ photos: collect(s, Math.max(0, parseInt(u.get('after')) || 0)) });
}

// POST (HP): kirim satu foto. Isi permintaan = berkas gambarnya langsung.
export async function POST(req, { params }) {
  const { code } = await params;
  if (!rateOk(clientIp(req))) return out({ error: 'Too many photos at once. Wait a moment.' }, 429);
  const s = getSession(code);
  if (!s) return out({ error: 'This code has expired. Ask the teacher for a new QR code.' }, 404);
  if ((+req.headers.get('content-length') || 0) > MAX_PHOTO) return out({ error: 'That photo is too large.' }, 413);
  const buf = Buffer.from(await req.arrayBuffer());
  const r = addPhoto(s, buf);
  return r.ok ? out({ ok: true, n: r.n }) : out({ error: r.error, retry: !!r.retry }, r.status);
}

// Guru menghentikan penerimaan foto.
export async function DELETE(_req, { params }) {
  if (!(await isStaff())) return out({ error: 'unauthorized' }, 401);
  dropSession((await params).code);
  return out({ ok: true });
}
