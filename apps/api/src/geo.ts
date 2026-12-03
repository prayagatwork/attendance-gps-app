const EARTH_RADIUS_M = 6_371_000;

function radians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export function distanceMeters(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const latDelta = radians(b.latitude - a.latitude);
  const lngDelta = radians(b.longitude - a.longitude);
  const lat1 = radians(a.latitude);
  const lat2 = radians(b.latitude);
  const haversine =
    Math.sin(latDelta / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(lngDelta / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(haversine));
}

export function transitionMatchesCoordinates(input: {
  transition: "enter" | "exit";
  eventLatitude: number;
  eventLongitude: number;
  accuracyM: number;
  centerLatitude: number;
  centerLongitude: number;
  radiusM: number;
}): { matches: boolean; distanceM: number } {
  const distanceM = distanceMeters(
    { latitude: input.eventLatitude, longitude: input.eventLongitude },
    { latitude: input.centerLatitude, longitude: input.centerLongitude },
  );
  const accuracyBuffer = Math.min(input.accuracyM, 100);
  const matches =
    input.transition === "enter"
      ? distanceM <= input.radiusM + accuracyBuffer
      : distanceM >= Math.max(0, input.radiusM - accuracyBuffer);
  return { matches, distanceM };
}
