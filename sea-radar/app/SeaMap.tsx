"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap, Marker } from "leaflet";
import { DEMO_ROUTES, DEMO_VESSELS } from "./demo-vessels";
import { MAP_CONFIG } from "./map-config";
import type { Vessel } from "./vessel";

const DEMO_TICK_MS = 2000;
const SNAPSHOT_WINDOW_SECONDS = 15;

type MovingVessel = { vessel: Vessel; routeIndex: number; marker: Marker; tooltip: HTMLDivElement };
type SnapshotState = "idle-demo" | "loading" | "success" | "empty" | "error";
type SnapshotResponse = {
  ok: boolean;
  vessels?: Vessel[];
  collectedAt?: string;
  count?: number;
  truncated?: boolean;
  error?: { message?: string };
};

function formatSpeed(speed: number | null): string {
  return speed === null ? "Нет данных" : `${Number(speed.toFixed(1))} уз`;
}
function formatCourse(course: number | null): string {
  return course === null ? "Нет данных" : `${Math.round(course) % 360}°`;
}
function formatTime(timestamp: string): string {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? "Нет данных" : `${date.toISOString().slice(11, 19)} UTC`;
}
function getCourse(from: [number, number], to: [number, number]): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const [lat1, lon1] = from.map(toRadians);
  const [lat2, lon2] = to.map(toRadians);
  const deltaLon = lon2 - lon1;
  const y = Math.sin(deltaLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(deltaLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function vesselIcon(L: typeof import("leaflet"), courseDeg: number | null) {
  const html = courseDeg === null
    ? '<span class="vessel-icon vessel-icon--neutral" aria-hidden="true"></span>'
    : `<span class="vessel-icon vessel-icon--course" style="transform: rotate(${courseDeg}deg)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1 21 22 12 17 3 22 12 1Z" /></svg></span>`;
  return L.divIcon({ className: "vessel-marker", html, iconSize: [32, 32], iconAnchor: [16, 16] });
}

export default function SeaMap() {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const leafletRef = useRef<typeof import("leaflet") | null>(null);
  const demoVesselsRef = useRef<MovingVessel[]>([]);
  const realMarkersRef = useRef<Marker[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const hasCenteredRealSnapshotRef = useRef(false);
  const [selectedVessel, setSelectedVessel] = useState<Vessel | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [snapshotState, setSnapshotState] = useState<SnapshotState>("idle-demo");
  const [snapshotCount, setSnapshotCount] = useState(0);
  const [snapshotTime, setSnapshotTime] = useState<string | null>(null);
  const [snapshotTruncated, setSnapshotTruncated] = useState(false);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);

  useEffect(() => {
    let map: LeafletMap | undefined;
    let disposed = false;
    void import("leaflet").then((L) => {
      const container = containerRef.current;
      if (disposed || !container) return;
      leafletRef.current = L;
      map = L.map(container, {
        center: MAP_CONFIG.center,
        zoom: MAP_CONFIG.zoom,
        maxBounds: L.latLngBounds(MAP_CONFIG.bounds),
        maxBoundsViscosity: 1,
      });
      mapRef.current = map;
      L.tileLayer(MAP_CONFIG.tileUrl, { attribution: MAP_CONFIG.attribution }).addTo(map);

      const updateMarker = (moving: MovingVessel) => {
        const { vessel, marker, tooltip } = moving;
        const hasCourse = vessel.courseDeg !== null;
        marker.setLatLng([vessel.lat, vessel.lon]);
        marker.setIcon(vesselIcon(L, vessel.courseDeg));
        marker.getElement()?.setAttribute("data-vessel-id", vessel.id);
        marker.getElement()?.setAttribute("data-icon", hasCourse ? "course" : "neutral");
        tooltip.dataset.icon = hasCourse ? "course" : "neutral";
        tooltip.textContent = `${vessel.id} · ${hasCourse ? "course" : "neutral"}`;
      };

      const movingVessels: MovingVessel[] = DEMO_VESSELS.map((initialVessel, index) => {
        const route = DEMO_ROUTES[index].route;
        const vessel = { ...initialVessel, courseDeg: getCourse(route[0], route[1]) };
        const marker = L.marker([vessel.lat, vessel.lon], { icon: vesselIcon(L, vessel.courseDeg) }).addTo(map!);
        const tooltip = document.createElement("div");
        tooltip.className = "vessel-tooltip";
        tooltip.dataset.vesselId = vessel.id;
        tooltip.dataset.icon = "course";
        tooltip.textContent = `${vessel.id} · course`;
        marker.bindTooltip(tooltip, { direction: "top", offset: [0, -12] });
        const moving = { vessel, routeIndex: 0, marker, tooltip };
        marker.on("click", () => setSelectedVessel({ ...moving.vessel }));
        marker.getElement()?.setAttribute("data-vessel-id", vessel.id);
        marker.getElement()?.setAttribute("data-icon", "course");
        return moving;
      });
      demoVesselsRef.current = movingVessels;
      const startedAt = new Date().toISOString();
      for (const moving of movingVessels) moving.vessel.timestamp = startedAt;

      timerRef.current = setInterval(() => {
        const timestamp = new Date().toISOString();
        for (const moving of movingVessels) {
          const route = DEMO_ROUTES.find((demo) => demo.id === moving.vessel.id)!.route;
          if (moving.routeIndex >= route.length - 1) continue;
          moving.routeIndex += 1;
          const point = route[moving.routeIndex];
          const lastPoint = moving.routeIndex === route.length - 1;
          moving.vessel = {
            ...moving.vessel,
            lat: point[0],
            lon: point[1],
            courseDeg: getCourse(route[moving.routeIndex - 1], route[lastPoint ? moving.routeIndex : moving.routeIndex + 1]),
            speedKnots: lastPoint ? 0 : moving.vessel.speedKnots,
            timestamp,
          };
          updateMarker(moving);
          setSelectedVessel((selected) => selected?.id === moving.vessel.id ? { ...moving.vessel } : selected);
        }
      }, DEMO_TICK_MS);

      setMapReady(true);
      const resizeObserver = new ResizeObserver(() => map?.invalidateSize({ pan: false }));
      resizeObserver.observe(container);
      map.once("unload", () => resizeObserver.disconnect());
      requestAnimationFrame(() => map?.invalidateSize({ pan: false }));
    });
    return () => {
      disposed = true;
      if (timerRef.current) clearInterval(timerRef.current);
      map?.remove();
      mapRef.current = null;
      leafletRef.current = null;
      setMapReady(false);
    };
  }, []);

  const loadSnapshot = async () => {
    if (snapshotState === "loading") return;
    setSnapshotState("loading");
    setSnapshotError(null);
    setSnapshotCount(0);
    setSnapshotTime(null);
    setSnapshotTruncated(false);
    setSelectedVessel(null);
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    for (const moving of demoVesselsRef.current) moving.marker.remove();
    demoVesselsRef.current = [];
    for (const marker of realMarkersRef.current) marker.remove();
    realMarkersRef.current = [];

    try {
      const response = await fetch("/api/snapshot");
      const result = await response.json() as SnapshotResponse;
      if (!response.ok || !result.ok) {
        setSnapshotError(result.error?.message ?? "Внутренняя ошибка сервера");
        setSnapshotState("error");
        return;
      }

      const vessels = Array.isArray(result.vessels) ? result.vessels : [];
      const collectedAt = typeof result.collectedAt === "string" ? result.collectedAt : "";
      setSnapshotCount(typeof result.count === "number" ? result.count : vessels.length);
      setSnapshotTime(collectedAt);
      setSnapshotTruncated(result.truncated === true);
      if (vessels.length === 0) {
        setSnapshotState("empty");
        return;
      }

      const L = leafletRef.current;
      const map = mapRef.current;
      if (!L || !map) throw new Error("map_unavailable");
      if (!hasCenteredRealSnapshotRef.current) {
        map.setView(MAP_CONFIG.center, MAP_CONFIG.zoom);
        hasCenteredRealSnapshotRef.current = true;
      }
      for (const vessel of vessels) {
        const marker = L.marker([vessel.lat, vessel.lon], { icon: vesselIcon(L, vessel.courseDeg) }).addTo(map);
        const tooltip = document.createElement("div");
        tooltip.className = "vessel-tooltip";
        tooltip.dataset.vesselId = vessel.id;
        tooltip.dataset.icon = vessel.courseDeg === null ? "neutral" : "course";
        tooltip.textContent = `${vessel.id} · ${vessel.courseDeg === null ? "neutral" : "course"}`;
        marker.bindTooltip(tooltip, { direction: "top", offset: [0, -12] });
        marker.getElement()?.setAttribute("data-vessel-id", vessel.id);
        marker.getElement()?.setAttribute("data-icon", vessel.courseDeg === null ? "neutral" : "course");
        marker.on("click", () => setSelectedVessel({ ...vessel }));
        realMarkersRef.current.push(marker);
      }
      setSnapshotState("success");
    } catch {
      setSnapshotError("Внутренняя ошибка сервера");
      setSnapshotState("error");
    }
  };

  const sourceLabel = snapshotState === "loading"
    ? "Загрузка…"
    : snapshotState === "error"
      ? "Данных на карте нет"
      : snapshotState === "idle-demo"
        ? "Демонстрационные данные"
        : `AISStream · снимок за ${SNAPSHOT_WINDOW_SECONDS} с · получен ${formatTime(snapshotTime ?? "")} · судов: ${snapshotState === "empty" ? 0 : snapshotCount} · выборка неполная${snapshotTruncated ? " · остановлено на лимите 100" : ""}`;

  return (
    <div className="map-shell">
      <div ref={containerRef} className="sea-map" aria-label="Карта пролива Дувр" />
      <div className="map-panel">
        <div className="data-source" data-testid="data-source">{sourceLabel}</div>
        <button className="snapshot-button" type="button" onClick={loadSnapshot} disabled={!mapReady || snapshotState === "loading"}>
          Загрузить настоящие позиции
        </button>
        {snapshotState === "empty" && <div className="snapshot-message" role="status">За время сбора позиции не получены</div>}
        {snapshotState === "error" && <div className="snapshot-message" role="alert">Не удалось получить данные: {snapshotError}</div>}
        {selectedVessel && (
          <section className="vessel-card" aria-label="Данные судна">
            <div><span>Идентификатор:</span> {selectedVessel.id}</div>
            <div><span>Название:</span> {selectedVessel.name ?? "Нет данных"}</div>
            <div><span>Координаты:</span> {selectedVessel.lat.toFixed(5)}, {selectedVessel.lon.toFixed(5)}</div>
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
