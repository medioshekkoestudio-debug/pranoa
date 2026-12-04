'use client';
import { useCallback, useState } from 'react';
import Link from 'next/link';
import { CabeceraPanel } from '@/components/CabeceraPanel';
import { Hoja } from '@/components/Hoja';
import { PreCuenta } from '@/components/PreCuenta';
import { TasaDelDia } from '@/components/TasaDelDia';
import { supabaseNavegador } from '@/lib/supabase/cliente';
import { useTiempoReal } from '@/lib/tiempoReal';
import { hacer, rpc } from '@/lib/acciones';
import { METODO_TEXTO, bs, hora, hoyVE, minutosDesde, usd } from '@/lib/formato';
import type { Ajustes, Cuenta, Llamada, MetodoPago, Pago, Pedido } from '@/lib/tipos';

interface PagoConDetalle extends Pago {
  pedidos: {
    numero: number;
    cliente_nombre: string | null;
    cliente_telefono: string | null;
    direccion: string | null;
    notas: string | null;
    forma_pago: string | null;
    latitud?: number | null;
    longitud?: number | null;
    zonas_delivery: { nombre: string } | null;
  } | null;
}

export default function Caja() {
  const [aj, setAj] = useState<Ajustes | null>(null);
  const [cuentas, setCuentas] = useState<(Cuenta & { mesas: { numero: number; nombre?: string } })[]>([]);
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [pagosCuentas, setPagosCuentas] = useState<Pago[]>([]);
  const [porVerificar, setPorVerificar] = useState<PagoConDetalle[]>([]);
  const [noAprobados, setNoAprobados] = useState<PagoConDetalle[]>([]);
  const [hoy, setHoy] = useState<PagoConDetalle[]>([]);
  const [llamadas, setLlamadas] = useState<Llamada[]>([]);
  const [resumenVivo, setResumenVivo] = useState({ delivery: 0, reservas: 0 });
  const [reciboAmpliado, setReciboAmpliado] = useState<string | null>(null);
  const [cuentaPreCuenta, setCuentaPreCuenta] = useState<(Cuenta & { mesas: { numero: number; nombre?: string } }) | null>(null);

  const cargar = useCallback(async () => {
    const sb = supabaseNavegador();
    const inicio = new Date(); inicio.setHours(0, 0, 0, 0);
    const hoyFecha = hoyVE();
    const selPago = '*, pedidos(numero, cliente_nombre, cliente_telefono, direccion, notas, forma_pago, latitud, longitud, zonas_delivery(nombre))';
    const [a, c, v, h, l, delivRes, resvRes] = await Promise.all([
      sb.from('ajustes').select('*').eq('id', 1).single(),
      sb.from('cuentas').select('*, mesas(numero, nombre)').eq('abierta', true).order('abierta_at'),
      sb.from('pagos').select(selPago).eq('verificado', false).order('created_at'),
      sb.from('pagos').select(selPago).eq('verificado', true).gte('created_at', inicio.toISOString()).order('created_at', { ascending: false }),
      sb.from('llamadas').select('*').eq('atendida', false).eq('tipo', 'cuenta'),
      sb.from('pedidos').select('id', { count: 'exact', head: true }).eq('tipo', 'delivery').in('estado', ['por_aprobar', 'nuevo', 'preparando', 'listo', 'en_ruta']),
      sb.from('reservas').select('id', { count: 'exact', head: true }).in('estado', ['pendiente', 'confirmada']).gte('fecha', hoyFecha),
    ]);
    setAj(a.data as Ajustes);
    const cs = (c.data || []) as (Cuenta & { mesas: { numero: number; nombre?: string } })[];
    setCuentas(cs);
    const sinVerif = (v.data || []) as unknown as PagoConDetalle[];
    setPorVerificar(sinVerif.filter((p) => p.estado_pago !== 'no_aprobado'));
    setNoAprobados(sinVerif.filter((p) => p.estado_pago === 'no_aprobado'));
    setHoy((h.data || []) as unknown as PagoConDetalle[]);
    setLlamadas((l.data || []) as Llamada[]);
    setResumenVivo({ delivery: delivRes.count || 0, reservas: resvRes.count || 0 });
    const ids = cs.map((x) => x.id);
    if (ids.length) {
      const [p, pg] = await Promise.all([
        sb.from('pedidos').select('id, numero, cuenta_id, subtotal_usd, iva_usd, iva_porcentaje, estado, created_at, pedido_items(*)').in('cuenta_id', ids).neq('estado', 'cancelado').order('created_at'),
        sb.from('pagos').select('id, cuenta_id, monto_usd, verificado').in('cuenta_id', ids),
      ]);
      setPedidos((p.data || []) as Pedido[]);
      setPagosCuentas((pg.data || []) as Pago[]);
    } else { setPedidos([]); setPagosCuentas([]); }
  }, []);

  useTiempoReal(['pagos', 'cuentas', 'pedidos', 'llamadas', 'ajustes', 'reservas'], cargar, 30000);

  const totalCuenta = (id: string) =>
    pedidos.filter((p) => p.cuenta_id === id).reduce((s, p) => s + Number(p.subtotal_usd) + Number(p.iva_usd || 0), 0);
  const pagadoCuenta = (id: string) => pagosCuentas.filter((p) => p.cuenta_id === id && p.verificado).reduce((s, p) => s + Number(p.monto_usd), 0);
  const porMetodo = hoy.reduce<Record<string, { usd: number; bs: number }>>((acc, p) => {
    acc[p.metodo] = acc[p.metodo] || { usd: 0, bs: 0 };
    acc[p.metodo].usd += Number(p.monto_usd);
    acc[p.metodo].bs += Number(p.monto_bs || 0);
    return acc;
  }, {});
  const solicitudesFactura = cuentas.filter((c) => c.factura_estado === 'solicitada');

  const enlaceWaCliente = (tel: string | null | undefined, texto: string) => {
    if (!tel) return null;
    const limpio = tel.replace(/\D/g, '').replace(/^0/, '58');
    return limpio.length >= 10 ? `https://wa.me/${limpio}?text=${encodeURIComponent(texto)}` : null;
  };

  const renderTarjetaPago = (p: PagoConDetalle, modo: 'pendiente' | 'verificado' | 'no_aprobado') => {
    const forma = p.metodo_nombre || p.pedidos?.forma_pago || METODO_TEXTO[p.metodo];
    const waUrl = enlaceWaCliente(
      p.pedidos?.cliente_telefono,
      `Hola ${p.pedidos?.cliente_nombre || ''}, te escribimos de Pranoa respecto al pago de tu pedido #${p.pedidos?.numero ?? ''} (${forma}${p.referencia ? `, ref ${p.referencia}` : ''}).`.trim(),
    );
    return (
      <div key={p.id} className="border-t border-ciruela/10 py-3 first:border-0">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="font-semibold">
                {forma}
                {p.referencia && <> · ref <span className="font-mono">{p.referencia}</span></>}
              </p>
              {modo === 'no_aprobado' && <span className="chip bg-red-600 text-white">No aprobado</span>}
              {modo === 'verificado' && <span className="chip bg-emerald-100 text-emerald-800">Aprobado</span>}
              {modo === 'pendiente' && <span className="chip bg-amber-100 text-amber-900">Por verificar</span>}
            </div>
            <p className="text-sm font-bold text-oliva">
              {usd(p.monto_usd)}{p.monto_bs ? ` · ${bs(p.monto_bs)}` : ''}
              <span className="ml-2 text-xs font-normal text-taupe">{hora(p.created_at)}</span>
            </p>
          </div>
          {p.comprobante_url && (
            <button
              type="button"
              onClick={() => setReciboAmpliado(p.comprobante_url!)}
              className="group relative h-16 w-16 shrink-0 overflow-hidden rounded-xl ring-2 ring-oliva/30 transition hover:scale-105"
              title="Ver foto del recibo en grande"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.comprobante_url} alt="Recibo de pago" className="h-full w-full object-cover" />
              <span className="absolute inset-x-0 bottom-0 bg-black/55 text-[0.6rem] font-semibold text-white">Ver recibo</span>
            </button>
          )}
        </div>

        {p.pedidos ? (
          <div className="mt-2 space-y-0.5 rounded-xl bg-crema/70 p-2.5 text-xs text-ciruela">
            <p className="font-bold text-ciruela">Delivery #{p.pedidos.numero}</p>
            {p.pedidos.cliente_nombre && <p><b>Nombre:</b> {p.pedidos.cliente_nombre}</p>}
            {p.pedidos.cliente_telefono && (
              <p>
                <b>Teléfono:</b>{' '}
                <a className="font-semibold text-oliva underline" href={`tel:${p.pedidos.cliente_telefono}`}>{p.pedidos.cliente_telefono}</a>
              </p>
            )}
            {p.pedidos.zonas_delivery?.nombre && <p><b>Zona de entrega:</b> {p.pedidos.zonas_delivery.nombre}</p>}
            {p.pedidos.direccion && <p><b>Dirección exacta:</b> {p.pedidos.direccion}</p>}
            {p.pedidos.latitud != null && p.pedidos.longitud != null && (
              <p>
                <a
                  href={`https://www.google.com/maps?q=${p.pedidos.latitud},${p.pedidos.longitud}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-oliva underline"
                >
                  📍 Ver ubicación exacta en Google Maps →
                </a>
              </p>
            )}
            {p.pedidos.notas && <p><b>Indicaciones:</b> {p.pedidos.notas}</p>}
            <p><b>Forma de pagar:</b> {forma}</p>
          </div>
        ) : (
          <p className="mt-1 text-xs text-taupe">Pago de mesa en salón</p>
        )}

        {modo === 'pendiente' && (
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button className="btn-chico bg-oliva text-white" onClick={() => hacer(rpc('verificar_pago', { p_pago: p.id, p_ok: true })).then(cargar)}>Aprobar pago</button>
            <button className="btn-peligro py-1" onClick={() => confirm('¿Marcar este pago como NO aprobado?') && hacer(rpc('verificar_pago', { p_pago: p.id, p_ok: false })).then(cargar)}>No aprobar pago</button>
            {waUrl && (
              <a href={waUrl} target="_blank" rel="noopener noreferrer" className="btn-chico bg-emerald-600 text-white hover:bg-emerald-700">
                💬 WhatsApp
              </a>
            )}
          </div>
        )}
        {modo === 'no_aprobado' && (
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button className="btn-chico bg-oliva text-white" onClick={() => hacer(rpc('verificar_pago', { p_pago: p.id, p_ok: true })).then(cargar)}>Aprobar ahora</button>
            {waUrl && (
              <a href={waUrl} target="_blank" rel="noopener noreferrer" className="btn-chico bg-emerald-600 text-white hover:bg-emerald-700">
                💬 WhatsApp al cliente
              </a>
            )}
          </div>
        )}
        {modo === 'verificado' && waUrl && (
          <div className="mt-2 flex">
            <a href={waUrl} target="_blank" rel="noopener noreferrer" className="btn-chico bg-emerald-600 text-xs text-white hover:bg-emerald-700">
              💬 WhatsApp al cliente
            </a>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <CabeceraPanel titulo="Caja" />
      <main className="mx-auto max-w-6xl space-y-4 px-4 pt-4">
        {/* Resumen rápido en vivo (solo visible para Caja y Administrador) */}
        <section className="grid grid-cols-3 gap-2.5">
          <Link
            href="/panel/delivery"
            className={`rounded-2xl p-3.5 text-white shadow-sm transition hover:-translate-y-0.5 active:scale-[0.98] ${
              resumenVivo.delivery > 0 ? 'bg-naranja' : 'bg-oliva'
            }`}
          >
            <p className="text-xs opacity-90">Deliveries activos</p>
            <p className="mt-0.5 text-2xl font-bold">{resumenVivo.delivery}</p>
            <p className="mt-1 text-[0.7rem] font-semibold opacity-90">Ir a delivery →</p>
          </Link>
          <Link
            href="/panel/reservas"
            className={`rounded-2xl p-3.5 text-white shadow-sm transition hover:-translate-y-0.5 active:scale-[0.98] ${
              resumenVivo.reservas > 0 ? 'bg-naranja' : 'bg-oliva'
            }`}
          >
            <p className="text-xs opacity-90">Reservas activas</p>
            <p className="mt-0.5 text-2xl font-bold">{resumenVivo.reservas}</p>
            <p className="mt-1 text-[0.7rem] font-semibold opacity-90">Ver reservas →</p>
          </Link>
          <Link
            href="/panel/mesas"
            className="rounded-2xl bg-oliva p-3.5 text-white shadow-sm transition hover:-translate-y-0.5 active:scale-[0.98]"
          >
            <p className="text-xs opacity-90">Mesas abiertas</p>
            <p className="mt-0.5 text-2xl font-bold">{cuentas.length}</p>
            <p className="mt-1 text-[0.7rem] font-semibold opacity-90">Ver mesas →</p>
          </Link>
        </section>

        <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          {aj && <TasaDelDia tasa={Number(aj.tasa_bs)} actualizada={aj.tasa_actualizada} fuente={aj.tasa_fuente} onCambio={cargar} />}

          {/* Solicitudes de factura enviadas por mesoneros */}
          <section className={`tarjeta ${solicitudesFactura.length > 0 ? 'ring-2 ring-red-400' : ''}`}>
            <h2 className="mb-2 font-bold">Solicitudes de factura ({solicitudesFactura.length})</h2>
            {solicitudesFactura.length === 0 && <p className="text-sm text-taupe">Sin solicitudes pendientes.</p>}
            {solicitudesFactura.map((c) => {
              const t = totalCuenta(c.id);
              const tasaActual = Number(aj?.tasa_bs || 0);
              return (
                <div key={c.id} className="border-t border-ciruela/10 py-3 first:border-0">
                  <div className="flex items-baseline justify-between">
                    <p className="font-bold text-red-700">
                      🧾 Mesa {c.mesas?.nombre || c.mesas?.numero}
                      {c.factura_solicitada_at && (
                        <span className="ml-2 text-xs font-normal text-taupe">hace {minutosDesde(c.factura_solicitada_at)} min</span>
                      )}
                    </p>
                    <div className="text-right">
                      <p className="font-bold">{usd(t)}</p>
                      {tasaActual > 0 && <p className="text-xs text-taupe">{bs(Math.round(t * tasaActual * 100) / 100)}</p>}
                    </div>
                  </div>
                  {(c.cliente_nombre || c.cliente_cedula || c.cliente_telefono || c.cliente_correo) && (
                    <div className="mt-1.5 space-y-0.5 rounded-xl bg-crema/70 p-2 text-xs text-ciruela">
                      {c.cliente_nombre && <p><b>Cliente:</b> {c.cliente_nombre}</p>}
                      {c.cliente_cedula && <p><b>Cédula / RIF:</b> {c.cliente_cedula}</p>}
                      {c.cliente_telefono && <p><b>Teléfono:</b> {c.cliente_telefono}</p>}
                      {c.cliente_correo && <p><b>Correo:</b> {c.cliente_correo}</p>}
                    </div>
                  )}
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn-chico flex-1 bg-indigo-600 py-2 text-white hover:bg-indigo-700"
                      onClick={() => hacer(rpc('marcar_factura_lista', { p_cuenta: c.id })).then(cargar)}
                    >
                      ✓ Factura lista (avisar mesonero)
                    </button>
                    <button
                      type="button"
                      className="btn-chico bg-crema py-2"
                      onClick={() => setCuentaPreCuenta(c)}
                    >
                      🧾 Ver pre-cuenta
                    </button>
                    <Link href={`/panel/mesas/${c.mesa_id}`} className="btn-chico bg-crema py-2">
                      Ver / Cobrar
                    </Link>
                  </div>
                </div>
              );
            })}
          </section>

          <section className="tarjeta">
            <h2 className="mb-2 font-bold">Pagos por verificar ({porVerificar.length})</h2>
            {porVerificar.length === 0 && <p className="text-sm text-taupe">Nada pendiente.</p>}
            {porVerificar.map((p) => renderTarjetaPago(p, 'pendiente'))}
          </section>

          {noAprobados.length > 0 && (
            <section className="tarjeta ring-2 ring-red-300">
              <h2 className="mb-2 font-bold text-red-700">Pagos no aprobados ({noAprobados.length})</h2>
              {noAprobados.map((p) => renderTarjetaPago(p, 'no_aprobado'))}
            </section>
          )}
        </div>

        <div className="space-y-4">
          <section className="tarjeta">
            <h2 className="mb-2 font-bold">Mesas abiertas ({cuentas.length})</h2>
            {cuentas.length === 0 && <p className="text-sm text-taupe">No hay mesas ocupadas.</p>}
            {cuentas.map((c) => {
              const t = totalCuenta(c.id);
              const pg = pagadoCuenta(c.id);
              const pide = llamadas.some((l) => l.mesa_id === c.mesa_id);
              return (
                <Link key={c.id} href={`/panel/mesas/${c.mesa_id}`}
                  className={`flex items-center justify-between border-t border-ciruela/10 py-2.5 first:border-0 ${pide ? 'font-semibold text-red-600' : ''}`}>
                  <span>Mesa {c.mesas?.nombre || c.mesas?.numero} {pide && '· pide la cuenta'} <span className="text-xs font-normal text-taupe">· {minutosDesde(c.abierta_at)} min</span></span>
                  <span className="text-right">{usd(t)}{pg > 0 && <span className="block text-xs text-emerald-700">pagado {usd(pg)}</span>}</span>
                </Link>
              );
            })}
          </section>

          <section className="tarjeta">
            <h2 className="mb-2 font-bold">Cobrado hoy</h2>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {(Object.keys(METODO_TEXTO) as MetodoPago[]).map((m) => (
                <div key={m} className="rounded-xl bg-crema/70 p-2">
                  <p className="text-xs text-taupe">{METODO_TEXTO[m]}</p>
                  <p className="font-bold">{usd(porMetodo[m]?.usd || 0)}</p>
                  {(porMetodo[m]?.bs || 0) > 0 && <p className="text-xs">{bs(porMetodo[m].bs)}</p>}
                </div>
              ))}
            </div>
            <p className="mt-3 text-right font-bold">Total: {usd(hoy.reduce((s, p) => s + Number(p.monto_usd), 0))}</p>
          </section>

          {/* Detalle de pagos verificados hoy (con foto del recibo y datos del cliente) */}
          <section className="tarjeta">
            <h2 className="mb-2 font-bold">Pagos verificados hoy ({hoy.length})</h2>
            {hoy.length === 0 && <p className="text-sm text-taupe">Aún no hay pagos verificados hoy.</p>}
            {hoy.map((p) => renderTarjetaPago(p, 'verificado'))}
          </section>
        </div>
        </div>
      </main>

      <Hoja
        abierta={Boolean(cuentaPreCuenta)}
        onCerrar={() => setCuentaPreCuenta(null)}
        titulo={`Pre-cuenta · Mesa ${cuentaPreCuenta?.mesas?.nombre || cuentaPreCuenta?.mesas?.numero || ''}`}
      >
        {cuentaPreCuenta && (
          <PreCuenta
            mesaNombre={cuentaPreCuenta.mesas?.nombre || String(cuentaPreCuenta.mesas?.numero || '')}
            cuenta={cuentaPreCuenta}
            pedidos={pedidos.filter((p) => p.cuenta_id === cuentaPreCuenta.id)}
            pagos={pagosCuentas.filter((p) => p.cuenta_id === cuentaPreCuenta.id)}
            tasa={Number(aj?.tasa_bs || 0)}
            negocio={aj || undefined}
            mostrarDatosCliente
            accionesInferiores={
              cuentaPreCuenta.factura_estado === 'solicitada' ? (
                <button
                  type="button"
                  className="btn-chico w-full bg-indigo-600 py-2.5 text-white hover:bg-indigo-700"
                  onClick={async () => {
                    const ok = await hacer(rpc('marcar_factura_lista', { p_cuenta: cuentaPreCuenta.id }));
                    if (ok) {
                      setCuentaPreCuenta(null);
                      cargar();
                    }
                  }}
                >
                  ✓ Factura lista (avisar mesonero)
                </button>
              ) : undefined
            }
          />
        )}
      </Hoja>

      {/* Visor ampliado del recibo de pago */}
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
            <img src={reciboAmpliado} alt="Recibo de pago ampliado" className="max-h-[85vh] w-auto rounded-2xl bg-white object-contain shadow-2xl" />
          </div>
        </div>
      )}
    </>
  );
}
