// Sala e passos de simulação usados pelos testes dos bots.
import { vi } from 'vitest';
import Matter from 'matter-js';
import { GameRoom } from '../src/server/game.js';
import type { CombatSystem } from '../src/server/combat.js';
import type { PhysicsWorld } from '../src/server/physics.js';
import type { MapId, PlayerInput, RoundModifierId, WeaponId } from '../src/shared/types.js';

export const DT = 1000 / 60;

// mulberry32
export function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Internals = {
  combat: CombatSystem;
  physics: PhysicsWorld;
  inputs: Map<string, PlayerInput>;
  pickups: Map<string, unknown>;
  lavaY: number | null;
  weaponDropTimerMs: number;
  playingElapsedMs: number;
  modifier: RoundModifierId | null;
  spawnSpecificWeapon(weapon: WeaponId, ammo: number, x: number, y: number): void;
};
export const internals = (room: GameRoom) => room as unknown as Internals;

export type Point = { x: number; y: number };

export function place(room: GameRoom, id: string, { x, y }: Point) {
  const body = room.players.get(id)!.body!;
  Matter.Body.setPosition(body, { x, y });
  Matter.Body.setVelocity(body, { x: 0, y: 0 });
}

export function advance(room: GameRoom, ms = DT) {
  vi.setSystemTime(Date.now() + ms);
  room.step(ms);
}

export function start(map: MapId = 'classic', botCount = 1) {
  const room = new GameRoom('TEST', 'p1', () => {}, () => {});
  room.addPlayer('p1', 'Alice');
  const bots = Array.from({ length: botCount }, () => room.addBot()!);
  room.setPreferredMap(map);
  room.startGame('p1');
  room.stopLoop();
  while (room.phase === 'countdown') advance(room);
  room.getSnapshot();
  return { room, bot: bots[0], bots };
}

export const inputOf = (room: GameRoom, id: string) => internals(room).inputs.get(id)!;
