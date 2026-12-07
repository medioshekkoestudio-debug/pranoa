-- =====================================================================
-- Migración 0018: Hardening de seguridad (adaptado de llaveMental)
-- - Límites de tasa respaldados por BD (`rate_limit_hits`)
-- - Tabla `auditoria` (solo admin) + registro automático de alertas
-- - Ocultar `productos.costo_usd` a roles no-admin + RPC `productos_admin()`
-- - Restringir PII en `perfiles` entre compañeros
-- - Anti-spam en `llamar_desde_mesa` y `crear_pedido_delivery`
-- - Anti-reutilización de referencias en delivery
-- - Protección contra sobrescritura en `registrar_cliente_qr`
-- =====================================================================

-- 1. Tabla de límites de tasa (`rate_limit_hits`, solo service_role)
create table if not exists public.rate_limit_hits (
  id bigserial primary key,
  bucket text not null,
  actor text not null,
  created_at timestamptz not null default now()
);

create index if not exists rate_limit_hits_lookup
  on public.rate_limit_hits (bucket, actor, created_at);

alter table public.rate_limit_hits enable row level security;
revoke all on table public.rate_limit_hits from public, anon, authenticated;
grant all on table public.rate_limit_hits to service_role;
grant usage, select on sequence public.rate_limit_hits_id_seq to service_role;

-- 2. Tabla de auditoría interna (solo lectura para Administrador)
create table if not exists public.auditoria (
  id bigserial primary key,
  accion text not null,
  severidad text not null default 'info' check (severidad in ('info', 'alerta', 'critica')),
  entidad text,
  entidad_id text,
  actor_id uuid references public.perfiles(id) on delete set null,
  actor_nombre text,
  detalle jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists auditoria_created_idx
  on public.auditoria (created_at desc);

alter table public.auditoria enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'auditoria' and policyname = 'auditoria_ver_admin') then
    create policy auditoria_ver_admin on public.auditoria for select to authenticated
      using (tiene_rol('admin'));
  end if;
end $$;

revoke all on table public.auditoria from public, anon, authenticated;
grant select on table public.auditoria to authenticated;
grant all on table public.auditoria to service_role;
grant usage, select on sequence public.auditoria_id_seq to service_role;

-- Helper interno para registrar auditoría desde RPCs (no invocable por clientes)
create or replace function _registrar_auditoria(
  p_accion text,
  p_severidad text default 'info',
  p_entidad text default null,
  p_entidad_id text default null,
  p_detalle jsonb default '{}'::jsonb
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_actor_id uuid := auth.uid();
  v_actor_nombre text;
begin
  if v_actor_id is not null then
    select nombre into v_actor_nombre from perfiles where id = v_actor_id;
  end if;
  insert into auditoria (accion, severidad, entidad, entidad_id, actor_id, actor_nombre, detalle)
  values (
    left(coalesce(p_accion, 'evento'), 80),
    case when p_severidad in ('info', 'alerta', 'critica') then p_severidad else 'info' end,
    nullif(left(coalesce(p_entidad, ''), 60), ''),
    nullif(left(coalesce(p_entidad_id, ''), 80), ''),
    v_actor_id,
    v_actor_nombre,
    coalesce(p_detalle, '{}'::jsonb)
  );
end $$;
revoke all on function _registrar_auditoria(text, text, text, text, jsonb) from public, anon, authenticated;

-- 3. Ocultar `productos.costo_usd` a personal no-admin y ofrecer RPC segura para Admin
create or replace function productos_admin()
returns setof productos language plpgsql stable security definer set search_path = public as $$
begin
  if not tiene_rol('admin') then
    raise exception 'Sin permiso';
  end if;
  return query select * from productos order by orden, created_at;
end $$;
revoke execute on function productos_admin() from public, anon;
grant execute on function productos_admin() to authenticated, service_role;

revoke select on productos from authenticated;
grant select (
  id, categoria_id, nombre, descripcion, precio_usd, foto_url, alergenos,
  disponible, activo, solo_salon, orden, tiempo_prep_min, stock, stock_minimo, created_at
) on productos to authenticated;

-- 4. Restringir lectura de datos personales (PII) en `perfiles` entre compañeros
drop policy if exists perfiles_ver on perfiles;
create policy perfiles_ver on perfiles for select to authenticated
  using (id = auth.uid() or tiene_rol('admin') or (tiene_rol('cajero') and rol = 'motorizado'));

-- Publicar `perfiles` y `auditoria` en Realtime para expulsión inmediata y alertas en vivo
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'perfiles'
  ) then
    alter publication supabase_realtime add table perfiles;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'auditoria'
  ) then
    alter publication supabase_realtime add table auditoria;
  end if;
end $$;

-- 5. Anti-spam en `llamar_desde_mesa` (60 s de enfriamiento + tope 3 sin atender)
create or replace function llamar_desde_mesa(p_token uuid, p_tipo text, p_nota text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  m uuid;
  nota_limpia text;
  pendientes int;
begin
  if p_tipo not in ('mesonero', 'cuenta') then raise exception 'Tipo no válido'; end if;
  select id into m from mesas where token = p_token and activa;
  if m is null then raise exception 'Código QR no válido'; end if;

  if exists (
    select 1 from llamadas
    where mesa_id = m and tipo = p_tipo and not atendida
      and created_at > now() - interval '60 seconds'
  ) then
    raise exception 'Ya enviamos tu aviso hace un momento. En breve te atendemos.';
  end if;

  select count(*) into pendientes from llamadas where mesa_id = m and not atendida;
  if pendientes >= 3 then
    raise exception 'Ya tenemos varios avisos pendientes para tu mesa. En breve te atendemos.';
  end if;

  nota_limpia := nullif(left(trim(coalesce(p_nota, '')), 250), '');
  insert into llamadas (mesa_id, tipo, nota) values (m, p_tipo, nota_limpia);
end $$;
revoke execute on function llamar_desde_mesa(uuid, text, text) from public;
grant execute on function llamar_desde_mesa(uuid, text, text) to anon, authenticated, service_role;

-- 6. Anti-spam y anti-reutilización de referencia en `crear_pedido_delivery` (mantiene 12 args + IVA + stock)
create or replace function crear_pedido_delivery(
  p_nombre text,
  p_telefono text,
  p_direccion text,
  p_zona uuid,
  p_items jsonb,
  p_notas text default null,
  p_metodo metodo_pago default null,
  p_referencia text default null,
  p_comprobante_url text default null,
  p_metodo_nombre text default null,
  p_latitud double precision default null,
  p_longitud double precision default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  z zonas_delivery;
  ped uuid;
  tok uuid;
  sub numeric;
  iva_m numeric;
  total_con_iva numeric;
  aj ajustes;
  metodo_final metodo_pago;
  nombre_forma text;
  lat_ok double precision;
  lng_ok double precision;
  tel_norm text;
  ref_limpia text;
  pend_tel int;
begin
  select * into aj from ajustes where id = 1;
  if not aj.delivery_activo then raise exception 'El delivery no está disponible en este momento'; end if;
  if length(trim(coalesce(p_nombre, ''))) < 2 then raise exception 'Escribe tu nombre'; end if;
  tel_norm := regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g');
  if length(tel_norm) < 10 then raise exception 'Teléfono no válido'; end if;
  if length(trim(coalesce(p_direccion, ''))) < 8 then raise exception 'Escribe la dirección completa'; end if;
  select * into z from zonas_delivery where id = p_zona and activa;
  if not found then raise exception 'Zona de entrega no válida'; end if;

  -- Freno anti-spam: máximo 3 pedidos pendientes por confirmar del mismo teléfono en 30 min
  select count(*) into pend_tel from pedidos
  where tipo = 'delivery'
    and estado = 'por_aprobar'
    and created_at > now() - interval '30 minutes'
    and regexp_replace(coalesce(cliente_telefono, ''), '\D', '', 'g') = tel_norm;
  if pend_tel >= 3 then
    raise exception 'Ya tienes varios pedidos pendientes de confirmación. Espera un momento o escríbenos por WhatsApp.';
  end if;

  if p_latitud is not null and p_longitud is not null and p_latitud between -90 and 90 and p_longitud between -180 and 180 then
    lat_ok := p_latitud;
    lng_ok := p_longitud;
  end if;

  nombre_forma := nullif(left(trim(coalesce(p_metodo_nombre, '')), 80), '');

  insert into pedidos (tipo, estado, origen, cliente_nombre, cliente_telefono, direccion, zona_id,
                       costo_envio_usd, notas, forma_pago, latitud, longitud)
  values ('delivery', 'por_aprobar', 'web', left(trim(p_nombre), 80), left(trim(p_telefono), 30),
          left(trim(p_direccion), 300), z.id, z.tarifa_usd, nullif(left(coalesce(p_notas, ''), 300), ''),
          coalesce(nombre_forma, p_metodo::text), lat_ok, lng_ok)
  returning id, token_publico into ped, tok;

  sub := _insertar_items(ped, p_items, true);
  select coalesce(iva_usd, 0) into iva_m from pedidos where id = ped;
  total_con_iva := round(sub + iva_m + z.tarifa_usd, 2);

  if p_metodo is not null and (
    p_metodo in ('pago_movil', 'zelle')
    or length(trim(coalesce(p_referencia, ''))) >= 4
    or nullif(trim(coalesce(p_comprobante_url, '')), '') is not null
  ) then
    ref_limpia := trim(coalesce(p_referencia, ''));
    if length(ref_limpia) < 4 then
      raise exception 'Escribe la referencia del pago';
    end if;
    metodo_final := p_metodo;

    if length(ref_limpia) >= 6 and exists (
      select 1 from pagos
      where metodo = metodo_final
        and lower(trim(coalesce(referencia, ''))) = lower(ref_limpia)
        and coalesce(estado_pago, 'pendiente') <> 'no_aprobado'
        and created_at > now() - interval '30 days'
    ) then
      perform _registrar_auditoria(
        'referencia_duplicada',
        'alerta',
        'pagos',
        null,
        jsonb_build_object('metodo', metodo_final::text, 'referencia', left(ref_limpia, 40), 'telefono', left(tel_norm, 20))
      );
      raise exception 'Esa referencia de pago ya fue registrada en otro pedido. Si necesitas ayuda, contáctanos por WhatsApp.';
    end if;

    insert into pagos (pedido_id, metodo, metodo_nombre, monto_usd, monto_bs, tasa, referencia, comprobante_url, origen)
    values (
      ped,
      metodo_final,
      coalesce(nombre_forma, metodo_final::text),
      total_con_iva,
      case when metodo_final in ('pago_movil', 'efectivo_bs', 'punto') then round(total_con_iva * aj.tasa_bs, 2) end,
      aj.tasa_bs,
      left(ref_limpia, 40),
      nullif(left(trim(coalesce(p_comprobante_url, '')), 500), ''),
      'web'
    );
  end if;

  return tok;
end $$;
revoke execute on function crear_pedido_delivery(text, text, text, uuid, jsonb, text, metodo_pago, text, text, text, double precision, double precision) from public;
grant execute on function crear_pedido_delivery(text, text, text, uuid, jsonb, text, metodo_pago, text, text, text, double precision, double precision) to anon, authenticated, service_role;

-- 7. Evitar sobrescribir nombre/datos de un cliente ya registrado en `registrar_cliente_qr`
create or replace function registrar_cliente_qr(
  p_token uuid,
  p_nombre text,
  p_telefono text,
  p_cedula text default null,
  p_correo text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m mesas;
  tel_norm text;
  cli clientes;
  c_abierta uuid;
begin
  select * into m from mesas where token = p_token and activa;
  if not found then raise exception 'Código QR no válido'; end if;

  if length(trim(coalesce(p_nombre, ''))) < 2 then raise exception 'Escribe tu nombre'; end if;
  tel_norm := regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g');
  if length(tel_norm) < 10 then raise exception 'Teléfono no válido (mínimo 10 dígitos)'; end if;

  insert into clientes (nombre, cedula, telefono, correo, updated_at)
  values (
    left(trim(p_nombre), 100),
    nullif(left(trim(coalesce(p_cedula, '')), 40), ''),
    left(tel_norm, 20),
    nullif(left(trim(coalesce(p_correo, '')), 120), ''),
    now()
  )
  on conflict (telefono) do update set
    nombre = coalesce(nullif(trim(clientes.nombre), ''), excluded.nombre),
    cedula = coalesce(clientes.cedula, excluded.cedula),
    correo = coalesce(clientes.correo, excluded.correo),
    updated_at = now()
  returning * into cli;

  -- Si la mesa ya tiene cuenta abierta sin datos del cliente, precargarlos para facturación
  select id into c_abierta from cuentas where mesa_id = m.id and abierta limit 1;
  if c_abierta is not null then
    update cuentas set
      cliente_nombre = coalesce(cliente_nombre, cli.nombre),
      cliente_cedula = coalesce(cliente_cedula, cli.cedula),
      cliente_telefono = coalesce(cliente_telefono, cli.telefono),
      cliente_correo = coalesce(cliente_correo, cli.correo)
    where id = c_abierta;
  end if;

  return jsonb_build_object(
    'id', cli.id,
    'nombre', cli.nombre,
    'cedula', cli.cedula,
    'telefono', cli.telefono,
    'correo', cli.correo
  );
end $$;
revoke execute on function registrar_cliente_qr(uuid, text, text, text, text) from public;
grant execute on function registrar_cliente_qr(uuid, text, text, text, text) to anon, authenticated, service_role;

-- 8. Auditoría automática en acciones sensibles ("avisar sin bloquear")
create or replace function marcar_mesa_pagada(p_cuenta uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  c cuentas;
  total numeric := 0;
  pagado numeric := 0;
  mesa_nombre text;
begin
  if not tiene_rol('admin', 'cajero', 'mesonero') then
    raise exception 'Sin permiso';
  end if;

  select * into c from cuentas where id = p_cuenta and abierta for update;
  if not found then
    raise exception 'La cuenta ya está cerrada';
  end if;

  select coalesce(sum(subtotal_usd + coalesce(iva_usd, 0)), 0) into total
    from pedidos where cuenta_id = p_cuenta and estado <> 'cancelado';
  select coalesce(sum(monto_usd), 0) into pagado
    from pagos where cuenta_id = p_cuenta and verificado;
  select coalesce(nombre, numero::text) into mesa_nombre from mesas where id = c.mesa_id;

  update cuentas set
    abierta = false,
    factura_estado = 'pagada',
    cerrada_at = now(),
    cerrada_por = auth.uid()
  where id = p_cuenta;

  update llamadas set atendida = true, atendida_por = auth.uid()
  where mesa_id = c.mesa_id and not atendida;

  if pagado + 0.009 < total then
    perform _registrar_auditoria(
      'cierre_mesa_sin_pago',
      'alerta',
      'cuentas',
      p_cuenta::text,
      jsonb_build_object(
        'mesa', mesa_nombre,
        'total_usd', round(total, 2),
        'pagado_usd', round(pagado, 2),
        'pendiente_usd', round(total - pagado, 2)
      )
    );
  end if;
end $$;
revoke execute on function marcar_mesa_pagada(uuid) from public, anon;
grant execute on function marcar_mesa_pagada(uuid) to authenticated, service_role;

create or replace function cerrar_cuenta(p_cuenta uuid, p_forzar boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare total numeric; pagado numeric; pendientes int; c cuentas; mesa_nombre text;
begin
  if not tiene_rol('admin', 'cajero') then raise exception 'Sin permiso'; end if;
  select * into c from cuentas where id = p_cuenta and abierta for update;
  if not found then raise exception 'La cuenta ya está cerrada'; end if;
  select count(*) into pendientes from pedidos
    where cuenta_id = p_cuenta and estado in ('por_aprobar', 'nuevo', 'preparando', 'listo');
  if pendientes > 0 and not p_forzar then raise exception 'Hay platos sin servir en esta mesa'; end if;
  select coalesce(sum(subtotal_usd + coalesce(iva_usd, 0)), 0) into total
    from pedidos where cuenta_id = p_cuenta and estado <> 'cancelado';
  select coalesce(sum(monto_usd), 0) into pagado from pagos where cuenta_id = p_cuenta and verificado;
  if pagado + 0.009 < total and not (p_forzar and tiene_rol('admin')) then
    raise exception 'Falta cobrar % USD', round(total - pagado, 2);
  end if;
  select coalesce(nombre, numero::text) into mesa_nombre from mesas where id = c.mesa_id;

  update cuentas set abierta = false, cerrada_at = now(), cerrada_por = auth.uid() where id = p_cuenta;
  update llamadas set atendida = true, atendida_por = auth.uid() where mesa_id = c.mesa_id and not atendida;

  if p_forzar and pagado + 0.009 < total then
    perform _registrar_auditoria(
      'cierre_cortesia',
      'alerta',
      'cuentas',
      p_cuenta::text,
      jsonb_build_object(
        'mesa', mesa_nombre,
        'total_usd', round(total, 2),
        'pagado_usd', round(pagado, 2),
        'pendiente_usd', round(total - pagado, 2)
      )
    );
  end if;
end $$;
revoke execute on function cerrar_cuenta(uuid, boolean) from public, anon;
grant execute on function cerrar_cuenta(uuid, boolean) to authenticated, service_role;

create or replace function cambiar_estado_pedido(p_pedido uuid, p_estado estado_pedido)
returns void language plpgsql security definer set search_path = public as $$
declare p pedidos; r rol_personal := mi_rol(); ok boolean := false;
begin
  if r is null then raise exception 'Sin permiso'; end if;
  select * into p from pedidos where id = p_pedido for update;
  if not found then raise exception 'Pedido no encontrado'; end if;
  if p.estado = p_estado then return; end if;

  ok := case
    when p.estado = 'por_aprobar' and p_estado = 'nuevo' then
      r = 'admin' or (p.tipo = 'mesa' and r in ('mesonero', 'cajero')) or (p.tipo = 'delivery' and r = 'cajero')
    when p.estado = 'nuevo' and p_estado = 'preparando' then r in ('admin', 'cocina')
    when p.estado = 'preparando' and p_estado = 'listo' then r in ('admin', 'cocina')
    when p.estado = 'preparando' and p_estado = 'nuevo' then r in ('admin', 'cocina')
    when p.estado = 'listo' and p_estado = 'preparando' then r in ('admin', 'cocina')
    when p.tipo = 'mesa' and p.estado = 'listo' and p_estado = 'servido' then r in ('admin', 'cajero', 'mesonero', 'cocina')
    when p.tipo = 'delivery' and p.estado = 'listo' and p_estado = 'en_ruta' then
      (r in ('admin', 'cajero') and p.motorizado_id is not null) or (r = 'motorizado' and p.motorizado_id = auth.uid())
    when p.tipo = 'delivery' and p.estado = 'en_ruta' and p_estado = 'entregado' then
      r in ('admin', 'cajero') or (r = 'motorizado' and p.motorizado_id = auth.uid())
    when p_estado = 'cancelado' then
      case
        when p.estado in ('por_aprobar', 'nuevo') then r in ('admin', 'cajero', 'mesonero')
        when p.estado in ('preparando', 'listo') then r in ('admin', 'cajero')
        else r = 'admin'
      end
    else false
  end;

  if not ok then raise exception 'No tienes permiso para pasar el pedido de % a %', p.estado, p_estado; end if;

  update pedidos set
    estado = p_estado,
    aprobado_at = case when p_estado = 'nuevo' and aprobado_at is null then now() else aprobado_at end,
    iniciado_at = case when p_estado = 'preparando' then coalesce(iniciado_at, now()) when p_estado = 'nuevo' then null else iniciado_at end,
    listo_at = case when p_estado = 'listo' then now() when p_estado in ('preparando', 'nuevo') then null else listo_at end,
    cerrado_at = case when p_estado in ('servido', 'entregado', 'cancelado') then now() else cerrado_at end,
    mesonero_id = case when p.tipo = 'mesa' and p_estado = 'nuevo' and r = 'mesonero' then coalesce(mesonero_id, auth.uid()) else mesonero_id end
  where id = p_pedido;

  if p_estado = 'listo' then
    update pedido_items set estado = 'retirar' where pedido_id = p_pedido and estado = 'preparando';
  elsif p_estado in ('servido', 'entregado') then
    update pedido_items set estado = 'entregado' where pedido_id = p_pedido;
  elsif p_estado = 'nuevo' then
    update pedido_items set estado = 'preparando' where pedido_id = p_pedido;
  elsif p_estado = 'cancelado' then
    perform _devolver_stock_pedido(p_pedido);
    if p.estado in ('preparando', 'listo', 'servido', 'en_ruta') then
      perform _registrar_auditoria(
        'cancelacion_en_cocina',
        'alerta',
        'pedidos',
        p.id::text,
        jsonb_build_object('numero', p.numero, 'estado_previo', p.estado::text, 'subtotal_usd', p.subtotal_usd)
      );
    end if;
  end if;
end $$;
revoke execute on function cambiar_estado_pedido(uuid, estado_pedido) from public, anon;
grant execute on function cambiar_estado_pedido(uuid, estado_pedido) to authenticated, service_role;

create or replace function fijar_tasa(p_valor numeric, p_fuente text default 'manual') returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tiene_rol('admin', 'cajero') then raise exception 'Sin permiso'; end if;
  if p_valor is null or p_valor <= 0 then raise exception 'Tasa no válida'; end if;
  insert into tasas (valor, fuente, creado_por) values (p_valor, left(p_fuente, 40), auth.uid());
  update ajustes set tasa_bs = p_valor, tasa_fuente = left(p_fuente, 40), tasa_actualizada = now(), updated_at = now()
  where id = 1;
  perform _registrar_auditoria(
    'cambio_tasa',
    'info',
    'ajustes',
    '1',
    jsonb_build_object('valor', p_valor, 'fuente', left(p_fuente, 40))
  );
end $$;
revoke execute on function fijar_tasa(numeric, text) from public, anon;
grant execute on function fijar_tasa(numeric, text) to authenticated, service_role;

-- Estandarizar `service_role` en funciones públicas usadas por scripts de servidor
grant execute on function mesa_por_token(uuid) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
