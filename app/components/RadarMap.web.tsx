/**
 * RadarMap — Web implementation (Leaflet)
 *
 * Mapa dark-mode premium com tiles CartoDB dark_all.
 * Estilo "Pokemon Go da pegação":
 *  - Localização do usuário (dot rosa pulsante)
 *  - Marcador especial quando check-in ativo (isMe)
 *  - Marcadores de outros usuários com intent_tag
 *  - Heatmap zones (zonas quentes pulsantes)
 *  - Fog-of-war: raio de visibilidade limitado (free/super = 150m)
 *  - Distance labels (max plan)
 *  - Clustering: agrupa marcadores próximos
 *
 * IMPORTANTE: Este arquivo só é carregado na web (.web.tsx).
 */
import React, { useEffect, useRef } from "react";
import {
  MapContainer,
  TileLayer,
  CircleMarker,
  Circle,
  Popup,
  Tooltip,
  useMap,
  useMapEvents,
} from "react-leaflet";
import type { RadarMapProps, RadarMapUser, HeatmapZone } from "./RadarMap";

// ── Leaflet CSS ─────────────────────────────────────────────────
const LEAFLET_CSS_ID = "vamfo-leaflet-css";
const LEAFLET_CSS_URL = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";

function injectLeafletCSS() {
  if (typeof document === "undefined") return;
  if (document.getElementById(LEAFLET_CSS_ID)) return;
  const link = document.createElement("link");
  link.id = LEAFLET_CSS_ID;
  link.rel = "stylesheet";
  link.href = LEAFLET_CSS_URL;
  document.head.appendChild(link);
}

// ── Dark tiles ──────────────────────────────────────────────────
const DARK_TILES =
  "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png";

// ── Intent tag cores e labels ───────────────────────────────────
const INTENT_COLORS: Record<string, string> = {
  treino: "#F97316",
  drink: "#3B82F6",
  aberto: "#22C55E",
  passagem: "#A78BFA",
};

const INTENT_LABELS: Record<string, string> = {
  treino: "Treinando",
  drink: "Tomando algo",
  aberto: "Aberto a conversas",
  passagem: "De passagem",
};

// ── Helpers ─────────────────────────────────────────────────────
function haversineMeters(
  lat1: number, lng1: number,
  lat2: number, lng2: number,
): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)}m`;
  return `${(meters / 1000).toFixed(1)}km`;
}

/** Agrupa marcadores dentro de ~40m uns dos outros */
type Cluster = {
  lat: number;
  lng: number;
  users: RadarMapUser[];
};

function clusterMarkers(users: RadarMapUser[], thresholdMeters = 40): Cluster[] {
  const clusters: Cluster[] = [];
  const assigned = new Set<number>();

  for (let i = 0; i < users.length; i++) {
    if (assigned.has(i)) continue;
    const group: RadarMapUser[] = [users[i]];
    assigned.add(i);

    for (let j = i + 1; j < users.length; j++) {
      if (assigned.has(j)) continue;
      const dist = haversineMeters(users[i].lat, users[i].lng, users[j].lat, users[j].lng);
      if (dist <= thresholdMeters) {
        group.push(users[j]);
        assigned.add(j);
      }
    }

    // Centro do cluster = média das coordenadas
    const lat = group.reduce((s, u) => s + u.lat, 0) / group.length;
    const lng = group.reduce((s, u) => s + u.lng, 0) / group.length;
    clusters.push({ lat, lng, users: group });
  }
  return clusters;
}

// ── Heatmap cor por peso ────────────────────────────────────────
function heatColor(weight: number, isFuture: boolean): string {
  if (isFuture) return "#A78BFA"; // roxo para pins futuros
  if (weight >= 8) return "#EF4444"; // vermelho quente
  if (weight >= 5) return "#F97316"; // laranja
  if (weight >= 3) return "#FBBF24"; // amarelo
  return "#22C55E"; // verde (morno)
}

function heatRadius(weight: number): number {
  return Math.min(200, 60 + weight * 20);
}

// ── Recenter: só segue se o usuário NÃO arrastou ────────────────
function Recenter({ lat, lng }: { lat: number; lng: number }) {
  const map = useMap();
  const userDragged = useRef(false);

  useMapEvents({
    dragstart: () => { userDragged.current = true; },
  });

  useEffect(() => {
    if (!userDragged.current) {
      map.setView([lat, lng], map.getZoom(), { animate: true });
    }
  }, [lat, lng]);

  return null;
}

// ── CSS overrides ───────────────────────────────────────────────
const STYLE_OVERRIDES = `
  .leaflet-container {
    background: #0E0E12 !important;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  }
  .leaflet-popup-content-wrapper {
    background: #1A1A20 !important;
    color: #F2F2F5 !important;
    border: 1px solid #2C2C3A !important;
    border-radius: 12px !important;
    box-shadow: 0 8px 24px rgba(0,0,0,0.5) !important;
  }
  .leaflet-popup-tip {
    background: #1A1A20 !important;
    border: 1px solid #2C2C3A !important;
  }
  .leaflet-popup-close-button {
    color: #9B9BAD !important;
  }
  .leaflet-control-zoom a {
    background: #1A1A20 !important;
    color: #F2F2F5 !important;
    border-color: #2C2C3A !important;
  }
  .leaflet-control-zoom a:hover {
    background: #242430 !important;
  }
  .leaflet-control-attribution {
    display: none !important;
  }
  .leaflet-tooltip {
    background: rgba(26,26,32,0.92) !important;
    color: #F2F2F5 !important;
    border: 1px solid #2C2C3A !important;
    border-radius: 8px !important;
    font-size: 11px !important;
    font-weight: 600 !important;
    padding: 4px 8px !important;
    box-shadow: 0 4px 12px rgba(0,0,0,0.4) !important;
  }
  .leaflet-tooltip-top::before {
    border-top-color: rgba(26,26,32,0.92) !important;
  }
  .vamfo-cluster-badge {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    font-size: 13px;
    font-weight: 700;
    color: #FFF;
    text-shadow: 0 1px 3px rgba(0,0,0,0.5);
    box-shadow: 0 2px 8px rgba(0,0,0,0.4);
  }
`;

// ════════════════════════════════════════════════════════════════
//  RADAR MAP (WEB)
// ════════════════════════════════════════════════════════════════
export default function RadarMap({
  center,
  users,
  heatmapZones,
  visibilityRadius,
  showDistance,
  onUserPress,
}: RadarMapProps) {
  useEffect(() => {
    injectLeafletCSS();
    if (typeof document !== "undefined" && !document.getElementById("vamfo-map-styles")) {
      const style = document.createElement("style");
      style.id = "vamfo-map-styles";
      style.textContent = STYLE_OVERRIDES;
      document.head.appendChild(style);
    }
  }, []);

  if (!center) return null;

  const isLimited = visibilityRadius < 9000;

  // Filtra usuários dentro do raio de visibilidade
  const visibleUsers = users.filter((u) => {
    if (u.isMe) return true; // sempre mostra o próprio
    const dist = haversineMeters(center.lat, center.lng, u.lat, u.lng);
    return dist <= visibilityRadius;
  });

  // Separa "eu" dos "outros"
  const meUser = visibleUsers.find((u) => u.isMe);
  const otherUsers = visibleUsers.filter((u) => !u.isMe);

  // Clustering dos outros
  const clusters = clusterMarkers(otherUsers);

  // Filtra heatmap zones dentro do raio de visibilidade
  const visibleZones = heatmapZones.filter((z) => {
    const dist = haversineMeters(center.lat, center.lng, z.lat, z.lng);
    return dist <= visibilityRadius + 500; // mostra zonas um pouco além do raio
  });

  return (
    <MapContainer
      center={[center.lat, center.lng]}
      zoom={16}
      style={{ width: "100%", height: "100%" }}
      zoomControl={true}
      attributionControl={false}
      scrollWheelZoom={true}
      dragging={true}
      doubleClickZoom={true}
    >
      <TileLayer url={DARK_TILES} />
      <Recenter lat={center.lat} lng={center.lng} />

      {/* ── Heatmap zones (camada mais baixa) ── */}
      {visibleZones.map((zone, i) => {
        const color = heatColor(zone.weight, zone.isFuture);
        const radius = heatRadius(zone.weight);
        return (
          <React.Fragment key={`heat-${i}`}>
            {/* Glow externo */}
            <Circle
              center={[zone.lat, zone.lng]}
              radius={radius * 1.5}
              pathOptions={{
                color: "transparent",
                fillColor: color,
                fillOpacity: 0.06,
                weight: 0,
              }}
            />
            {/* Zona central */}
            <Circle
              center={[zone.lat, zone.lng]}
              radius={radius}
              pathOptions={{
                color: color,
                fillColor: color,
                fillOpacity: 0.12,
                weight: 1,
                opacity: 0.3,
              }}
            >
              <Tooltip direction="top" offset={[0, -10]}>
                <span style={{ color }}>
                  {zone.isFuture ? "Agendados" : "Zona Quente"} · {zone.weight} {zone.weight === 1 ? "pessoa" : "pessoas"}
                </span>
              </Tooltip>
            </Circle>
          </React.Fragment>
        );
      })}

      {/* ── Raio de visibilidade ── */}
      <Circle
        center={[center.lat, center.lng]}
        radius={isLimited ? visibilityRadius : 500}
        pathOptions={{
          color: isLimited ? "#5A5A6E" : "#C2697A",
          fillColor: isLimited ? "transparent" : "#C2697A",
          fillOpacity: isLimited ? 0 : 0.04,
          weight: isLimited ? 2 : 1,
          opacity: isLimited ? 0.5 : 0.25,
          dashArray: "6 4",
        }}
      />

      {/* ── Fog-of-war: borda visual do raio limitado ── */}
      {isLimited && (
        <Circle
          center={[center.lat, center.lng]}
          radius={visibilityRadius + 20}
          pathOptions={{
            color: "#5A5A6E",
            fillColor: "#0E0E12",
            fillOpacity: 0.35,
            weight: 0,
          }}
        />
      )}

      {/* ── Dot do usuário atual — rosa pulsante ── */}
      <CircleMarker
        center={[center.lat, center.lng]}
        radius={10}
        pathOptions={{
          color: "#C2697A",
          fillColor: "#C2697A",
          fillOpacity: 0.85,
          weight: 3,
          opacity: 0.5,
        }}
      />
      <CircleMarker
        center={[center.lat, center.lng]}
        radius={18}
        pathOptions={{
          color: "#C2697A",
          fillColor: "#C2697A",
          fillOpacity: 0.12,
          weight: 0,
        }}
      />

      {/* ── Marcador especial: seu check-in ativo ── */}
      {meUser && (() => {
        const intentColor = meUser.intentTag
          ? INTENT_COLORS[meUser.intentTag] ?? "#C2697A"
          : "#C2697A";
        const intentLabel = meUser.intentTag
          ? INTENT_LABELS[meUser.intentTag] ?? ""
          : "";
        return (
          <React.Fragment>
            <Circle
              center={[meUser.lat, meUser.lng]}
              radius={30}
              pathOptions={{
                color: intentColor,
                fillColor: intentColor,
                fillOpacity: 0.08,
                weight: 2,
                opacity: 0.4,
                dashArray: "4 4",
              }}
            />
            <CircleMarker
              center={[meUser.lat, meUser.lng]}
              radius={22}
              pathOptions={{
                color: intentColor,
                fillColor: intentColor,
                fillOpacity: 0.12,
                weight: 2,
                opacity: 0.5,
              }}
            >
              <Tooltip permanent direction="top" offset={[0, -16]}>
                <span style={{ color: intentColor }}>
                  Você{intentLabel ? ` · ${intentLabel}` : ""}
                </span>
              </Tooltip>
            </CircleMarker>
          </React.Fragment>
        );
      })()}

      {/* ── Marcadores de outros usuários (clusterizados) ── */}
      {clusters.map((cluster, ci) => {
        if (cluster.users.length === 1) {
          // Marcador individual
          const u = cluster.users[0];
          const intentColor = u.intentTag
            ? INTENT_COLORS[u.intentTag] ?? "#C2697A"
            : "#C2697A";
          const markerColor = u.isBoosted ? "#FFD700" : intentColor;
          const radius = u.isBoosted ? 10 : 7;
          const dist = haversineMeters(center.lat, center.lng, u.lat, u.lng);

          return (
            <React.Fragment key={u.id}>
              {u.isBoosted && (
                <CircleMarker
                  center={[u.lat, u.lng]}
                  radius={16}
                  pathOptions={{
                    color: "#FFD700",
                    fillColor: "#FFD700",
                    fillOpacity: 0.15,
                    weight: 2,
                    opacity: 0.5,
                  }}
                />
              )}
              <CircleMarker
                center={[u.lat, u.lng]}
                radius={radius}
                pathOptions={{
                  color: markerColor,
                  fillColor: markerColor,
                  fillOpacity: 0.8,
                  weight: 2,
                  opacity: 0.6,
                }}
                eventHandlers={{ click: () => onUserPress(u.id) }}
              >
                <Popup>
                  <div style={{ textAlign: "center", padding: "4px 2px" }}>
                    <div style={{ fontWeight: 700, fontSize: 14, marginBottom: u.intentTag ? 4 : 0 }}>
                      {u.name}
                    </div>
                    {u.intentTag && (
                      <div style={{ fontSize: 11, color: intentColor, fontWeight: 600, letterSpacing: 0.3 }}>
                        {INTENT_LABELS[u.intentTag] ?? u.intentTag}
                      </div>
                    )}
                    {showDistance && (
                      <div style={{ fontSize: 10, color: "#9B9BAD", marginTop: 3 }}>
                        {formatDistance(dist)}
                      </div>
                    )}
                  </div>
                </Popup>
                {showDistance && (
                  <Tooltip permanent direction="bottom" offset={[0, 8]}>
                    <span style={{ color: "#9B9BAD", fontSize: 10 }}>
                      {formatDistance(dist)}
                    </span>
                  </Tooltip>
                )}
              </CircleMarker>
            </React.Fragment>
          );
        }

        // Cluster com múltiplos usuários
        const count = cluster.users.length;
        const hasBoosted = cluster.users.some((u) => u.isBoosted);
        const clusterColor = hasBoosted ? "#FFD700" : "#C2697A";
        const clusterRadius = Math.min(18, 10 + count * 2);
        const dist = haversineMeters(center.lat, center.lng, cluster.lat, cluster.lng);

        return (
          <React.Fragment key={`cluster-${ci}`}>
            {/* Halo do cluster */}
            <CircleMarker
              center={[cluster.lat, cluster.lng]}
              radius={clusterRadius + 6}
              pathOptions={{
                color: clusterColor,
                fillColor: clusterColor,
                fillOpacity: 0.12,
                weight: 1,
                opacity: 0.4,
              }}
            />
            {/* Dot central do cluster */}
            <CircleMarker
              center={[cluster.lat, cluster.lng]}
              radius={clusterRadius}
              pathOptions={{
                color: clusterColor,
                fillColor: clusterColor,
                fillOpacity: 0.7,
                weight: 2,
                opacity: 0.8,
              }}
              eventHandlers={{ click: () => onUserPress(cluster.users[0].id) }}
            >
              <Tooltip permanent direction="top" offset={[0, -clusterRadius - 4]}>
                <span style={{ color: clusterColor, fontWeight: 700 }}>
                  {count} pessoas
                </span>
              </Tooltip>
              <Popup>
                <div style={{ textAlign: "center", padding: "4px 2px" }}>
                  <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>
                    {count} pessoas aqui
                  </div>
                  {cluster.users.slice(0, 5).map((u) => {
                    const ic = u.intentTag ? INTENT_COLORS[u.intentTag] ?? "#C2697A" : "#C2697A";
                    return (
                      <div
                        key={u.id}
                        style={{
                          fontSize: 12,
                          color: "#F2F2F5",
                          padding: "2px 0",
                          cursor: "pointer",
                        }}
                        onClick={() => onUserPress(u.id)}
                      >
                        {u.name}
                        {u.intentTag && (
                          <span style={{ color: ic, marginLeft: 4, fontSize: 10 }}>
                            {INTENT_LABELS[u.intentTag]}
                          </span>
                        )}
                      </div>
                    );
                  })}
                  {count > 5 && (
                    <div style={{ fontSize: 11, color: "#9B9BAD", marginTop: 4 }}>
                      +{count - 5} mais
                    </div>
                  )}
                  {showDistance && (
                    <div style={{ fontSize: 10, color: "#9B9BAD", marginTop: 4 }}>
                      {formatDistance(dist)}
                    </div>
                  )}
                </div>
              </Popup>
            </CircleMarker>
          </React.Fragment>
        );
      })}
    </MapContainer>
  );
}
