import { Delaunay } from 'd3-delaunay';

export interface TerritorySite {
  id: string;
  x: number;
  y: number;
}

export interface TerritoryBorderSegment {
  key: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  ownerA: string;
  ownerB: string;
}

const edgePointKey = (x: number, y: number) => `${Math.round(x * 10)},${Math.round(y * 10)}`;

const canonicalEdgeKey = (x1: number, y1: number, x2: number, y2: number) => {
  const a = edgePointKey(x1, y1);
  const b = edgePointKey(x2, y2);
  return a < b ? `${a}|${b}` : `${b}|${a}`;
};

// Sites use the same percentage coordinates as the tactical city markers.
export function createMapTerritories(sites: readonly TerritorySite[]) {
  if (sites.length === 0) return [];
  const voronoi = Delaunay.from(sites, site => site.x * 10, site => site.y * 6.2)
    .voronoi([0, 0, 1000, 620]);
  return sites.flatMap((site, index) => {
    const path = voronoi.renderCell(index);
    return path ? [{ cityId: site.id, path }] : [];
  });
}

/**
 * Extract shared Voronoi frontier segments strictly between adjacent cells
 * controlled by different factions so unified empires render clean outer borders.
 */
export function createTerritoryBorders(
  sites: readonly TerritorySite[],
  ownership: Record<string, string>,
): TerritoryBorderSegment[] {
  if (sites.length < 2) return [];
  const voronoi = Delaunay.from(sites, site => site.x * 10, site => site.y * 6.2)
    .voronoi([0, 0, 1000, 620]);

  const edgeMap = new Map<
    string,
    { x1: number; y1: number; x2: number; y2: number; owner: string; cityIndex: number }
  >();
  const borders: TerritoryBorderSegment[] = [];

  for (let i = 0; i < sites.length; i++) {
    const poly = voronoi.cellPolygon(i);
    if (!poly || poly.length < 2) continue;
    const owner = ownership[sites[i].id] || 'ronin';

    for (let j = 0; j < poly.length - 1; j++) {
      const [x1, y1] = poly[j];
      const [x2, y2] = poly[j + 1];
      const key = canonicalEdgeKey(x1, y1, x2, y2);
      const existing = edgeMap.get(key);
      if (!existing) {
        edgeMap.set(key, { x1, y1, x2, y2, owner, cityIndex: i });
      } else if (existing.cityIndex !== i && existing.owner !== owner) {
        borders.push({
          key,
          x1,
          y1,
          x2,
          y2,
          ownerA: existing.owner,
          ownerB: owner,
        });
      }
    }
  }

  return borders;
}