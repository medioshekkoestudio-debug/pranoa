'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { CabeceraPanel } from '@/components/CabeceraPanel';
import { Hoja } from '@/components/Hoja';
import { FormPago } from '@/components/FormPago';
import { PreCuenta } from '@/components/PreCuenta';
import { TomarPedido } from '@/components/TomarPedido';
import { usePerfil } from '../../MarcoPanel';
import { supabaseNavegador } from '@/lib/supabase/cliente';
import { useTiempoReal } from '@/lib/tiempoReal';
import { cambiarEstado, hacer, rpc } from '@/lib/acciones';
import { ESTILO_MESA, estadoMesa } from '@/lib/mesas';
import { ESTADO_TEXTO, METODO_TEXTO, aBs, bs, hora, minutosDesde, usd } from '@/lib/formato';
import type { Cuenta, Llamada, Mesa, Pago, Pedido } from '@/lib/tipos';

type Pestana = 'pedidos' | 'dividir' | 'cobrar';

export default function DetalleMesa() {
  const { id } = useParams<{ id: string }>();
  const perfil = usePerfil();
  const esCaja = perfil.rol === 'admin' || perfil.rol === 'cajero';
  const [mesa, setMesa] = useState<Mesa | null>(null);
  const [cuenta, setCuenta] = useState<Cuenta | null>(null);
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [pagos, setPagos] = useState<Pago[]>([]);
  const [llamadas, setLlamadas] = useState<Llamada[]>([]);
  const [libres, setLibres] = useState<Mesa[]>([]);
  const [tasa, setTasa] = useState(0);
  const [negocio, setNegocio] = useState<{ nombre?: string; lema?: string; direccion?: string | null }>({});
  const [pestana, setPestana] = useState<Pestana>('pedidos');
  const [hoja, setHoja] = useState<'' | 'pedido' | 'mover' | 'factura'>('');
  const [pasoFactura, setPasoFactura] = useState<'precuenta' | 'solicitar'>('precuenta');
  const [pedidoEditar, setPedidoEditar] = useState<Pedido | null>(null);
  const [datosFactura, setDatosFactura] = useState({ nombre: '', cedula: '', telefono: '', correo: '' });
  const [enviandoFactura, setEnviandoFactura] = useState(false);
  const [ahora, setAhora] = useState(Date.now());

  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);

  const cargar = useCallback(async () => {
    const sb = supabaseNavegador();
    const [m, c, a, l] = await Promise.all([
      sb.from('mesas').select('*').eq('id', id).single(),
      sb.from('cuentas').select('*').eq('mesa_id', id).eq('abierta', true).maybeSingle(),
      sb.from('ajustes').select('nombre, lema, direccion, tasa_bs').eq('id', 1).single(),
      sb.from('llamadas').select('*').eq('mesa_id', id).eq('atendida', false),
    ]);
    setMesa(m.data as Mesa);
    setCuenta((c.data as Cuenta) || null);
    setTasa(Number(a.data?.tasa_bs || 0));
    setNegocio({
      nombre: a.data?.nombre,
      lema: a.data?.lema,
      direccion: a.data?.direccion,
    });
    setLlamadas((l.data || []) as Llamada[]);
    if (c.data) {
      const [p, pg] = await Promise.all([
        sb.from('pedidos').select('*, pedido_items(*)').eq('cuenta_id', c.data.id).order('created_at'),
        esCaja || perfil.rol === 'mesonero' ? sb.from('pagos').select('*').eq('cuenta_id', c.data.id).order('created_at') : Promise.resolve({ data: [] }),
      ]);
      setPedidos((p.data || []) as Pedido[]);
      setPagos((pg.data || []) as Pago[]);
    } else {
      setPedidos([]);
      setPagos([]);
    }
  }, [id, esCaja, perfil.rol]);

  useTiempoReal(['pedidos', 'pedido_items', 'pagos', 'cuentas', 'llamadas'], cargar, 30000);

  async function abrirMover() {
    const sb = supabaseNavegador();
    const [m, c] = await Promise.all([sb.from('mesas').select('*').eq('activa', true).order('numero'), sb.from('cuentas').select('mesa_id').eq('abierta', true)]);
    const ocupadas = new Set((c.data || []).map((x) => x.mesa_id));
    setLibres(((m.data || []) as Mesa[]).filter((x) => !ocupadas.has(x.id)));
    setHoja('mover');
  }

  function abrirPreCuenta() {
    setDatosFactura({
      nombre: cuenta?.cliente_nombre || '',
      cedula: cuenta?.cliente_cedula || '',
      telefono: cuenta?.cliente_telefono || '',
      correo: cuenta?.cliente_correo || '',
    });
    setPasoFactura('precuenta');
    setHoja('factura');
  }

  async function enviarSolicitudFactura(e: React.FormEvent) {
    e.preventDefault();
    if (!cuenta) return;
    setEnviandoFactura(true);
    const ok = await hacer(rpc('solicitar_factura_cuenta', {
      p_cuenta: cuenta.id,
      p_nombre: datosFactura.nombre || null,
      p_cedula: datosFactura.cedula || null,
      p_telefono: datosFactura.telefono || null,
      p_correo: datosFactura.correo || null,
    }));
    setEnviandoFactura(false);
    if (ok) {
      setHoja('');
      cargar();
    }
  }

  if (!mesa) return <p className="p-6 text-taupe">Cargando…</p>;

  const validos = pedidos.filter((p) => p.estado !== 'cancelado');
  const items = validos.flatMap((p) => p.pedido_items || []);
  const subtotal = validos.reduce((s, p) => s + Number(p.subtotal_usd), 0);
  const ivaTotal = validos.reduce((s, p) => s + Number(p.iva_usd || 0), 0);
  const total = Math.round((subtotal + ivaTotal) * 100) / 100;
  const pagado = pagos.filter((p) => p.verificado).reduce((s, p) => s + Number(p.monto_usd), 0);
  const pendiente = Math.max(0, Math.round((total - pagado) * 100) / 100);
  const puestos = Array.from(new Set(items.map((i) => i.comensal))).sort((a, b) => a - b);
  const factorIva = subtotal > 0 ? ivaTotal / subtotal : 0;
  const porPuesto = puestos.map((n) => {
    const subBase = items.filter((i) => i.comensal === n).reduce((s, i) => s + i.precio_usd * i.cantidad, 0);
    const sub = Math.round(subBase * (1 + factorIva) * 100) / 100;
    const pag = pagos.filter((p) => p.comensal === n && p.verificado).reduce((s, p) => s + Number(p.monto_usd), 0);
    return { n, subtotal: sub, pendiente: Math.max(0, Math.round((sub - pag) * 100) / 100) };
  });
  const e = estadoMesa(mesa.id, cuenta ? [cuenta] : [], pedidos, llamadas);

  return (
    <>
      <CabeceraPanel titulo={`Mesa ${mesa.nombre || mesa.numero}`}>
        <span className={`chip py-1 ${ESTILO_MESA[e].fondo} ${ESTILO_MESA[e].texto}`}>{ESTILO_MESA[e].nombre}</span>
      </CabeceraPanel>
      <main className="mx-auto max-w-3xl space-y-4 px-4 pt-4">
        <Link href="/panel/mesas" className="text-sm font-semibold text-oliva">← Todas las mesas</Link>

        {!cuenta ? (
          <div className="tarjeta text-center">
            <p className="text-lg font-semibold">Mesa libre</p>
            <p className="text-sm text-taupe">Salón principal · {mesa.capacidad} puestos</p>
            <div className="mt-4 flex justify-center gap-2">
              <button className="btn-secundario" onClick={() => hacer(rpc('abrir_mesa', { p_mesa: mesa.id })).then(cargar)}>Sentar clientes</button>
              <button className="btn-primario" onClick={() => { setPedidoEditar(null); setHoja('pedido'); }}>Tomar pedido</button>
            </div>
          </div>
        ) : (
          <>
            <div className="tarjeta space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm text-taupe">Abierta hace {minutosDesde(cuenta.abierta_at, ahora)} min</p>
                  <p className="text-2xl font-bold">{usd(total)}</p>
                  {ivaTotal > 0 && (
                    <p className="text-xs text-taupe">Subtotal {usd(subtotal)} + IVA {usd(ivaTotal)}</p>
                  )}
                  {tasa > 0 && <p className="text-sm text-taupe">{bs(aBs(total, tasa))}</p>}
                </div>
                <div className="flex flex-col gap-2">
                  <button className="btn-primario py-2" onClick={() => { setPedidoEditar(null); setHoja('pedido'); }}>+ Pedido</button>
                  <button className="btn-chico bg-crema" onClick={abrirMover}>Cambiar de mesa</button>
                </div>
              </div>

              {/* Estado de factura / acciones de cuenta para Mesonero y Caja */}
              {cuenta.factura_estado === 'solicitada' && (
                <div className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 ring-1 ring-amber-200">
                  ⏳ Factura solicitada a caja{cuenta.cliente_nombre ? ` (${cuenta.cliente_nombre})` : ''}. Esperando confirmación…
                </div>
              )}
              {cuenta.factura_estado === 'lista' && (
                <div className="rounded-xl bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 ring-1 ring-indigo-200">
                  🧾 ¡Factura lista en caja! Pasa a retirarla y luego marca la mesa como Pagada.
                </div>
              )}

              <div className="flex flex-wrap gap-2 border-t border-ciruela/10 pt-3">
                <button
                  type="button"
                  className="btn-chico flex-1 bg-naranja py-2.5 text-white hover:bg-naranja-oscuro"
                  onClick={abrirPreCuenta}
                >
                  🧾{' '}
                  {cuenta.factura_estado === 'solicitada'
                    ? 'Pre-cuenta / Actualizar factura'
                    : cuenta.factura_estado === 'lista'
                      ? 'Ver pre-cuenta'
                      : 'Pre-cuenta y factura'}
                </button>
                {esCaja && cuenta.factura_estado === 'solicitada' && (
                  <button
                    type="button"
                    className="btn-chico bg-indigo-600 py-2.5 text-white hover:bg-indigo-700"
                    onClick={() => hacer(rpc('marcar_factura_lista', { p_cuenta: cuenta.id })).then(cargar)}
                  >
                    ✓ Factura lista
                  </button>
                )}
                <button
                  type="button"
                  className="btn-chico flex-1 bg-emerald-600 py-2.5 text-white hover:bg-emerald-700"
                  onClick={() => confirm(`¿Marcar la Mesa ${mesa.nombre || mesa.numero} como Pagada y cerrarla?`) && hacer(rpc('marcar_mesa_pagada', { p_cuenta: cuenta.id })).then(cargar)}
                >
                  ✅ Marcar Pagado y cerrar mesa
                </button>
              </div>
            </div>

            <div className="flex rounded-full bg-white p-1 ring-1 ring-ciruela/10">
              {(['pedidos', 'dividir', ...(esCaja ? ['cobrar'] : [])] as Pestana[]).map((p) => (
                <button key={p} onClick={() => setPestana(p)}
                  className={`flex-1 rounded-full py-2 text-sm font-semibold ${pestana === p ? 'bg-oliva text-white' : ''}`}>
                  {p === 'pedidos' ? 'Pedidos' : p === 'dividir' ? 'Dividir cuenta' : 'Cobrar'}
                </button>
              ))}
            </div>

            {pestana === 'pedidos' && (
              <div className="space-y-3">
                {pedidos.length === 0 && <p className="text-center text-taupe">Sin pedidos todavía.</p>}
                {pedidos.map((p) => (
                  <div key={p.id} className={`tarjeta ${p.estado === 'cancelado' ? 'opacity-50' : ''}`}>
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="text-taupe">
                        #{p.numero} · {hora(p.created_at)} · ⏱ {minutosDesde(p.created_at, ahora)} min · {p.origen === 'qr' ? 'QR' : 'Mesonero'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {p.editado_at && <span className="chip bg-amber-100 text-amber-800">Actualizado</span>}
                        <span className="chip bg-crema">{ESTADO_TEXTO[p.estado]}</span>
                      </div>
                    </div>
                    <ul className="mt-2 space-y-1.5">
                      {p.pedido_items?.map((i) => {
                        const sub = i.estado || (p.estado === 'servido' ? 'entregado' : p.estado === 'listo' ? 'retirar' : 'preparando');
                        const badge =
                          sub === 'entregado'
                            ? 'bg-emerald-600 text-white'
                            : sub === 'retirar'
                              ? 'bg-amber-400 text-white'
                              : 'bg-red-600 text-white';
                        const textoSub = sub === 'entregado' ? 'Entregado' : sub === 'retirar' ? 'Retirar' : 'Preparando';
                        return (
                          <li key={i.id} className="flex items-start justify-between gap-2 text-sm">
                            <span className="flex flex-wrap items-center gap-1.5">
                              {p.estado !== 'cancelado' && p.estado !== 'por_aprobar' && (
                                <span className={`rounded px-1.5 py-0.5 text-[0.65rem] font-bold ${badge}`}>{textoSub}</span>
                              )}
                              <span>
                                <b>{i.cantidad} ×</b> {i.nombre} <span className="text-taupe">· P{i.comensal}</span>
                                <span className="ml-1 text-xs text-taupe">({usd(i.precio_usd)} c/u)</span>
                              </span>
                              {i.notas && <span className="block w-full text-xs text-naranja-oscuro">↳ {i.notas}</span>}
                            </span>
                            <div className="flex shrink-0 items-center gap-2">
                              {sub === 'retirar' && (
                                <button
                                  type="button"
                                  className="rounded-full bg-emerald-600 px-2 py-0.5 text-[0.68rem] font-bold text-white"
                                  onClick={() => hacer(rpc('cambiar_estado_item', { p_item: i.id, p_estado: 'entregado' })).then(cargar)}
                                >
                                  Retirar ✓
                                </button>
                              )}
                              <span className="font-semibold">{usd(i.precio_usd * i.cantidad)}</span>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                    {p.notas && <p className="mt-1.5 rounded-lg bg-crema/70 px-2.5 py-1 text-xs text-ciruela">📝 Nota: {p.notas}</p>}
                    <div className="mt-3 flex flex-wrap gap-2">
                      {p.estado === 'por_aprobar' && <button className="btn-chico bg-oliva text-white" onClick={() => hacer(cambiarEstado(p.id, 'nuevo'))}>Confirmar y enviar a cocina</button>}
                      {p.estado === 'listo' && <button className="btn-chico bg-oliva text-white" onClick={() => hacer(cambiarEstado(p.id, 'servido'))}>Marcar servido</button>}
                      {['por_aprobar', 'nuevo', 'preparando', 'listo'].includes(p.estado) && (
                        <button
                          className="btn-chico bg-naranja/15 text-naranja-oscuro hover:bg-naranja/25"
                          onClick={() => { setPedidoEditar(p); setHoja('pedido'); }}
                        >
                          ✏️ Editar pedido / nota
                        </button>
                      )}
                      {!['cancelado', 'servido'].includes(p.estado) && (['por_aprobar', 'nuevo'].includes(p.estado) || esCaja) && (
                        <button className="btn-peligro py-1.5" onClick={() => confirm(p.estado === 'preparando' || p.estado === 'listo' ? 'Cocina ya lo preparó o lo está preparando. ¿Cancelar igual?' : '¿Cancelar este pedido?') && hacer(cambiarEstado(p.id, 'cancelado'))}>Cancelar</button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {pestana === 'dividir' && (
              <div className="space-y-3">
                <p className="text-sm text-taupe">Cambia el puesto de cada plato para repartir la cuenta.</p>
                {porPuesto.map((g) => (
                  <div key={g.n} className="tarjeta">
                    <div className="mb-2 flex items-baseline justify-between">
                      <p className="font-bold">Puesto {g.n}</p>
                      <p className="text-right"><b>{usd(g.subtotal)}</b>{tasa > 0 && <span className="ml-2 text-sm text-taupe">{bs(aBs(g.subtotal, tasa))}</span>}
                        {g.pendiente < g.subtotal && <span className="block text-xs text-emerald-700">{g.pendiente === 0 ? 'Pagado' : `Falta ${usd(g.pendiente)}`}</span>}
                      </p>
                    </div>
                    {items.filter((i) => i.comensal === g.n).map((i) => (
                      <div key={i.id} className="flex items-center justify-between gap-2 py-1 text-sm">
                        <span className="flex-1">{i.cantidad} × {i.nombre}</span>
                        <span>{usd(i.precio_usd * i.cantidad)}</span>
                        <select className="rounded-lg border border-ciruela/15 bg-white px-2 py-1" value={i.comensal}
                          onChange={(ev) => hacer(rpc('asignar_comensal', { p_item: i.id, p_comensal: Number(ev.target.value) })).then(cargar)}>
                          {Array.from({ length: Math.max(mesa.capacidad || 6, ...puestos, 1) + 2 }, (_, k) => k + 1).map((k) => <option key={k} value={k}>P{k}</option>)}
                        </select>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}

            {pestana === 'cobrar' && esCaja && (
              <div className="space-y-3">
                <div className="tarjeta grid grid-cols-3 text-center">
                  <div><p className="text-xs text-taupe">Consumo</p><p className="font-bold">{usd(total)}</p></div>
                  <div><p className="text-xs text-taupe">Pagado</p><p className="font-bold text-emerald-700">{usd(pagado)}</p></div>
                  <div><p className="text-xs text-taupe">Falta</p><p className="font-bold text-red-600">{usd(pendiente)}</p>{tasa > 0 && <p className="text-xs text-taupe">{bs(aBs(pendiente, tasa))}</p>}</div>
                </div>
                {pendiente > 0 && (
                  <div className="tarjeta">
                    <FormPago cuentaId={cuenta.id} sugerido={pendiente} tasa={tasa} comensales={porPuesto} onListo={cargar} />
                  </div>
                )}
                {pagos.length > 0 && (
                  <div className="tarjeta text-sm">
                    {pagos.map((p) => (
                      <div key={p.id} className="flex justify-between py-1">
                        <span>{METODO_TEXTO[p.metodo]}{p.comensal ? ` · P${p.comensal}` : ''}{p.referencia ? ` · ref ${p.referencia}` : ''}</span>
                        <span>{usd(p.monto_usd)}{p.monto_bs ? ` (${bs(p.monto_bs)})` : ''}</span>
                      </div>
                    ))}
                  </div>
                )}
                <button className="btn-naranja w-full" disabled={pendiente > 0.009}
                  onClick={() => confirm('¿Cerrar la cuenta y liberar la mesa?') && hacer(rpc('cerrar_cuenta', { p_cuenta: cuenta.id, p_forzar: false })).then(cargar)}>
                  {pendiente > 0.009 ? `Falta cobrar ${usd(pendiente)}` : 'Cerrar cuenta y liberar mesa'}
                </button>
                {perfil.rol === 'admin' && pendiente > 0.009 && (
                  <button className="btn-peligro w-full" onClick={() => confirm('Cerrar SIN cobrar todo (cortesía o pérdida). ¿Seguro?') && hacer(rpc('cerrar_cuenta', { p_cuenta: cuenta.id, p_forzar: true })).then(cargar)}>
                    Cerrar como cortesía (solo admin)
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </main>

      <Hoja
        abierta={hoja === 'pedido'}
        onCerrar={() => { setHoja(''); setPedidoEditar(null); }}
        titulo={pedidoEditar ? `Editar pedido #${pedidoEditar.numero} · Mesa ${mesa.nombre || mesa.numero}` : `Pedido · Mesa ${mesa.nombre || mesa.numero}`}
      >
        <TomarPedido
          key={pedidoEditar?.id || 'nuevo'}
          mesaId={mesa.id}
          capacidad={mesa.capacidad}
          tasa={tasa}
          pedidoEditar={pedidoEditar}
          onListo={() => { setHoja(''); setPedidoEditar(null); cargar(); }}
        />
      </Hoja>

      <Hoja
        abierta={hoja === 'factura'}
        onCerrar={() => setHoja('')}
        titulo={
          pasoFactura === 'precuenta'
            ? `Pre-cuenta · Mesa ${mesa.nombre || mesa.numero}`
            : `Solicitar factura · Mesa ${mesa.nombre || mesa.numero}`
        }
      >
        <div className="mb-4 flex rounded-full bg-crema p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setPasoFactura('precuenta')}
            className={`flex-1 rounded-full py-1.5 transition ${
              pasoFactura === 'precuenta' ? 'bg-oliva text-white' : 'text-ciruela'
            }`}
          >
            1. Verificar pre-cuenta
          </button>
          <button
            type="button"
            disabled={items.length === 0}
            onClick={() => setPasoFactura('solicitar')}
            className={`flex-1 rounded-full py-1.5 transition disabled:opacity-40 ${
              pasoFactura === 'solicitar' ? 'bg-naranja text-white' : 'text-ciruela'
            }`}
          >
            2. Solicitar a caja
          </button>
        </div>

        {pasoFactura === 'precuenta' && cuenta ? (
          <PreCuenta
            mesaNombre={mesa.nombre || String(mesa.numero)}
            cuenta={cuenta}
            pedidos={pedidos}
            pagos={pagos}
            tasa={tasa}
            atendidoPor={perfil.nombre}
            negocio={negocio}
            accionesInferiores={
              <>
                {cuenta.factura_estado === 'lista' && (
                  <div className="rounded-xl bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 ring-1 ring-indigo-200">
                    🧾 La factura ya está lista en caja. Si el cliente agregó o modificó algo, puedes volver a solicitarla.
                  </div>
                )}
                <button
                  type="button"
                  disabled={items.length === 0}
                  className="btn-naranja w-full"
                  onClick={() => setPasoFactura('solicitar')}
                >
                  {cuenta.factura_estado === 'solicitada'
                    ? 'Actualizar solicitud en caja →'
                    : cuenta.factura_estado === 'lista'
                      ? 'Volver a solicitar factura a caja →'
                      : '✓ Cliente verificó · Solicitar factura a caja →'}
                </button>
                <button
                  type="button"
                  className="btn-secundario w-full py-2.5 text-sm"
                  onClick={() => setHoja('')}
                >
                  ← Volver a la mesa (editar pedidos)
                </button>
              </>
            }
          />
        ) : (
          <form onSubmit={enviarSolicitudFactura} className="space-y-3">
            <button
              type="button"
              onClick={() => setPasoFactura('precuenta')}
              className="text-xs font-semibold text-oliva hover:underline"
            >
              ← Volver a la pre-cuenta
            </button>
            <div className="space-y-1 rounded-xl bg-crema/70 p-3 text-sm">
              <p className="text-xs font-semibold text-ciruela">
                {items.reduce((s, i) => s + i.cantidad, 0)} artículo(s) verificados
              </p>
              <div className="flex justify-between text-xs text-taupe">
                <span>Subtotal</span>
                <span>{usd(subtotal)}</span>
              </div>
              {ivaTotal > 0 && (
                <div className="flex justify-between text-xs text-taupe">
                  <span>IVA</span>
                  <span>{usd(ivaTotal)}</span>
                </div>
              )}
              <div className="flex justify-between font-bold">
                <span>Total de la cuenta</span>
                <span>{usd(total)}</span>
              </div>
              {tasa > 0 && <p className="text-right text-xs text-taupe">{bs(aBs(total, tasa))}</p>}
            </div>
            <p className="text-xs text-taupe">Datos del cliente para la factura o recibo (opcionales):</p>
            <div>
              <label className="etiqueta">Nombre o razón social</label>
              <input className="campo" placeholder="Ej: María Pérez" value={datosFactura.nombre} onChange={(e) => setDatosFactura({ ...datosFactura, nombre: e.target.value })} />
            </div>
            <div>
              <label className="etiqueta">Cédula / RIF</label>
              <input className="campo" placeholder="Ej: V-12345678" value={datosFactura.cedula} onChange={(e) => setDatosFactura({ ...datosFactura, cedula: e.target.value })} />
            </div>
            <div>
              <label className="etiqueta">Teléfono</label>
              <input className="campo" inputMode="tel" placeholder="Ej: 0412-1234567" value={datosFactura.telefono} onChange={(e) => setDatosFactura({ ...datosFactura, telefono: e.target.value })} />
            </div>
            <div>
              <label className="etiqueta">Correo electrónico</label>
              <input className="campo" type="email" placeholder="cliente@correo.com" value={datosFactura.correo} onChange={(e) => setDatosFactura({ ...datosFactura, correo: e.target.value })} />
            </div>
            <button className="btn-naranja w-full" disabled={enviandoFactura}>
              {enviandoFactura ? 'Enviando a caja…' : 'Enviar solicitud a caja'}
            </button>
          </form>
        )}
      </Hoja>

      <Hoja abierta={hoja === 'mover'} onCerrar={() => setHoja('')} titulo="Mover a otra mesa">
        {libres.length === 0 ? <p className="text-taupe">No hay mesas libres.</p> : (
          <div className="grid grid-cols-4 gap-2">
            {libres.map((m) => (
              <button key={m.id} className="aspect-square rounded-xl bg-emerald-500 text-xl font-bold text-white"
                onClick={async () => {
                  if (cuenta && (await hacer(rpc('mover_cuenta', { p_cuenta: cuenta.id, p_mesa_destino: m.id })))) window.location.href = `/panel/mesas/${m.id}`;
                }}>
                {m.nombre || m.numero}
              </button>
            ))}
          </div>
        )}
      </Hoja>
    </>
  );
}
