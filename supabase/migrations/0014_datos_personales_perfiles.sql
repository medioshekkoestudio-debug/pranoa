-- =====================================================================
-- Migración 0014: Datos personales completos en `perfiles`
-- Campos: Nombres y apellidos (nombre), Teléfono (telefono),
-- Correo electrónico (correo), Cédula de identidad (cedula),
-- Dirección (direccion), Contacto de emergencia (contacto_emergencia).
-- =====================================================================

alter table perfiles add column if not exists correo text;
alter table perfiles add column if not exists cedula text;
alter table perfiles add column if not exists direccion text;
alter table perfiles add column if not exists contacto_emergencia text;

notify pgrst, 'reload schema';
