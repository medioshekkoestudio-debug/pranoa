'use client';
import { useCallback, useState } from 'react';
import Link from 'next/link';
import { CabeceraPanel } from '@/components/CabeceraPanel';
import { supabaseNavegador } from '@/lib/supabase/cliente';
import { useTiempoReal } from '@/lib/tiempoReal';
import { METODO_TEXTO, bs, hora, hoyVE, usd } from '@/lib/formato';
import type { MetodoPago } from '@/lib/tipos';

interface EventoAuditoriaFila {
  id: number;
  accion: string;
  severidad: 'info' | 'alerta' | 'critica';
  entidad: string | null;
  entidad_id: string | null;
  actor_nombre: string | null;
  detalle: Record<string, unknown> | null;
  created_at: string;
}

const TEXTO_ACCION: Record<string, string> = {
  cierre_mesa_sin_pago: 'Mesa cerrada con saldo pendiente',
  cierre_cortesia: 'Cuenta cerrada como cortesía',
  cancelacion_en_cocina: 'Pedido cancelado estando en cocina/ruta',
  referencia_duplicada: 'Intento de usar referencia de pago duplicada',
  cambio_tasa: 'Cambio manual o ajuste de tasa',
  crear_personal: 'Nuevo usuario de personal creado',
  cambiar_clave_personal: 'Contraseña de personal cambiada',
};

interface Resumen {
  subtotal_usd?: number; iva_usd?: number; envio_usd?: number;
  ventas_usd: number; pedidos: number; pedidos_mesa: number; pedidos_delivery: number; cancelados: number; cobrado_usd: number;
  por_metodo: Record<string, { usd: number; bs: number; n: number }>;
  top_platos: { nombre: string; cantidad: number; usd: number }[];
  por_dia: { dia: string; usd: number; iva_usd?: number; n: number }[];
  tiempo_cocina_min: number | null;
}

const RANGOS = [
  { t: 'Hoy', dias: 0 },
  { t: '7 días', dias: 6 },
  { t: '30 días', dias: 29 },
];

function restarDias(fecha: string, d: number) {
  const x = new Date(fecha + 'T12:00:00');
  x.setDate(x.getDate() - d);
  return x.toISOString().slice(0, 10);
}

export default function PaginaResumen() {
  const [rango, setRango] = useState(0);
  const [r, setR] = useState<Resumen | null>(null);
  const [vivo, setVivo] = useState({ mesas: 0, cocina: 0, delivery: 0, reservas: 0 });
  const [eventos, setEventos] = useState<EventoAuditoriaFila[]>([]);

  const cargar = useCallback(async () => {
    const sb = supabaseNavegador();
    const hasta = hoyVE();
    const desde = restarDias(hasta, RANGOS[rango].dias);
    const cnt = async (q: PromiseLike<{ count: number | null }>) => (await q).count || 0;
    const [res, mesas, cocina, delivery, reservas, aud] = await Promise.all([
      sb.rpc('resumen_ventas', { p_desde: desde, p_hasta: hasta }),
      cnt(sb.from('cuentas').select('id', { count: 'exact', head: true }).eq('abierta', true)),
      cnt(sb.from('pedidos').select('id', { count: 'exact', head: true }).in('estado', ['nuevo', 'preparando'])),
      cnt(sb.from('pedidos').select('id', { count: 'exact', head: true }).eq('tipo', 'delivery').in('estado', ['por_aprobar', 'nuevo', 'preparando', 'listo', 'en_ruta'])),
      cnt(sb.from('reservas').select('id', { count: 'exact', head: true }).in('estado', ['pendiente', 'confirmada']).gte('fecha', hasta)),
      sb.from('auditoria').select('*').order('created_at', { ascending: false }).limit(15),
    ]);
    setR(res.data as Resumen);
    setVivo({ mesas, cocina, delivery, reservas });
    if (!aud.error && aud.data) setEventos(aud.data as EventoAuditoriaFila[]);
  }, [rango]);

  useTiempoReal(['pedidos', 'pagos', 'cuentas', 'reservas', 'auditoria'], cargar, 60000);

  const ticket = r && r.pedidos ? r.ventas_usd / r.pedidos : 0;
  const maxDia = Math.max(1, ...(r?.por_dia || []).map((d) => Number(d.usd)));

  return (
    <>
      <CabeceraPanel titulo="Resumen" />
      <main className="mx-auto max-w-5xl space-y-4 px-4 pt-4">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {[
            { t: 'Mesas ocupadas', n: vivo.mesas, href: '/panel/mesas', sub: 'Ver mapa →', destaca: false },
            { t: 'En cocina', n: vivo.cocina, href: '/panel/cocina', sub: 'Ver cocina →', destaca: false },
            { t: 'Deliveries activos', n: vivo.delivery, href: '/panel/delivery', sub: 'Ir a delivery →', destaca: vivo.delivery > 0 },
            { t: 'Reservas activas', n: vivo.reservas, href: '/panel/reservas', sub: 'Ver reservas →', destaca: vivo.reservas > 0 },
          ].map((x) => (
            <Link
              key={x.t}
              href={x.href}
              className={`rounded-2xl p-3.5 text-white shadow-sm transition hover:-translate-y-0.5 active:scale-[0.98] ${
                x.destaca ? 'bg-naranja' : 'bg-oliva'
              }`}
            >
              <p className="text-xs opacity-90">{x.t}</p>
              <p className="mt-0.5 text-2xl font-bold">{x.n}</p>
              <p className="mt-1 text-[0.7rem] font-semibold opacity-90">{x.sub}</p>
            </Link>
          ))}
        </div>

        <div className="flex rounded-full bg-white p-1 ring-1 ring-ciruela/10">
          {RANGOS.map((x, i) => (
            <button key={x.t} onClick={() => setRango(i)} className={`flex-1 rounded-full py-2 text-sm font-semibold ${rango === i ? 'bg-ciruela text-crema' : ''}`}>{x.t}</button>
          ))}
        </div>

        {!r ? <p className="text-taupe">Cargando…</p> : (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
              {[
                ['Ventas (con IVA)', usd(r.ventas_usd), r.subtotal_usd != null ? `Base imponible: ${usd(r.subtotal_usd)}` : ''],
                ['IVA recaudado', usd(r.iva_usd || 0), 'Impuesto legal (16%)'],
                ['Cobrado', usd(r.cobrado_usd), ''],
                ['Pedidos', `${r.pedidos}`, `${r.pedidos_mesa} sala · ${r.pedidos_delivery} delivery`],
                ['Ticket promedio', usd(ticket), r.tiempo_cocina_min != null ? `Cocina: ${r.tiempo_cocina_min} min prom.` : ''],
              ].map(([t, v, s]) => (
                <div key={t} className="tarjeta">
                  <p className="text-xs text-taupe">{t}</p>
                  <p className="text-2xl font-bold">{v}</p>
                  {s && <p className="text-xs text-taupe">{s}</p>}
                </div>
              ))}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <section className="tarjeta">
                <h2 className="mb-3 font-bold">Platos que más salen</h2>
                {r.top_platos.length === 0 && <p className="text-sm text-taupe">Sin ventas en el periodo.</p>}
                {r.top_platos.map((p, i) => (
                  <div key={p.nombre} className="flex justify-between border-t border-ciruela/10 py-1.5 text-sm first:border-0">
                    <span><b className="mr-2 text-taupe">{i + 1}</b>{p.nombre}</span>
                    <span>{p.cantidad} · {usd(p.usd)}</span>
                  </div>
                ))}
              </section>

              <section className="tarjeta">
                <h2 className="mb-3 font-bold">Cobros por método</h2>
                {(Object.keys(METODO_TEXTO) as MetodoPago[]).map((m) => {
                  const v = r.por_metodo[m];
                  const pct = r.cobrado_usd ? ((v?.usd || 0) / r.cobrado_usd) * 100 : 0;
                  return (
                    <div key={m} className="py-1.5 text-sm">
                      <div className="flex justify-between"><span>{METODO_TEXTO[m]}</span><span>{usd(v?.usd || 0)}{v?.bs ? ` · ${bs(v.bs)}` : ''}</span></div>
                      <div className="mt-1 h-2 rounded-full bg-crema"><div className="h-2 rounded-full bg-naranja" style={{ width: `${pct}%` }} /></div>
                    </div>
                  );
                })}
                {r.cancelados > 0 && <p className="mt-2 text-xs text-red-600">{r.cancelados} pedido(s) cancelado(s)</p>}
              </section>
            </div>

            {r.por_dia.length > 1 && (
              <section className="tarjeta">
                <h2 className="mb-3 font-bold">Ventas por día</h2>
                <div className="flex h-40 items-end gap-1">
                  {r.por_dia.map((d) => (
                    <div key={d.dia} className="group flex flex-1 flex-col items-center justify-end" title={`${d.dia}: ${usd(d.usd)} (${d.n} pedidos)`}>
                      <div className="w-full rounded-t bg-oliva transition group-hover:bg-naranja" style={{ height: `${(Number(d.usd) / maxDia) * 100}%` }} />
                      <span className="mt-1 text-[0.6rem] text-taupe">{d.dia.slice(8)}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="tarjeta">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h2 className="font-bold">Actividad y alertas de seguridad</h2>
                <span className="text-xs text-taupe">Últimos 15 eventos</span>
              </div>
              {eventos.length === 0 ? (
                <p className="text-sm text-taupe">Sin alertas recientes registradas.</p>
              ) : (
                <div className="divide-y divide-ciruela/10">
                  {eventos.map((ev) => {
                    const chipClase =
                      ev.severidad === 'critica'
                        ? 'bg-red-600 text-white'
                        : ev.severidad === 'alerta'
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-crema text-ciruela';
                    const d = ev.detalle || {};
                    const partesDetalle = [
                      d.mesa ? `Mesa ${String(d.mesa)}` : null,
                      d.numero ? `Pedido #${String(d.numero)}` : null,
                      d.pendiente_usd != null ? `Pendiente ${usd(Number(d.pendiente_usd))}` : null,
                      d.referencia ? `Ref. ${String(d.referencia)}` : null,
                      d.valor ? `Tasa ${bs(Number(d.valor))}` : null,
                      d.usuario ? `@${String(d.usuario)}` : null,
                      d.objetivo_nombre ? String(d.objetivo_nombre) : null,
                    ].filter(Boolean);
                    return (
                      <div key={ev.id} className="flex flex-wrap items-start justify-between gap-2 py-2.5 text-sm">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`chip ${chipClase}`}>
                              {ev.severidad === 'critica' ? 'Crítica' : ev.severidad === 'alerta' ? 'Alerta' : 'Info'}
                            </span>
                            <span className="font-semibold">{TEXTO_ACCION[ev.accion] || ev.accion}</span>
                          </div>
                          <p className="mt-0.5 text-xs text-taupe">
                            {ev.actor_nombre ? `${ev.actor_nombre}` : 'Sistema / Público'}
                            {partesDetalle.length > 0 ? ` · ${partesDetalle.join(' · ')}` : ''}
                          </p>
                        </div>
                        <span className="shrink-0 text-xs text-taupe">
                          {new Date(ev.created_at).toLocaleDateString('es-VE', { day: '2-digit', month: '2-digit', timeZone: 'America/Caracas' })} · {hora(ev.created_at)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </>
  );
}
