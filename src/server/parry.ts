import Matter from 'matter-js';
import { GAME_CONFIG } from '../shared/config.js';
import type { GameEvent } from '../shared/types.js';
import type { ServerPlayer, ServerProjectile } from './combat.js';

// A soma de passos fracionários deixa um resto que atrasaria o fim em um passo.
function countDownMs(remainingMs: number, dtMs: number): number {
  const left = remainingMs - dtMs;
  return Math.round(left) <= 0 ? 0 : left;
}

export function decayParryTimers(player: ServerPlayer, dtMs: number): void {
  player.parryWindowMs = countDownMs(player.parryWindowMs, dtMs);
  player.parryCooldownMs = countDownMs(player.parryCooldownMs, dtMs);
}

export function updateParryWindow(player: ServerPlayer, blockPressed: boolean): void {
  if (!player.blocking) {
    player.parryWindowMs = 0;
    return;
  }
  if (blockPressed && player.parryCooldownMs === 0) {
    player.parryWindowMs = GAME_CONFIG.PARRY_WINDOW_MS;
    player.parryCooldownMs = GAME_CONFIG.PARRY_COOLDOWN_MS;
  }
}

export function isParrying(player: ServerPlayer): boolean {
  return player.blocking && player.parryWindowMs > 0;
}

export function parryProjectile(
  projectile: ServerProjectile,
  parrier: ServerPlayer,
  shooter: ServerPlayer | null,
  events: GameEvent[]
): void {
  events.push({
    type: 'parry',
    x: projectile.x,
    y: projectile.y,
    playerId: parrier.id,
    attackerId: projectile.ownerId,
  });
  // A cobra atinge o próprio dono: mirar nele a faria seguir em frente.
  reflectVelocity(projectile, shooter === parrier ? null : shooter);
  projectile.ownerId = parrier.id;
  projectile.lifeMs = projectile.maxLifeMs;
}

function reflectVelocity(projectile: ServerProjectile, shooter: ServerPlayer | null): void {
  const speed = Math.hypot(projectile.vx, projectile.vy) * GAME_CONFIG.PARRY_REFLECT_SPEED_MULTIPLIER;
  let dirX = -projectile.vx;
  let dirY = -projectile.vy;
  if (shooter?.alive && shooter.body) {
    dirX = shooter.body.position.x - projectile.x;
    dirY = shooter.body.position.y - projectile.y;
  }
  const length = Math.hypot(dirX, dirY) || 1;
  projectile.vx = (dirX / length) * speed;
  projectile.vy = (dirY / length) * speed;
}

export function parryMelee(parrier: ServerPlayer, attacker: ServerPlayer, events: GameEvent[]): void {
  if (!parrier.body || !attacker.body) return;
  const away = Math.sign(attacker.body.position.x - parrier.body.position.x) || -attacker.facing;

  attacker.stunTimer = GAME_CONFIG.PARRY_STUN_SEC;
  attacker.chargeLevel = 0;
  attacker.blocking = false;
  Matter.Body.setVelocity(attacker.body, {
    x: away * GAME_CONFIG.PARRY_PUSHBACK,
    y: attacker.body.velocity.y,
  });

  events.push({
    type: 'parry',
    x: parrier.body.position.x,
    y: parrier.body.position.y - 6,
    playerId: parrier.id,
    attackerId: attacker.id,
  });
}
