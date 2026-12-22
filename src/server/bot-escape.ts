import type { PlayerInput } from '../shared/types.js';
import type { BotPlatform, BotView } from './bot-brain.js';
import { jumpToPlatform, walkWithin, wantsAirJump, type BotGoal } from './bot-moves.js';
import {
  canReach,
  feetOf,
  findHigherPlatform,
  findNearestSafePlatform,
  findPlatformUnder,
  findSupport,
  isDanger,
  isSafePlatform,
} from './bot-platforms.js';

const SAFE_EDGE_DISTANCE = 60;
const ATTACK_EDGE_DISTANCE = 8;

export interface EscapeMemory {
  supportId: string | null;
  targetId: string | null;
  isEscaping: boolean;
}

export function createEscapeMemory(): EscapeMemory {
  return { supportId: null, targetId: null, isEscaping: false };
}

// A lava só sobe: o alerta vale até o fim da rodada, em perigo ou em estado seguro.
export function isLavaAlert(view: BotView, memory: EscapeMemory): boolean {
  memory.isEscaping ||= isDanger(view);
  return memory.isEscaping;
}

// `goals` vem em ordem de preferência; o último é o inimigo.
export function escapeLava(
  view: BotView,
  memory: EscapeMemory,
  goals: BotGoal[],
  enemyGoal: BotGoal | null,
  input: PlayerInput
): void {
  input.left = false;
  input.right = false;
  input.jump = false;

  const support = findSupport(view);
  let walkGoal = enemyGoal;
  if (support) {
    memory.supportId = support.id;
    const fight = isDanger(view) ? null : findFightGoal(view, support, goals);
    const next = isDanger(view) ? findHigherPlatform(view, support) : (fight?.platform ?? null);
    memory.targetId = next?.id ?? null;
    if (fight?.platform.id === support.id) walkGoal = fight.goal;
  }
  if (!support && !isDanger(view)) leaveFallenSupport(view, memory);
  let target = view.platforms.find((p) => p.id === memory.targetId) ?? null;
  if (!target && !support && isDanger(view)) {
    target = findHigherPlatform(view, null);
    memory.targetId = target?.id ?? null;
  }

  // No ar não há apoio: o bot golpeado volta à plataforma de onde saiu.
  if (!target || target.id === (support?.id ?? memory.supportId)) {
    holdPlatform(view, memory, walkGoal, input);
    return;
  }
  const from = support ?? view.platforms.find((p) => p.id === memory.supportId) ?? null;
  jumpToPlatform(view, from, support !== null, target, input);
}

function leaveFallenSupport(view: BotView, memory: EscapeMemory): void {
  if (memory.supportId === null || view.platforms.some((p) => p.id === memory.supportId)) return;
  memory.supportId = null;
  memory.targetId = findNearestSafePlatform(view)?.id ?? null;
}

// A primeira meta que está no apoio ou em plataforma segura e ao alcance.
function findFightGoal(view: BotView, support: BotPlatform, goals: BotGoal[]) {
  for (const goal of goals) {
    const platform = findPlatformUnder(view, goal);
    if (!platform) continue;
    const isHere = platform.id === support.id;
    if (isHere || (isSafePlatform(view, platform) && canReach(view, support, platform))) return { goal, platform };
  }
  return null;
}

function holdPlatform(view: BotView, memory: EscapeMemory, goal: BotGoal | null, input: PlayerInput): void {
  const platform = view.platforms.find((p) => p.id === memory.supportId);
  if (!platform) {
    input.jump = wantsAirJump(view, true);
    return;
  }
  // A margem menor só vale para atacar quem está na mesma plataforma, fora do perigo.
  const isShared = goal !== null && findPlatformUnder(view, goal)?.id === platform.id;
  const margin = isShared && !isDanger(view) ? ATTACK_EDGE_DISTANCE : SAFE_EDGE_DISTANCE;
  walkWithin(view, platform, goal, margin, input);
  if (!view.self.grounded) {
    const x = view.self.body!.position.x;
    const isOutside = x < platform.left || x > platform.right;
    input.jump = wantsAirJump(view, isOutside || feetOf(view) > platform.top);
  }
}
