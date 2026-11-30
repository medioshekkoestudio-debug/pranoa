-- =====================================================================
-- Migración 0016: Asignar mesa específica a cada reserva
-- =====================================================================

alter table reservas add column if not exists mesa_id uuid references mesas(id) on delete set null;
create index if not exists idx_reservas_mesa_fecha on reservas(mesa_id, fecha);

notify pgrst, 'reload schema';
