import { useMemo } from 'react';
import { createMapTerritories, TerritorySite } from '../utils/mapTerritories';

interface Props {
  cities: readonly TerritorySite[];
  ownership: Record<string, string>;
  factionFilter: string;
}

export default function PoliticalTerritories({ cities, ownership, factionFilter }: Props) {
  const territories = useMemo(() => createMapTerritories(cities), [cities]);
  return (
    <g id="political-territories" clipPath="url(#campaign-land-clip)" aria-hidden="true">
      {territories.map(({ cityId, path }) => {
        const owner = ownership[cityId] || 'ronin';
        const focused = factionFilter === 'all' || factionFilter === owner;
        return (
          <path
            key={cityId}
            data-territory-city={cityId}
            data-territory-owner={owner}
            d={path}
            fill={`var(--color-country-${owner}, var(--color-country-ronin))`}
            fillOpacity={focused ? (owner === 'ronin' ? 0.16 : 0.46) : 0.07}
            stroke="var(--color-map-territory-border)"
            strokeOpacity={focused ? 0.55 : 0.12}
            strokeWidth="0.8"
            className="transition-[fill,fill-opacity,stroke-opacity] duration-300"
          />
        );
      })}
    </g>
  );
}