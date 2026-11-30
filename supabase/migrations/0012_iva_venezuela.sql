-- =====================================================================
-- Migración 0012: IVA legal de Venezuela (16% configurable en Ajustes)
-- =====================================================================

-- 1. Porcentaje de IVA en ajustes (16% legal vigente en Venezuela)
alter table ajustes add column if not exists iva_porcentaje numeric(5,2) not null default 16.00;

-- 2. Guardar IVA calculado en cada pedido (históricos quedan en 0 para no alterar cuentas ya cerradas)
alter table pedidos add column if not exists iva_porcentaje numeric(5,2) not null default 0;
alter table pedidos add column if not exists iva_usd numeric(10,2) not null default 0;

-- 3. Actualizar _insertar_items para calcular subtotal_usd e iva_usd en servidor
create or replace function _insertar_items(p_pedido uuid, p_items jsonb, p_es_delivery boolean)
returns numeric language plpgsql security definer set search_path = public as $$
declare
  it jsonb;
  prod productos;
  cant int;
  subtotal numeric := 0;
  iva_pct numeric := 16;
  iva_monto numeric := 0;
begin
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'El pedido está vacío';
  end if;
  if jsonb_array_length(p_items) > 60 then raise exception 'Demasiados platos en un pedido'; end if;

  for it in select * from jsonb_array_elements(p_items) loop
    select * into prod from productos where id = (it->>'producto_id')::uuid and activo;
    if not found then raise exception 'Un plato ya no está en la carta'; end if;
    if not prod.disponible then raise exception '«%» se agotó', prod.nombre; end if;
    if p_es_delivery and prod.solo_salon then raise exception '«%» no está disponible por delivery', prod.nombre; end if;
    cant := greatest(1, least(50, coalesce((it->>'cantidad')::int, 1)));
    insert into pedido_items (pedido_id, producto_id, nombre, precio_usd, cantidad, notas, comensal, estado, tiempo_prep_min)
    values (p_pedido, prod.id, prod.nombre, prod.precio_usd, cant,
            nullif(left(coalesce(it->>'notas', ''), 200), ''),
            greatest(1, least(30, coalesce((it->>'comensal')::int, 1))),
            'preparando',
            prod.tiempo_prep_min);
    subtotal := subtotal + prod.precio_usd * cant;
  end loop;

  select coalesce(iva_porcentaje, 16) into iva_pct from ajustes where id = 1;
  iva_monto := round(subtotal * iva_pct / 100.0, 2);

  update pedidos
  set subtotal_usd = subtotal,
      iva_porcentaje = iva_pct,
      iva_usd = iva_monto
  where id = p_pedido;

  return subtotal;
end $$;
revoke all on function _insertar_items(uuid, jsonb, boolean) from public, anon, authenticated;

-- 4. Actualizar editar_pedido_personal (mantiene el IVA recalculado por _insertar_items)
create or replace function editar_pedido_personal(
  p_pedido uuid,
  p_items jsonb,
  p_notas text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  ped pedidos;
begin
  if not tiene_rol('admin', 'cajero', 'mesonero') then raise exception 'Sin permiso'; end if;
  select * into ped from pedidos where id = p_pedido for update;
  if not found then raise exception 'Pedido no encontrado'; end if;
  if ped.tipo <> 'mesa' then raise exception 'Solo se pueden editar pedidos de mesa'; end if;
  if ped.estado in ('servido', 'entregado', 'cancelado') then
    raise exception 'Este pedido ya está cerrado y no se puede editar';
  end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'El pedido debe tener al menos un plato';
  end if;

  delete from pedido_items where pedido_id = p_pedido;
  perform _insertar_items(p_pedido, p_items, false);

  update pedidos
  set notas = nullif(left(coalesce(p_notas, ''), 300), ''),
      editado_at = now()
  where id = p_pedido;
end $$;
revoke execute on function editar_pedido_personal(uuid, jsonb, text) from public, anon;
grant execute on function editar_pedido_personal(uuid, jsonb, text) to authenticated;

-- 5. Actualizar crear_pedido_delivery para incluir IVA en el total del pago reportado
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
  p_metodo_nombre text default null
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
begin
  select * into aj from ajustes where id = 1;
  if not aj.delivery_activo then raise exception 'El delivery no está disponible en este momento'; end if;
  if length(trim(coalesce(p_nombre, ''))) < 2 then raise exception 'Escribe tu nombre'; end if;
  if length(regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g')) < 10 then raise exception 'Teléfono no válido'; end if;
  if length(trim(coalesce(p_direccion, ''))) < 8 then raise exception 'Escribe la dirección completa'; end if;
  select * into z from zonas_delivery where id = p_zona and activa;
  if not found then raise exception 'Zona de entrega no válida'; end if;

  nombre_forma := nullif(left(trim(coalesce(p_metodo_nombre, '')), 80), '');

  insert into pedidos (tipo, estado, origen, cliente_nombre, cliente_telefono, direccion, zona_id,
                       costo_envio_usd, notas, forma_pago)
  values ('delivery', 'por_aprobar', 'web', left(trim(p_nombre), 80), left(trim(p_telefono), 30),
          left(trim(p_direccion), 300), z.id, z.tarifa_usd, nullif(left(coalesce(p_notas, ''), 300), ''),
          coalesce(nombre_forma, p_metodo::text))
  returning id, token_publico into ped, tok;

  sub := _insertar_items(ped, p_items, true);
  select coalesce(iva_usd, 0) into iva_m from pedidos where id = ped;
  total_con_iva := round(sub + iva_m + z.tarifa_usd, 2);

  if p_metodo is not null and (
    p_metodo in ('pago_movil', 'zelle')
    or length(trim(coalesce(p_referencia, ''))) >= 4
    or nullif(trim(coalesce(p_comprobante_url, '')), '') is not null
  ) then
    if length(trim(coalesce(p_referencia, ''))) < 4 then
      raise exception 'Escribe la referencia del pago';
    end if;
    metodo_final := p_metodo;
    insert into pagos (pedido_id, metodo, metodo_nombre, monto_usd, monto_bs, tasa, referencia, comprobante_url, origen)
    values (
      ped,
      metodo_final,
      coalesce(nombre_forma, metodo_final::text),
      total_con_iva,
      case when metodo_final in ('pago_movil', 'efectivo_bs', 'punto') then round(total_con_iva * aj.tasa_bs, 2) end,
      aj.tasa_bs,
      left(trim(p_referencia), 40),
      nullif(left(trim(coalesce(p_comprobante_url, '')), 500), ''),
      'web'
    );
  end if;

  return tok;
end $$;
revoke execute on function crear_pedido_delivery(text, text, text, uuid, jsonb, text, metodo_pago, text, text, text) from public;
grant execute on function crear_pedido_delivery(text, text, text, uuid, jsonb, text, metodo_pago, text, text, text) to anon, authenticated, service_role;

-- 6. Incluir iva_usd e iva_porcentaje en pedidos_de_mesa y estado_pedido_publico
create or replace function pedidos_de_mesa(p_token uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'numero', p.numero, 'estado', p.estado, 'subtotal_usd', p.subtotal_usd,
    'iva_usd', coalesce(p.iva_usd, 0), 'iva_porcentaje', coalesce(p.iva_porcentaje, 0),
    'created_at', p.created_at,
    'items', (
      select jsonb_agg(jsonb_build_object(
        'nombre', i.nombre, 'cantidad', i.cantidad, 'precio_usd', i.precio_usd, 'estado', i.estado
      ))
      from pedido_items i where i.pedido_id = p.id
    )
  ) order by p.created_at), '[]'::jsonb)
  from pedidos p
  join mesas m on m.id = p.mesa_id and m.token = p_token
  join cuentas c on c.id = p.cuenta_id and c.abierta
  where p.estado <> 'cancelado'
$$;

create or replace function estado_pedido_publico(p_token uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'numero', p.numero, 'estado', p.estado, 'subtotal_usd', p.subtotal_usd,
    'iva_usd', coalesce(p.iva_usd, 0), 'iva_porcentaje', coalesce(p.iva_porcentaje, 0),
    'costo_envio_usd', p.costo_envio_usd, 'created_at', p.created_at,
    'cliente_nombre', p.cliente_nombre, 'zona', z.nombre,
    'motorizado', (select nombre from perfiles where id = p.motorizado_id),
    'items', (select jsonb_agg(jsonb_build_object('nombre', i.nombre, 'cantidad', i.cantidad, 'precio_usd', i.precio_usd))
              from pedido_items i where i.pedido_id = p.id)
  )
  from pedidos p left join zonas_delivery z on z.id = p.zona_id
  where p.token_publico = p_token
$$;

-- 7. Actualizar cerrar_cuenta para validar el total incluyendo IVA
create or replace function cerrar_cuenta(p_cuenta uuid, p_forzar boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare total numeric; pagado numeric; pendientes int; c cuentas;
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
  update cuentas set abierta = false, cerrada_at = now(), cerrada_por = auth.uid() where id = p_cuenta;
  update llamadas set atendida = true, atendida_por = auth.uid() where mesa_id = c.mesa_id and not atendida;
end $$;

-- 8. Actualizar resumen_ventas para mostrar al Administrador el detalle del IVA
create or replace function resumen_ventas(p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare res jsonb; d timestamptz; h timestamptz;
begin
  if not tiene_rol('admin') then raise exception 'Sin permiso'; end if;
  d := (p_desde::timestamp at time zone 'America/Caracas');
  h := ((p_hasta + 1)::timestamp at time zone 'America/Caracas');
  select jsonb_build_object(
    'subtotal_usd', (select coalesce(sum(subtotal_usd), 0) from pedidos
                     where created_at >= d and created_at < h and estado not in ('cancelado', 'por_aprobar')),
    'iva_usd', (select coalesce(sum(coalesce(iva_usd, 0)), 0) from pedidos
                where created_at >= d and created_at < h and estado not in ('cancelado', 'por_aprobar')),
    'envio_usd', (select coalesce(sum(costo_envio_usd), 0) from pedidos
                  where created_at >= d and created_at < h and estado not in ('cancelado', 'por_aprobar')),
    'ventas_usd', (select coalesce(sum(subtotal_usd + coalesce(iva_usd, 0) + costo_envio_usd), 0) from pedidos
                   where created_at >= d and created_at < h and estado not in ('cancelado', 'por_aprobar')),
    'pedidos', (select count(*) from pedidos where created_at >= d and created_at < h and estado <> 'cancelado' and estado <> 'por_aprobar'),
    'pedidos_mesa', (select count(*) from pedidos where created_at >= d and created_at < h and tipo = 'mesa' and estado not in ('cancelado', 'por_aprobar')),
    'pedidos_delivery', (select count(*) from pedidos where created_at >= d and created_at < h and tipo = 'delivery' and estado not in ('cancelado', 'por_aprobar')),
    'cancelados', (select count(*) from pedidos where created_at >= d and created_at < h and estado = 'cancelado'),
    'cobrado_usd', (select coalesce(sum(monto_usd), 0) from pagos where created_at >= d and created_at < h and verificado),
    'por_metodo', (select coalesce(jsonb_object_agg(metodo, jsonb_build_object('usd', usd, 'bs', bs, 'n', n)), '{}'::jsonb) from (
        select metodo, sum(monto_usd) usd, sum(coalesce(monto_bs, 0)) bs, count(*) n from pagos
        where created_at >= d and created_at < h and verificado group by metodo) x),
    'top_platos', (select coalesce(jsonb_agg(x order by x.cantidad desc), '[]'::jsonb) from (
        select i.nombre, sum(i.cantidad) cantidad, sum(i.cantidad * i.precio_usd) usd
        from pedido_items i join pedidos p on p.id = i.pedido_id
        where p.created_at >= d and p.created_at < h and p.estado not in ('cancelado', 'por_aprobar')
        group by i.nombre order by sum(i.cantidad) desc limit 10) x),
    'por_dia', (select coalesce(jsonb_agg(x order by x.dia), '[]'::jsonb) from (
        select (created_at at time zone 'America/Caracas')::date dia,
               sum(subtotal_usd + coalesce(iva_usd, 0) + costo_envio_usd) usd,
               sum(coalesce(iva_usd, 0)) iva_usd,
               count(*) n
        from pedidos where created_at >= d and created_at < h and estado not in ('cancelado', 'por_aprobar')
        group by 1) x),
    'tiempo_cocina_min', (select round(avg(extract(epoch from (listo_at - iniciado_at)) / 60)::numeric, 1) from pedidos
        where created_at >= d and created_at < h and listo_at is not null and iniciado_at is not null)
  ) into res;
  return res;
end $$;

notify pgrst, 'reload schema';
