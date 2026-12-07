import type { SupabaseClient } from '@supabase/supabase-js';

/** Obtiene la IP del cliente desde las cabeceras de Vercel / proxy. */
export function ipDe(req: Request): string {
  const cab = req.headers.get('x-forwarded-for') ?? req.headers.get('x-real-ip') ?? '';
  return cab.split(',')[0]?.trim().slice(0, 64) || 'desconocida';
}

/**
 * Límite de tasa genérico respaldado por la BD (tabla `rate_limit_hits`).
 * Falla abierto si la tabla aún no existe o hay un error transitorio,
 * para que un fallo de infraestructura no detenga la operación.
 */
export async function rateLimited(
  sb: SupabaseClient,
  bucket: string,
  actor: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  const desde = new Date(Date.now() - windowMs).toISOString();
  try {
    const { count, error } = await sb
      .from('rate_limit_hits')
      .select('id', { count: 'exact', head: true })
      .eq('bucket', bucket)
      .eq('actor', actor)
      .gte('created_at', desde);
    if (error) return false;
    if ((count ?? 0) >= limit) return true;
    await sb.from('rate_limit_hits').insert({ bucket, actor });
    return false;
  } catch {
    return false;
  }
}

export interface EventoAuditoria {
  accion: string;
  severidad?: 'info' | 'alerta' | 'critica';
  entidad?: string;
  entidad_id?: string | null;
  actor_id?: string | null;
  actor_nombre?: string | null;
  detalle?: Record<string, unknown>;
}

/** Registra un evento en `auditoria` sin interrumpir el flujo si la tabla aún no existe. */
export async function registrarAuditoria(sb: SupabaseClient, ev: EventoAuditoria): Promise<void> {
  try {
    await sb.from('auditoria').insert({
      accion: ev.accion,
      severidad: ev.severidad || 'info',
      entidad: ev.entidad || null,
      entidad_id: ev.entidad_id || null,
      actor_id: ev.actor_id || null,
      actor_nombre: ev.actor_nombre || null,
      detalle: ev.detalle || {},
    });
  } catch {
    /* tolerante antes de correr la migración */
  }
}

/** Valida complejidad mínima de contraseñas según el rol del personal. */
export function validarClaveFuerte(clave: string, rol?: string): string | null {
  const texto = String(clave || '');
  const esPrivilegiado = rol === 'admin' || rol === 'cajero';
  const min = esPrivilegiado ? 10 : 8;
  if (texto.length < min) {
    return `La contraseña debe tener al menos ${min} caracteres${esPrivilegiado ? ' para Administrador o Caja' : ''}.`;
  }
  if (!/[A-Za-z]/.test(texto) || !/\d/.test(texto)) {
    return 'La contraseña debe incluir al menos una letra y un número.';
  }
  return null;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function esUuid(valor: string): boolean {
  return UUID_REGEX.test(String(valor || '').trim());
}
