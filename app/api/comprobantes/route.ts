import { NextResponse } from 'next/server';
import { supabaseServicio } from '@/lib/supabase/servidor';
import { ipDe, rateLimited } from '@/lib/seguridad/rateLimit';

export const dynamic = 'force-dynamic';

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const MARCAS_HEIC = new Set(['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1']);

function detectarImagenReal(bytes: Uint8Array): { ext: string; mime: string } | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const marca = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (MARCAS_HEIC.has(marca)) {
      return { ext: 'heic', mime: 'image/heic' };
    }
  }
  return null;
}

/** Sube la foto del recibo de pago de un cliente a Supabase Storage (bucket `comprobantes`) */
export async function POST(req: Request) {
  try {
    const sb = supabaseServicio();
    if (await rateLimited(sb, 'comprobantes', ipDe(req), 15, 15 * 60 * 1000)) {
      return NextResponse.json(
        { error: 'Demasiados intentos subiendo recibos. Espera unos minutos e intenta de nuevo.' },
        { status: 429 },
      );
    }

    const form = await req.formData();
    const archivo = form.get('archivo');
    if (!(archivo instanceof File)) {
      return NextResponse.json({ error: 'Adjunta la imagen del recibo de pago.' }, { status: 400 });
    }
    if (archivo.size === 0 || archivo.size > MAX_BYTES) {
      return NextResponse.json({ error: 'La imagen del recibo debe pesar menos de 5 MB.' }, { status: 400 });
    }

    const bytes = new Uint8Array(await archivo.arrayBuffer());
    const real = detectarImagenReal(bytes);
    if (!real) {
      return NextResponse.json(
        { error: 'Formato de imagen no válido. Usa JPG, PNG, WEBP o HEIC.' },
        { status: 400 },
      );
    }

    // Asegurar que el bucket exista incluso antes de correr la migración
    await sb.storage.createBucket('comprobantes', { public: true }).catch(() => {});

    const fecha = new Date().toISOString().slice(0, 10);
    const ruta = `${fecha}/${crypto.randomUUID()}.${real.ext}`;

    const { error } = await sb.storage.from('comprobantes').upload(ruta, bytes, {
      contentType: real.mime,
      cacheControl: '31536000',
      upsert: false,
    });
    if (error) {
      return NextResponse.json({ error: `No se pudo guardar el recibo: ${error.message}` }, { status: 500 });
    }

    const url = sb.storage.from('comprobantes').getPublicUrl(ruta).data.publicUrl;
    return NextResponse.json({ url });
  } catch {
    return NextResponse.json({ error: 'Error subiendo el recibo de pago.' }, { status: 500 });
  }
}
