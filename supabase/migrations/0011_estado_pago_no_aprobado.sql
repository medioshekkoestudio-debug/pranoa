-- =====================================================================
-- Migración 0011: Estado explícito de pago ('pendiente', 'aprobado', 'no_aprobado')
-- Al pulsar "No aprobar pago", el pago NO se borra: queda marcado como
-- 'no_aprobado' para que la tarjeta del pedido muestre la etiqueta "No aprobado".
-- =====================================================================

-- 1. Agregar columna estado_pago a `pagos`
alter table pagos add column if not exists estado_pago text not null default 'pendiente';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'pagos_estado_pago_check') then
    alter table pagos add constraint pagos_estado_pago_check
      check (estado_pago in ('pendiente', 'aprobado', 'no_aprobado'));
  end if;
end $$;

-- Sincronizar pagos históricos
update pagos set estado_pago = 'aprobado' where verificado = true and estado_pago = 'pendiente';

-- 2. Actualizar registrar_pago para marcar estado_pago = 'aprobado'
create or replace function registrar_pago(
  p_cuenta uuid, p_pedido uuid, p_metodo metodo_pago, p_monto_usd numeric,
  p_monto_bs numeric default null, p_referencia text default null, p_comensal int default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare pid uuid; t numeric;
begin
  if not tiene_rol('admin', 'cajero') then raise exception 'Sin permiso'; end if;
  if p_cuenta is null and p_pedido is null then raise exception 'Falta la cuenta o el pedido'; end if;
  if p_monto_usd is null or p_monto_usd <= 0 then raise exception 'Monto no válido'; end if;
  if p_metodo in ('pago_movil', 'zelle') and length(trim(coalesce(p_referencia, ''))) < 4 then
    raise exception 'Escribe la referencia';
  end if;
  select tasa_bs into t from ajustes where id = 1;
  insert into pagos (cuenta_id, pedido_id, metodo, monto_usd, monto_bs, tasa, referencia, comensal,
                     verificado, estado_pago, verificado_por, registrado_por)
  values (p_cuenta, p_pedido, p_metodo, round(p_monto_usd, 2), p_monto_bs, t, nullif(trim(coalesce(p_referencia, '')), ''),
          p_comensal, true, 'aprobado', auth.uid(), auth.uid())
  returning id into pid;
  return pid;
end $$;

-- 3. Actualizar verificar_pago: cuando p_ok = false, marcar 'no_aprobado' en vez de borrar
create or replace function verificar_pago(p_pago uuid, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tiene_rol('admin', 'cajero') then raise exception 'Sin permiso'; end if;
  if p_ok then
    update pagos set verificado = true, estado_pago = 'aprobado', verificado_por = auth.uid() where id = p_pago;
  else
    update pagos set verificado = false, estado_pago = 'no_aprobado', verificado_por = auth.uid() where id = p_pago;
  end if;
end $$;

-- 4. Refrescar caché de PostgREST
notify pgrst, 'reload schema';
