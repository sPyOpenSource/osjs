import { Delaunay } from 'd3-delaunay';

export interface TerritorySite {
  id: string;
  x: number;
  y: number;
}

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