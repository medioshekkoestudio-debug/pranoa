'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CabeceraPanel } from '@/components/CabeceraPanel';
import { Icono } from '@/components/Icono';
import { BotonDescargar } from '@/components/Pwa';
import { EditorHorario, HORARIO_VACIO, formatearHorario, normalizarHorario } from '@/components/EditorHorario';
import { usePerfil } from '../MarcoPanel';
import { supabaseNavegador } from '@/lib/supabase/cliente';
import { NOMBRE_ROL, extrasDe } from '@/lib/permisos';
import { sonar } from '@/lib/tiempoReal';
import type { HorarioAtencion } from '@/lib/tipos';

export default function Mas() {
  const perfil = usePerfil();
  const extras = extrasDe(perfil.rol);
  const [permiso, setPermiso] = useState<string>('default');
  const [clave, setClave] = useState('');
  const [msg, setMsg] = useState('');
  const [verDatos, setVerDatos] = useState(false);
  const [guardandoDatos, setGuardandoDatos] = useState(false);
  const [msgDatos, setMsgDatos] = useState('');
  const [datos, setDatos] = useState({
    nombre: perfil.nombre || '',
    telefono: perfil.telefono || '',
    correo: perfil.correo || '',
    cedula: perfil.cedula || '',
    direccion: perfil.direccion || '',
    contacto_emergencia: perfil.contacto_emergencia || '',
  });
  const [horario, setHorario] = useState<HorarioAtencion>(perfil.horario_atencion || HORARIO_VACIO);

  useEffect(() => {
    if (typeof Notification !== 'undefined') setPermiso(Notification.permission);
    // Refrescar datos personales y horario en vivo desde Supabase
    supabaseNavegador()
      .from('perfiles')
      .select('nombre, telefono, correo, cedula, direccion, contacto_emergencia, horario_atencion')
      .eq('id', perfil.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          setDatos({
            nombre: data.nombre || '',
            telefono: data.telefono || '',
            correo: data.correo || '',
            cedula: data.cedula || '',
            direccion: data.direccion || '',
            contacto_emergencia: data.contacto_emergencia || '',
          });
          if (data.horario_atencion) setHorario(data.horario_atencion as HorarioAtencion);
        }
      });
  }, [perfil.id]);

  async function guardarDatos(e: React.FormEvent) {
    e.preventDefault();
    if (!datos.nombre.trim()) { setMsgDatos('Escribe tus nombres y apellidos.'); return; }
    setGuardandoDatos(true);
    setMsgDatos('');
    const { error } = await supabaseNavegador()
      .from('perfiles')
      .update({
        nombre: datos.nombre.trim(),
        telefono: datos.telefono.trim() || null,
        correo: datos.correo.trim() || null,
        cedula: datos.cedula.trim() || null,
        direccion: datos.direccion.trim() || null,
        contacto_emergencia: datos.contacto_emergencia.trim() || null,
        horario_atencion: normalizarHorario(horario),
      })
      .eq('id', perfil.id);
    setGuardandoDatos(false);
    setMsgDatos(error ? error.message.replace(/^.*?ERROR:\s*/, '') : '✓ Datos personales y horario guardados.');
  }

  async function activarAvisos() {
    sonar('listo'); // también desbloquea el sonido en el navegador
    if (typeof Notification === 'undefined') { setMsg('Este teléfono no permite avisos. En iPhone, primero descarga la app.'); return; }
    setPermiso(await Notification.requestPermission());
  }

  async function cambiarClave(e: React.FormEvent) {
    e.preventDefault();
    const { error } = await supabaseNavegador().auth.updateUser({ password: clave });
    setMsg(error ? error.message : 'Contraseña cambiada.');
    setClave('');
  }

  async function salir() {
    await supabaseNavegador().auth.signOut();
    window.location.href = '/entrar';
  }

  const incompleto = !datos.telefono || !datos.correo || !datos.cedula || !datos.direccion || !datos.contacto_emergencia;

  return (
    <>
      <CabeceraPanel titulo="Más" />
      <main className="mx-auto max-w-xl space-y-4 px-4 pt-4">
        <div className="tarjeta space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-lg font-bold">{datos.nombre || perfil.nombre}</p>
              <p className="text-sm text-taupe">{NOMBRE_ROL[perfil.rol]}</p>
              {formatearHorario(horario) && (
                <p className="mt-0.5 text-xs font-medium text-oliva">🕒 {formatearHorario(horario)}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setVerDatos((v) => !v)}
              className="btn-chico bg-oliva text-xs text-white"
            >
              {verDatos ? 'Ocultar' : '✏️ Mis datos personales'}
            </button>
          </div>

          {!verDatos && incompleto && (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200">
              Completa tus datos personales (teléfono, correo, cédula, dirección y contacto de emergencia).
            </p>
          )}

          {verDatos && (
            <form onSubmit={guardarDatos} className="space-y-2.5 border-t border-ciruela/10 pt-3">
              <div>
                <label className="etiqueta">Nombres y apellidos *</label>
                <input className="campo py-2" required value={datos.nombre} onChange={(e) => setDatos({ ...datos, nombre: e.target.value })} />
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="etiqueta">Teléfono</label>
                  <input className="campo py-2" inputMode="tel" placeholder="0412-1234567" value={datos.telefono} onChange={(e) => setDatos({ ...datos, telefono: e.target.value })} />
                </div>
                <div>
                  <label className="etiqueta">Cédula de identidad</label>
                  <input className="campo py-2" placeholder="V-12345678" value={datos.cedula} onChange={(e) => setDatos({ ...datos, cedula: e.target.value })} />
                </div>
              </div>
              <div>
                <label className="etiqueta">Correo electrónico</label>
                <input className="campo py-2" type="email" placeholder="nombre@correo.com" value={datos.correo} onChange={(e) => setDatos({ ...datos, correo: e.target.value })} />
              </div>
              <div>
                <label className="etiqueta">Dirección</label>
                <textarea className="campo py-2" rows={2} placeholder="Urbanización, calle, casa/edificio…" value={datos.direccion} onChange={(e) => setDatos({ ...datos, direccion: e.target.value })} />
              </div>
              <div>
                <label className="etiqueta">Contacto de emergencia</label>
                <input className="campo py-2" placeholder="Nombre, parentesco y teléfono" value={datos.contacto_emergencia} onChange={(e) => setDatos({ ...datos, contacto_emergencia: e.target.value })} />
              </div>
              <EditorHorario valor={horario} onChange={setHorario} />
              <button className="btn-primario w-full py-2.5 text-sm" disabled={guardandoDatos}>
                {guardandoDatos ? 'Guardando…' : 'Guardar mis datos'}
              </button>
              {msgDatos && <p className="text-center text-xs font-semibold text-oliva">{msgDatos}</p>}
            </form>
          )}
        </div>

        {extras.length > 0 && (
          <nav className="tarjeta divide-y divide-ciruela/10 p-0">
            {extras.map((s) => (
              <Link key={s.ruta} href={s.ruta} className="flex items-center gap-3 px-4 py-3.5 hover:bg-crema/50">
                <Icono nombre={s.icono} className="h-5 w-5 text-oliva" />
                <span className="flex-1 font-medium">{s.titulo}</span>
                <span className="text-taupe">›</span>
              </Link>
            ))}
          </nav>
        )}

        <div className="tarjeta space-y-3">
          <p className="font-bold">Avisos y sonido</p>
          <p className="text-sm text-taupe">
            {permiso === 'granted' ? 'Avisos activados. Deja la app abierta durante el servicio.' : 'Actívalos para enterarte de pedidos nuevos, platos listos y llamadas de mesa.'}
          </p>
          <button className="btn-secundario w-full" onClick={activarAvisos}>{permiso === 'granted' ? 'Probar sonido' : 'Activar avisos'}</button>
          <BotonDescargar className="btn-primario w-full" />
        </div>

        <form onSubmit={cambiarClave} className="tarjeta space-y-2">
          <p className="font-bold">Cambiar mi contraseña</p>
          <input className="campo" type="password" placeholder="Nueva contraseña (mín. 8)" minLength={8} required value={clave} onChange={(e) => setClave(e.target.value)} autoComplete="new-password" />
          <button className="btn-secundario w-full">Guardar</button>
        </form>
        {msg && <p className="text-center text-sm text-taupe">{msg}</p>}

        <button className="btn-peligro w-full py-3" onClick={salir}>Cerrar sesión</button>
      </main>
    </>
  );
}
