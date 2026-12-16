export interface MapZoomViewport {
  scale: number;
  origin: { x: number; y: number };
}

export interface TheaterCityCoord {
  theater: string;
  x: number;
  y: number;
}

export const DEFAULT_MAP_ZOOM_VIEWPORT: MapZoomViewport = {
  scale: 1,
  origin: { x: 50, y: 50 },
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/**
 * Compute CSS transform scale and transform-origin (%) so that selecting a
 * theater zooms the map smoothly onto that area's cities without exposing
 * out-of-bounds canvas margins.
 */
export function getTheaterZoomViewport(
  theater: string,
  cities: readonly TheaterCityCoord[],
): MapZoomViewport {
  if (theater === 'all') {
    return DEFAULT_MAP_ZOOM_VIEWPORT;
  }

  const areaCities = cities.filter(city => city.theater === theater);
  if (areaCities.length === 0) {
    return DEFAULT_MAP_ZOOM_VIEWPORT;
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const city of areaCities) {
    if (city.x < minX) minX = city.x;
    if (city.x > maxX) maxX = city.x;
    if (city.y < minY) minY = city.y;
    if (city.y > maxY) maxY = city.y;
  }

  const paddingPct = 18;
  const spanX = Math.max(1, maxX - minX + paddingPct);
  const spanY = Math.max(1, maxY - minY + paddingPct);
  const rawScale = Math.min(100 / spanX, 100 / spanY);
  const scale = Number(clamp(rawScale, 1.4, 2.8).toFixed(1));

  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;

  const originX = Number(
    clamp((scale * centerX - 50) / (scale - 1), 0, 100).toFixed(2),
  );
  const originY = Number(
    clamp((scale * centerY - 50) / (scale - 1), 0, 100).toFixed(2),
  );

  return {
    scale,
    origin: { x: originX, y: originY },
  };
}
