'use client';
import Image from 'next/image';
import Link from 'next/link';
import { createContext, useContext } from 'react';
import { Logo } from './Logo';
import type { Perfil } from '@/lib/tipos';
import { NOMBRE_ROL } from '@/lib/permisos';

// Contexto del perfil activo — lo provee MarcoPanel, lo consume CabeceraPanel
export const ContextoPerfilCabecera = createContext<Perfil | null>(null);

/** Cabecera unificada del panel según la interfaz oficial Pranoa:
 *  Logo Pranoa en blanco a la izquierda · Título de la sección SIEMPRE CENTRADO ·
 *  Acciones + pill del perfil activo + icono de usuario a la derecha.
 */
export function CabeceraPanel({ titulo, children, oscuro = false }: { titulo: string; children?: React.ReactNode; oscuro?: boolean }) {
  const perfil = useContext(ContextoPerfilCabecera);

  return (
    <header
      className={`sticky top-0 z-30 border-b backdrop-blur print:hidden ${
        oscuro
          ? 'border-white/10 bg-ciruela-oscuro/95 text-crema'
          : 'border-ciruela/10 bg-taupe-claro/95 text-ciruela'
      }`}
      style={{ paddingTop: 'env(safe-area-inset-top)' }}
    >
      <div className="mx-auto grid max-w-6xl grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 py-2.5 sm:px-4">
        <div className="flex items-center justify-self-start">
          <Logo color="#FFFFFF" className="h-8 shrink-0 sm:h-10" />
        </div>

        <h1
          className={`max-w-[44vw] truncate text-center text-base font-bold sm:max-w-none sm:text-xl ${
            oscuro ? 'text-crema' : 'text-ciruela'
          }`}
        >
          {titulo}
        </h1>

        <div className="flex shrink-0 items-center justify-self-end gap-1.5 sm:gap-2">
          {children}
          {perfil && (
            <Link
              href="/panel/mas"
              className="flex items-center gap-1.5 rounded-full transition hover:opacity-90 sm:gap-2"
              title={`${perfil.nombre} · ${NOMBRE_ROL[perfil.rol]}`}
            >
              <span
                className={`rounded-full px-2 py-0.5 text-[0.65rem] font-semibold tracking-wide text-white shadow-sm sm:px-2.5 sm:py-1 sm:text-xs ${
                  oscuro ? 'bg-naranja/90' : 'bg-taupe-oscuro'
                }`}
              >
                {NOMBRE_ROL[perfil.rol]}
              </span>
              <span className="relative h-8 w-8 shrink-0 overflow-hidden rounded-full ring-2 ring-white shadow-sm sm:h-9 sm:w-9">
                <Image src="/iconos/icon-user.png" alt={NOMBRE_ROL[perfil.rol]} fill className="object-cover" />
              </span>
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
