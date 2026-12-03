import {
  Circle,
  MapContainer,
  Marker,
  Popup,
  TileLayer,
  Tooltip,
  useMap,
  useMapEvents,
} from "react-leaflet";
import L from "leaflet";
import { Fragment, useEffect } from "react";
import type { GeofenceLocation } from "@fieldmark/shared";

const createPin = (active: boolean, count?: number) =>
  L.divIcon({
    className: "field-map__pin-wrap",
    html: `<span class="field-map__pin ${active ? "is-active" : "is-inactive"}">${count ?? ""}</span>`,
    iconSize: [34, 34],
    iconAnchor: [17, 17],
  });

function MapRecenter({
  center,
  zoom,
}: {
  center: [number, number];
  zoom: number;
}) {
  const map = useMap();
  useEffect(() => {
    map.setView(center, zoom, { animate: true });
  }, [center, map, zoom]);
  return null;
}

function ClickCapture({
  onPick,
}: {
  onPick?: (lat: number, lng: number) => void;
}) {
  useMapEvents({
    click(event) {
      onPick?.(event.latlng.lat, event.latlng.lng);
    },
  });
  return null;
}

export function FieldMap({
  locations,
  selectedId,
  presence,
  editableCenter,
  editableRadius,
  onSelect,
  onPick,
  className = "",
}: {
  locations: GeofenceLocation[];
  selectedId?: string | null;
  presence?: Record<string, number>;
  editableCenter?: [number, number] | null;
  editableRadius?: number;
  onSelect?: (id: string) => void;
  onPick?: (lat: number, lng: number) => void;
  className?: string;
}) {
  const selected = locations.find((item) => item.id === selectedId);
  const center: [number, number] =
    editableCenter ??
    (selected
      ? [selected.latitude, selected.longitude]
      : locations[0]
        ? [locations[0].latitude, locations[0].longitude]
        : [12.9716, 77.5946]);
  const zoom = selected || editableCenter ? 15 : 11;
  return (
    <MapContainer
      center={center}
      zoom={zoom}
      scrollWheelZoom
      className={`field-map ${className}`}
      zoomControl
      attributionControl
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <MapRecenter center={center} zoom={zoom} />
      <ClickCapture onPick={onPick} />
      {locations.map((location) => (
        <Fragment key={location.id}>
          <Circle
            center={[location.latitude, location.longitude]}
            radius={location.radiusM}
            pathOptions={{
              color: location.isActive ? "#167a5b" : "#75817d",
              fillColor: location.isActive ? "#36b88a" : "#a9b1ae",
              fillOpacity: selectedId === location.id ? 0.23 : 0.11,
              weight: selectedId === location.id ? 3 : 1.5,
            }}
            eventHandlers={{ click: () => onSelect?.(location.id) }}
          />
          <Marker
            position={[location.latitude, location.longitude]}
            icon={createPin(location.isActive, presence?.[location.id])}
            eventHandlers={{ click: () => onSelect?.(location.id) }}
          >
            <Tooltip direction="top" offset={[0, -18]}>
              {location.name}
            </Tooltip>
            <Popup>
              <strong>{location.name}</strong>
              <br />
              {location.address}
              <br />
              {location.radiusM} m radius
            </Popup>
          </Marker>
        </Fragment>
      ))}
      {editableCenter ? (
        <>
          <Circle
            center={editableCenter}
            radius={editableRadius ?? 100}
            pathOptions={{
              color: "#0f6f55",
              fillColor: "#2eb184",
              fillOpacity: 0.18,
              weight: 2.5,
            }}
          />
          <Marker position={editableCenter} icon={createPin(true)} />
        </>
      ) : null}
    </MapContainer>
  );
}
