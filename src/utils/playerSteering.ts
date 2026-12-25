type TrackPoint = { x: number; z: number };

export function samplePlayerRoad(points: readonly TrackPoint[], position: number, segmentLength: number) {
  const index = Math.floor(position / segmentLength);
  const point = (i: number) => {
    const wrapped = ((i % points.length) + points.length) % points.length;
    return { x: points[wrapped].x, z: points[wrapped].z + Math.floor(i / points.length) * points.length * segmentLength };
  };
  const current = point(index);
  const next = point(index + 1);
  const ratio = position / segmentLength - index;
  const before = point(index - 2);
  const after = point(index + 3);
  const heading = Math.atan2(after.x - before.x, after.z - before.z);
  return { x: current.x + (next.x - current.x) * ratio, heading, rightX: -Math.cos(heading) };
}

// Heading is world-relative: changing road direction never turns the player.
export function stepPlayerSteering(
  points: readonly TrackPoint[], position: number, lateral: number, heading: number,
  distance: number, turn: number, dt: number, segmentLength: number, lateralScale: number,
) {
  const road = samplePlayerRoad(points, position, segmentLength);
  const nextHeading = heading + turn * dt;
  const worldX = road.x + road.rightX * lateral * lateralScale + Math.sin(nextHeading) * distance;
  const nextPosition = position + Math.cos(nextHeading) * distance;
  const nextRoad = samplePlayerRoad(points, nextPosition, segmentLength);
  return {
    position: nextPosition,
    lateral: (worldX - nextRoad.x) / (nextRoad.rightX * lateralScale),
    heading: nextHeading,
  };
}