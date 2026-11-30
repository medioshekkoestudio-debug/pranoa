'use client';
import { useEffect, useMemo, useState } from 'react';
import type { Categoria, Producto } from '@/lib/tipos';
import { ALERGENOS, aBs, bs, usd } from '@/lib/formato';

interface Props {
  categorias: Categoria[];
  productos: Producto[];
  tasa: number;
  /** Sin esto la carta es solo para ver */
  onAgregar?: (p: Producto) => void;
  onQuitar?: (p: Producto) => void;
  cantidadDe?: (id: string) => number;
  /** Permite deshabilitar la compra en platos específicos (ej. solo_salon en /carta) */
  puedeComprar?: (p: Producto) => boolean;
  ocultarSoloSalon?: boolean;
  compacta?: boolean; // vista del personal: sin fotos grandes ni modal de detalle
}

export function CartaInteractiva({
  categorias,
  productos,
  tasa,
  onAgregar,
  onQuitar,
  cantidadDe,
  puedeComprar,
  ocultarSoloSalon,
  compacta,
}: Props) {
  const [sinAlergenos, setSinAlergenos] = useState<string[]>([]);
  const [verFiltros, setVerFiltros] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const [detalleId, setDetalleId] = useState<string | null>(null);

  const detalle = useMemo(
    () => (detalleId ? productos.find((p) => p.id === detalleId) || null : null),
    [detalleId, productos],
  );

  useEffect(() => {
    if (!detalle) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDetalleId(null);
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [detalle]);

  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return productos.filter(
      (p) =>
        !(ocultarSoloSalon && p.solo_salon) &&
        !p.alergenos.some((a) => sinAlergenos.includes(a)) &&
        (!q || p.nombre.toLowerCase().includes(q) || (p.descripcion || '').toLowerCase().includes(q)),
    );
  }, [productos, sinAlergenos, ocultarSoloSalon, busqueda]);

  const grupos = categorias
    .map((c) => ({ ...c, productos: visibles.filter((p) => p.categoria_id === c.id) }))
    .filter((g) => g.productos.length);

  const habilitadoComprar = (p: Producto) => (puedeComprar ? puedeComprar(p) : true);

  return (
    <div>
      {/* barra de categorías fija */}
      <div className="sticky top-0 z-20 -mx-4 bg-taupe-suave/95 px-4 pb-2 pt-3 backdrop-blur">
        <div className="flex gap-2">
          <input className="campo py-2" placeholder="Buscar un plato…" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
          <button
            type="button"
            className={`btn-chico shrink-0 border ${sinAlergenos.length ? 'border-oliva bg-oliva text-white' : 'border-ciruela/20 bg-white'}`}
            onClick={() => setVerFiltros(!verFiltros)}
          >
            Alérgenos{sinAlergenos.length ? ` (${sinAlergenos.length})` : ''}
          </button>
        </div>
        {verFiltros && (
          <div className="mt-2 rounded-2xl bg-white p-3 text-sm shadow-sm">
            <p className="mb-2 text-taupe">Ocultar platos que contengan:</p>
            <div className="flex flex-wrap gap-2">
              {ALERGENOS.map((a) => {
                const activo = sinAlergenos.includes(a);
                return (
                  <button
                    key={a}
                    type="button"
                    onClick={() => setSinAlergenos(activo ? sinAlergenos.filter((x) => x !== a) : [...sinAlergenos, a])}
                    className={`chip border py-1 ${activo ? 'border-naranja bg-naranja text-white' : 'border-ciruela/15'}`}
                  >
                    {a}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <div className="no-scrollbar mt-2 flex gap-2 overflow-x-auto">
          {grupos.map((g) => (
            <a key={g.id} href={`#cat-${g.id}`} className="chip shrink-0 bg-white py-1.5 text-sm ring-1 ring-ciruela/10">
              {g.nombre}
            </a>
          ))}
        </div>
      </div>

      {grupos.length === 0 && <p className="py-10 text-center text-taupe">No hay platos con ese filtro.</p>}

      {grupos.map((g) => (
        <section key={g.id} id={`cat-${g.id}`} className="scroll-mt-36 pt-5">
          <h2 className="mb-3 text-lg font-bold">{g.nombre}</h2>
          <div className={compacta ? 'grid gap-2 sm:grid-cols-2' : 'grid gap-3 sm:grid-cols-2'}>
            {g.productos.map((p) => {
              const n = cantidadDe?.(p.id) || 0;
              const comprable = !!onAgregar && habilitadoComprar(p);
              return (
                <article
                  key={p.id}
                  onClick={!compacta ? () => setDetalleId(p.id) : undefined}
                  className={`tarjeta flex gap-3 ${!p.disponible ? 'opacity-50' : ''} ${
                    compacta ? 'p-3' : 'cursor-pointer transition hover:shadow-md active:scale-[0.99]'
                  }`}
                >
                  {!compacta && (
                    <div className="h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-crema-oscuro">
                      {p.foto_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.foto_url} alt={p.nombre} className="h-full w-full object-cover" loading="lazy" />
                      ) : (
                        <div className="flex h-full items-center justify-center text-3xl text-oliva/40">🌿</div>
                      )}
                    </div>
                  )}
                  <div className="flex min-w-0 flex-1 flex-col">
                    <h3 className="font-semibold leading-tight">{p.nombre}</h3>
                    {p.descripcion && !compacta && <p className="mt-0.5 line-clamp-2 text-sm text-taupe">{p.descripcion}</p>}
                    {p.alergenos.length > 0 && !compacta && (
                      <p className="mt-1 text-[0.7rem] text-taupe/80">Contiene: {p.alergenos.join(', ')}</p>
                    )}
                    <div className="mt-auto flex items-end justify-between gap-2 pt-2">
                      <div>
                        <span className="font-bold text-oliva">{usd(p.precio_usd)}</span>
                        {tasa > 0 && <span className="ml-1.5 text-xs text-taupe">{bs(aBs(p.precio_usd, tasa))}</span>}
                      </div>
                      {!p.disponible ? (
                        <span className="chip bg-ciruela/10">Agotado</span>
                      ) : comprable ? (
                        <div onClick={(e) => e.stopPropagation()}>
                          {n > 0 && onQuitar ? (
                            <div className="flex items-center gap-1.5 rounded-full bg-oliva/10 p-1 ring-1 ring-oliva/30">
                              <button
                                type="button"
                                onClick={() => onQuitar(p)}
                                className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-base font-bold text-ciruela shadow-sm transition active:scale-95"
                                aria-label={`Quitar ${p.nombre}`}
                              >
                                −
                              </button>
                              <span className="min-w-[1.25rem] text-center text-sm font-bold text-ciruela">{n}</span>
                              <button
                                type="button"
                                onClick={() => onAgregar(p)}
                                className="flex h-7 w-7 items-center justify-center rounded-full bg-oliva text-base font-bold text-white shadow-sm transition active:scale-95"
                                aria-label={`Agregar ${p.nombre}`}
                              >
                                +
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onAgregar(p)}
                              className="btn-chico bg-oliva px-4 text-white"
                              aria-label={`Agregar ${p.nombre}`}
                            >
                              {n > 0 ? `${n} · +` : 'Agregar'}
                            </button>
                          )}
                        </div>
                      ) : p.solo_salon && onAgregar ? (
                        <span className="chip bg-crema text-taupe">Solo en salón</span>
                      ) : null}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}

      {/* Modal de detalle del plato: foto primero arriba y debajo la información + compra */}
      {detalle && (() => {
        const cant = cantidadDe?.(detalle.id) || 0;
        const comprable = !!onAgregar && habilitadoComprar(detalle);
        return (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-[1px] sm:items-center sm:p-4"
            onClick={() => setDetalleId(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={detalle.nombre}
              className="max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-white text-ciruela shadow-2xl sm:max-w-lg sm:rounded-3xl"
              style={{ paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))' }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* 1. Foto del plato de primero */}
              <div className="relative h-64 w-full overflow-hidden bg-crema-oscuro sm:h-72">
                {detalle.foto_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={detalle.foto_url} alt={detalle.nombre} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full flex-col items-center justify-center gap-2 text-oliva/40">
                    <span className="text-6xl">🌿</span>
                    <span className="text-xs font-medium text-taupe">Pranoa · un refugio seguro</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setDetalleId(null)}
                  className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-2xl font-semibold text-ciruela shadow-md backdrop-blur-sm transition hover:bg-white"
                  aria-label="Cerrar"
                >
                  ×
                </button>
              </div>

              {/* 2. Información del plato debajo de la foto */}
              <div className="space-y-3 p-5">
                <div>
                  <h2 className="text-2xl font-bold leading-tight text-ciruela">{detalle.nombre}</h2>
                  <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
                    <span className="text-xl font-bold text-oliva">{usd(detalle.precio_usd)}</span>
                    {tasa > 0 && <span className="text-sm text-taupe">{bs(aBs(detalle.precio_usd, tasa))}</span>}
                    {detalle.tiempo_prep_min ? (
                      <span className="chip bg-crema text-taupe">⏱ ~{detalle.tiempo_prep_min} min</span>
                    ) : null}
                  </div>
                </div>

                {detalle.descripcion && (
                  <p className="whitespace-pre-line text-sm leading-relaxed text-ciruela/90">{detalle.descripcion}</p>
                )}

                {detalle.alergenos.length > 0 && (
                  <div className="pt-1">
                    <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-taupe">Alérgenos</p>
                    <div className="flex flex-wrap gap-1.5">
                      {detalle.alergenos.map((a) => (
                        <span key={a} className="chip bg-crema text-ciruela">
                          {a}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* 3. Controles para agregar / comprar */}
                <div className="border-t border-ciruela/10 pt-4">
                  {!detalle.disponible ? (
                    <p className="rounded-xl bg-ciruela/10 py-3 text-center text-sm font-semibold text-ciruela">
                      Plato agotado por el momento
                    </p>
                  ) : comprable ? (
                    cant > 0 && onQuitar ? (
                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-2 rounded-full bg-oliva/10 p-1.5 ring-1 ring-oliva/30">
                          <button
                            type="button"
                            onClick={() => onQuitar(detalle)}
                            className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-xl font-bold text-ciruela shadow-sm transition active:scale-95"
                            aria-label={`Quitar ${detalle.nombre}`}
                          >
                            −
                          </button>
                          <span className="min-w-[2rem] text-center text-lg font-bold text-ciruela">{cant}</span>
                          <button
                            type="button"
                            onClick={() => onAgregar(detalle)}
                            className="flex h-10 w-10 items-center justify-center rounded-full bg-oliva text-xl font-bold text-white shadow-sm transition active:scale-95"
                            aria-label={`Agregar ${detalle.nombre}`}
                          >
                            +
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => setDetalleId(null)}
                          className="btn-naranja flex-1 py-3"
                        >
                          Listo · {usd(detalle.precio_usd * cant)}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onAgregar(detalle)}
                        className="btn-naranja w-full py-3.5 text-base"
                      >
                        Agregar al pedido · {usd(detalle.precio_usd)}
                      </button>
                    )
                  ) : detalle.solo_salon && onAgregar ? (
                    <p className="rounded-xl bg-crema py-3 text-center text-sm font-medium text-taupe">
                      Este plato está disponible solo para disfrutar en el restaurante.
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
