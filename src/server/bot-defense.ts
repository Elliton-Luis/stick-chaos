import { GAME_CONFIG } from '../shared/config.js';
import { WEAPONS } from '../shared/weapons.js';
import type { BotView } from './bot-brain.js';
import type { ServerProjectile } from './combat.js';

const HAMMER_THREAT_CHARGE = 0.5;
const PROJECTILE_STEP_MS = 1000 / 60;

// Uma decisão vale para os tiros do mesmo inimigo durante a janela.
interface VolleyDecision {
  defends: boolean;
  ageMs: number;
}

interface HammerGuard {
  defends: boolean;
  heldMs: number;
  tailMs: number;
}

export interface DefenseMemory {
  seenShots: Set<string>;
  volleys: Map<string, VolleyDecision>;
  hammers: Map<string, HammerGuard>;
  holdLeftMs: number;
}

export function createDefenseMemory(): DefenseMemory {
  return { seenShots: new Set(), volleys: new Map(), hammers: new Map(), holdLeftMs: 0 };
}

export function decideBlock(view: BotView, memory: DefenseMemory): boolean {
  expireVolleys(view, memory);
  forgetGoneShots(view, memory);
  if (view.self.frozenTimer > 0 || view.self.stunTimer > 0) {
    Object.assign(memory, createDefenseMemory());
    return false;
  }
  decideShots(view, memory);
  const guardsHammer = guardAgainstHammers(view, memory);
  return holdForShots(view, memory) || guardsHammer;
}

function rollsDefense(): boolean {
  return Math.random() < GAME_CONFIG.BOT_BLOCK_CHANCE;
}

// Arredonda para a soma dos passos fracionários não esticar o prazo em um passo.
function hasTimeLeft(remainingMs: number): boolean {
  return Math.round(remainingMs) > 0;
}

function expireVolleys(view: BotView, memory: DefenseMemory): void {
  for (const [ownerId, volley] of memory.volleys) {
    volley.ageMs += view.dtMs;
    if (Math.round(volley.ageMs) > GAME_CONFIG.BOT_BLOCK_DECISION_MS) memory.volleys.delete(ownerId);
  }
}

// O dono entra na chave: um tiro aparado muda de dono e vira outra ameaça.
function shotKey(shot: ServerProjectile): string {
  return `${shot.id}:${shot.ownerId}`;
}

function forgetGoneShots(view: BotView, memory: DefenseMemory): void {
  const flying = new Set(view.projectiles.map(shotKey));
  for (const key of memory.seenShots) {
    if (!flying.has(key)) memory.seenShots.delete(key);
  }
}

function decideShots(view: BotView, memory: DefenseMemory): void {
  for (const shot of view.projectiles) {
    if (shot.ownerId === view.self.id || memory.seenShots.has(shotKey(shot)) || !willHit(view, shot)) continue;
    memory.seenShots.add(shotKey(shot));
    let volley = memory.volleys.get(shot.ownerId);
    if (!volley) {
      volley = { defends: rollsDefense(), ageMs: 0 };
      memory.volleys.set(shot.ownerId, volley);
      // Só a decisão inicia o bloqueio: os tiros seguintes dela não o esticam.
      if (volley.defends) memory.holdLeftMs = GAME_CONFIG.BOT_BLOCK_HOLD_MS;
    }
  }
}

function holdForShots(view: BotView, memory: DefenseMemory): boolean {
  if (!hasTimeLeft(memory.holdLeftMs)) return false;
  memory.holdLeftMs -= view.dtMs;
  return true;
}

// Segura enquanto o martelo ameaça e mais um pouco, até o teto.
function guardAgainstHammers(view: BotView, memory: DefenseMemory): boolean {
  const threats = new Set(view.enemies.filter((enemy) => isHammerInReach(view, enemy)).map((enemy) => enemy.id));
  for (const enemyId of threats) {
    if (memory.hammers.has(enemyId)) continue;
    memory.hammers.set(enemyId, { defends: rollsDefense(), heldMs: 0, tailMs: GAME_CONFIG.BOT_BLOCK_HOLD_MS });
  }

  let isGuarding = false;
  for (const [enemyId, guard] of memory.hammers) {
    const isThreat = threats.has(enemyId);
    if (isThreat) guard.tailMs = GAME_CONFIG.BOT_BLOCK_HOLD_MS;
    const isOpen = hasTimeLeft(GAME_CONFIG.BOT_BLOCK_MAX_HOLD_MS - guard.heldMs) && hasTimeLeft(guard.tailMs);
    if (guard.defends && isOpen) {
      isGuarding = true;
      guard.heldMs += view.dtMs;
      if (!isThreat) guard.tailMs -= view.dtMs;
    }
    const isCharging = view.enemies.some((e) => e.id === enemyId && e.chargeLevel > HAMMER_THREAT_CHARGE);
    if (!isCharging && !(guard.defends && isOpen)) memory.hammers.delete(enemyId);
  }
  return isGuarding;
}

function willHit(view: BotView, shot: ServerProjectile): boolean {
  const { min, max } = view.self.body!.bounds;
  const horizon = GAME_CONFIG.BOT_REACTION_MS / PROJECTILE_STEP_MS;
  const [enterX, leaveX] = crossingTimes(shot.x, shot.vx, min.x - shot.radius, max.x + shot.radius);
  const [enterY, leaveY] = crossingTimes(shot.y, shot.vy, min.y - shot.radius, max.y + shot.radius);
  const enter = Math.max(enterX, enterY, 0);
  return enter <= Math.min(leaveX, leaveY, horizon);
}

function crossingTimes(start: number, speed: number, low: number, high: number): [number, number] {
  if (speed === 0) return start >= low && start <= high ? [-Infinity, Infinity] : [Infinity, -Infinity];
  const first = (low - start) / speed;
  const second = (high - start) / speed;
  return first < second ? [first, second] : [second, first];
}

function isHammerInReach(view: BotView, enemy: BotView['enemies'][number]): boolean {
  if (enemy.weapon !== 'hammer' || enemy.chargeLevel <= HAMMER_THREAT_CHARGE) return false;
  const self = view.self.body!.position;
  const from = enemy.body!.position;
  const reach = ((WEAPONS.hammer.meleeRange ?? 50) + enemy.chargeLevel * 26 + 18) * view.bodyScale;
  return Math.hypot(self.x - from.x, self.y - from.y) <= reach;
}
