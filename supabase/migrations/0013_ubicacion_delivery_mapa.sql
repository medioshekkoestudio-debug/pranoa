-- =====================================================================
-- Migración 0013: Ubicación en mapa (latitud / longitud) para pedidos delivery
-- =====================================================================

-- 1. Columnas de coordenadas GPS en pedidos
alter table pedidos add column if not exists latitud double precision;
alter table pedidos add column if not exists longitud double precision;

-- 2. Actualizar crear_pedido_delivery para guardar latitud y longitud (opcionales)
drop function if exists crear_pedido_delivery(text, text, text, uuid, jsonb, text, metodo_pago, text, text, text);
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
begin
  select * into aj from ajustes where id = 1;
  if not aj.delivery_activo then raise exception 'El delivery no está disponible en este momento'; end if;
  if length(trim(coalesce(p_nombre, ''))) < 2 then raise exception 'Escribe tu nombre'; end if;
  if length(regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g')) < 10 then raise exception 'Teléfono no válido'; end if;
  if length(trim(coalesce(p_direccion, ''))) < 8 then raise exception 'Escribe la dirección completa'; end if;
  select * into z from zonas_delivery where id = p_zona and activa;
  if not found then raise exception 'Zona de entrega no válida'; end if;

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

revoke execute on function crear_pedido_delivery(text, text, text, uuid, jsonb, text, metodo_pago, text, text, text, double precision, double precision) from public;
grant execute on function crear_pedido_delivery(text, text, text, uuid, jsonb, text, metodo_pago, text, text, text, double precision, double precision) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
