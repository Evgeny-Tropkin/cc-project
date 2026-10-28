"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap, Marker } from "leaflet";
import { DEMO_ROUTES, DEMO_VESSELS } from "./demo-vessels";
import { MAP_CONFIG } from "./map-config";
import type { Vessel } from "./vessel";

const DEMO_TICK_MS = 2000;

type MovingVessel = {
  vessel: Vessel;
  routeIndex: number;
  marker: Marker;
  tooltip: HTMLDivElement;
};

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

function getCourse(from: [number, number], to: [number, number]): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const [lat1, lon1] = from.map(toRadians);
  const [lat2, lon2] = to.map(toRadians);
  const deltaLon = lon2 - lon1;
  const y = Math.sin(deltaLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(deltaLon);

  const bearing = (Math.atan2(y, x) * 180) / Math.PI;
  return (bearing + 360) % 360;
}

export default function SeaMap() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [selectedVessel, setSelectedVessel] = useState<Vessel | null>(null);

  useEffect(() => {
    let map: LeafletMap | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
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

      const movingVessels: MovingVessel[] = DEMO_VESSELS.map((initialVessel, index) => {
        const route = DEMO_ROUTES[index].route;
        const nextCourse = getCourse(route[0], route[1]);
        const vessel = { ...initialVessel, courseDeg: nextCourse };
        const hasCourse = vessel.courseDeg !== null;
        const icon = L.divIcon({
          className: "vessel-marker",
          html: hasCourse
            ? `<span class="vessel-icon vessel-icon--course" style="transform: rotate(${vessel.courseDeg}deg)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1 21 22 12 17 3 22 12 1Z" /></svg></span>`
            : '<span class="vessel-icon vessel-icon--neutral" aria-hidden="true"></span>',
          iconSize: [32, 32],
          iconAnchor: [16, 16],
        });
        const marker = L.marker([vessel.lat, vessel.lon], { icon }).addTo(map!);
        const tooltip = document.createElement("div");
        tooltip.className = "vessel-tooltip";
        tooltip.dataset.vesselId = vessel.id;
        tooltip.dataset.icon = hasCourse ? "course" : "neutral";
        tooltip.textContent = `${vessel.id} · ${hasCourse ? "course" : "neutral"}`;
        marker.bindTooltip(tooltip, { direction: "top", offset: [0, -12] });

        const movingVessel = { vessel, routeIndex: 0, marker, tooltip };
        marker.on("click", () => setSelectedVessel({ ...movingVessel.vessel }));
        return movingVessel;
      });

      const updateMarker = (movingVessel: MovingVessel) => {
        const { vessel, marker, tooltip } = movingVessel;
        const hasCourse = vessel.courseDeg !== null;
        marker.setLatLng([vessel.lat, vessel.lon]);
        marker.setIcon(
          L.divIcon({
            className: "vessel-marker",
            html: hasCourse
              ? `<span class="vessel-icon vessel-icon--course" style="transform: rotate(${vessel.courseDeg}deg)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1 21 22 12 17 3 22 12 1Z" /></svg></span>`
              : '<span class="vessel-icon vessel-icon--neutral" aria-hidden="true"></span>',
            iconSize: [32, 32],
            iconAnchor: [16, 16],
          }),
        );
        marker.getElement()?.setAttribute("data-vessel-id", vessel.id);
        marker.getElement()?.setAttribute("data-icon", hasCourse ? "course" : "neutral");
        tooltip.dataset.icon = hasCourse ? "course" : "neutral";
        tooltip.textContent = `${vessel.id} · ${hasCourse ? "course" : "neutral"}`;
      };

      const startedAt = new Date().toISOString();
      for (const movingVessel of movingVessels) {
        movingVessel.vessel.timestamp = startedAt;
        const element = movingVessel.marker.getElement();
        element?.setAttribute("data-vessel-id", movingVessel.vessel.id);
        element?.setAttribute("data-icon", "course");
      }

      timer = setInterval(() => {
        const timestamp = new Date().toISOString();
        for (const movingVessel of movingVessels) {
          const route = DEMO_ROUTES.find((demo) => demo.id === movingVessel.vessel.id)!.route;
          if (movingVessel.routeIndex >= route.length - 1) continue;

          movingVessel.routeIndex += 1;
          const currentPoint = route[movingVessel.routeIndex];
          const isLastPoint = movingVessel.routeIndex === route.length - 1;
          movingVessel.vessel = {
            ...movingVessel.vessel,
            lat: currentPoint[0],
            lon: currentPoint[1],
            courseDeg: isLastPoint
              ? getCourse(route[movingVessel.routeIndex - 1], currentPoint)
              : getCourse(currentPoint, route[movingVessel.routeIndex + 1]),
            speedKnots: isLastPoint ? 0 : movingVessel.vessel.speedKnots,
            timestamp,
          };
          updateMarker(movingVessel);
          setSelectedVessel((selected) =>
            selected?.id === movingVessel.vessel.id ? { ...movingVessel.vessel } : selected,
          );
        }
      }, DEMO_TICK_MS);

      const resizeObserver = new ResizeObserver(() => {
        map?.invalidateSize({ pan: false });
      });
      resizeObserver.observe(container);

      map.once("unload", () => resizeObserver.disconnect());
      requestAnimationFrame(() => map?.invalidateSize({ pan: false }));
    });

    return () => {
      disposed = true;
      if (timer) clearInterval(timer);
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
            <div><span>Источник:</span> {selectedVessel.source === "demo" ? "Демонстрационные данные" : "AISStream"}</div>
          </section>
        )}
      </div>
    </div>
  );
}
