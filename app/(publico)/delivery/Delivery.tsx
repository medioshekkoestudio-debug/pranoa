'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CartaInteractiva } from '@/components/CartaInteractiva';
import { ResumenCarrito } from '@/components/ResumenCarrito';
import { Hoja } from '@/components/Hoja';
import { SelectorMapa } from '@/components/SelectorMapa';
import { paraEnviar, useCarrito } from '@/lib/carrito';
import { useProductosVivos } from '@/lib/useProductosVivos';
import { supabaseNavegador } from '@/lib/supabase/cliente';
import { IVA_DEFECTO, aBs, bs, calcIva, mensajeError, totalConIva, usd } from '@/lib/formato';
import type { Ajustes, Categoria, MetodoPagoConfig, Producto, Zona } from '@/lib/tipos';

export function Delivery({
  categorias,
  productosIniciales,
  zonas,
  ajustes,
  metodosPago,
}: {
  categorias: Categoria[];
  productosIniciales: Producto[];
  zonas: Zona[];
  ajustes: Ajustes;
  metodosPago: MetodoPagoConfig[];
}) {
  const productos = useProductosVivos(productosIniciales);
  const carrito = useCarrito('pranoa-carrito-delivery');
  const router = useRouter();
  const tasa = Number(ajustes.tasa_bs);
  const [abierta, setAbierta] = useState(false);
  const [paso, setPaso] = useState<1 | 2>(1);

  // Si viene desde /carta con "?carrito=1", abrir el resumen del pedido automáticamente
  useEffect(() => {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('carrito') === '1') {
      setPaso(1);
      setAbierta(true);
    }
  }, []);

  const [f, setF] = useState({ nombre: '', telefono: '', zona: '', direccion: '', notas: '', referencia: '' });

  // Precargar datos si el cliente ya se registró desde el QR de una mesa
  useEffect(() => {
    try {
      const raw = localStorage.getItem('pranoa-cliente-perfil');
      if (raw) {
        const c = JSON.parse(raw) as { nombre?: string; telefono?: string };
        setF((prev) => ({
          ...prev,
          nombre: prev.nombre || c.nombre || '',
          telefono: prev.telefono || c.telefono || '',
        }));
      }
    } catch { /* modo privado */ }
  }, []);

  const [metodoId, setMetodoId] = useState<string>(metodosPago[0]?.id || '');
  const [comprobanteUrl, setComprobanteUrl] = useState('');
  const [subiendoRecibo, setSubiendoRecibo] = useState(false);
  const [copiado, setCopiado] = useState<string | null>(null);
  const [coords, setCoords] = useState<{ lat: number | null; lng: number | null }>({ lat: null, lng: null });
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');

  async function copiarDato(clave: string, valor: string) {
    try {
      await navigator.clipboard.writeText(valor);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = valor;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiado(clave);
    setTimeout(() => setCopiado((prev) => (prev === clave ? null : prev)), 1800);
  }

  const ivaPct = Number(ajustes.iva_porcentaje ?? IVA_DEFECTO);
  const metodoSel = metodosPago.find((m) => m.id === metodoId) || metodosPago[0];
  const zona = zonas.find((z) => z.id === f.zona);
  const envio = zona ? Number(zona.tarifa_usd) : 0;
  const iva = calcIva(carrito.total, ivaPct);
  const total = totalConIva(carrito.total, iva, envio);

  async function subirRecibo(archivo: File) {
    if (archivo.size > 5 * 1024 * 1024) {
      setError('La imagen del recibo debe pesar menos de 5 MB.');
      return;
    }
    setError('');
    setSubiendoRecibo(true);
    try {
      const fd = new FormData();
      fd.append('archivo', archivo);
      const r = await fetch('/api/comprobantes', { method: 'POST', body: fd });
      const d = (await r.json()) as { url?: string; error?: string };
      if (!r.ok || !d.url) throw new Error(d.error || 'No se pudo subir el recibo.');
      setComprobanteUrl(d.url);
    } catch (err) {
      setError(mensajeError(err));
    } finally {
      setSubiendoRecibo(false);
    }
  }

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!metodoSel) { setError('Elige una forma de pago.'); return; }
    if (metodoSel.requiere_comprobante && !comprobanteUrl) {
      setError('Por favor adjunta la foto del recibo de pago para continuar.');
      return;
    }
    setEnviando(true);
    try {
      const { data, error } = await supabaseNavegador().rpc('crear_pedido_delivery', {
        p_nombre: f.nombre,
        p_telefono: f.telefono,
        p_direccion: f.direccion,
        p_zona: f.zona,
        p_items: paraEnviar(carrito.items),
        p_notas: f.notas.trim() || null,
        p_metodo: metodoSel.requiere_comprobante ? metodoSel.codigo : null,
        p_referencia: metodoSel.requiere_comprobante ? f.referencia.trim() : null,
        p_comprobante_url: metodoSel.requiere_comprobante ? comprobanteUrl : null,
        p_metodo_nombre: metodoSel.nombre,
        p_latitud: coords.lat,
        p_longitud: coords.lng,
      });
      if (error) throw error;
      carrito.vaciar();
      setComprobanteUrl('');
      router.push(`/pedido/${data}`);
    } catch (err) {
      setError(mensajeError(err));
      setEnviando(false);
    }
  }

  const campo = (k: keyof typeof f) => ({
    value: f[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setF({ ...f, [k]: e.target.value }),
  });

  return (
    <>
      <CartaInteractiva
        categorias={categorias}
        productos={productos}
        tasa={tasa}
        onAgregar={(p) => carrito.agregar(p)}
        onQuitar={(p) => carrito.quitar(p.id)}
        cantidadDe={carrito.cantidadDe}
        ocultarSoloSalon
      />

      {carrito.unidades > 0 && (
        <button
          type="button"
          onClick={() => { setPaso(1); setAbierta(true); }}
          className="btn-naranja fixed inset-x-4 z-30 mx-auto max-w-md shadow-lg"
          style={{ bottom: 'calc(4.75rem + env(safe-area-inset-bottom))' }}
        >
          Ver mi pedido ({carrito.unidades}) · {usd(totalConIva(carrito.total, iva))} (IVA incl.)
        </button>
      )}

      <Hoja abierta={abierta} onCerrar={() => setAbierta(false)} titulo={paso === 1 ? 'Tu pedido' : 'Datos de entrega y pago'}>
        {paso === 1 ? (
          <>
            <ResumenCarrito items={carrito.items} cambiar={carrito.cambiar} tasa={tasa} ivaPct={ivaPct} />
            {carrito.unidades > 0 && (
              <button className="btn-primario mt-5 w-full" onClick={() => setPaso(2)}>Continuar</button>
            )}
          </>
        ) : (
          <form onSubmit={enviar} className="space-y-3">
            <div>
              <label className="etiqueta" htmlFor="d-nombre">Nombre</label>
              <input id="d-nombre" className="campo" required minLength={2} autoComplete="name" {...campo('nombre')} />
            </div>
            <div>
              <label className="etiqueta" htmlFor="d-tel">Teléfono (WhatsApp)</label>
              <input id="d-tel" className="campo" required inputMode="tel" autoComplete="tel" placeholder="0412 1234567" {...campo('telefono')} />
            </div>
            <div>
              <label className="etiqueta" htmlFor="d-zona">Zona de entrega</label>
              <select id="d-zona" className="campo" required {...campo('zona')}>
                <option value="">Elige tu zona…</option>
                {zonas.map((z) => <option key={z.id} value={z.id}>{z.nombre} · envío {usd(z.tarifa_usd)}</option>)}
              </select>
            </div>
            <div>
              <label className="etiqueta" htmlFor="d-dir">Dirección exacta</label>
              <textarea id="d-dir" className="campo" required minLength={8} rows={2} placeholder="Urbanización, calle, casa o edificio, punto de referencia" {...campo('direccion')} />
            </div>
            <SelectorMapa
              lat={coords.lat}
              lng={coords.lng}
              onChange={(lat, lng) => setCoords({ lat, lng })}
            />
            <div>
              <label className="etiqueta" htmlFor="d-notas">Indicaciones (opcional)</label>
              <input id="d-notas" className="campo" maxLength={200} {...campo('notas')} />
            </div>

            {/* Selector de forma de pago: muestra los datos de CADA opción al dar click */}
            <div>
              <p className="etiqueta">¿Cómo vas a pagar?</p>
              <div className="grid grid-cols-2 gap-2">
                {metodosPago.map((m) => (
                  <button
                    type="button"
                    key={m.id}
                    onClick={() => {
                      setMetodoId(m.id);
                      setError('');
                    }}
                    className={`rounded-xl border px-3 py-2.5 text-sm font-semibold transition ${
                      metodoSel?.id === m.id
                        ? 'border-oliva bg-oliva text-white shadow-sm'
                        : 'border-ciruela/15 bg-white text-ciruela hover:border-oliva/50'
                    }`}
                  >
                    {m.nombre}
                  </button>
                ))}
              </div>
            </div>

            {metodoSel && (
              <div className="space-y-3 rounded-xl bg-crema p-3.5 text-sm">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold text-ciruela">{metodoSel.nombre}</p>
                    {metodoSel.requiere_comprobante && (() => {
                      const montoNum = metodoSel.moneda === 'bs' && tasa > 0 ? aBs(total, tasa).toFixed(2) : total.toFixed(2);
                      const montoTxt = metodoSel.moneda === 'bs' && tasa > 0 ? bs(aBs(total, tasa)) : usd(total);
                      return (
                        <button
                          type="button"
                          onClick={() => copiarDato('monto', montoNum)}
                          className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-xs font-bold text-oliva ring-1 ring-oliva/25 transition hover:bg-oliva hover:text-white"
                          title="Copiar monto exacto"
                        >
                          <span>{montoTxt}</span>
                          {copiado === 'monto' ? (
                            <span className="text-emerald-600">✓</span>
                          ) : (
                            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <rect x="9" y="9" width="13" height="13" rx="2" />
                              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                            </svg>
                          )}
                        </button>
                      );
                    })()}
                  </div>
                  {metodoSel.datos && (
                    <div className="mt-2 divide-y divide-ciruela/10 rounded-xl bg-white/90 px-3 py-1 text-xs text-ciruela ring-1 ring-ciruela/10">
                      {metodoSel.datos
                        .split(/\r?\n/)
                        .map((l) => l.trim())
                        .filter(Boolean)
                        .map((linea, idx) => {
                          const sep = linea.indexOf(':');
                          const tieneClave = sep > 0 && sep < linea.length - 1;
                          const etiqueta = tieneClave ? linea.slice(0, sep).trim() : null;
                          const valor = tieneClave ? linea.slice(sep + 1).trim() : linea;
                          const clave = `${metodoSel.id}-${idx}`;
                          const esCopiado = copiado === clave;
                          return (
                            <div key={clave} className="flex items-center justify-between gap-2 py-2">
                              <div className="min-w-0">
                                {etiqueta ? (
                                  <>
                                    <span className="block text-[0.68rem] text-taupe">{etiqueta}</span>
                                    <span className="break-all font-semibold text-ciruela">{valor}</span>
                                  </>
                                ) : (
                                  <span className="text-ciruela">{valor}</span>
                                )}
                              </div>
                              {(tieneClave || metodoSel.requiere_comprobante) && (
                                <button
                                  type="button"
                                  onClick={() => copiarDato(clave, valor)}
                                  className={`flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-[0.7rem] font-semibold transition ${
                                    esCopiado
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-crema text-ciruela hover:bg-oliva hover:text-white'
                                  }`}
                                  aria-label={`Copiar ${etiqueta || valor}`}
                                  title={`Copiar ${valor}`}
                                >
                                  {esCopiado ? (
                                    <>✓ <span>Copiado</span></>
                                  ) : (
                                    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                      <rect x="9" y="9" width="13" height="13" rx="2" />
                                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                                    </svg>
                                  )}
                                </button>
                              )}
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>

                {metodoSel.requiere_comprobante && (
                  <>
                    <div>
                      <label className="etiqueta" htmlFor="d-ref">Número de referencia *</label>
                      <input
                        id="d-ref"
                        className="campo"
                        required
                        minLength={4}
                        placeholder="Últimos dígitos o código de referencia"
                        inputMode={metodoSel.codigo === 'pago_movil' ? 'numeric' : 'text'}
                        {...campo('referencia')}
                      />
                    </div>

                    <div>
                      <p className="etiqueta">Recibo / comprobante de pago *</p>
                      {comprobanteUrl ? (
                        <div className="flex items-center gap-3 rounded-xl bg-white p-2.5 ring-1 ring-oliva/30">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={comprobanteUrl} alt="Recibo de pago" className="h-16 w-16 rounded-lg object-cover" />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-emerald-700">✓ Recibo adjuntado</p>
                            <label className="mt-1 inline-block cursor-pointer text-xs font-semibold text-oliva underline">
                              Cambiar foto
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => e.target.files?.[0] && subirRecibo(e.target.files[0])}
                              />
                            </label>
                          </div>
                          <button
                            type="button"
                            onClick={() => setComprobanteUrl('')}
                            className="h-8 w-8 rounded-full bg-crema text-sm font-bold text-ciruela"
                            aria-label="Quitar recibo"
                          >
                            ×
                          </button>
                        </div>
                      ) : (
                        <label className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-oliva/40 bg-white px-4 py-4 text-center transition hover:border-oliva">
                          <span className="text-xl">📎</span>
                          <span className="text-sm font-semibold text-oliva">
                            {subiendoRecibo ? 'Subiendo recibo…' : 'Adjuntar captura o foto del recibo'}
                          </span>
                          <span className="text-xs text-taupe">JPG, PNG o WEBP (máx. 5 MB)</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            disabled={subiendoRecibo}
                            onChange={(e) => e.target.files?.[0] && subirRecibo(e.target.files[0])}
                          />
                        </label>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            <div className="space-y-1 border-t border-ciruela/10 pt-3 text-sm">
              <div className="flex justify-between"><span>Platos (Subtotal)</span><span>{usd(carrito.total)}</span></div>
              <div className="flex justify-between text-taupe"><span>IVA ({ivaPct}%)</span><span>{usd(iva)}</span></div>
              <div className="flex justify-between"><span>Envío</span><span>{zona ? usd(envio) : '—'}</span></div>
              <div className="flex justify-between text-base font-bold"><span>Total</span><span>{usd(total)}</span></div>
              {tasa > 0 && <p className="text-right text-taupe">{bs(aBs(total, tasa))}</p>}
            </div>

            {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            <div className="flex gap-2">
              <button type="button" className="btn-secundario" onClick={() => setPaso(1)}>Atrás</button>
              <button className="btn-primario flex-1" disabled={enviando || subiendoRecibo}>
                {enviando ? 'Enviando…' : 'Confirmar pedido'}
              </button>
            </div>
          </form>
        )}
      </Hoja>
    </>
  );
}
