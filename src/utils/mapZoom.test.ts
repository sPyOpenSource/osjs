import { describe, it as test } from 'node:test';
import assert from 'node:assert/strict';
import { getTheaterZoomViewport } from './mapZoom';
import { CITIES, EURASIA_THEATERS } from '../components/TacticalMap';

function projectCoord(coord: number, origin: number, scale: number): number {
  return origin + scale * (coord - origin);
}

describe('getTheaterZoomViewport', () => {
  test('returns default 1x centered viewport for "all" and empty theaters', () => {
    assert.deepEqual(getTheaterZoomViewport('all', CITIES), {
      scale: 1,
      origin: { x: 50, y: 50 },
    });
    assert.deepEqual(getTheaterZoomViewport('central', []), {
      scale: 1,
      origin: { x: 50, y: 50 },
    });
  });

  test('zooms into every regional theater while keeping all theater cities within viewport bounds', () => {
    const regionalTheaters = EURASIA_THEATERS.filter(th => th.id !== 'all');
    for (const theater of regionalTheaters) {
      const viewport = getTheaterZoomViewport(theater.id, CITIES);
      assert.ok(viewport.scale > 1, `expected ${theater.id} to zoom in (got ${viewport.scale})`);
      assert.ok(viewport.scale <= 2.8, `expected ${theater.id} scale <= 2.8`);
      assert.ok(viewport.origin.x >= 0 && viewport.origin.x <= 100, `origin.x in [0, 100] for ${theater.id}`);
      assert.ok(viewport.origin.y >= 0 && viewport.origin.y <= 100, `origin.y in [0, 100] for ${theater.id}`);

      // Verify full canvas covers [0, 100] with zero blank margins
      assert.ok(projectCoord(0, viewport.origin.x, viewport.scale) <= 0.01);
      assert.ok(projectCoord(100, viewport.origin.x, viewport.scale) >= 99.99);
      assert.ok(projectCoord(0, viewport.origin.y, viewport.scale) <= 0.01);
      assert.ok(projectCoord(100, viewport.origin.y, viewport.scale) >= 99.99);

      // Verify every city in the chosen theater stays cleanly inside the visible viewport
      const areaCities = CITIES.filter(city => city.theater === theater.id);
      for (const city of areaCities) {
        const vx = projectCoord(city.x, viewport.origin.x, viewport.scale);
        const vy = projectCoord(city.y, viewport.origin.y, viewport.scale);
        assert.ok(vx >= 5 && vx <= 95, `${city.name} vx=${vx.toFixed(1)} out of safe viewport for ${theater.id}`);
        assert.ok(vy >= 5 && vy <= 95, `${city.name} vy=${vy.toFixed(1)} out of safe viewport for ${theater.id}`);
      }
    }
  });
});
