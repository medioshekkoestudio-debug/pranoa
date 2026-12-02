import type { Rol } from './permisos';

export type EstadoPedido =
  | 'por_aprobar' | 'nuevo' | 'preparando' | 'listo' | 'servido' | 'en_ruta' | 'entregado' | 'cancelado';
export type SubestadoItem = 'preparando' | 'retirar' | 'entregado';
export type MetodoPago = 'pago_movil' | 'zelle' | 'efectivo_usd' | 'efectivo_bs' | 'punto';

export interface HorarioAtencion {
  dias: string[];
  hora_inicio: string;
  hora_fin: string;
}

export interface Perfil {
  id: string;
  nombre: string;
  rol: Rol;
  telefono: string | null;
  correo?: string | null;
  cedula?: string | null;
  direccion?: string | null;
  contacto_emergencia?: string | null;
  horario_atencion?: HorarioAtencion | null;
  activo: boolean;
}
export interface Ajustes {
  nombre: string; lema: string; direccion: string | null; mapa_url: string | null; whatsapp: string | null;
  instagram: string | null; horario: string | null; tasa_bs: number; tasa_fuente: string | null;
  tasa_actualizada: string | null; qr_requiere_aprobacion: boolean; delivery_activo: boolean;
  pago_movil_datos: string | null; zelle_datos: string | null; alerta_minutos: number;
  iva_porcentaje?: number;
}
export interface Categoria { id: string; nombre: string; orden: number; activa: boolean }
export interface Producto {
  id: string; categoria_id: string | null; nombre: string; descripcion: string | null; precio_usd: number;
  costo_usd?: number | null; foto_url: string | null; alergenos: string[]; disponible: boolean;
  activo?: boolean; solo_salon: boolean; orden: number; tiempo_prep_min?: number | null;
  stock?: number | null; stock_minimo?: number;
}
export interface Mesa { id: string; nombre: string; numero: number; ambiente: 'salon' | 'terraza'; capacidad: number; token: string; activa: boolean }
export interface Cuenta {
  id: string; mesa_id: string; abierta: boolean; mesonero_id: string | null; abierta_at: string;
  factura_estado?: 'solicitada' | 'lista' | 'pagada' | null;
  factura_solicitada_at?: string | null;
  factura_lista_at?: string | null;
  cliente_nombre?: string | null;
  cliente_cedula?: string | null;
  cliente_telefono?: string | null;
  cliente_correo?: string | null;
}
export interface MetodoPagoConfig {
  id: string;
  nombre: string;
  codigo: MetodoPago;
  moneda: 'usd' | 'bs';
  datos: string | null;
  requiere_comprobante: boolean;
  activo: boolean;
  orden: number;
}
export interface Zona { id: string; nombre: string; tarifa_usd: number; activa: boolean; orden: number }
export interface PedidoItem {
  id: string; pedido_id: string; producto_id: string | null; nombre: string; precio_usd: number;
  cantidad: number; notas: string | null; comensal: number;
  estado?: SubestadoItem; tiempo_prep_min?: number | null;
}
export interface Pedido {
  id: string; numero: number; tipo: 'mesa' | 'delivery'; estado: EstadoPedido; origen: 'qr' | 'web' | 'personal';
  mesa_id: string | null; cuenta_id: string | null; cliente_nombre: string | null; cliente_telefono: string | null;
  direccion: string | null; zona_id: string | null; costo_envio_usd: number; subtotal_usd: number;
  iva_usd?: number; iva_porcentaje?: number; notas: string | null;
  mesonero_id: string | null; motorizado_id: string | null; token_publico: string; created_at: string;
  aprobado_at: string | null; iniciado_at: string | null; listo_at: string | null; cerrado_at: string | null;
  editado_at?: string | null;
  forma_pago?: string | null;
  latitud?: number | null;
  longitud?: number | null;
  pedido_items?: PedidoItem[];
}
export interface Pago {
  id: string; cuenta_id: string | null; pedido_id: string | null; metodo: MetodoPago; metodo_nombre?: string | null;
  monto_usd: number; monto_bs: number | null; tasa: number | null; referencia: string | null;
  comprobante_url?: string | null; comensal: number | null;
  verificado: boolean; estado_pago?: 'pendiente' | 'aprobado' | 'no_aprobado';
  origen: 'personal' | 'web'; created_at: string;
}
export interface Llamada { id: string; mesa_id: string; tipo: 'mesonero' | 'cuenta'; nota?: string | null; atendida: boolean; created_at: string }
export interface Reserva {
  id: string; nombre: string; telefono: string; fecha: string; hora: string; personas: number;
  ambiente: 'salon' | 'terraza'; mesa_id?: string | null; notas: string | null;
  estado: 'pendiente' | 'confirmada' | 'cancelada' | 'completada'; created_at: string;
}
export interface ItemCarrito {
  producto_id: string; nombre: string; precio_usd: number; cantidad: number; notas?: string; comensal?: number;
}
