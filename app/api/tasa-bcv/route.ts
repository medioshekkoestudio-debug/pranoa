import { timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { consultarTasaBcv, sincronizarTasaBcvSiFalta } from '@/lib/tasaBcv';
import { perfilActual } from '@/lib/supabase/servidor';

export const dynamic = 'force-dynamic';

function compararSeguro(a: string | null, b: string): boolean {
  if (!a) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/** El cron (Vercel o externo) debe mandar la clave CRON_SECRET:
 *  - cabecera `Authorization: Bearer <CRON_SECRET>` (Vercel Cron la manda sola), o
 *  - parámetro `?clave=<CRON_SECRET>` (para servicios como cron-job.org). */
function cronAutorizado(req: NextRequest): boolean {
  const secreto = process.env.CRON_SECRET;
  if (!secreto) return false;
  const auth = req.headers.get('authorization');
  const clave = req.nextUrl.searchParams.get('clave');
  return compararSeguro(auth, `Bearer ${secreto}`) || compararSeguro(clave, secreto);
}

// GET ?sincronizar=1 con la clave del cron: consulta y GUARDA la tasa en Supabase.
// GET sin parámetros: solo personal autorizado (admin/cajero) consulta la tasa BCV.
export async function GET(req: NextRequest) {
  if (req.nextUrl.searchParams.get('sincronizar') === '1') {
    if (!process.env.CRON_SECRET) {
      return NextResponse.json({ error: 'Cron no configurado' }, { status: 503 });
    }
    if (!cronAutorizado(req)) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }
    const res = await sincronizarTasaBcvSiFalta(true);
    if (!res.valor) {
      return NextResponse.json({ error: 'No se pudo consultar la tasa del BCV.' }, { status: 502 });
    }
    return NextResponse.json({ valor: res.valor, sincronizada: res.actualizada });
  }

  const p = await perfilActual();
  if (!p || !['admin', 'cajero'].includes(p.rol)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
  }

  const bcv = await consultarTasaBcv();
  if (!bcv) {
    return NextResponse.json({ error: 'No se pudo consultar la tasa del BCV. Escríbela a mano.' }, { status: 502 });
  }
  return NextResponse.json({ valor: bcv.valor, fecha: bcv.fecha });
}

// Al abrir la caja (admin o cajero autenticado): guarda la tasa solo si la de hoy aún no existe.
export async function POST() {
  const p = await perfilActual();
  if (!p || !['admin', 'cajero'].includes(p.rol)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
  }

  const res = await sincronizarTasaBcvSiFalta(false);
  if (!res.valor) {
    return NextResponse.json({ error: 'No se pudo actualizar la tasa BCV automáticamente.' }, { status: 502 });
  }
  return NextResponse.json({ valor: res.valor, actualizada: res.actualizada });
}
