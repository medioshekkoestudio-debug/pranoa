import { supabaseServidor } from './supabase/servidor';
import { sincronizarTasaBcvSiFalta } from './tasaBcv';
import type { Ajustes, Categoria, MetodoPagoConfig, Producto, Zona } from './tipos';

export async function cargarAjustes(): Promise<Ajustes> {
  const { data } = await supabaseServidor().from('ajustes').select('*').eq('id', 1).single();
  const aj = data as Ajustes;
  if (aj && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      const res = await sincronizarTasaBcvSiFalta(false, aj);
      if (res.ajustes) return res.ajustes;
    } catch {
      // mantener tasa actual si falla la red
    }
  }
  return aj;
}

/** Carta pública (sin costos), ordenada */
export async function cargarCarta() {
  const sb = supabaseServidor();
  const [cats, prods, ajustes] = await Promise.all([
    sb.from('categorias').select('id, nombre, orden, activa').eq('activa', true).order('orden'),
    sb.from('productos_publicos').select('*').order('orden'),
    cargarAjustes(),
  ]);
  return {
    categorias: (cats.data || []) as Categoria[],
    productos: (prods.data || []) as Producto[],
    ajustes,
  };
}

export async function cargarZonas(): Promise<Zona[]> {
  const { data } = await supabaseServidor().from('zonas_delivery').select('*').eq('activa', true).order('orden');
  return (data || []) as Zona[];
}

export const METODOS_PAGO_FALLBACK: MetodoPagoConfig[] = [
  {
    id: 'def-pago-movil',
    nombre: 'Pago Móvil',
    codigo: 'pago_movil',
    moneda: 'bs',
    datos: 'Banco: Banesco (0134)\nTeléfono: 0412-0000000\nRIF / Cédula: J-00000000-0\nTitular: Pranoa C.A.',
    requiere_comprobante: true,
    activo: true,
    orden: 1,
  },
  {
    id: 'def-zelle',
    nombre: 'Zelle',
    codigo: 'zelle',
    moneda: 'usd',
    datos: 'Correo: pagos@espaciopranoa.com\nTitular: Pranoa LLC',
    requiere_comprobante: true,
    activo: true,
    orden: 2,
  },
  {
    id: 'def-efectivo',
    nombre: 'Efectivo al recibir',
    codigo: 'efectivo_usd',
    moneda: 'usd',
    datos: 'Paga en efectivo ($ o Bs.) directamente al motorizado al recibir tu pedido.',
    requiere_comprobante: false,
    activo: true,
    orden: 3,
  },
  {
    id: 'def-punto',
    nombre: 'Punto al recibir',
    codigo: 'punto',
    moneda: 'bs',
    datos: 'El motorizado llevará punto de venta inalámbrico hasta tu dirección.',
    requiere_comprobante: false,
    activo: true,
    orden: 4,
  },
];

export async function cargarMetodosPago(): Promise<MetodoPagoConfig[]> {
  const { data, error } = await supabaseServidor()
    .from('metodos_pago_config')
    .select('*')
    .eq('activo', true)
    .order('orden');
  if (error || !data || data.length === 0) return METODOS_PAGO_FALLBACK;
  return data as MetodoPagoConfig[];
}

export const enlaceWhatsapp = (numero: string | null, texto = '') =>
  numero ? `https://wa.me/${numero.replace(/\D/g, '')}${texto ? `?text=${encodeURIComponent(texto)}` : ''}` : null;
