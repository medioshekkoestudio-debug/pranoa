'use client';
import type { HorarioAtencion } from '@/lib/tipos';

export const DIAS_SEMANA: { id: string; corto: string; nombre: string }[] = [
  { id: 'lun', corto: 'Lun', nombre: 'Lunes' },
  { id: 'mar', corto: 'Mar', nombre: 'Martes' },
  { id: 'mie', corto: 'Mié', nombre: 'Miércoles' },
  { id: 'jue', corto: 'Jue', nombre: 'Jueves' },
  { id: 'vie', corto: 'Vie', nombre: 'Viernes' },
  { id: 'sab', corto: 'Sáb', nombre: 'Sábado' },
  { id: 'dom', corto: 'Dom', nombre: 'Domingo' },
];

export const HORARIO_VACIO: HorarioAtencion = {
  dias: [],
  hora_inicio: '12:00',
  hora_fin: '22:00',
};

export function formatearHorario(h?: HorarioAtencion | null): string | null {
  if (!h || !h.dias?.length) return null;
  const mapa = Object.fromEntries(DIAS_SEMANA.map((d) => [d.id, d.corto]));
  const ordenados = DIAS_SEMANA.map((d) => d.id).filter((id) => h.dias.includes(id));
  const diasTxt = ordenados.map((id) => mapa[id]).join(', ');
  const horas = h.hora_inicio && h.hora_fin ? ` · ${h.hora_inicio} – ${h.hora_fin}` : '';
  return `${diasTxt}${horas}`;
}

export function normalizarHorario(h: HorarioAtencion): HorarioAtencion | null {
  if (!h.dias.length) return null;
  return {
    dias: h.dias,
    hora_inicio: h.hora_inicio || '12:00',
    hora_fin: h.hora_fin || '22:00',
  };
}

/** Selector visual de días de la semana y horario de entrada / salida */
export function EditorHorario({
  valor,
  onChange,
}: {
  valor: HorarioAtencion;
  onChange: (nuevo: HorarioAtencion) => void;
}) {
  const alternarDia = (id: string) => {
    const existe = valor.dias.includes(id);
    onChange({
      ...valor,
      dias: existe ? valor.dias.filter((d) => d !== id) : [...valor.dias, id],
    });
  };

  return (
    <div className="space-y-2.5 rounded-xl bg-crema/70 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-ciruela">🕒 Horario de atención</p>
        <button
          type="button"
          onClick={() =>
            onChange({
              ...valor,
              dias: valor.dias.length === 7 ? [] : DIAS_SEMANA.map((d) => d.id),
            })
          }
          className="text-xs font-semibold text-oliva underline"
        >
          {valor.dias.length === 7 ? 'Limpiar días' : 'Todos los días'}
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {DIAS_SEMANA.map((d) => {
          const on = valor.dias.includes(d.id);
          return (
            <button
              key={d.id}
              type="button"
              onClick={() => alternarDia(d.id)}
              className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${
                on
                  ? 'bg-oliva text-white shadow-sm'
                  : 'bg-white text-ciruela ring-1 ring-ciruela/15 hover:bg-crema'
              }`}
              aria-pressed={on}
            >
              {d.corto}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="etiqueta text-xs">Hora de entrada</label>
          <input
            type="time"
            className="campo py-2 text-sm"
            value={valor.hora_inicio}
            onChange={(e) => onChange({ ...valor, hora_inicio: e.target.value })}
          />
        </div>
        <div>
          <label className="etiqueta text-xs">Hora de salida</label>
          <input
            type="time"
            className="campo py-2 text-sm"
            value={valor.hora_fin}
            onChange={(e) => onChange({ ...valor, hora_fin: e.target.value })}
          />
        </div>
      </div>
    </div>
  );
}
