import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

const MENSAJE_EXPULSION = '?inactivo=1';

// Refresca la sesión, tolera baches transitorios de JWT y expulsa al instante a personal desactivado.
export async function middleware(req: NextRequest) {
  // el layout del panel lee la ruta para revisar el permiso del perfil en el servidor
  req.headers.set('x-ruta', req.nextUrl.pathname);
  let res = NextResponse.next({ request: req });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (lista) => {
        lista.forEach(({ name, value }) => req.cookies.set(name, value));
        res = NextResponse.next({ request: req });
        lista.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
      },
    },
  });

  const { data: { user }, error: authError } = await supabase.auth.getUser();

  // Distinguir ausencia real de sesión vs. fallo transitorio de renovación JWT (patrón llaveMental)
  const tieneCookieAuth = req.cookies
    .getAll()
    .some((c) => c.name.startsWith('sb-') && c.name.includes('-auth-token'));
  const sesionValida = !!user || (!!authError && tieneCookieAuth);

  if (!sesionValida && req.nextUrl.pathname.startsWith('/panel')) {
    const url = req.nextUrl.clone();
    url.pathname = '/entrar';
    url.search = '';
    return NextResponse.redirect(url);
  }

  // Expulsión inmediata si la cuenta de personal fue desactivada mientras mantenía sesión
  if (user && req.nextUrl.pathname.startsWith('/panel')) {
    const { data: perfil, error: perfilErr } = await supabase
      .from('perfiles')
      .select('activo')
      .eq('id', user.id)
      .maybeSingle();
    if (!perfilErr && (!perfil || perfil.activo === false)) {
      await supabase.auth.signOut();
      const url = req.nextUrl.clone();
      url.pathname = '/entrar';
      url.search = MENSAJE_EXPULSION;
      const redirectRes = NextResponse.redirect(url);
      // Copiar las cookies de cierre escritas en `res` para evitar bucle /entrar <-> /panel
      res.cookies.getAll().forEach((c) => redirectRes.cookies.set(c));
      return redirectRes;
    }
  }

  return res;
}

export const config = { matcher: ['/panel/:path*', '/entrar'] };
