import { useMemo } from 'react';
import {
  createMapTerritories,
  createTerritoryBorders,
  TerritorySite,
} from '../utils/mapTerritories';

interface Props {
  cities: readonly TerritorySite[];
  ownership: Record<string, string>;
  factionFilter: string;
  colorOverrides?: Record<string, string>;
}

export default function PoliticalTerritories({
  cities,
  ownership,
  factionFilter,
  colorOverrides,
}: Props) {
  const territories = useMemo(() => createMapTerritories(cities), [cities]);
  const frontierBorders = useMemo(
    () => createTerritoryBorders(cities, ownership),
    [cities, ownership],
  );

  return (
    <g id="political-territories" clipPath="url(#campaign-land-clip)" aria-hidden="true">
      {territories.map(({ cityId, path }) => {
        const owner = ownership[cityId] || 'ronin';
        const focused = factionFilter === 'all' || factionFilter === owner;
        const isNeutral = owner === 'ronin';
        const fill =
          colorOverrides?.[owner] ?? `var(--color-country-${owner}, var(--color-country-ronin))`;
        return (
          <g key={cityId}>
            <path
              data-territory-city={cityId}
              data-territory-owner={owner}
              d={path}
              fill={fill}
              fillOpacity={focused ? (isNeutral ? 0.16 : 0.6) : 0.05}
              stroke="var(--color-map-territory-border)"
              strokeOpacity={focused ? 0.14 : 0.04}
              strokeWidth="0.6"
              strokeDasharray={focused ? '2.5 3.5' : undefined}
              className="transition-[fill,fill-opacity,stroke-opacity] duration-300"
            />
            {isNeutral && focused && (
              <path
                d={path}
                fill="url(#roninHatchPattern)"
                fillOpacity="0.45"
                pointerEvents="none"
              />
            )}
          </g>
        );
      })}
      <g id="political-frontier-borders" pointerEvents="none">
        {frontierBorders.map(seg => {
          const involvesFilter =
            factionFilter === 'all' ||
            seg.ownerA === factionFilter ||
            seg.ownerB === factionFilter;
          const isNeutralEdge = seg.ownerA === 'ronin' || seg.ownerB === 'ronin';
          return (
            <line
              key={seg.key}
              x1={seg.x1}
              y1={seg.y1}
              x2={seg.x2}
              y2={seg.y2}
              stroke="var(--color-map-territory-border)"
              strokeWidth={involvesFilter ? (isNeutralEdge ? 1.15 : 1.55) : 0.6}
              strokeOpacity={involvesFilter ? (isNeutralEdge ? 0.42 : 0.68) : 0.08}
              strokeLinecap="round"
              className="transition-[stroke-opacity,stroke-width] duration-300"
            />
          );
        })}
      </g>
    </g>
  );
}