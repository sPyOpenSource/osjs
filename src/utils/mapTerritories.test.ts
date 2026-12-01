import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createMapTerritories } from './mapTerritories';

describe('campaign territory geometry', () => {
  it('splits land at the midpoint between city markers in map coordinates', () => {
    const territories = createMapTerritories([
      { id: 'west', x: 25, y: 50 },
      { id: 'east', x: 75, y: 50 },
    ]);
    assert.equal(territories.length, 2);
    assert.equal(territories[0].cityId, 'west');
    const coordinates = territories[0].path.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    const xs = coordinates.filter((_, index) => index % 2 === 0);
    assert.equal(Math.max(...xs), 500);
    assert.equal(Math.min(...xs), 0);
  });
  it('handles an empty map and gives a single city the entire map extent', () => {
    assert.deepEqual(createMapTerritories([]), []);
    const [territory] = createMapTerritories([{ id: 'capital', x: 50, y: 50 }]);
    assert.equal(territory.cityId, 'capital');
    assert.match(territory.path, /1000/);
    assert.match(territory.path, /620/);
  });
});