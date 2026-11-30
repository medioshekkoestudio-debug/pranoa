'use client';
import { useEffect, useRef, useState } from 'react';

// Coordenadas por defecto: Valencia, Carabobo, Venezuela
const VALENCIA: [number, number] = [10.1805, -68.0039];

interface LeafletMinimal {
  map: (el: HTMLElement, opts?: Record<string, unknown>) => {
    setView: (coords: [number, number], zoom: number) => void;
    on: (ev: string, fn: (e: { latlng: { lat: number; lng: number } }) => void) => void;
    remove: () => void;
  };
  tileLayer: (url: string, opts?: Record<string, unknown>) => { addTo: (m: unknown) => void };
  divIcon: (opts: Record<string, unknown>) => unknown;
  marker: (coords: [number, number], opts?: Record<string, unknown>) => {
    addTo: (m: unknown) => {
      setLatLng: (coords: [number, number]) => void;
      on: (ev: string, fn: () => void) => void;
      getLatLng: () => { lat: number; lng: number };
      remove: () => void;
    };
  };
}

let promesaLeaflet: Promise<LeafletMinimal> | null = null;

function cargarLeaflet(): Promise<LeafletMinimal> {
  if (typeof window === 'undefined') return Promise.reject(new Error('SSR'));
  const w = window as unknown as { L?: LeafletMinimal };
  if (w.L) return Promise.resolve(w.L);
  if (promesaLeaflet) return promesaLeaflet;

  promesaLeaflet = new Promise((resolve, reject) => {
    if (!document.getElementById('leaflet-css')) {
      const link = document.createElement('link');
      link.id = 'leaflet-css';
      link.rel = 'stylesheet';
      link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      document.head.appendChild(link);
    }
    const script = document.createElement('script');
    script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    script.async = true;
    script.onload = () => {
      const L = (window as unknown as { L?: LeafletMinimal }).L;
      if (L) resolve(L);
      else reject(new Error('Leaflet no disponible'));
    };
    script.onerror = () => reject(new Error('No se pudo cargar el mapa'));
    document.body.appendChild(script);
  });
  return promesaLeaflet;
}

/** Selector de ubicación gratuito (OpenStreetMap + GPS) para pedidos de delivery */
export function SelectorMapa({
  lat,
  lng,
  onChange,
}: {
  lat: number | null;
  lng: number | null;
  onChange: (lat: number | null, lng: number | null) => void;
}) {
  const contenedorRef = useRef<HTMLDivElement | null>(null);
  const mapaRef = useRef<ReturnType<LeafletMinimal['map']> | null>(null);
  const pinRef = useRef<ReturnType<ReturnType<LeafletMinimal['marker']>['addTo']> | null>(null);
  const LRef = useRef<LeafletMinimal | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const [abierto, setAbierto] = useState(false);
  const [buscandoGps, setBuscandoGps] = useState(false);
  const [errorGps, setErrorGps] = useState('');

  const colocarPin = (la: number, lo: number, centrar = false) => {
    const L = LRef.current;
    const mapa = mapaRef.current;
    if (!L || !mapa) return;
    if (!pinRef.current) {
      const icono = L.divIcon({
        className: '',
        html: `<div style="width:28px;height:28px;border-radius:999px;background:#DF8C37;border:3px solid #FFFFFF;box-shadow:0 3px 10px rgba(0,0,0,0.35);"></div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      const m = L.marker([la, lo], { draggable: true, icon: icono }).addTo(mapa);
      m.on('dragend', () => {
        const p = m.getLatLng();
        onChangeRef.current(Math.round(p.lat * 1e6) / 1e6, Math.round(p.lng * 1e6) / 1e6);
      });
      pinRef.current = m;
    } else {
      pinRef.current.setLatLng([la, lo]);
    }
    if (centrar) mapa.setView([la, lo], 16);
  };

  useEffect(() => {
    if (!abierto || !contenedorRef.current) return;
    let cancelado = false;

    cargarLeaflet()
      .then((L) => {
        if (cancelado || !contenedorRef.current) return;
        LRef.current = L;
        const centro: [number, number] = lat != null && lng != null ? [lat, lng] : VALENCIA;
        const mapa = L.map(contenedorRef.current, { zoomControl: true });
        mapa.setView(centro, lat != null ? 16 : 13);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '© OpenStreetMap',
          maxZoom: 19,
        }).addTo(mapa);
        mapaRef.current = mapa;

        if (lat != null && lng != null) {
          colocarPin(lat, lng, false);
        }

        mapa.on('click', (e) => {
          const la = Math.round(e.latlng.lat * 1e6) / 1e6;
          const lo = Math.round(e.latlng.lng * 1e6) / 1e6;
          colocarPin(la, lo, false);
          onChangeRef.current(la, lo);
        });
      })
      .catch(() => {
        if (!cancelado) setErrorGps('No se pudo cargar el mapa. Puedes continuar con tu dirección escrita.');
      });

    return () => {
      cancelado = true;
      pinRef.current?.remove();
      pinRef.current = null;
      mapaRef.current?.remove();
      mapaRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto]);

  function usarMiUbicacion() {
    setErrorGps('');
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setErrorGps('Tu navegador no permite obtener la ubicación GPS.');
      return;
    }
    setBuscandoGps(true);
    setAbierto(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const la = Math.round(pos.coords.latitude * 1e6) / 1e6;
        const lo = Math.round(pos.coords.longitude * 1e6) / 1e6;
        onChange(la, lo);
        setTimeout(() => colocarPin(la, lo, true), 300);
        setBuscandoGps(false);
      },
      () => {
        setErrorGps('No pudimos leer tu GPS. Activa la ubicación o toca directamente en el mapa.');
        setBuscandoGps(false);
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  return (
    <div className="space-y-2 rounded-xl bg-crema/70 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-ciruela">📍 Ubicación en el mapa (opcional)</p>
          <p className="text-xs text-taupe">Ayuda al motorizado a llegar directo a tu puerta.</p>
        </div>
        {lat != null && lng != null && (
          <button
            type="button"
            onClick={() => {
              pinRef.current?.remove();
              pinRef.current = null;
              onChange(null, null);
            }}
            className="text-xs font-semibold text-red-700 underline"
          >
            Quitar pin
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={usarMiUbicacion}
          disabled={buscandoGps}
          className="btn-chico flex-1 bg-oliva py-2 text-xs text-white"
        >
          {buscandoGps ? 'Buscando GPS…' : '📍 Usar mi ubicación actual'}
        </button>
        <button
          type="button"
          onClick={() => setAbierto((v) => !v)}
          className="btn-chico bg-white py-2 text-xs text-ciruela ring-1 ring-ciruela/15"
        >
          {abierto ? 'Ocultar mapa' : 'Elegir en mapa'}
        </button>
      </div>

      {lat != null && lng != null && (
        <p className="text-xs font-semibold text-emerald-700">
          ✓ Pin guardado ({lat.toFixed(5)}, {lng.toFixed(5)}) — puedes arrastrarlo o tocar otro punto para ajustar.
        </p>
      )}
      {errorGps && <p className="text-xs text-red-700">{errorGps}</p>}

      {abierto && (
        <div className="overflow-hidden rounded-xl ring-1 ring-ciruela/15">
          <div ref={contenedorRef} className="h-56 w-full bg-crema-oscuro" />
          <p className="bg-white px-2.5 py-1.5 text-[0.7rem] text-taupe">
            Toca cualquier punto del mapa o arrastra el punto naranja sobre tu casa/edificio.
          </p>
        </div>
      )}
    </div>
  );
}
