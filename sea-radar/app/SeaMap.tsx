"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap } from "leaflet";
import { DEMO_VESSELS } from "./demo-vessels";
import { MAP_CONFIG } from "./map-config";
import type { Vessel } from "./vessel";

function formatSpeed(speed: number | null): string {
  return speed === null ? "Нет данных" : `${Number(speed.toFixed(1))} уз`;
}

function formatCourse(course: number | null): string {
  return course === null ? "Нет данных" : `${Math.round(course) % 360}°`;
}

function formatTime(timestamp: string): string {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime())
    ? "Нет данных"
    : `${date.toISOString().slice(11, 19)} UTC`;
}

export default function SeaMap() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [selectedVessel, setSelectedVessel] = useState<Vessel | null>(null);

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
        marker.on("click", () => setSelectedVessel(vessel));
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
      <div className="map-panel">
        <div className="data-source">Демонстрационные данные</div>
        {selectedVessel && (
          <section className="vessel-card" aria-label="Данные судна">
            <div><span>Идентификатор:</span> {selectedVessel.id}</div>
            <div><span>Название:</span> {selectedVessel.name ?? "Нет данных"}</div>
            <div>
              <span>Координаты:</span> {selectedVessel.lat.toFixed(5)}, {selectedVessel.lon.toFixed(5)}
            </div>
            <div><span>Скорость:</span> {formatSpeed(selectedVessel.speedKnots)}</div>
            <div><span>Курс:</span> {formatCourse(selectedVessel.courseDeg)}</div>
            <div><span>Время:</span> {formatTime(selectedVessel.timestamp)}</div>
            <div><span>Источник:</span> {selectedVessel.source === "demo" ? "Демонстрационные данные" : "AIS Stream"}</div>
          </section>
        )}
      </div>
    </div>
  );
}
