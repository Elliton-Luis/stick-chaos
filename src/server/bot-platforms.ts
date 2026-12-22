import { GAME_CONFIG } from '../shared/config.js';
import type { BotPlatform, BotView, Point } from './bot-brain.js';

const MIN_CLIMB = 30;
const MAX_GAP = 260;
const REACH_MARGIN = 0.78;
const GAP_COST = 0.5;
const SPAN_SLACK = 10;

export function feetOf(view: BotView): number {
  return view.self.body!.position.y + (GAME_CONFIG.PLAYER_HEIGHT * view.bodyScale) / 2;
}

export function halfBodyWidth(view: BotView): number {
  return (GAME_CONFIG.PLAYER_WIDTH * view.bodyScale) / 2;
}

export function isDanger(view: BotView): boolean {
  return view.lavaY !== null && view.lavaY - feetOf(view) <= GAME_CONFIG.BOT_LAVA_ALERT_DISTANCE;
}

export function isSafePlatform(view: BotView, platform: BotPlatform): boolean {
  return view.lavaY === null || view.lavaY - platform.top > GAME_CONFIG.BOT_LAVA_ALERT_DISTANCE;
}

export function findSupport(view: BotView): BotPlatform | null {
  if (!view.self.grounded) return null;
  const x = view.self.body!.position.x;
  const half = halfBodyWidth(view);
  const feet = feetOf(view);
  return (
    view.platforms.find((p) => Math.abs(p.top - feet) <= 12 && x >= p.left - half && x <= p.right + half) ?? null
  );
}

// A primeira plataforma embaixo do ponto: é nela que o alvo está ou vai cair.
export function findPlatformUnder(view: BotView, point: Point): BotPlatform | null {
  let best: BotPlatform | null = null;
  for (const p of view.platforms) {
    if (point.x < p.left - SPAN_SLACK || point.x > p.right + SPAN_SLACK || p.top < point.y - SPAN_SLACK) continue;
    if (!best || p.top < best.top) best = p;
  }
  return best;
}

export function hasFloorBelow(view: BotView): boolean {
  const x = view.self.body!.position.x;
  const feet = feetOf(view);
  const lava = view.lavaY ?? GAME_CONFIG.WORLD_HEIGHT;
  return view.platforms.some((p) => p.top >= feet - 2 && p.top < lava && x >= p.left && x <= p.right);
}

// Altura do pulo somado ao pulo duplo, com folga para o atrito do ar.
function jumpReach(view: BotView): number {
  const gravityPerTick = GAME_CONFIG.GRAVITY * view.gravityScale * 0.001 * (1000 / 60) ** 2;
  const speed = GAME_CONFIG.PLAYER_JUMP_VELOCITY;
  return (REACH_MARGIN * (speed ** 2 + (speed * 0.92) ** 2)) / (2 * gravityPerTick);
}

function gapBetween(from: BotPlatform, to: BotPlatform): number {
  return Math.max(0, to.left - from.right, from.left - to.right);
}

export function canReach(view: BotView, from: BotPlatform, to: BotPlatform): boolean {
  if (from.top - to.top > jumpReach(view) || gapBetween(from, to) > MAX_GAP) return false;
  if (from.top - to.top >= MIN_CLIMB) return true;
  // Sem subir, o alvo precisa sobrar para fora do apoio: o bot não atravessa o chão.
  const half = halfBodyWidth(view);
  return to.left < from.left - half || to.right > from.right + half;
}

function distanceToSpan(x: number, platform: BotPlatform): number {
  return Math.max(0, platform.left - x, x - platform.right);
}

export function findNearestSafePlatform(view: BotView): BotPlatform | null {
  const x = view.self.body!.position.x;
  const feet = feetOf(view);
  const reach = jumpReach(view);
  let best: BotPlatform | null = null;
  let bestDistance = Infinity;

  for (const platform of view.platforms) {
    if (!isSafePlatform(view, platform) || feet - platform.top > reach) continue;
    // Sem apoio não há limite de vão: tentar uma plataforma longe é melhor que cair.
    const distance = Math.hypot(distanceToSpan(x, platform), platform.top - feet);
    if (distance < bestDistance) {
      best = platform;
      bestDistance = distance;
    }
  }
  return best;
}

// No ar, se nada está dentro do vão máximo, o bot tenta mesmo assim.
export function findHigherPlatform(view: BotView, support: BotPlatform | null): BotPlatform | null {
  const found = searchHigherPlatform(view, support, MAX_GAP);
  return found ?? (support ? null : searchHigherPlatform(view, null, Infinity));
}

function searchHigherPlatform(view: BotView, support: BotPlatform | null, maxGap: number): BotPlatform | null {
  const x = view.self.body!.position.x;
  const feet = feetOf(view);
  const reach = jumpReach(view);
  let best: BotPlatform | null = null;
  let bestScore = -Infinity;

  for (const platform of view.platforms) {
    const climb = feet - platform.top;
    // O bot anda até a borda antes de pular: o vão conta a partir do apoio, e não dele.
    const jumpGap = support ? gapBetween(support, platform) : distanceToSpan(x, platform);
    if (platform.id === support?.id || climb < MIN_CLIMB || climb > reach || jumpGap > maxGap) continue;
    const score = climb - distanceToSpan(x, platform) * GAP_COST;
    if (score > bestScore) {
      best = platform;
      bestScore = score;
    }
  }
  return best;
}
