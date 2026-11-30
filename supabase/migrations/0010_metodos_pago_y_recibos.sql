-- =====================================================================
-- Migración 0010: Formas de pago configurables + foto de recibo de pago
-- =====================================================================

-- 1. Tabla de formas de pago configurables por el Administrador
create table if not exists metodos_pago_config (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  codigo text not null default 'pago_movil'
    check (codigo in ('pago_movil', 'zelle', 'efectivo_usd', 'efectivo_bs', 'punto')),
  moneda text not null default 'usd' check (moneda in ('usd', 'bs')),
  datos text,
  requiere_comprobante boolean not null default true,
  activo boolean not null default true,
  orden int not null default 0,
  created_at timestamptz not null default now()
);

alter table metodos_pago_config enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'metodos_pago_config' and policyname = 'metodos_pago_ver') then
    create policy metodos_pago_ver on metodos_pago_config for select using (activo or tiene_rol('admin', 'cajero'));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'metodos_pago_config' and policyname = 'metodos_pago_admin') then
    create policy metodos_pago_admin on metodos_pago_config for all to authenticated
      using (tiene_rol('admin')) with check (tiene_rol('admin'));
  end if;
end $$;

grant select on metodos_pago_config to anon, authenticated;
grant insert, update, delete on metodos_pago_config to authenticated;
grant all on metodos_pago_config to service_role;

-- Datos iniciales de ejemplo (el administrador puede editarlos o agregar más desde Panel -> Ajustes)
insert into metodos_pago_config (nombre, codigo, moneda, datos, requiere_comprobante, activo, orden)
select * from (values
  ('Pago Móvil', 'pago_movil', 'bs',
   E'Banco: Banesco (0134)\nTeléfono: 0412-0000000\nRIF / Cédula: J-00000000-0\nTitular: Pranoa C.A.',
   true, true, 1),
  ('Zelle', 'zelle', 'usd',
   E'Correo: pagos@espaciopranoa.com\nTitular: Pranoa LLC',
   true, true, 2),
  ('Efectivo al recibir', 'efectivo_usd', 'usd',
   'Paga en efectivo ($ o Bs.) directamente al motorizado al recibir tu pedido.',
   false, true, 3),
  ('Punto al recibir', 'punto', 'bs',
   'El motorizado llevará punto de venta inalámbrico hasta tu dirección.',
   false, true, 4)
) as v(nombre, codigo, moneda, datos, requiere_comprobante, activo, orden)
where not exists (select 1 from metodos_pago_config);

-- Rellenar también ajustes si están vacíos
update ajustes
set pago_movil_datos = coalesce(nullif(trim(pago_movil_datos), ''), E'Banco: Banesco (0134)\nTeléfono: 0412-0000000\nRIF / Cédula: J-00000000-0\nTitular: Pranoa C.A.'),
    zelle_datos = coalesce(nullif(trim(zelle_datos), ''), E'Correo: pagos@espaciopranoa.com\nTitular: Pranoa LLC')
where id = 1;

-- 2. Guardar foto del recibo y nombre exacto de la forma de pago en `pagos` y `pedidos`
alter table pagos add column if not exists comprobante_url text;
alter table pagos add column if not exists metodo_nombre text;
alter table pedidos add column if not exists forma_pago text;

-- 3. Bucket público para fotos de recibos de pago (las subidas las valida /api/comprobantes con service_role)
insert into storage.buckets (id, name, public)
values ('comprobantes', 'comprobantes', true)
on conflict (id) do nothing;

-- 4. Actualizar crear_pedido_delivery para aceptar comprobante_url y metodo_nombre
drop function if exists crear_pedido_delivery(text, text, text, uuid, jsonb, text, metodo_pago, text);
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

  -- Si reporta referencia o comprobante (Pago Móvil, Zelle o cualquier método digital agregado por admin)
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
      sub + z.tarifa_usd,
      case when metodo_final in ('pago_movil', 'efectivo_bs', 'punto') then round((sub + z.tarifa_usd) * aj.tasa_bs, 2) end,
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

-- 5. Refrescar caché de PostgREST
notify pgrst, 'reload schema';
