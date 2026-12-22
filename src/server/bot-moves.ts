import type { PlayerInput } from '../shared/types.js';
import type { BotPlatform, BotView } from './bot-brain.js';
import { feetOf, halfBodyWidth, hasFloorBelow } from './bot-platforms.js';

const EXIT_CLEARANCE = 24;
const LANDING_INSET = 30;
const EDGE_INSET = 8;
const STEER_DEAD_ZONE = 8;
const JUMP_SPOT_RADIUS = 26;
const BRAKE_TICKS = 2;
const JUMP_HOLD_SPEED = -5.5;
const DOUBLE_JUMP_SPEED = 2;
const RETREAT_STEP = 40;
const BRAKE_CUSHION = 6;
const STOPPING_TICKS = 3;
const LEVEL_TOLERANCE = 30;
const MISS_HEIGHT = 30;

export interface BotGoal {
  x: number;
  y: number;
  stopDistance: number;
  retreatDistance: number;
}

export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function steerTo(view: BotView, goalX: number, input: PlayerInput): void {
  const body = view.self.body!;
  const offset = goalX - (body.position.x + body.velocity.x * BRAKE_TICKS);
  if (offset > STEER_DEAD_ZONE) input.right = true;
  else if (offset < -STEER_DEAD_ZONE) input.left = true;
}

// Onde o bot quer ficar para manter a distância normal do alvo.
function keepDistance(x: number, goal: BotGoal): number {
  const dx = goal.x - x;
  if (Math.abs(dx) > goal.stopDistance) return goal.x - Math.sign(dx) * goal.stopDistance;
  if (Math.abs(dx) < goal.retreatDistance) return x - (Math.sign(dx) || 1) * RETREAT_STEP;
  return x;
}

// Anda sem sair da faixa da plataforma que fica a `margin` de cada borda.
export function walkWithin(
  view: BotView,
  platform: BotPlatform,
  goal: BotGoal | null,
  margin: number,
  input: PlayerInput
): void {
  const body = view.self.body!;
  const x = body.position.x;
  const center = (platform.left + platform.right) / 2;
  const inset = margin + BRAKE_CUSHION;
  const low = Math.min(platform.left + inset, center);
  const high = Math.max(platform.right - inset, center);
  const goalX = clamp(goal ? keepDistance(x, goal) : x, low, high);

  // A inércia leva o bot além do limite: ele freia com o botão contrário antes.
  const stopX = x + body.velocity.x * STOPPING_TICKS;
  if (stopX < low && body.velocity.x < 0) input.right = true;
  else if (stopX > high && body.velocity.x > 0) input.left = true;
  else if (goalX !== x) steerTo(view, goalX, input);
}

// As plataformas são sólidas por baixo: o bot sobe por fora de uma das bordas.
function chooseExit(view: BotView, support: BotPlatform | null, target: BotPlatform): number {
  const x = view.self.body!.position.x;
  const outside = halfBodyWidth(view) + EXIT_CLEARANCE;
  const exits = [target.left - outside, target.right + outside];
  const onSupport = exits.filter((exit) => support && exit >= support.left && exit <= support.right);
  const options = onSupport.length > 0 ? onSupport : exits;
  return options.reduce((best, exit) => (Math.abs(exit - x) < Math.abs(best - x) ? exit : best));
}

// `from` é a plataforma de saída; no ar, é o último apoio.
export function jumpToPlatform(
  view: BotView,
  from: BotPlatform | null,
  isOnGround: boolean,
  target: BotPlatform,
  input: PlayerInput
): void {
  if (from && from.top - target.top <= LEVEL_TOLERANCE) crossToPlatform(view, from, isOnGround, target, input);
  else climbToPlatform(view, isOnGround ? from : null, target, input);
}

function climbToPlatform(view: BotView, support: BotPlatform | null, target: BotPlatform, input: PlayerInput): void {
  const x = view.self.body!.position.x;
  const isAbove = feetOf(view) <= target.top + 2;
  const goalX = isAbove ? landingX(x, target) : chooseExit(view, support, target);

  if (!support) {
    steerTo(view, goalX, input);
    // Embaixo da plataforma o pulo duplo só bate a cabeça.
    const isUnder = !isAbove && x > target.left - halfBodyWidth(view) && x < target.right + halfBodyWidth(view);
    input.jump = wantsAirJump(view, !hasFloorBelow(view) || (!isUnder && (!isAbove || goalX !== x)));
    return;
  }
  jumpFromSpot(view, support, goalX, input);
}

// No mesmo nível o bot pula da borda; para baixo, ele só anda até cair.
function crossToPlatform(
  view: BotView,
  from: BotPlatform,
  isOnGround: boolean,
  target: BotPlatform,
  input: PlayerInput
): void {
  const x = view.self.body!.position.x;
  const isDrop = target.top - from.top > LEVEL_TOLERANCE;
  const hasLeft = feetOf(view) > from.top + 2;
  const goalX = hasLeft ? landingX(x, target) : outsideX(view, from, target);

  if (isOnGround && !isDrop) {
    jumpFromSpot(view, from, goalX, input);
    return;
  }
  steerTo(view, goalX, input);
  if (isOnGround) return;
  const isOverTarget = x >= target.left && x <= target.right;
  input.jump = wantsAirJump(view, !isOverTarget && feetOf(view) > target.top - MISS_HEIGHT);
}

function landingX(x: number, target: BotPlatform): number {
  return clamp(x, target.left + LANDING_INSET, target.right - LANDING_INSET);
}

function jumpFromSpot(view: BotView, support: BotPlatform, goalX: number, input: PlayerInput): void {
  const x = view.self.body!.position.x;
  const jumpSpot = clamp(goalX, support.left + EDGE_INSET, support.right - EDGE_INSET);
  steerTo(view, jumpSpot, input);
  const isAtSpot = Math.abs(jumpSpot - x) <= JUMP_SPOT_RADIUS;
  input.jump = isAtSpot && !view.self.prevJumpHeld;
}

// A parte do alvo que sobra para fora da plataforma de saída.
function outsideX(view: BotView, from: BotPlatform, target: BotPlatform): number {
  const x = view.self.body!.position.x;
  const half = halfBodyWidth(view);
  const outside = half + EXIT_CLEARANCE;
  const sticksOutRight = target.right > from.right + half;
  const isCloserToRight = x > (from.left + from.right) / 2 || target.left >= from.left - half;
  if (sticksOutRight && isCloserToRight) return Math.max(from.right + outside, target.left + LANDING_INSET);
  return Math.min(from.left - outside, target.right - LANDING_INSET);
}

// Segura o botão na subida para o pulo ser inteiro e solta antes do pulo duplo.
export function wantsAirJump(view: BotView, needsHeight: boolean): boolean {
  const verticalSpeed = view.self.body!.velocity.y;
  if (view.self.prevJumpHeld) return verticalSpeed < JUMP_HOLD_SPEED;
  return needsHeight && view.self.jumpsLeft > 0 && verticalSpeed > DOUBLE_JUMP_SPEED;
}
