import { isStaff } from '@/lib/auth';
import { createSession } from '@/lib/photoLink.mjs';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Guru (laptop) meminta kode baru untuk menerima foto dari HP.
export async function POST() {
  if (!(await isStaff())) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const s = createSession();
  if (!s) return Response.json({ error: 'busy' }, { status: 503 });
  return Response.json(s, { headers: { 'Cache-Control': 'no-store' } });
}
