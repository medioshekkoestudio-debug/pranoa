'use client';
import { useCallback, useMemo, useState } from 'react';
import { CabeceraPanel } from '@/components/CabeceraPanel';
import { Hoja } from '@/components/Hoja';
import { FormPago } from '@/components/FormPago';
import { supabaseNavegador } from '@/lib/supabase/cliente';
import { useTiempoReal } from '@/lib/tiempoReal';
import { cambiarEstado, hacer, rpc } from '@/lib/acciones';
import { ESTADO_TEXTO, METODO_TEXTO, aBs, bs, hora, minutosDesde, usd } from '@/lib/formato';
import type { EstadoPedido, Pago, Pedido, Perfil, Zona } from '@/lib/tipos';

const GRUPOS: { titulo: string; estados: EstadoPedido[] }[] = [
  { titulo: 'Por confirmar', estados: ['por_aprobar'] },
  { titulo: 'En cocina', estados: ['nuevo', 'preparando'] },
  { titulo: 'Listos para despachar', estados: ['listo'] },
  { titulo: 'En ruta', estados: ['en_ruta'] },
];

type RangoHistorial = 'hoy' | '7d' | '30d' | 'todos';

function fechaCorta(iso: string) {
  return new Date(iso).toLocaleDateString('es-VE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'America/Caracas',
  });
}

export default function ControlDelivery() {
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [historial, setHistorial] = useState<Pedido[]>([]);
  const [pagos, setPagos] = useState<Pago[]>([]);
  const [motos, setMotos] = useState<Perfil[]>([]);
  const [todosMotos, setTodosMotos] = useState<Record<string, string>>({});
  const [zonas, setZonas] = useState<Record<string, string>>({});
  const [tasa, setTasa] = useState(0);
  const [cobrar, setCobrar] = useState<Pedido | null>(null);
  const [reciboAmpliado, setReciboAmpliado] = useState<string | null>(null);
  const [pestana, setPestana] = useState<'activos' | 'historial'>('activos');
  const [rango, setRango] = useState<RangoHistorial>('7d');
  const [filtroEstadoHist, setFiltroEstadoHist] = useState<'todos' | 'entregado' | 'cancelado'>('entregado');
  const [busqueda, setBusqueda] = useState('');
  const [expandido, setExpandido] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    const sb = supabaseNavegador();
    let desdeIso: string | null = null;
    if (rango === 'hoy') {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      desdeIso = d.toISOString();
    } else if (rango === '7d') {
      desdeIso = new Date(Date.now() - 7 * 86400e3).toISOString();
    } else if (rango === '30d') {
      desdeIso = new Date(Date.now() - 30 * 86400e3).toISOString();
    }

    let qHist = sb
      .from('pedidos')
      .select('*, pedido_items(*)')
      .eq('tipo', 'delivery')
      .in('estado', ['entregado', 'cancelado'])
      .order('cerrado_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      .limit(200);
    if (desdeIso) qHist = qHist.gte('created_at', desdeIso);

    const [p, m, z, a, h] = await Promise.all([
      sb
        .from('pedidos')
        .select('*, pedido_items(*)')
        .eq('tipo', 'delivery')
        .in('estado', ['por_aprobar', 'nuevo', 'preparando', 'listo', 'en_ruta'])
        .order('created_at'),
      sb.from('perfiles').select('*').eq('rol', 'motorizado').order('nombre'),
      sb.from('zonas_delivery').select('id, nombre'),
      sb.from('ajustes').select('tasa_bs').eq('id', 1).single(),
      qHist,
    ]);

    const ps = (p.data || []) as Pedido[];
    const hs = (h.data || []) as Pedido[];
    const listaMotos = (m.data || []) as Perfil[];
    setPedidos(ps);
    setHistorial(hs);
    setMotos(listaMotos.filter((x) => x.activo));
    setTodosMotos(Object.fromEntries(listaMotos.map((x) => [x.id, x.nombre])));
    setZonas(Object.fromEntries(((z.data || []) as Zona[]).map((x) => [x.id, x.nombre])));
    setTasa(Number(a.data?.tasa_bs || 0));

    const ids = [...ps.map((x) => x.id), ...hs.map((x) => x.id)];
    const pg = ids.length ? await sb.from('pagos').select('*').in('pedido_id', ids).order('created_at') : { data: [] };
    setPagos((pg.data || []) as Pago[]);
  }, [rango]);

  useTiempoReal(['pedidos', 'pagos'], cargar, 30000);

  const pagosDe = (id: string) => pagos.filter((p) => p.pedido_id === id);
  const pagado = (id: string) => pagosDe(id).filter((p) => p.verificado).reduce((s, p) => s + Number(p.monto_usd), 0);

  const historialFiltrado = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return historial.filter((p) => {
      if (filtroEstadoHist !== 'todos' && p.estado !== filtroEstadoHist) return false;
      if (!q) return true;
      return (
        String(p.numero).includes(q) ||
        (p.cliente_nombre || '').toLowerCase().includes(q) ||
        (p.cliente_telefono || '').toLowerCase().includes(q) ||
        (zonas[p.zona_id || ''] || '').toLowerCase().includes(q)
      );
    });
  }, [historial, filtroEstadoHist, busqueda, zonas]);

  const totalDespachados = historial.filter((p) => p.estado === 'entregado').length;

  return (
    <>
      <CabeceraPanel titulo="Delivery" />
      <main className="mx-auto max-w-6xl space-y-5 px-4 pt-4">
        {/* Pestañas: Activos vs Historial de pedidos despachados */}
        <div className="flex rounded-full bg-white p-1 shadow-sm ring-1 ring-ciruela/10">
          <button
            type="button"
            onClick={() => setPestana('activos')}
            className={`flex-1 rounded-full py-2.5 text-sm font-semibold transition ${
              pestana === 'activos' ? 'bg-oliva text-white shadow-sm' : 'text-ciruela'
            }`}
          >
            Activos ({pedidos.length})
          </button>
          <button
            type="button"
            onClick={() => setPestana('historial')}
            className={`flex-1 rounded-full py-2.5 text-sm font-semibold transition ${
              pestana === 'historial' ? 'bg-oliva text-white shadow-sm' : 'text-ciruela'
            }`}
          >
            Historial despachados ({totalDespachados})
          </button>
        </div>

        {pestana === 'historial' ? (
          <section className="space-y-4">
            {/* Filtros del historial */}
            <div className="tarjeta space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    ['hoy', 'Hoy'],
                    ['7d', '7 días'],
                    ['30d', '30 días'],
                    ['todos', 'Todos'],
                  ] as [RangoHistorial, string][]
                ).map(([k, t]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setRango(k)}
                    className={`btn-chico text-xs ${rango === k ? 'bg-ciruela text-crema' : 'bg-crema text-ciruela'}`}
                  >
                    {t}
                  </button>
                ))}
                <div className="ml-auto flex gap-1.5">
                  {(
                    [
                      ['entregado', 'Despachados'],
                      ['cancelado', 'Cancelados'],
                      ['todos', 'Todos'],
                    ] as ['entregado' | 'cancelado' | 'todos', string][]
                  ).map(([k, t]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setFiltroEstadoHist(k)}
                      className={`chip border py-1 text-xs ${
                        filtroEstadoHist === k ? 'border-oliva bg-oliva text-white' : 'border-ciruela/15 bg-white text-ciruela'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
              <input
                className="campo py-2 text-sm"
                placeholder="Buscar por # pedido, nombre, teléfono o zona…"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
              />
            </div>

            {historialFiltrado.length === 0 ? (
              <p className="tarjeta text-center text-taupe">No hay pedidos despachados en este periodo.</p>
            ) : (
              <div className="space-y-3">
                {historialFiltrado.map((p) => {
                  const total = Number(p.subtotal_usd) + Number(p.iva_usd || 0) + Number(p.costo_envio_usd);
                  const pgs = pagosDe(p.id);
                  const pg = pagado(p.id);
                  const abierto = expandido === p.id;
                  const etapas = [
                    { label: 'Recibido', at: p.created_at },
                    { label: 'Confirmado', at: p.aprobado_at },
                    { label: 'En cocina', at: p.iniciado_at },
                    { label: 'Listo', at: p.listo_at },
                    { label: p.estado === 'cancelado' ? 'Cancelado' : 'Entregado', at: p.cerrado_at },
                  ].filter((e) => !!e.at);

                  return (
                    <article key={p.id} className="tarjeta space-y-3">
                      <button
                        type="button"
                        onClick={() => setExpandido(abierto ? null : p.id)}
                        className="flex w-full items-start justify-between gap-3 text-left"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-bold text-ciruela">#{p.numero} · {p.cliente_nombre || 'Sin nombre'}</p>
                            <span
                              className={`chip ${
                                p.estado === 'entregado'
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-red-600 text-white'
                              }`}
                            >
                              {p.estado === 'entregado' ? 'Despachado / Entregado' : 'Cancelado'}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-taupe">
                            {fechaCorta(p.created_at)} · {hora(p.created_at)}
                            {zonas[p.zona_id || ''] ? ` · ${zonas[p.zona_id || '']}` : ''}
                            {p.motorizado_id && todosMotos[p.motorizado_id] ? ` · 🛵 ${todosMotos[p.motorizado_id]}` : ''}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="text-base font-bold text-oliva">{usd(total)}</p>
                          {tasa > 0 && <p className="text-xs text-taupe">{bs(aBs(total, tasa))}</p>}
                          <span className="text-xs font-semibold text-oliva">{abierto ? 'Ocultar ▲' : 'Ver detalle ▼'}</span>
                        </div>
                      </button>

                      {abierto && (
                        <div className="space-y-3 border-t border-ciruela/10 pt-3 text-sm">
                          {/* Datos completos del cliente y entrega */}
                          <div className="grid gap-2 rounded-xl bg-crema/70 p-3 text-xs sm:grid-cols-2">
                            <p><b>Cliente:</b> {p.cliente_nombre || '—'}</p>
                            <p>
                              <b>Teléfono:</b>{' '}
                              {p.cliente_telefono ? (
                                <>
                                  <a className="font-semibold text-oliva underline" href={`tel:${p.cliente_telefono}`}>{p.cliente_telefono}</a>
                                  {' · '}
                                  <a
                                    className="font-semibold text-oliva underline"
                                    target="_blank"
                                    rel="noreferrer"
                                    href={`https://wa.me/${p.cliente_telefono.replace(/\D/g, '').replace(/^0/, '58')}`}
                                  >
                                    WhatsApp
                                  </a>
                                </>
                              ) : '—'}
                            </p>
                            <p><b>Zona de entrega:</b> {zonas[p.zona_id || ''] || '—'}</p>
                            <p><b>Motorizado:</b> {(p.motorizado_id && todosMotos[p.motorizado_id]) || 'No asignado'}</p>
                            <p className="sm:col-span-2"><b>Dirección exacta:</b> {p.direccion || '—'}</p>
                            {p.latitud != null && p.longitud != null && (
                              <p className="sm:col-span-2">
                                <a
                                  href={`https://www.google.com/maps?q=${p.latitud},${p.longitud}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-semibold text-oliva underline"
                                >
                                  📍 Ver ubicación exacta en Google Maps →
                                </a>
                              </p>
                            )}
                            {p.notas && <p className="sm:col-span-2"><b>Indicaciones:</b> {p.notas}</p>}
                            <p className="sm:col-span-2"><b>Forma de pagar:</b> {p.forma_pago || (pgs[0] ? (pgs[0].metodo_nombre || METODO_TEXTO[pgs[0].metodo]) : '—')}</p>
                          </div>

                          {/* Platos y desglose */}
                          <div className="rounded-xl border border-ciruela/10 p-3">
                            <p className="mb-1.5 text-xs font-bold uppercase tracking-wider text-taupe">Platos del pedido</p>
                            <ul className="space-y-1 text-sm">
                              {p.pedido_items?.map((i) => (
                                <li key={i.id} className="flex justify-between gap-2">
                                  <span>
                                    <b>{i.cantidad} ×</b> {i.nombre}
                                    {i.notas && <span className="block text-xs text-taupe">↳ {i.notas}</span>}
                                  </span>
                                  <span className="shrink-0 font-semibold">{usd(Number(i.precio_usd) * i.cantidad)}</span>
                                </li>
                              ))}
                            </ul>
                            <div className="mt-2 space-y-0.5 border-t border-ciruela/10 pt-2 text-xs">
                              <div className="flex justify-between text-taupe"><span>Subtotal platos</span><span>{usd(Number(p.subtotal_usd))}</span></div>
                              {Number(p.iva_usd || 0) > 0 && (
                                <div className="flex justify-between text-taupe"><span>IVA ({Number(p.iva_porcentaje || 16)}%)</span><span>{usd(Number(p.iva_usd))}</span></div>
                              )}
                              <div className="flex justify-between text-taupe"><span>Envío</span><span>{usd(Number(p.costo_envio_usd))}</span></div>
                              <div className="flex justify-between text-sm font-bold text-ciruela"><span>Total</span><span>{usd(total)}</span></div>
                            </div>
                          </div>

                          {/* Recorrido por cada etapa */}
                          {etapas.length > 0 && (
                            <div className="rounded-xl bg-white p-3 ring-1 ring-ciruela/10">
                              <p className="mb-2 text-xs font-bold uppercase tracking-wider text-taupe">Recorrido de etapas</p>
                              <div className="flex flex-wrap gap-2">
                                {etapas.map((et) => (
                                  <span key={et.label} className="chip bg-crema py-1 text-xs text-ciruela">
                                    ✓ {et.label}: <b className="ml-1">{hora(et.at!)}</b>
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Pagos registrados y fotos de recibos */}
                          <div className="rounded-xl bg-white p-3 ring-1 ring-ciruela/10">
                            <div className="mb-1.5 flex items-center justify-between">
                              <p className="text-xs font-bold uppercase tracking-wider text-taupe">Pagos y comprobantes</p>
                              <span className={`text-xs font-bold ${pg + 0.009 >= total ? 'text-emerald-700' : 'text-red-600'}`}>
                                Cobrado: {usd(pg)} / {usd(total)}
                              </span>
                            </div>
                            {pgs.length === 0 ? (
                              <p className="text-xs text-taupe">Sin pagos registrados en sistema.</p>
                            ) : (
                              <div className="space-y-2">
                                {pgs.map((pv) => (
                                  <div key={pv.id} className="flex items-center justify-between gap-2 rounded-lg bg-crema/50 p-2 text-xs">
                                    <div>
                                      <p className="font-semibold">
                                        {pv.metodo_nombre || METODO_TEXTO[pv.metodo]}
                                        {pv.referencia && <> · ref <span className="font-mono">{pv.referencia}</span></>}
                                      </p>
                                      <p className="text-taupe">
                                        {usd(pv.monto_usd)}{pv.monto_bs ? ` · ${bs(pv.monto_bs)}` : ''} · {hora(pv.created_at)}
                                        {' · '}
                                        <span className={pv.estado_pago === 'no_aprobado' ? 'font-bold text-red-600' : pv.verificado ? 'font-bold text-emerald-700' : 'font-bold text-amber-700'}>
                                          {pv.estado_pago === 'no_aprobado' ? 'No aprobado' : pv.verificado ? 'Aprobado' : 'Por verificar'}
                                        </span>
                                      </p>
                                    </div>
                                    {pv.comprobante_url && (
                                      <button
                                        type="button"
                                        onClick={() => setReciboAmpliado(pv.comprobante_url!)}
                                        className="h-12 w-12 shrink-0 overflow-hidden rounded-lg ring-2 ring-oliva/30"
                                        title="Ver foto del recibo"
                                      >
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img src={pv.comprobante_url} alt="Recibo" className="h-full w-full object-cover" />
                                      </button>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        ) : GRUPOS.map((g) => {
          const lista = pedidos.filter((p) => g.estados.includes(p.estado));
          return (
            <section key={g.titulo}>
              <h2 className="mb-2 font-bold">{g.titulo} <span className="text-taupe">({lista.length})</span></h2>
              {lista.length === 0 && <p className="text-sm text-taupe">—</p>}
              <div className="grid gap-3 md:grid-cols-2">
                {lista.map((p) => {
                  const total = Number(p.subtotal_usd) + Number(p.iva_usd || 0) + Number(p.costo_envio_usd);
                  const pgs = pagosDe(p.id);
                  const pg = pagado(p.id);
                  const reportado = pgs.find((x) => !x.verificado && x.estado_pago !== 'no_aprobado');
                  const rechazado = pgs.find((x) => x.estado_pago === 'no_aprobado');
                  const pagoNoAprobado = pg + 0.009 < total && !reportado && !!rechazado;
                  const etiquetaEstado = pagoNoAprobado ? 'No aprobado' : ESTADO_TEXTO[p.estado];
                  const claseEstado = pagoNoAprobado
                    ? 'bg-red-600 text-white'
                    : p.estado === 'por_aprobar'
                      ? 'bg-amber-400 text-ciruela'
                      : p.estado === 'listo'
                        ? 'bg-emerald-600 text-white'
                        : p.estado === 'en_ruta'
                          ? 'bg-sky-600 text-white'
                          : 'bg-naranja/15 text-naranja-oscuro';
                  return (
                    <article key={p.id} className={`tarjeta ${pagoNoAprobado ? 'ring-2 ring-red-400' : ''}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-bold">#{p.numero} · {p.cliente_nombre}</p>
                          <p className="text-sm text-taupe">{zonas[p.zona_id || '']} · {hora(p.created_at)} ({minutosDesde(p.created_at)} min)</p>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <span className={`chip ${claseEstado}`}>{etiquetaEstado}</span>
                          {pg + 0.009 >= total && <span className="chip bg-emerald-100 text-emerald-800">Pago aprobado</span>}
                          {reportado && <span className="chip bg-amber-100 text-amber-900">Pago por verificar</span>}
                        </div>
                      </div>
                      <p className="mt-2 text-sm">{p.direccion}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm">
                        <a className="font-semibold text-oliva" href={`tel:${p.cliente_telefono}`}>{p.cliente_telefono}</a>
                        {p.cliente_telefono && (
                          <a
                            className="btn-chico bg-emerald-600 py-1 text-xs text-white hover:bg-emerald-700"
                            target="_blank"
                            rel="noopener noreferrer"
                            href={`https://wa.me/${p.cliente_telefono.replace(/\D/g, '').replace(/^0/, '58')}?text=${encodeURIComponent(`Hola ${p.cliente_nombre || ''}, te escribimos de Pranoa sobre tu pedido #${p.numero}.`.trim())}`}
                          >
                            💬 WhatsApp al cliente
                          </a>
                        )}
                        {p.latitud != null && p.longitud != null && (
                          <a
                            className="btn-chico bg-sky-600 py-1 text-xs text-white hover:bg-sky-700"
                            target="_blank"
                            rel="noopener noreferrer"
                            href={`https://www.google.com/maps?q=${p.latitud},${p.longitud}`}
                          >
                            📍 Ver en mapa
                          </a>
                        )}
                      </div>
                      <ul className="mt-2 text-sm text-taupe">
                        {p.pedido_items?.map((i) => <li key={i.id}>{i.cantidad} × {i.nombre}{i.notas ? ` (${i.notas})` : ''}</li>)}
                      </ul>
                      {p.notas && <p className="mt-1 text-sm">Indicaciones: {p.notas}</p>}
                      {p.forma_pago && <p className="mt-1 text-xs font-semibold text-oliva">Forma de pago: {p.forma_pago}</p>}
                      <div className="mt-2 space-y-0.5 rounded-xl bg-crema/70 px-3 py-2 text-sm">
                        <div className="flex justify-between">
                          <span>Total {usd(total)}</span>
                          <span className={pg + 0.009 >= total ? 'font-semibold text-emerald-700' : 'text-red-600'}>
                            {pg + 0.009 >= total ? 'Pagado' : `Pagado ${usd(pg)}`}
                          </span>
                        </div>
                        {Number(p.iva_usd || 0) > 0 && (
                          <p className="text-xs text-taupe">
                            Subtotal {usd(Number(p.subtotal_usd))} + IVA ({Number(p.iva_porcentaje || 16)}%) {usd(Number(p.iva_usd))} + Envío {usd(Number(p.costo_envio_usd))}
                          </p>
                        )}
                      </div>
                      {pagosDe(p.id).filter((x) => x.verificado && x.comprobante_url).map((pv) => (
                        <button
                          key={pv.id}
                          type="button"
                          onClick={() => setReciboAmpliado(pv.comprobante_url!)}
                          className="mt-2 flex items-center gap-2 rounded-xl bg-emerald-50 p-2 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={pv.comprobante_url!} alt="Recibo" className="h-10 w-10 rounded-lg object-cover" />
                          <span>Ver recibo verificado ({pv.metodo_nombre || METODO_TEXTO[pv.metodo]})</span>
                        </button>
                      ))}
                      {reportado && (
                        <div className="mt-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-sm">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p>
                                Reportó <b>{reportado.metodo_nombre || METODO_TEXTO[reportado.metodo]}</b>
                                {reportado.referencia && <> · ref <b className="font-mono">{reportado.referencia}</b></>} · {usd(reportado.monto_usd)}
                              </p>
                            </div>
                            {reportado.comprobante_url && (
                              <button
                                type="button"
                                onClick={() => setReciboAmpliado(reportado.comprobante_url!)}
                                className="h-14 w-14 shrink-0 overflow-hidden rounded-lg ring-2 ring-amber-400"
                                title="Ver foto del recibo"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={reportado.comprobante_url} alt="Recibo" className="h-full w-full object-cover" />
                              </button>
                            )}
                          </div>
                          <div className="mt-2 flex gap-2">
                            <button className="btn-chico bg-oliva text-white" onClick={() => hacer(rpc('verificar_pago', { p_pago: reportado.id, p_ok: true })).then(cargar)}>Aprobar pago</button>
                            <button className="btn-peligro py-1" onClick={() => confirm('¿Marcar este pago como NO aprobado?') && hacer(rpc('verificar_pago', { p_pago: reportado.id, p_ok: false })).then(cargar)}>No aprobar pago</button>
                          </div>
                        </div>
                      )}
                      {rechazado && (
                        <div className="mt-2 rounded-xl border border-red-300 bg-red-50 p-2.5 text-sm text-red-900">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="font-bold text-red-700">❌ Pago no aprobado</p>
                              <p className="text-xs">
                                {rechazado.metodo_nombre || METODO_TEXTO[rechazado.metodo]}
                                {rechazado.referencia && <> · ref <b className="font-mono">{rechazado.referencia}</b></>} · {usd(rechazado.monto_usd)}
                              </p>
                            </div>
                            {rechazado.comprobante_url && (
                              <button
                                type="button"
                                onClick={() => setReciboAmpliado(rechazado.comprobante_url!)}
                                className="h-14 w-14 shrink-0 overflow-hidden rounded-lg ring-2 ring-red-400"
                                title="Ver foto del recibo"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={rechazado.comprobante_url} alt="Recibo no aprobado" className="h-full w-full object-cover" />
                              </button>
                            )}
                          </div>
                          <div className="mt-2 flex gap-2">
                            <button className="btn-chico bg-oliva text-xs text-white" onClick={() => hacer(rpc('verificar_pago', { p_pago: rechazado.id, p_ok: true })).then(cargar)}>Aprobar ahora</button>
                          </div>
                        </div>
                      )}

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {p.estado === 'por_aprobar' && (
                          <button className="btn-chico bg-oliva py-2 text-white" onClick={() => hacer(cambiarEstado(p.id, 'nuevo'))}>Confirmar y enviar a cocina</button>
                        )}
                        {['listo', 'nuevo', 'preparando', 'por_aprobar'].includes(p.estado) && (
                          <select className="rounded-full border border-ciruela/15 bg-white px-3 py-1.5 text-sm" value={p.motorizado_id || ''}
                            onChange={(e) => hacer(rpc('asignar_motorizado', { p_pedido: p.id, p_motorizado: e.target.value || null }))}>
                            <option value="">Motorizado…</option>
                            {motos.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
                          </select>
                        )}
                        {p.estado === 'listo' && (
                          <button className="btn-chico bg-naranja py-2 text-white" disabled={!p.motorizado_id} onClick={() => hacer(cambiarEstado(p.id, 'en_ruta'))}>Despachar</button>
                        )}
                        {p.estado === 'en_ruta' && (
                          <button className="btn-chico bg-emerald-600 py-2 text-white" onClick={() => hacer(cambiarEstado(p.id, 'entregado'))}>Entregado</button>
                        )}
                        {pg + 0.009 < total && <button className="btn-chico bg-crema" onClick={() => setCobrar(p)}>Registrar pago</button>}
                        <button className="btn-peligro py-1" onClick={() => confirm('¿Cancelar este pedido?') && hacer(cambiarEstado(p.id, 'cancelado'))}>Cancelar</button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })}
      </main>

      <Hoja abierta={!!cobrar} onCerrar={() => setCobrar(null)} titulo={`Pago delivery #${cobrar?.numero ?? ''}`}>
        {cobrar && (
          <FormPago pedidoId={cobrar.id} tasa={tasa}
            sugerido={Math.max(0, Number(cobrar.subtotal_usd) + Number(cobrar.iva_usd || 0) + Number(cobrar.costo_envio_usd) - pagado(cobrar.id))}
            onListo={() => { setCobrar(null); cargar(); }} />
        )}
      </Hoja>

      {reciboAmpliado && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setReciboAmpliado(null)}
        >
          <div className="relative max-h-[90vh] max-w-2xl" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setReciboAmpliado(null)}
              className="absolute -right-2 -top-2 flex h-9 w-9 items-center justify-center rounded-full bg-white text-xl font-bold text-ciruela shadow-lg"
              aria-label="Cerrar recibo"
            >
              ×
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={reciboAmpliado} alt="Recibo ampliado" className="max-h-[85vh] w-auto rounded-2xl bg-white object-contain shadow-2xl" />
          </div>
        </div>
      )}
    </>
  );
}
