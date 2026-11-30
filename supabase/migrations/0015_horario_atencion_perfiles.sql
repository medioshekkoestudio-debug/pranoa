-- =====================================================================
-- Migración 0015: Horario de atención (días y horas) por perfil de usuario
-- Formato JSONB: { "dias": ["mar","mie","jue","vie","sab","dom"], "hora_inicio": "12:00", "hora_fin": "22:00" }
-- =====================================================================

alter table perfiles add column if not exists horario_atencion jsonb;

notify pgrst, 'reload schema';
