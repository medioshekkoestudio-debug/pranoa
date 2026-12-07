'use client';
import { useCallback, useState } from 'react';
import { CabeceraPanel } from '@/components/CabeceraPanel';
import { Hoja } from '@/components/Hoja';
import { usePerfil } from '../MarcoPanel';
import { EditorProducto, EditorCategorias } from './Editores';
import { supabaseNavegador } from '@/lib/supabase/cliente';
import { useTiempoReal } from '@/lib/tiempoReal';
import { hacer, rpc } from '@/lib/acciones';
import { usd } from '@/lib/formato';
import type { Categoria, Producto } from '@/lib/tipos';

type FiltroStock = 'todos' | 'bajo' | 'agotados';

export default function GestorCarta() {
  const perfil = usePerfil();
  const esAdmin = perfil.rol === 'admin';
  const esCocina = perfil.rol === 'cocina';
  const [cats, setCats] = useState<Categoria[]>([]);
  const [prods, setProds] = useState<Producto[]>([]);
  const [editando, setEditando] = useState<Producto | 'nuevo' | null>(null);
  const [verCats, setVerCats] = useState(false);
  const [filtro, setFiltro] = useState('');
  const [filtroStock, setFiltroStock] = useState<FiltroStock>('todos');

  const cargar = useCallback(async () => {
    const sb = supabaseNavegador();
    // el admin usa RPC segura (con costos y stock completo); el resto usa la vista sin costos
    const [c, p] = await Promise.all([
      sb.from('categorias').select('*').order('orden'),
      esAdmin
        ? sb.rpc('productos_admin').then(async (res) =>
            res.error ? await sb.from('productos').select('*').order('orden') : res,
          )
        : sb.from('productos_publicos').select('*').order('orden'),
    ]);
    setCats((c.data || []) as Categoria[]);
    setProds((p.data || []) as Producto[]);
  }, [esAdmin]);

  useTiempoReal(['productos'], cargar, 60000);

  const activos = prods.filter((p) => p.activo !== false);
  const agotados = activos.filter((p) => !p.disponible || p.stock === 0).length;
  const stockBajo = activos.filter((p) => p.stock != null && p.stock > 0 && p.stock <= (p.stock_minimo ?? 5)).length;

  const visibles = prods.filter((p) => {
    if (filtro && !p.nombre.toLowerCase().includes(filtro.toLowerCase())) return false;
    if (esAdmin && filtroStock === 'agotados') return !p.disponible || p.stock === 0;
    if (esAdmin && filtroStock === 'bajo') return p.stock != null && p.stock > 0 && p.stock <= (p.stock_minimo ?? 5);
    return true;
  });

  async function cambiarStock(p: Producto, nuevoStock: number | null) {
    const ok = await hacer(rpc('ajustar_stock', { p_producto: p.id, p_stock: nuevoStock }));
    if (ok) cargar();
  }

  return (
    <>
      <CabeceraPanel titulo="Carta">
        {esAdmin && <button className="btn-chico bg-oliva text-white" onClick={() => setEditando('nuevo')}>+ Plato</button>}
      </CabeceraPanel>
      <main className="mx-auto max-w-3xl space-y-4 px-4 pt-4">
        <p className="text-sm text-taupe">
          {esAdmin
            ? 'Gestiona precios, costos, tiempos y el stock de cada plato. Al llegar a 0, el plato pasa a Agotado automáticamente.'
            : 'Apaga un plato cuando se agote: desaparece de la carta de los clientes al momento.'}{' '}
          {agotados > 0 && <b className="text-red-600">{agotados} agotado(s).</b>}
        </p>

        {/* Resumen y filtros rápidos de Stock (solo Administrador) */}
        {esAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['todos', `Todos (${prods.length})`],
                ['bajo', `⚠️ Stock bajo (${stockBajo})`],
                ['agotados', `Sin stock / Agotados (${agotados})`],
              ] as [FiltroStock, string][]
            ).map(([k, t]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFiltroStock(k)}
                className={`chip border py-1.5 text-xs ${
                  filtroStock === k
                    ? k === 'agotados'
                      ? 'border-red-600 bg-red-600 text-white'
                      : k === 'bajo'
                        ? 'border-amber-500 bg-amber-400 text-ciruela'
                        : 'border-oliva bg-oliva text-white'
                    : 'border-ciruela/15 bg-white text-ciruela'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        )}

        <div className="flex gap-2">
          <input className="campo py-2" placeholder="Buscar…" value={filtro} onChange={(e) => setFiltro(e.target.value)} />
          {esAdmin && <button className="btn-chico shrink-0 bg-white ring-1 ring-ciruela/10" onClick={() => setVerCats(true)}>Categorías</button>}
        </div>

        {[...cats, { id: '', nombre: 'Sin categoría', orden: 999, activa: true }].map((c) => {
          const lista = visibles.filter((p) => (p.categoria_id || '') === c.id);
          if (!lista.length) return null;
          return (
            <section key={c.id || 'sin'}>
              <h2 className="mb-2 font-bold">{c.nombre}{!c.activa && <span className="ml-2 text-xs text-taupe">(oculta)</span>}</h2>
              <div className="tarjeta divide-y divide-ciruela/10 p-0">
                {lista.map((p) => {
                  const margen = esAdmin && p.costo_usd ? Math.round((1 - Number(p.costo_usd) / Number(p.precio_usd)) * 100) : null;
                  const minStock = p.stock_minimo ?? 5;
                  const tieneStock = p.stock !== null && p.stock !== undefined;
                  const bajo = tieneStock && p.stock! > 0 && p.stock! <= minStock;
                  const cero = tieneStock && p.stock === 0;
                  return (
                    <div key={p.id} className={`space-y-2 px-4 py-3 ${p.activo === false ? 'opacity-50' : ''}`}>
                      <div className="flex items-center gap-3">
                        <button className="min-w-0 flex-1 text-left" disabled={!esAdmin} onClick={() => setEditando(p)}>
                          <p className="truncate font-semibold">{p.nombre}{p.activo === false && ' (fuera de carta)'}</p>
                          <p className="text-sm text-taupe">
                            {!esCocina && usd(p.precio_usd)}
                            {p.tiempo_prep_min ? `${!esCocina ? ' · ' : ''}⏱ ${p.tiempo_prep_min} min` : ''}
                            {margen !== null && <span className={margen < 60 ? 'text-red-600' : ''}> · costo {usd(p.costo_usd!)} · margen {margen}%</span>}
                          </p>
                        </button>
                        <label className="flex cursor-pointer items-center gap-2 text-sm">
                          <span className={p.disponible ? 'text-emerald-700' : 'font-semibold text-red-600'}>{p.disponible ? 'Disponible' : 'Agotado'}</span>
                          <input type="checkbox" className="peer sr-only" checked={p.disponible}
                            onChange={(e) => hacer(rpc('cambiar_disponibilidad', { p_producto: p.id, p_disponible: e.target.checked })).then(cargar)} />
                          <span className="relative h-7 w-12 rounded-full bg-red-400 transition after:absolute after:left-1 after:top-1 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition peer-checked:bg-emerald-500 peer-checked:after:translate-x-5" />
                        </label>
                      </div>

                      {/* Control rápido de stock (solo Administrador) */}
                      {esAdmin && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-crema/60 px-3 py-1.5 text-xs">
                          <span
                            className={`font-semibold ${
                              cero ? 'text-red-700' : bajo ? 'text-amber-800' : tieneStock ? 'text-emerald-800' : 'text-taupe'
                            }`}
                          >
                            {cero
                              ? '📦 Sin stock (0)'
                              : bajo
                                ? `⚠️ Stock bajo: ${p.stock} u.`
                                : tieneStock
                                  ? `📦 Stock: ${p.stock} u.`
                                  : '📦 Stock: sin límite'}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {tieneStock ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => cambiarStock(p, Math.max(0, (p.stock || 0) - 1))}
                                  className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-sm font-bold ring-1 ring-ciruela/15 hover:bg-crema"
                                  aria-label="Restar 1 al stock"
                                >
                                  −
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const val = prompt(`Nuevo stock para "${p.nombre}" (deja vacío para sin límite):`, String(p.stock ?? ''));
                                    if (val === null) return;
                                    if (val.trim() === '') cambiarStock(p, null);
                                    else if (!Number.isNaN(Number(val)) && Number(val) >= 0) cambiarStock(p, Math.floor(Number(val)));
                                  }}
                                  className="min-w-[2.2rem] rounded-lg bg-white px-2 py-1 text-center font-bold ring-1 ring-ciruela/15"
                                  title="Tocar para escribir cantidad exacta"
                                >
                                  {p.stock}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => cambiarStock(p, (p.stock || 0) + 1)}
                                  className="flex h-7 w-7 items-center justify-center rounded-full bg-oliva text-sm font-bold text-white"
                                  aria-label="Sumar 1 al stock"
                                >
                                  +
                                </button>
                                <button
                                  type="button"
                                  onClick={() => cambiarStock(p, (p.stock || 0) + 10)}
                                  className="rounded-full bg-oliva/15 px-2 py-1 font-bold text-oliva-oscuro hover:bg-oliva/25"
                                  title="Sumar 10 unidades"
                                >
                                  +10
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  const val = prompt(`¿Cuántas unidades iniciales de "${p.nombre}" hay en stock?`, '20');
                                  if (val !== null && val.trim() !== '' && !Number.isNaN(Number(val)) && Number(val) >= 0) {
                                    cambiarStock(p, Math.floor(Number(val)));
                                  }
                                }}
                                className="rounded-full bg-white px-2.5 py-1 font-semibold text-oliva ring-1 ring-oliva/30 hover:bg-oliva hover:text-white"
                              >
                                Definir stock
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </main>

      {esAdmin && (
        <>
          <Hoja abierta={!!editando} onCerrar={() => setEditando(null)} titulo={editando === 'nuevo' ? 'Nuevo plato' : 'Editar plato'}>
            {editando && <EditorProducto producto={editando === 'nuevo' ? null : editando} categorias={cats} onListo={() => { setEditando(null); cargar(); }} />}
          </Hoja>
          <Hoja abierta={verCats} onCerrar={() => setVerCats(false)} titulo="Categorías">
            <EditorCategorias categorias={cats} onCambio={cargar} />
          </Hoja>
        </>
      )}
    </>
  );
}
