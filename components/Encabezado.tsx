import Image from 'next/image';
import Link from 'next/link';
import { Logo } from './Logo';

export function Encabezado({ titulo, subtitulo }: { titulo: string; subtitulo?: string }) {
  return (
    <>
      <div className="sticky top-0 z-30 border-b border-ciruela/10 bg-taupe-claro/95 backdrop-blur">
        <div className="mx-auto grid max-w-5xl grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 py-2.5">
          <Link href="/" aria-label="Inicio" className="justify-self-start">
            <Logo color="#FFFFFF" className="h-8 sm:h-10" />
          </Link>
          <h1 className="max-w-[48vw] truncate text-center text-base font-bold text-ciruela sm:max-w-none sm:text-xl">
            {titulo}
          </h1>
          <Link
            href="/entrar"
            aria-label="Acceso del personal"
            title="Acceso del personal"
            className="relative h-8 w-8 justify-self-end overflow-hidden rounded-full ring-2 ring-white shadow-sm transition hover:scale-105 sm:h-9 sm:w-9"
          >
            <Image src="/iconos/icon-user.png" alt="Usuario" fill className="object-cover" />
          </Link>
        </div>
      </div>
      {subtitulo && (
        <div className="mx-auto max-w-5xl px-4 pt-4">
          <p className="text-sm text-taupe-oscuro">{subtitulo}</p>
        </div>
      )}
    </>
  );
}
