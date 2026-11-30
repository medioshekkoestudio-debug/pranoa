import { NextResponse } from 'next/server';
import { supabaseServicio } from '@/lib/supabase/servidor';

export const dynamic = 'force-dynamic';

const TIPOS_VALIDOS = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']);
const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

/** Sube la foto del recibo de pago de un cliente a Supabase Storage (bucket `comprobantes`) */
export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const archivo = form.get('archivo');
    if (!(archivo instanceof File)) {
      return NextResponse.json({ error: 'Adjunta la imagen del recibo de pago.' }, { status: 400 });
    }
    if (archivo.size === 0 || archivo.size > MAX_BYTES) {
      return NextResponse.json({ error: 'La imagen del recibo debe pesar menos de 5 MB.' }, { status: 400 });
    }
    if (!TIPOS_VALIDOS.has(archivo.type) && !archivo.type.startsWith('image/')) {
      return NextResponse.json({ error: 'Solo se permiten imágenes (JPG, PNG, WEBP).' }, { status: 400 });
    }

    const sb = supabaseServicio();
    // Asegurar que el bucket exista incluso antes de correr la migración
    await sb.storage.createBucket('comprobantes', { public: true }).catch(() => {});

    const ext = (archivo.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
    const fecha = new Date().toISOString().slice(0, 10);
    const ruta = `${fecha}/${crypto.randomUUID()}.${ext}`;
    const bytes = new Uint8Array(await archivo.arrayBuffer());

    const { error } = await sb.storage.from('comprobantes').upload(ruta, bytes, {
      contentType: archivo.type || 'image/jpeg',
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
