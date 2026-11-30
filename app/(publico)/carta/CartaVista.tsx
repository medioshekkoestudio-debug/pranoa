'use client';
import Link from 'next/link';
import { CartaInteractiva } from '@/components/CartaInteractiva';
import { useCarrito } from '@/lib/carrito';
import { useProductosVivos } from '@/lib/useProductosVivos';
import { usd } from '@/lib/formato';
import type { Categoria, Producto } from '@/lib/tipos';

export function CartaVista({ categorias, productosIniciales, tasa }: { categorias: Categoria[]; productosIniciales: Producto[]; tasa: number }) {
  const productos = useProductosVivos(productosIniciales);
  const carrito = useCarrito('pranoa-carrito-delivery');

  return (
    <>
      <CartaInteractiva
        categorias={categorias}
        productos={productos}
        tasa={tasa}
        onAgregar={(p) => carrito.agregar(p)}
        onQuitar={(p) => carrito.quitar(p.id)}
        cantidadDe={carrito.cantidadDe}
        puedeComprar={(p) => !p.solo_salon}
      />

      {carrito.unidades > 0 && (
        <Link
          href="/delivery?carrito=1"
          className="btn-naranja fixed inset-x-4 z-30 mx-auto max-w-md shadow-lg"
          style={{ bottom: 'calc(4.75rem + env(safe-area-inset-bottom))' }}
        >
          Ver mi pedido ({carrito.unidades}) · {usd(carrito.total)} →
        </Link>
      )}
    </>
  );
}
