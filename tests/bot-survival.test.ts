import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { MapId } from '../src/shared/types.js';
import { advance, inputOf, internals, place, seeded, start, type Point } from './bot-arena.js';

let random = vi.spyOn(Math, 'random');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(1_000_000);
  random = vi.spyOn(Math, 'random');
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const C_MAIN_SPOT = { x: 640, y: 547 };

describe('Bot: morte súbita (comp. 7, 8 e Nunca)', () => {
  function survives(map: MapId, seed: number, botStart: Point, enemy: Point) {
    random.mockImplementation(seeded(seed));
    const { room, bot } = start(map);
    place(room, bot.id, botStart);
    internals(room).playingElapsedMs = 45_000;
    let invalidAims = 0;

    for (let i = 0; i < 900 && room.phase === 'playing'; i++) {
      Object.assign(room.players.get('p1')!, { hp: 100, frozenTimer: 0, burnTimer: 0 });
      place(room, 'p1', enemy);
      advance(room);
      room.getSnapshot();
      invalidAims += Number(!Number.isFinite(inputOf(room, bot.id).aimAngle));
      const lava = internals(room).lavaY;
      if (lava !== null && lava <= 330) break;
    }

    expect(invalidAims).toBe(0);
    return bot.alive && internals(room).lavaY! <= 330;
  }

  it.each([
    { item: 7, map: 'classic' as const, botStart: C_MAIN_SPOT, enemy: { x: 640, y: 200 } },
    { item: 8, map: 'ice' as const, botStart: { x: 640, y: 542 }, enemy: { x: 370, y: 226 } },
    { item: 8, map: 'wind' as const, botStart: { x: 640, y: 518 }, enemy: { x: 640, y: 180 } },
  ])('comp. $item: no mapa $map, está vivo com a lava em y=330 em 8 de 10 sementes', ({ map, botStart, enemy }) => {
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

    const alive = seeds.filter((seed) => survives(map, seed, botStart, enemy));

    expect(alive.length).toBeGreaterThanOrEqual(8);
  }, 10_000);
});
