'use client';
import { useCallback, useEffect, useState } from 'react';
import { CabeceraPanel } from '@/components/CabeceraPanel';
import { supabaseNavegador } from '@/lib/supabase/cliente';
import type { Ajustes, MetodoPago, MetodoPagoConfig } from '@/lib/tipos';

type Campo = { k: keyof Ajustes; t: string; tipo?: 'texto' | 'area' | 'numero' | 'si'; ayuda?: string };
const CAMPOS: Campo[] = [
  { k: 'horario', t: 'Horario' },
  { k: 'direccion', t: 'Dirección' },
  { k: 'mapa_url', t: 'Enlace de Google Maps' },
  { k: 'whatsapp', t: 'WhatsApp Business', ayuda: 'Con código de país, solo números: 584121234567' },
  { k: 'instagram', t: 'Instagram', ayuda: '@pranoa' },
  { k: 'alerta_minutos', t: 'Alerta de demora en cocina (minutos)', tipo: 'numero' },
  { k: 'iva_porcentaje', t: 'IVA legal (%)', tipo: 'numero', ayuda: 'Alícuota general vigente en Venezuela (16%). Se suma automáticamente a cada pedido.' },
  { k: 'qr_requiere_aprobacion', t: 'Los pedidos del QR los confirma el mesonero antes de ir a cocina', tipo: 'si' },
  { k: 'delivery_activo', t: 'Delivery abierto', tipo: 'si' },
];

export default function PaginaAjustes() {
  const [a, setA] = useState<Ajustes | null>(null);
  const [msg, setMsg] = useState('');
  const [metodos, setMetodos] = useState<MetodoPagoConfig[]>([]);
  const [msgPago, setMsgPago] = useState('');
  const [nuevo, setNuevo] = useState({
    nombre: '',
    codigo: 'pago_movil' as MetodoPago,
    moneda: 'usd' as 'usd' | 'bs',
    datos: '',
    requiere_comprobante: true,
  });

  const cargarMetodos = useCallback(async () => {
    const { data } = await supabaseNavegador().from('metodos_pago_config').select('*').order('orden');
    setMetodos((data || []) as MetodoPagoConfig[]);
  }, []);

  useEffect(() => {
    supabaseNavegador().from('ajustes').select('*').eq('id', 1).single().then(({ data }) => setA(data as Ajustes));
    cargarMetodos();
  }, [cargarMetodos]);

  if (!a) return <p className="p-6 text-taupe">Cargando…</p>;

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    const { tasa_bs, tasa_fuente, tasa_actualizada, ...resto } = a!; // la tasa se cambia desde Caja
    void tasa_bs; void tasa_fuente; void tasa_actualizada;
    const { error } = await supabaseNavegador().from('ajustes').update({ ...resto, updated_at: new Date().toISOString() }).eq('id', 1);
    setMsg(error ? error.message : 'Ajustes guardados.');
    setTimeout(() => setMsg(''), 3000);
  }

  async function actualizarMetodo(id: string, cambios: Partial<MetodoPagoConfig>) {
    const { error } = await supabaseNavegador().from('metodos_pago_config').update(cambios).eq('id', id);
    setMsgPago(error ? error.message : 'Forma de pago actualizada.');
    setTimeout(() => setMsgPago(''), 2500);
    cargarMetodos();
  }

  async function agregarMetodo(e: React.FormEvent) {
    e.preventDefault();
    if (!nuevo.nombre.trim()) return;
    const { error } = await supabaseNavegador().from('metodos_pago_config').insert({
      nombre: nuevo.nombre.trim(),
      codigo: nuevo.codigo,
      moneda: nuevo.moneda,
      datos: nuevo.datos.trim() || null,
      requiere_comprobante: nuevo.requiere_comprobante,
      activo: true,
      orden: metodos.length + 1,
    });
    if (error) { setMsgPago(error.message); return; }
    setNuevo({ nombre: '', codigo: 'pago_movil', moneda: 'usd', datos: '', requiere_comprobante: true });
    setMsgPago('Forma de pago agregada.');
    setTimeout(() => setMsgPago(''), 3000);
    cargarMetodos();
  }

  async function eliminarMetodo(m: MetodoPagoConfig) {
    if (!confirm(`¿Eliminar la forma de pago "${m.nombre}"?`)) return;
    const { error } = await supabaseNavegador().from('metodos_pago_config').delete().eq('id', m.id);
    if (error) { setMsgPago(error.message); return; }
    cargarMetodos();
  }

  return (
    <>
      <CabeceraPanel titulo="Ajustes" />
      <div className="mx-auto max-w-2xl space-y-6 px-4 pt-4">
        {/* Sección 1: Formas de pago y datos (editables + agregar nuevas) */}
        <section className="space-y-3">
          <div>
            <h2 className="text-lg font-bold text-ciruela">Formas de pago y datos</h2>
            <p className="text-xs text-taupe">
              Edita los datos de Pago Móvil, Zelle o agrega más formas de pago (Binance, PayPal, Transferencia, etc.). El cliente los verá al elegir cómo pagar.
            </p>
          </div>

          {metodos.map((m) => (
            <div key={m.id} className={`tarjeta space-y-2.5 ${!m.activo ? 'opacity-60' : ''}`}>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  className="campo flex-1 py-2 font-semibold"
                  defaultValue={m.nombre}
                  onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== m.nombre && actualizarMetodo(m.id, { nombre: e.target.value.trim() })}
                  aria-label="Nombre de forma de pago"
                />
                <select
                  className="campo w-28 py-2 text-sm"
                  value={m.moneda}
                  onChange={(e) => actualizarMetodo(m.id, { moneda: e.target.value as 'usd' | 'bs' })}
                  aria-label="Moneda"
                >
                  <option value="bs">Bs.</option>
                  <option value="usd">USD $</option>
                </select>
                <button
                  type="button"
                  className={`btn-chico text-xs ${m.activo ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700'}`}
                  onClick={() => actualizarMetodo(m.id, { activo: !m.activo })}
                >
                  {m.activo ? 'Activa' : 'Oculta'}
                </button>
                <button
                  type="button"
                  className="btn-chico bg-red-50 text-xs text-red-700 hover:bg-red-100"
                  onClick={() => eliminarMetodo(m)}
                >
                  Eliminar
                </button>
              </div>

              <textarea
                className="campo text-sm"
                rows={3}
                placeholder="Datos de pago (banco, teléfono, cédula/RIF, correo, titular…)"
                defaultValue={m.datos || ''}
                onBlur={(e) => e.target.value !== (m.datos || '') && actualizarMetodo(m.id, { datos: e.target.value.trim() || null })}
              />

              <label className="flex items-center gap-2 text-xs text-taupe">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[#65663B]"
                  checked={m.requiere_comprobante}
                  onChange={(e) => actualizarMetodo(m.id, { requiere_comprobante: e.target.checked })}
                />
                Pedir número de referencia y foto del recibo de pago
              </label>
            </div>
          ))}

          {/* Formulario para agregar nueva forma de pago */}
          <form onSubmit={agregarMetodo} className="tarjeta space-y-2.5 border border-dashed border-oliva/40">
            <p className="font-bold text-oliva">+ Agregar nueva forma de pago</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input
                className="campo py-2 sm:col-span-2"
                placeholder="Nombre (ej: Binance Pay, PayPal, Transferencia)"
                required
                value={nuevo.nombre}
                onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })}
              />
              <select
                className="campo py-2"
                value={nuevo.moneda}
                onChange={(e) => setNuevo({ ...nuevo, moneda: e.target.value as 'usd' | 'bs', codigo: e.target.value === 'bs' ? 'pago_movil' : 'zelle' })}
              >
                <option value="usd">En Dólares ($)</option>
                <option value="bs">En Bolívares (Bs.)</option>
              </select>
            </div>
            <textarea
              className="campo text-sm"
              rows={2}
              placeholder="Datos que verá el cliente al seleccionar esta forma de pago…"
              value={nuevo.datos}
              onChange={(e) => setNuevo({ ...nuevo, datos: e.target.value })}
            />
            <label className="flex items-center gap-2 text-xs text-taupe">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[#65663B]"
                checked={nuevo.requiere_comprobante}
                onChange={(e) => setNuevo({ ...nuevo, requiere_comprobante: e.target.checked })}
              />
              Pedir referencia y foto del recibo de pago
            </label>
            <button className="btn-primario w-full py-2.5 text-sm">Agregar forma de pago</button>
          </form>
          {msgPago && <p className="text-center text-sm font-medium text-oliva">{msgPago}</p>}
        </section>

        {/* Sección 2: Ajustes generales del restaurante */}
        <form onSubmit={guardar} className="space-y-4 border-t border-ciruela/10 pt-4">
          <h2 className="text-lg font-bold text-ciruela">Datos generales del negocio</h2>
          {CAMPOS.map((c) => (
            <div key={c.k}>
              {c.tipo === 'si' ? (
                <label className="tarjeta flex items-center gap-3">
                  <input type="checkbox" className="h-5 w-5 accent-[#65663B]" checked={!!a[c.k]} onChange={(e) => setA({ ...a, [c.k]: e.target.checked })} />
                  <span>{c.t}</span>
                </label>
              ) : (
                <>
                  <label className="etiqueta">{c.t}</label>
                  {c.tipo === 'area' ? (
                    <textarea className="campo" rows={3} value={String(a[c.k] ?? '')} onChange={(e) => setA({ ...a, [c.k]: e.target.value })} />
                  ) : (
                    <input className="campo" inputMode={c.tipo === 'numero' ? 'numeric' : undefined} value={String(a[c.k] ?? '')}
                      onChange={(e) => setA({ ...a, [c.k]: c.tipo === 'numero' ? Number(e.target.value) || 0 : e.target.value })} />
                  )}
                  {c.ayuda && <p className="mt-1 text-xs text-taupe">{c.ayuda}</p>}
                </>
              )}
            </div>
          ))}
          <button className="btn-primario w-full">Guardar ajustes</button>
          {msg && <p className="text-center text-sm text-taupe">{msg}</p>}
        </form>
      </div>
    </>
  );
}
