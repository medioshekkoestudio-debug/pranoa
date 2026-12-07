'use client';
import { useEffect, useState } from 'react';
import { supabaseNavegador } from '@/lib/supabase/cliente';
import { usuarioACorreo } from '@/lib/usuario';

const AVISO_INACTIVO = 'Tu cuenta fue desactivada. Contacta al administrador de Pranoa.';

export function FormEntrar() {
  const [correo, setCorreo] = useState('');
  const [clave, setClave] = useState('');
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);

  useEffect(() => {
    try {
      if (new URLSearchParams(window.location.search).get('inactivo') === '1') {
        setError(AVISO_INACTIVO);
      }
    } catch { /* sin search */ }
  }, []);

  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setCargando(true);
    const sb = supabaseNavegador();
    const { error } = await sb.auth.signInWithPassword({ email: usuarioACorreo(correo), password: clave });
    if (error) {
      setError(error.message.includes('Invalid') ? 'Usuario o contraseña incorrectos.' : error.message);
      setCargando(false);
      return;
    }

    // Verificar antes de entrar que la cuenta siga activa en `perfiles`
    const { data: { user } } = await sb.auth.getUser();
    if (user) {
      const { data: perfil, error: perfilErr } = await sb
        .from('perfiles')
        .select('activo')
        .eq('id', user.id)
        .maybeSingle();
      if (!perfilErr && (!perfil || perfil.activo === false)) {
        await sb.auth.signOut();
        setError(AVISO_INACTIVO);
        setCargando(false);
        return;
      }
    }

    // recarga completa para que el servidor lea la sesión nueva
    window.location.href = '/panel';
  }

  return (
    <form onSubmit={entrar} className="space-y-3">
      <div>
        <label className="etiqueta" htmlFor="correo">Usuario</label>
        <input id="correo" type="text" className="campo" required autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false}
          placeholder="ej. mesonero1_pranoa" value={correo} onChange={(e) => setCorreo(e.target.value)} />
      </div>
      <div>
        <label className="etiqueta" htmlFor="clave">Contraseña</label>
        <input id="clave" type="password" className="campo" required autoComplete="current-password" value={clave} onChange={(e) => setClave(e.target.value)} />
      </div>
      {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <button className="btn-primario w-full" disabled={cargando}>{cargando ? 'Entrando…' : 'Entrar'}</button>
    </form>
  );
}
