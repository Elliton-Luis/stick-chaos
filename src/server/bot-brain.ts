import { GAME_CONFIG } from '../shared/config.js';
import { WEAPONS } from '../shared/weapons.js';
import type { PlayerInput } from '../shared/types.js';
import { createDefenseMemory, decideBlock, type DefenseMemory } from './bot-defense.js';
import { createEscapeMemory, escapeLava, isLavaAlert, type EscapeMemory } from './bot-escape.js';
import type { BotGoal } from './bot-moves.js';
import type { ServerPlayer, ServerProjectile } from './combat.js';

const PICKUP_SEARCH_DISTANCE = 380;
const ARENA_EDGE_MARGIN = 160;
const RANGED_DISTANCE = 190;
const RANGED_RETREAT_DISTANCE = 90;
const MELEE_DISTANCE = 38;
const RANGED_ATTACK_RANGE = 580;

export interface Point {
  x: number;
  y: number;
}

export interface BotPlatform {
  id: string;
  left: number;
  right: number;
  top: number;
}

// Só o que um jogador vê na tela.
export interface BotView {
  self: ServerPlayer;
  enemies: ServerPlayer[];
  pickups: Point[];
  platforms: BotPlatform[];
  projectiles: ServerProjectile[];
  lavaY: number | null;
  bodyScale: number;
  gravityScale: number;
  pickupRadius: number;
  now: number;
  dtMs: number;
}

export interface BotMemory {
  escape: EscapeMemory;
  defense: DefenseMemory;
}

export function createBotMemory(): BotMemory {
  return { escape: createEscapeMemory(), defense: createDefenseMemory() };
}

export function decideBotInput(view: BotView, memory: BotMemory, idle: PlayerInput): PlayerInput {
  const input: PlayerInput = { ...idle };
  const enemy = findNearest(view.self.body!.position, view.enemies, (other) => other.body!.position);

  moveTowardGoal(view, enemy, input);
  if (isLavaAlert(view, memory.escape)) fleeLava(view, memory, enemy, input);
  if (enemy) attackEnemy(view, enemy, input);
  input.block = decideBlock(view, memory.defense);
  return input;
}

function distanceBetween(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function findNearest<T>(from: Point, items: T[], positionOf: (item: T) => Point): T | null {
  let nearest: T | null = null;
  let best = Infinity;
  for (const item of items) {
    const distance = distanceBetween(from, positionOf(item));
    if (distance < best) {
      best = distance;
      nearest = item;
    }
  }
  return nearest;
}

function fleeLava(view: BotView, memory: BotMemory, enemy: ServerPlayer | null, input: PlayerInput): void {
  const pickup = findWantedPickup(view);
  const enemyGoal = enemy ? goalAt(view, enemy.body!.position) : null;
  const goals = [pickup ? goalAt(view, pickup) : null, enemyGoal].filter((goal): goal is BotGoal => goal !== null);
  escapeLava(view, memory.escape, goals, enemyGoal, input);
}

// A distância normal depende da arma que o bot segura.
function goalAt(view: BotView, point: Point): BotGoal {
  const isRanged = WEAPONS[view.self.weapon].category === 'ranged';
  return {
    x: point.x,
    y: point.y,
    stopDistance: isRanged ? RANGED_DISTANCE : MELEE_DISTANCE,
    retreatDistance: isRanged ? RANGED_RETREAT_DISTANCE : 0,
  };
}

function findWantedPickup(view: BotView): Point | null {
  if (view.self.weapon !== 'fists' && view.self.ammo !== 0) return null;
  const pos = view.self.body!.position;
  const pickup = findNearest(pos, view.pickups, (item) => item);
  return pickup && distanceBetween(pos, pickup) < PICKUP_SEARCH_DISTANCE ? pickup : null;
}

// Arma no chão quando está desarmado; senão, o inimigo; senão, o centro.
function chooseGoal(view: BotView, enemy: ServerPlayer | null, input: PlayerInput): Point {
  const pos = view.self.body!.position;
  const pickup = findWantedPickup(view);

  if (pickup) {
    if (distanceBetween(pos, pickup) < view.pickupRadius - 6) input.pickup = true;
    return pickup;
  }
  return enemy?.body?.position ?? { x: GAME_CONFIG.WORLD_WIDTH / 2, y: GAME_CONFIG.WORLD_HEIGHT / 2 - 80 };
}

function moveTowardGoal(view: BotView, enemy: ServerPlayer | null, input: PlayerInput): void {
  const bot = view.self;
  const pos = bot.body!.position;
  const goal = chooseGoal(view, enemy, input);

  if (pos.x < ARENA_EDGE_MARGIN || pos.x > GAME_CONFIG.WORLD_WIDTH - ARENA_EDGE_MARGIN) {
    if (pos.x < ARENA_EDGE_MARGIN) input.right = true;
    else input.left = true;
    if (bot.grounded) input.jump = true;
    return;
  }

  const dx = goal.x - pos.x;
  const isRanged = WEAPONS[bot.weapon].category === 'ranged';
  if (Math.abs(dx) > (isRanged ? RANGED_DISTANCE : MELEE_DISTANCE)) {
    if (dx > 0) input.right = true;
    else input.left = true;
  } else if (isRanged && Math.abs(dx) < RANGED_RETREAT_DISTANCE) {
    if (dx > 0) input.left = true;
    else input.right = true;
  }

  if (goal.y < pos.y - 55 && bot.grounded && Math.random() < 0.08) input.jump = true;
  // Pulo ao acaso para atravessar vãos.
  if (bot.grounded && Math.random() < 0.02) input.jump = true;
}

function attackEnemy(view: BotView, enemy: ServerPlayer, input: PlayerInput): void {
  const bot = view.self;
  const pos = bot.body!.position;
  const target = enemy.body!.position;
  const jitter = Math.sin(view.now * 0.005 + bot.id.length) * 0.08;
  input.aimAngle = Math.atan2(target.y - pos.y, target.x - pos.x) + jitter;

  if (bot.weapon !== 'fists' && bot.ammo === 0) {
    input.throwWeapon = true;
    return;
  }
  const weapon = WEAPONS[bot.weapon];
  const attackRange =
    weapon.category === 'melee' ? ((weapon.meleeRange ?? 55) + 22) * view.bodyScale : RANGED_ATTACK_RANGE;
  if (distanceBetween(pos, target) <= attackRange) {
    input.attack = weapon.automatic ? true : Math.random() < 0.14;
  }
}
