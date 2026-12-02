-- =====================================================================
-- Migración 0017: Control de Stock de productos (comidas) para Administrador
-- - stock = NULL  -> sin límite (no controlado)
-- - stock >= 0    -> unidades disponibles; al llegar a 0 pasa a Agotado automáticamente
-- - Descuenta stock al crear pedido y lo devuelve si se cancela o edita
-- =====================================================================

-- 1. Columnas de stock en productos
alter table productos add column if not exists stock int check (stock is null or stock >= 0);
alter table productos add column if not exists stock_minimo int not null default 5 check (stock_minimo >= 0);

-- Exponer `stock` en la vista pública (sin exponer costo_usd)
create or replace view productos_publicos with (security_invoker = true) as
  select id, categoria_id, nombre, descripcion, precio_usd, foto_url, alergenos,
         disponible, solo_salon, orden, tiempo_prep_min, stock
  from productos where activo;

grant select (stock) on productos to anon;

-- 2. Actualizar _insertar_items: valida y descuenta stock con bloqueo FOR UPDATE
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
    select * into prod from productos where id = (it->>'producto_id')::uuid and activo for update;
    if not found then raise exception 'Un plato ya no está en la carta'; end if;
    if not prod.disponible then raise exception '«%» se agotó', prod.nombre; end if;
    if p_es_delivery and prod.solo_salon then raise exception '«%» no está disponible por delivery', prod.nombre; end if;
    cant := greatest(1, least(50, coalesce((it->>'cantidad')::int, 1)));

    if prod.stock is not null then
      if prod.stock = 0 then
        raise exception '«%» se agotó', prod.nombre;
      end if;
      if prod.stock < cant then
        raise exception 'Solo quedan % unidad(es) de «%»', prod.stock, prod.nombre;
      end if;
      update productos
      set stock = stock - cant,
          disponible = (stock - cant > 0)
      where id = prod.id;
    end if;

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

-- 3. Auxiliar interno para devolver stock cuando un pedido se cancela o se edita
create or replace function _devolver_stock_pedido(p_pedido uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  for r in
    select producto_id, sum(cantidad)::int as cant
    from pedido_items
    where pedido_id = p_pedido and producto_id is not null
    group by producto_id
  loop
    update productos
    set stock = stock + r.cant,
        disponible = case when stock = 0 then true else disponible end
    where id = r.producto_id and stock is not null;
  end loop;
end $$;
revoke all on function _devolver_stock_pedido(uuid) from public, anon, authenticated;

-- 4. Actualizar editar_pedido_personal para devolver stock previo antes de reinsertar ítems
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

  perform _devolver_stock_pedido(p_pedido);
  delete from pedido_items where pedido_id = p_pedido;
  perform _insertar_items(p_pedido, p_items, false);

  update pedidos
  set notas = nullif(left(coalesce(p_notas, ''), 300), ''),
      editado_at = now()
  where id = p_pedido;
end $$;
revoke execute on function editar_pedido_personal(uuid, jsonb, text) from public, anon;
grant execute on function editar_pedido_personal(uuid, jsonb, text) to authenticated;

-- 5. Actualizar cambiar_estado_pedido para devolver stock al cancelar un pedido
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
  end if;
end $$;

-- 6. RPC rápida para ajustar stock desde el perfil de Administrador
create or replace function ajustar_stock(
  p_producto uuid,
  p_stock int,
  p_stock_minimo int default null
) returns void language plpgsql security definer set search_path = public as $$
begin
  if not tiene_rol('admin') then raise exception 'Solo el administrador puede modificar el stock'; end if;
  if p_stock is not null and p_stock < 0 then raise exception 'El stock no puede ser negativo'; end if;

  update productos
  set stock = p_stock,
      stock_minimo = coalesce(p_stock_minimo, stock_minimo),
      disponible = case
        when p_stock is null then true
        when p_stock = 0 then false
        else true
      end
  where id = p_producto;
end $$;

revoke execute on function ajustar_stock(uuid, int, int) from public, anon;
grant execute on function ajustar_stock(uuid, int, int) to authenticated, service_role;

notify pgrst, 'reload schema';
