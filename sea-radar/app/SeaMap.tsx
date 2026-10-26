"use client";

import { useEffect, useRef } from "react";
import type { Map as LeafletMap } from "leaflet";
import { MAP_CONFIG } from "./map-config";

export default function SeaMap() {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let map: LeafletMap | undefined;
    let disposed = false;

    void import("leaflet").then((L) => {
      const container = containerRef.current;
      if (disposed || !container) return;

      map = L.map(container, {
        center: MAP_CONFIG.center,
        zoom: MAP_CONFIG.zoom,
        maxBounds: L.latLngBounds(MAP_CONFIG.bounds),
        maxBoundsViscosity: 1,
      });

      L.tileLayer(MAP_CONFIG.tileUrl, {
        attribution: MAP_CONFIG.attribution,
      }).addTo(map);

      const resizeObserver = new ResizeObserver(() => {
        map?.invalidateSize({ pan: false });
      });
      resizeObserver.observe(container);

      map.once("unload", () => resizeObserver.disconnect());
      requestAnimationFrame(() => map?.invalidateSize({ pan: false }));
    });

    return () => {
      disposed = true;
      map?.remove();
    };
  }, []);

  return <div ref={containerRef} className="sea-map" aria-label="Карта пролива Дувр" />;
}
