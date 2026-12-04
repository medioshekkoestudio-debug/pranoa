'use client';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { aBs, bs, hora, usd } from '@/lib/formato';
import type { Cuenta, Pago, Pedido, PedidoItem } from '@/lib/tipos';

export interface PreCuentaProps {
  mesaNombre: string;
  cuenta: Cuenta;
  pedidos: Pedido[];
  pagos?: Pago[];
  tasa: number;
  atendidoPor?: string;
  negocio?: { nombre?: string; lema?: string; direccion?: string | null };
  mostrarDatosCliente?: boolean;
  accionesInferiores?: React.ReactNode;
}

type ModoPreCuenta = 'consolidado' | 'puesto' | 'pedido';

interface LineaConsolidada {
  clave: string;
  nombre: string;
  precio_usd: number;
  cantidad: number;
  totalLinea: number;
}

function consolidarItems(lista: PedidoItem[]): LineaConsolidada[] {
  const mapa = new Map<string, LineaConsolidada>();
  for (const it of lista) {
    const precio = Number(it.precio_usd || 0);
    const cant = Number(it.cantidad || 0);
    if (cant <= 0) continue;
    const clave = `${it.nombre.trim().toLowerCase()}|${precio.toFixed(2)}`;
    const existente = mapa.get(clave);
    if (existente) {
      existente.cantidad += cant;
      existente.totalLinea = Math.round(existente.precio_usd * existente.cantidad * 100) / 100;
    } else {
      mapa.set(clave, {
        clave,
        nombre: it.nombre,
        precio_usd: precio,
        cantidad: cant,
        totalLinea: Math.round(precio * cant * 100) / 100,
      });
    }
  }
  return Array.from(mapa.values());
}

export function PreCuenta({
  mesaNombre,
  cuenta,
  pedidos,
  pagos = [],
  tasa,
  atendidoPor,
  negocio,
  mostrarDatosCliente = false,
  accionesInferiores,
}: PreCuentaProps) {
  const [modo, setModo] = useState<ModoPreCuenta>('consolidado');
  const [copiado, setCopiado] = useState(false);
  const [montado, setMontado] = useState(false);

  useEffect(() => {
    setMontado(true);
    document.body.classList.add('imprimiendo-precuenta');
    return () => {
      document.body.classList.remove('imprimiendo-precuenta');
    };
  }, []);

  const validos = useMemo(() => pedidos.filter((p) => p.estado !== 'cancelado'), [pedidos]);
  const items = useMemo(() => validos.flatMap((p) => p.pedido_items || []), [validos]);
  const porAprobar = useMemo(() => validos.filter((p) => p.estado === 'por_aprobar'), [validos]);

  const platosPendientes = useMemo(() => {
    let n = 0;
    for (const p of validos) {
      if (p.estado === 'servido') continue;
      for (const it of p.pedido_items || []) {
        const pendiente = it.estado
          ? it.estado !== 'entregado'
          : ['por_aprobar', 'nuevo', 'preparando', 'listo'].includes(p.estado);
        if (pendiente) n += Number(it.cantidad || 0);
      }
    }
    return n;
  }, [validos]);

  const subtotal = useMemo(
    () => Math.round(validos.reduce((s, p) => s + Number(p.subtotal_usd || 0), 0) * 100) / 100,
    [validos],
  );
  const ivaTotal = useMemo(
    () => Math.round(validos.reduce((s, p) => s + Number(p.iva_usd || 0), 0) * 100) / 100,
    [validos],
  );
  const total = useMemo(() => Math.round((subtotal + ivaTotal) * 100) / 100, [subtotal, ivaTotal]);

  const ivaPctMostrar = useMemo(() => {
    const conPct = validos.find((p) => Number(p.iva_porcentaje || 0) > 0);
    if (conPct) return Number(conPct.iva_porcentaje);
    if (subtotal > 0 && ivaTotal > 0) return Math.round((ivaTotal / subtotal) * 100);
    return 0;
  }, [validos, subtotal, ivaTotal]);

  const pagado = useMemo(
    () => Math.round(pagos.filter((p) => p.verificado).reduce((s, p) => s + Number(p.monto_usd || 0), 0) * 100) / 100,
    [pagos],
  );
  const pendiente = Math.max(0, Math.round((total - pagado) * 100) / 100);

  const puestos = useMemo(
    () => Array.from(new Set(items.map((i) => i.comensal))).sort((a, b) => a - b),
    [items],
  );
  const factorIva = subtotal > 0 ? ivaTotal / subtotal : 0;

  const lineasConsolidadas = useMemo(() => consolidarItems(items), [items]);

  const gruposPuesto = useMemo(
    () =>
      puestos.map((n) => {
        const susItems = items.filter((i) => i.comensal === n);
        const lineas = consolidarItems(susItems);
        const subBase = Math.round(susItems.reduce((s, i) => s + Number(i.precio_usd || 0) * Number(i.cantidad || 0), 0) * 100) / 100;
        const ivaPuesto = Math.round(subBase * factorIva * 100) / 100;
        const totalPuesto = Math.round((subBase + ivaPuesto) * 100) / 100;
        return { n, lineas, subBase, ivaPuesto, totalPuesto };
      }),
    [puestos, items, factorIva],
  );

  const modoActivo: ModoPreCuenta =
    modo === 'puesto' && puestos.length <= 1
      ? 'consolidado'
      : modo === 'pedido' && validos.length <= 1
        ? 'consolidado'
        : modo;

  const fechaHoraVE = new Date().toLocaleString('es-VE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'America/Caracas',
  });

  const tieneDatosCliente = Boolean(
    cuenta.cliente_nombre || cuenta.cliente_cedula || cuenta.cliente_telefono || cuenta.cliente_correo,
  );
  const numerosPedidos = validos.map((p) => `#${p.numero}`).join(', ');

  const construirTextoPlano = () => {
    const lineas: string[] = [
      `${negocio?.nombre || 'Pranoa'} · PRE-CUENTA`,
      `Mesa ${mesaNombre} · ${fechaHoraVE}`,
    ];
    if (atendidoPor) lineas.push(`Atendido por: ${atendidoPor}`);
    lineas.push('--------------------------------');

    if (modoActivo === 'puesto') {
      for (const g of gruposPuesto) {
        lineas.push(`Puesto ${g.n}:`);
        for (const l of g.lineas) {
          lineas.push(`  ${l.cantidad} x ${l.nombre} (${usd(l.precio_usd)}) = ${usd(l.totalLinea)}`);
        }
        lineas.push(`  Total P${g.n}: ${usd(g.totalPuesto)}${tasa > 0 ? ` (${bs(aBs(g.totalPuesto, tasa))})` : ''}`);
      }
    } else {
      for (const l of lineasConsolidadas) {
        lineas.push(`${l.cantidad} x ${l.nombre} (${usd(l.precio_usd)}) = ${usd(l.totalLinea)}`);
      }
    }

    lineas.push('--------------------------------');
    lineas.push(`Subtotal: ${usd(subtotal)}`);
    if (ivaTotal > 0) lineas.push(`IVA (${ivaPctMostrar}%): ${usd(ivaTotal)}`);
    lineas.push(`TOTAL USD: ${usd(total)}`);
    if (tasa > 0) {
      lineas.push(`TOTAL Bs.: ${bs(aBs(total, tasa))}`);
      lineas.push(`Tasa BCV: ${bs(tasa)} / $`);
    }
    if (pagado > 0) {
      lineas.push(`Abonado: -${usd(pagado)}`);
      lineas.push(`Saldo pendiente: ${usd(pendiente)}${tasa > 0 ? ` (${bs(aBs(pendiente, tasa))})` : ''}`);
    }
    lineas.push('Documento preliminar (no es factura fiscal).');
    return lineas.join('\n');
  };

  async function copiarResumen() {
    try {
      await navigator.clipboard.writeText(construirTextoPlano());
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      /* sin acceso al portapapeles */
    }
  }

  const textoWhatsapp = construirTextoPlano();
  const telLimpio = (cuenta.cliente_telefono || '').replace(/\D/g, '').replace(/^0/, '58');
  const urlWhatsapp =
    telLimpio.length >= 10
      ? `https://wa.me/${telLimpio}?text=${encodeURIComponent(textoWhatsapp)}`
      : `https://wa.me/?text=${encodeURIComponent(textoWhatsapp)}`;

  const renderDocumento = () => (
    <div className="rounded-2xl border border-ciruela/15 bg-white p-4 text-ciruela shadow-sm print:border-0 print:p-0 print:shadow-none">
      {/* Encabezado de marca */}
      <div className="border-b border-dashed border-ciruela/20 pb-3 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/marca/logo-marron.png" alt="Pranoa" className="mx-auto h-9 w-auto" />
        {negocio?.direccion && <p className="mt-1 text-[0.7rem] text-taupe">{negocio.direccion}</p>}
        <span className="mt-2 inline-block rounded-full bg-crema px-3 py-0.5 text-[0.65rem] font-bold tracking-wide text-ciruela print:border print:border-ciruela/30 print:bg-transparent">
          PRE-CUENTA · NO ES FACTURA FISCAL
        </span>
      </div>

      {/* Metadatos de la mesa */}
      <div className="grid grid-cols-2 gap-x-3 gap-y-1 border-b border-dashed border-ciruela/20 py-2.5 text-xs">
        <div>
          <span className="text-taupe">Mesa: </span>
          <b className="text-ciruela">Mesa {mesaNombre}</b>
        </div>
        <div className="text-right">
          <span className="text-taupe">{fechaHoraVE}</span>
        </div>
        {atendidoPor && (
          <div>
            <span className="text-taupe">Atendido por: </span>
            <b>{atendidoPor}</b>
          </div>
        )}
        {numerosPedidos && (
          <div className={atendidoPor ? 'text-right' : 'col-span-2'}>
            <span className="text-taupe">Pedidos: </span>
            <span>{numerosPedidos}</span>
          </div>
        )}
      </div>

      {/* Datos del cliente si existen o se solicitan mostrar */}
      {(mostrarDatosCliente || tieneDatosCliente) && tieneDatosCliente && (
        <div className="space-y-0.5 border-b border-dashed border-ciruela/20 py-2 text-xs">
          <p className="text-[0.68rem] font-bold uppercase tracking-wide text-taupe">Datos para factura</p>
          {cuenta.cliente_nombre && <p><b>Cliente:</b> {cuenta.cliente_nombre}</p>}
          {cuenta.cliente_cedula && <p><b>Cédula / RIF:</b> {cuenta.cliente_cedula}</p>}
          {cuenta.cliente_telefono && <p><b>Teléfono:</b> {cuenta.cliente_telefono}</p>}
          {cuenta.cliente_correo && <p><b>Correo:</b> {cuenta.cliente_correo}</p>}
        </div>
      )}

      {/* Detalle del consumo según modo */}
      <div className="border-b border-dashed border-ciruela/20 py-2.5">
        {items.length === 0 ? (
          <p className="py-3 text-center text-xs text-taupe">Sin productos registrados aún.</p>
        ) : modoActivo === 'consolidado' ? (
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-ciruela/10 text-[0.68rem] text-taupe">
                <th className="py-1 text-left font-semibold">Cant.</th>
                <th className="py-1 text-left font-semibold">Descripción</th>
                <th className="py-1 text-right font-semibold">P. Unit.</th>
                <th className="py-1 text-right font-semibold">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ciruela/5">
              {lineasConsolidadas.map((l) => (
                <tr key={l.clave}>
                  <td className="py-1.5 pr-1.5 align-top font-bold">{l.cantidad}</td>
                  <td className="py-1.5 pr-2 align-top">{l.nombre}</td>
                  <td className="py-1.5 pr-2 text-right align-top text-taupe">{usd(l.precio_usd)}</td>
                  <td className="py-1.5 text-right align-top font-semibold">{usd(l.totalLinea)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : modoActivo === 'puesto' ? (
          <div className="space-y-3 text-xs">
            {gruposPuesto.map((g) => (
              <div key={g.n} className="rounded-xl bg-crema/40 p-2 print:border print:border-ciruela/15 print:bg-transparent">
                <div className="mb-1 flex items-baseline justify-between border-b border-ciruela/10 pb-1">
                  <b className="text-ciruela">Puesto {g.n}</b>
                  <span className="font-bold">
                    {usd(g.totalPuesto)}
                    {tasa > 0 && <span className="ml-1 font-normal text-taupe">({bs(aBs(g.totalPuesto, tasa))})</span>}
                  </span>
                </div>
                <table className="w-full text-xs">
                  <tbody>
                    {g.lineas.map((l) => (
                      <tr key={l.clave}>
                        <td className="w-8 py-0.5 font-semibold">{l.cantidad}×</td>
                        <td className="py-0.5">{l.nombre}</td>
                        <td className="py-0.5 text-right text-taupe">{usd(l.precio_usd)}</td>
                        <td className="w-16 py-0.5 text-right font-semibold">{usd(l.totalLinea)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {ivaTotal > 0 && (
                  <p className="mt-1 text-right text-[0.68rem] text-taupe">
                    Base {usd(g.subBase)} + IVA prop. {usd(g.ivaPuesto)}
                  </p>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-3 text-xs">
            {validos.map((p) => (
              <div key={p.id} className="rounded-xl bg-crema/40 p-2 print:border print:border-ciruela/15 print:bg-transparent">
                <div className="mb-1 flex items-baseline justify-between border-b border-ciruela/10 pb-1">
                  <b>Pedido #{p.numero} · {hora(p.created_at)}</b>
                  <span className="font-semibold">{usd(Number(p.subtotal_usd || 0))}</span>
                </div>
                <table className="w-full text-xs">
                  <tbody>
                    {(p.pedido_items || []).map((it) => (
                      <tr key={it.id}>
                        <td className="w-8 py-0.5 font-semibold">{it.cantidad}×</td>
                        <td className="py-0.5">
                          {it.nombre} <span className="text-[0.68rem] text-taupe">· P{it.comensal}</span>
                        </td>
                        <td className="py-0.5 text-right text-taupe">{usd(it.precio_usd)}</td>
                        <td className="w-16 py-0.5 text-right font-semibold">{usd(Number(it.precio_usd) * Number(it.cantidad))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Totales */}
      <div className="space-y-1 pt-2.5 text-xs">
        <div className="flex justify-between text-taupe">
          <span>Subtotal</span>
          <span>{usd(subtotal)}</span>
        </div>
        {ivaTotal > 0 && (
          <div className="flex justify-between text-taupe">
            <span>IVA ({ivaPctMostrar}%)</span>
            <span>{usd(ivaTotal)}</span>
          </div>
        )}
        <div className="flex justify-between border-t border-ciruela/10 pt-1.5 text-base font-bold text-ciruela">
          <span>TOTAL USD</span>
          <span>{usd(total)}</span>
        </div>
        {tasa > 0 && (
          <div className="rounded-xl bg-crema/70 px-2.5 py-1.5 print:bg-transparent print:px-0">
            <div className="flex justify-between text-sm font-bold text-oliva print:text-ciruela">
              <span>TOTAL Bs.</span>
              <span>{bs(aBs(total, tasa))}</span>
            </div>
            <p className="text-right text-[0.68rem] text-taupe">Tasa BCV: {bs(tasa)} / $</p>
          </div>
        )}
        {pagado > 0 && (
          <div className="space-y-0.5 border-t border-dashed border-ciruela/20 pt-1.5">
            <div className="flex justify-between text-emerald-700">
              <span>Abonado / Pagado</span>
              <span>-{usd(pagado)}</span>
            </div>
            <div className="flex justify-between font-bold text-naranja-oscuro">
              <span>Saldo pendiente</span>
              <span>
                {usd(pendiente)}
                {tasa > 0 && <span className="ml-1 font-normal text-taupe">({bs(aBs(pendiente, tasa))})</span>}
              </span>
            </div>
          </div>
        )}
      </div>

      <p className="mt-3 border-t border-dashed border-ciruela/20 pt-2 text-center text-[0.68rem] text-taupe">
        Documento preliminar para verificar el consumo con el cliente antes de emitir la factura en caja.
      </p>
    </div>
  );

  return (
    <div className="space-y-3">
      {/* Alertas de verificación antes de facturar */}
      <div className="no-imprimir space-y-2">
        {porAprobar.length > 0 && (
          <div className="rounded-xl bg-amber-100 px-3 py-2 text-xs font-semibold text-amber-950 ring-1 ring-amber-300">
            ⚠️ Hay {porAprobar.length} pedido(s) del QR por confirmar. Confírmalos o recházalos antes de solicitar la factura.
          </div>
        )}
        {platosPendientes > 0 && (
          <div className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 ring-1 ring-amber-200">
            ⏳ Aún hay {platosPendientes} plato(s) en cocina o por entregar en esta mesa.
          </div>
        )}
        {items.length === 0 && (
          <div className="rounded-xl bg-crema px-3 py-2 text-xs text-taupe">
            Esta mesa todavía no tiene pedidos registrados para generar una pre-cuenta.
          </div>
        )}
      </div>

      {/* Selector de vista cuando hay varios puestos o varios pedidos */}
      {(puestos.length > 1 || validos.length > 1) && (
        <div className="no-imprimir flex rounded-full bg-crema p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setModo('consolidado')}
            className={`flex-1 rounded-full py-1.5 transition ${modoActivo === 'consolidado' ? 'bg-oliva text-white' : 'text-ciruela'}`}
          >
            Consolidado
          </button>
          {puestos.length > 1 && (
            <button
              type="button"
              onClick={() => setModo('puesto')}
              className={`flex-1 rounded-full py-1.5 transition ${modoActivo === 'puesto' ? 'bg-oliva text-white' : 'text-ciruela'}`}
            >
              Por puesto ({puestos.length})
            </button>
          )}
          {validos.length > 1 && (
            <button
              type="button"
              onClick={() => setModo('pedido')}
              className={`flex-1 rounded-full py-1.5 transition ${modoActivo === 'pedido' ? 'bg-oliva text-white' : 'text-ciruela'}`}
            >
              Por pedido ({validos.length})
            </button>
          )}
        </div>
      )}

      {/* Pre-cuenta visible en pantalla */}
      {renderDocumento()}

      {/* Portal limpio para impresión / PDF sin menús ni overlays */}
      {montado &&
        createPortal(
          <div className="portal-impresion-precuenta hidden print:block">{renderDocumento()}</div>,
          document.body,
        )}

      {/* Barra de utilidades para mostrar o compartir al cliente */}
      <div className="no-imprimir grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => window.print()}
          disabled={items.length === 0}
          className="btn-chico bg-crema py-2 text-xs text-ciruela hover:bg-crema/80"
        >
          🖨️ Imprimir / PDF
        </button>
        <button
          type="button"
          onClick={copiarResumen}
          disabled={items.length === 0}
          className="btn-chico bg-crema py-2 text-xs text-ciruela hover:bg-crema/80"
        >
          {copiado ? '✓ Copiado' : '📋 Copiar'}
        </button>
        <a
          href={items.length > 0 ? urlWhatsapp : '#'}
          target={items.length > 0 ? '_blank' : undefined}
          rel={items.length > 0 ? 'noopener noreferrer' : undefined}
          aria-disabled={items.length === 0}
          onClick={(e) => {
            if (items.length === 0) e.preventDefault();
          }}
          className={`btn-chico py-2 text-xs text-white ${
            items.length === 0 ? 'pointer-events-none bg-emerald-600/50' : 'bg-emerald-600 hover:bg-emerald-700'
          }`}
        >
          💬 WhatsApp
        </a>
      </div>

      {accionesInferiores && <div className="no-imprimir space-y-2 pt-1">{accionesInferiores}</div>}
    </div>
  );
}
