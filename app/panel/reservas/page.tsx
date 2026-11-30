'use client';
import { useCallback, useMemo, useState } from 'react';
import { CabeceraPanel } from '@/components/CabeceraPanel';
import { usePerfil } from '../MarcoPanel';
import { supabaseNavegador } from '@/lib/supabase/cliente';
import { useTiempoReal } from '@/lib/tiempoReal';
import { fechaLarga, hora, hoyVE } from '@/lib/formato';
import type { Mesa, Reserva } from '@/lib/tipos';

const COLOR: Record<Reserva['estado'], string> = {
  pendiente: 'bg-amber-400 text-ciruela',
  confirmada: 'bg-emerald-600 text-white',
  cancelada: 'bg-red-600 text-white',
  completada: 'bg-oliva text-white',
};

const TEXTO_ESTADO: Record<Reserva['estado'], string> = {
  pendiente: 'Pendiente',
  confirmada: 'Confirmada',
  cancelada: 'Cancelada',
  completada: 'Completada',
};

type RangoHistorial = 'hoy' | '7d' | '30d' | 'todas';

function restarDias(fechaIso: string, dias: number) {
  const d = new Date(fechaIso + 'T12:00:00');
  d.setDate(d.getDate() - dias);
  return d.toISOString().slice(0, 10);
}

function fechaCorta(iso: string) {
  return new Date(iso).toLocaleDateString('es-VE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'America/Caracas',
  });
}

export default function Reservas() {
  const perfil = usePerfil();
  const hoy = hoyVE();
  const [activas, setActivas] = useState<Reserva[]>([]);
  const [historial, setHistorial] = useState<Reserva[]>([]);
  const [mesas, setMesas] = useState<Mesa[]>([]);
  const [pestana, setPestana] = useState<'activas' | 'historial'>('activas');
  const [desde, setDesde] = useState(hoy);
  const [rango, setRango] = useState<RangoHistorial>('30d');
  const [filtroEstado, setFiltroEstado] = useState<'todas' | 'completada' | 'cancelada'>('todas');
  const [busqueda, setBusqueda] = useState('');
  const [expandida, setExpandida] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    const sb = supabaseNavegador();
    const hoyActual = hoyVE();
    let fechaMinHist: string | null = null;
    if (rango === 'hoy') fechaMinHist = hoyActual;
    else if (rango === '7d') fechaMinHist = restarDias(hoyActual, 7);
    else if (rango === '30d') fechaMinHist = restarDias(hoyActual, 30);

    let qHist = sb
      .from('reservas')
      .select('*')
      .order('fecha', { ascending: false })
      .order('hora', { ascending: false })
      .limit(300);
    if (fechaMinHist) qHist = qHist.gte('fecha', fechaMinHist);

    const [actRes, histRes, mesasRes] = await Promise.all([
      sb
        .from('reservas')
        .select('*')
        .in('estado', ['pendiente', 'confirmada'])
        .gte('fecha', desde)
        .order('fecha')
        .order('hora')
        .limit(300),
      qHist,
      sb.from('mesas').select('*').eq('activa', true).order('nombre'),
    ]);

    setActivas((actRes.data || []) as Reserva[]);
    // En historial mostramos las completadas, canceladas o de fechas pasadas
    const todasHist = (histRes.data || []) as Reserva[];
    setHistorial(todasHist.filter((r) => r.estado === 'completada' || r.estado === 'cancelada' || r.fecha < hoyActual));
    setMesas(
      ((mesasRes.data || []) as Mesa[]).sort((a, b) =>
        (a.nombre || String(a.numero)).localeCompare(b.nombre || String(b.numero), 'es', { numeric: true }),
      ),
    );
  }, [desde, rango]);

  useTiempoReal(['reservas'], cargar, 60000);

  const nombreMesa = (id?: string | null) => {
    if (!id) return null;
    const m = mesas.find((x) => x.id === id);
    return m ? (m.nombre || String(m.numero)) : null;
  };

  async function asignarMesa(r: Reserva, mesaId: string) {
    const { error } = await supabaseNavegador()
      .from('reservas')
      .update({ mesa_id: mesaId || null })
      .eq('id', r.id);
    if (error) { alert(error.message); return; }
    cargar();
  }

  async function cambiar(r: Reserva, estado: Reserva['estado']) {
    const { error } = await supabaseNavegador().from('reservas').update({ estado }).eq('id', r.id);
    if (error) { alert(error.message); return; }
    cargar();
    if (estado === 'confirmada' || estado === 'cancelada') {
      const mNom = nombreMesa(r.mesa_id);
      const texto = estado === 'confirmada'
        ? `Hola ${r.nombre}, te confirmamos tu reserva en Pranoa para ${r.personas} personas el ${fechaLarga(r.fecha)} a las ${r.hora.slice(0, 5)}${mNom ? ` (Mesa ${mNom})` : ''}. ¡Te esperamos!`
        : `Hola ${r.nombre}, lamentamos no poder confirmar tu reserva del ${fechaLarga(r.fecha)} a las ${r.hora.slice(0, 5)}. ¿Te podemos ofrecer otro horario?`;
      if (confirm('¿Avisar al cliente por WhatsApp?')) {
        window.open(`https://wa.me/${r.telefono.replace(/\D/g, '').replace(/^0/, '58')}?text=${encodeURIComponent(texto)}`, '_blank');
      }
    }
  }

  const diasActivas = Array.from(new Set(activas.map((r) => r.fecha)));

  const historialFiltrado = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return historial.filter((r) => {
      if (filtroEstado !== 'todas' && r.estado !== filtroEstado) return false;
      if (!q) return true;
      return (
        r.nombre.toLowerCase().includes(q) ||
        r.telefono.toLowerCase().includes(q) ||
        (r.notas || '').toLowerCase().includes(q)
      );
    });
  }, [historial, filtroEstado, busqueda]);

  return (
    <>
      <CabeceraPanel titulo="Reservas">
        {pestana === 'activas' && (
          <input
            type="date"
            className="rounded-full border border-ciruela/15 bg-white px-3 py-1.5 text-sm text-ciruela"
            value={desde}
            onChange={(e) => setDesde(e.target.value)}
            aria-label="Desde"
          />
        )}
      </CabeceraPanel>

      <main className="mx-auto max-w-3xl space-y-5 px-4 pt-4">
        {/* Pestañas: Activas vs Historial */}
        <div className="flex rounded-full bg-white p-1 shadow-sm ring-1 ring-ciruela/10">
          <button
            type="button"
            onClick={() => setPestana('activas')}
            className={`flex-1 rounded-full py-2.5 text-sm font-semibold transition ${
              pestana === 'activas' ? 'bg-oliva text-white shadow-sm' : 'text-ciruela'
            }`}
          >
            Activas ({activas.length})
          </button>
          <button
            type="button"
            onClick={() => setPestana('historial')}
            className={`flex-1 rounded-full py-2.5 text-sm font-semibold transition ${
              pestana === 'historial' ? 'bg-oliva text-white shadow-sm' : 'text-ciruela'
            }`}
          >
            Historial ({historial.length})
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
                    ['todas', 'Todas'],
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
                      ['todas', 'Todas'],
                      ['completada', 'Completadas'],
                      ['cancelada', 'Canceladas'],
                    ] as ['todas' | 'completada' | 'cancelada', string][]
                  ).map(([k, t]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setFiltroEstado(k)}
                      className={`chip border py-1 text-xs ${
                        filtroEstado === k ? 'border-oliva bg-oliva text-white' : 'border-ciruela/15 bg-white text-ciruela'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
              <input
                className="campo py-2 text-sm"
                placeholder="Buscar por nombre, teléfono o notas…"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
              />
            </div>

            {historialFiltrado.length === 0 ? (
              <p className="tarjeta text-center text-taupe">No hay reservas en el historial para este filtro.</p>
            ) : (
              <div className="space-y-3">
                {historialFiltrado.map((r) => {
                  const abierta = expandida === r.id;
                  return (
                    <article key={r.id} className="tarjeta space-y-3">
                      <button
                        type="button"
                        onClick={() => setExpandida(abierta ? null : r.id)}
                        className="flex w-full items-start justify-between gap-3 text-left"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-bold text-ciruela">{r.nombre}</p>
                            <span className={`chip ${COLOR[r.estado]}`}>{TEXTO_ESTADO[r.estado]}</span>
                          </div>
                          <p className="mt-0.5 text-xs text-taupe capitalize">
                            {fechaLarga(r.fecha)} · {r.hora.slice(0, 5)} · {r.personas} {r.personas === 1 ? 'persona' : 'personas'}
                            {nombreMesa(r.mesa_id) ? ` · Mesa ${nombreMesa(r.mesa_id)}` : ' · Salón principal'}
                          </p>
                        </div>
                        <span className="shrink-0 text-xs font-semibold text-oliva">
                          {abierta ? 'Ocultar ▲' : 'Ver detalle ▼'}
                        </span>
                      </button>

                      {abierta && (
                        <div className="space-y-2.5 border-t border-ciruela/10 pt-3 text-xs">
                          <div className="grid gap-2 rounded-xl bg-crema/70 p-3 sm:grid-cols-2">
                            <p><b>Cliente:</b> {r.nombre}</p>
                            <p>
                              <b>Teléfono:</b>{' '}
                              <a className="font-semibold text-oliva underline" href={`tel:${r.telefono}`}>{r.telefono}</a>
                              {' · '}
                              <a
                                className="font-semibold text-oliva underline"
                                target="_blank"
                                rel="noreferrer"
                                href={`https://wa.me/${r.telefono.replace(/\D/g, '').replace(/^0/, '58')}`}
                              >
                                WhatsApp
                              </a>
                            </p>
                            <p className="capitalize"><b>Fecha reservada:</b> {fechaLarga(r.fecha)}</p>
                            <p><b>Hora:</b> {r.hora.slice(0, 5)}</p>
                            <p><b>Personas:</b> {r.personas}</p>
                            <p><b>Mesa asignada:</b> {nombreMesa(r.mesa_id) ? `Mesa ${nombreMesa(r.mesa_id)}` : 'Sin asignar'}</p>
                            <p className="sm:col-span-2"><b>Solicitada el:</b> {fechaCorta(r.created_at)} · {hora(r.created_at)}</p>
                            {r.notas && <p className="sm:col-span-2"><b>Notas:</b> {r.notas}</p>}
                          </div>

                          {perfil.rol === 'admin' && (
                            <div className="flex justify-end">
                              <button
                                type="button"
                                className="btn-peligro py-1 text-xs"
                                onClick={async () => {
                                  if (!confirm(`¿Eliminar del historial la reserva de ${r.nombre}?`)) return;
                                  await supabaseNavegador().from('reservas').delete().eq('id', r.id);
                                  cargar();
                                }}
                              >
                                Borrar del historial
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        ) : (
          <>
            {activas.length === 0 && <p className="tarjeta text-center text-taupe">No hay reservas activas desde esa fecha.</p>}
            {diasActivas.map((d) => {
              const lista = activas.filter((r) => r.fecha === d);
              const personas = lista.reduce((s, r) => s + r.personas, 0);
              return (
                <section key={d}>
                  <h2 className="mb-2 font-bold capitalize">
                    {fechaLarga(d)} <span className="text-sm font-normal text-taupe">· {personas} personas</span>
                  </h2>
                  <div className="space-y-2">
                    {lista.map((r) => (
                      <div key={r.id} className="tarjeta">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold">{r.hora.slice(0, 5)} · {r.nombre} · {r.personas} pers.</p>
                            <p className="text-sm text-taupe">
                              Salón principal ·{' '}
                              <a className="font-semibold text-oliva" href={`tel:${r.telefono}`}>{r.telefono}</a>
                              {' · '}
                              <a
                                className="font-semibold text-oliva"
                                target="_blank"
                                rel="noreferrer"
                                href={`https://wa.me/${r.telefono.replace(/\D/g, '').replace(/^0/, '58')}`}
                              >
                                WhatsApp
                              </a>
                            </p>
                            {r.notas && <p className="mt-1 text-sm">📝 {r.notas}</p>}
                          </div>
                          <span className={`chip ${COLOR[r.estado]}`}>{TEXTO_ESTADO[r.estado]}</span>
                        </div>
                        <div className="mt-2.5 flex flex-wrap items-center gap-2">
                          <select
                            className="rounded-full border border-oliva/30 bg-crema/60 px-3 py-1.5 text-xs font-semibold text-ciruela"
                            value={r.mesa_id || ''}
                            onChange={(e) => asignarMesa(r, e.target.value)}
                            aria-label="Mesa reservada"
                          >
                            <option value="">🪑 Asignar mesa…</option>
                            {mesas.map((m) => {
                              const etq = m.nombre || String(m.numero);
                              const ocupadaEseDia = lista.some((otra) => otra.id !== r.id && otra.mesa_id === m.id);
                              const cabe = m.capacidad >= r.personas;
                              return (
                                <option key={m.id} value={m.id}>
                                  Mesa {etq} ({m.capacidad}p){!cabe ? ' · menor cap.' : ''}{ocupadaEseDia ? ' · reservada ese día' : ''}
                                </option>
                              );
                            })}
                          </select>
                          {r.estado === 'pendiente' && (
                            <button className="btn-chico bg-oliva text-white" onClick={() => cambiar(r, 'confirmada')}>Confirmar</button>
                          )}
                          {r.estado === 'confirmada' && (
                            <button className="btn-chico bg-emerald-600 text-white" onClick={() => cambiar(r, 'completada')}>✓ Llegaron (completar)</button>
                          )}
                          <button className="btn-peligro py-1" onClick={() => cambiar(r, 'cancelada')}>Cancelar</button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              );
            })}
          </>
        )}
      </main>
    </>
  );
}
