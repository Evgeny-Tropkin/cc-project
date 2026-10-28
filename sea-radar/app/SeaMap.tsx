"use client";

import { useEffect, useRef } from "react";
import type { Map as LeafletMap } from "leaflet";
import { DEMO_VESSELS } from "./demo-vessels";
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

      for (const vessel of DEMO_VESSELS) {
        const hasCourse = vessel.courseDeg !== null;
        const icon = L.divIcon({
          className: "vessel-marker",
          html: hasCourse
            ? `<span class="vessel-icon vessel-icon--course" style="transform: rotate(${vessel.courseDeg}deg)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1 21 22 12 17 3 22 12 1Z" /></svg></span>`
            : '<span class="vessel-icon vessel-icon--neutral" aria-hidden="true"></span>',
          iconSize: [32, 32],
          iconAnchor: [16, 16],
        });
        const marker = L.marker([vessel.lat, vessel.lon], { icon }).addTo(map);
        const element = marker.getElement();
        element?.setAttribute("data-vessel-id", vessel.id);
        element?.setAttribute("data-icon", hasCourse ? "course" : "neutral");

        const tooltip = document.createElement("div");
        tooltip.className = "vessel-tooltip";
        tooltip.dataset.vesselId = vessel.id;
        tooltip.dataset.icon = hasCourse ? "course" : "neutral";
        tooltip.textContent = `${vessel.id} · ${hasCourse ? "course" : "neutral"}`;
        marker.bindTooltip(tooltip, { direction: "top", offset: [0, -12] });
      }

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

  return (
    <div className="map-shell">
      <div ref={containerRef} className="sea-map" aria-label="Карта пролива Дувр" />
      <div className="data-source">Демонстрационные данные</div>
    </div>
  );
}
