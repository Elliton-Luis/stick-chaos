import { describe, it, expect, beforeEach, afterEach, vi, type MockInstance } from 'vitest';
import Matter from 'matter-js';
import type { GameRoom } from '../src/server/game.js';
import type { ServerProjectile } from '../src/server/combat.js';
import type { GameEvent, RoundModifierId, WeaponId } from '../src/shared/types.js';
import { advance, inputOf, internals, place, seeded, start, type Point } from './bot-arena.js';

const HALF_BODY = 29;
const SKY_Y = 100; // acima de todas as plataformas do mapa 'classic'
const NEVER = 0.9; // sorteio fixo: não defende, não ataca, não dá pulo aleatório

let random: MockInstance<() => number>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(1_000_000);
  random = vi.spyOn(Math, 'random').mockReturnValue(NEVER);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function removePickups(room: GameRoom) {
  const inner = internals(room);
  for (const id of inner.pickups.keys()) inner.physics.removePickupBody(id);
  inner.pickups.clear();
  inner.weaponDropTimerMs = Number.MAX_SAFE_INTEGER;
}


// ---------- Defesa ----------

const ENEMY_FAR = { x: 100, y: SKY_Y };
const BOT_SPOT = { x: 640, y: SKY_Y };
let projectileId = 0;

function shot(changes: Partial<ServerProjectile> = {}): ServerProjectile {
  return {
    id: `test_${++projectileId}`, ownerId: 'p1', weapon: 'pistol',
    x: 563, y: SKY_Y, vx: 10, vy: 0, damage: 19, knockback: 5.5, radius: 4,
    lifeMs: 1800, maxLifeMs: 1800, isRocket: false, isBlackhole: false, isBanana: false,
    isFlame: false, isSnake: false, isFreeze: false, isGrenade: false, isSaw: false,
    bouncesLeft: 0, suctionRadius: 0, isThrownWeapon: false, rotation: 0, spin: 0,
    gravityScale: 0, ...changes,
  };
}

function duel(botCount = 1) {
  const arena = start('classic', botCount);
  removePickups(arena.room);
  return arena;
}

// Um passo com os jogadores parados e o tiro (se houver) sempre no mesmo ponto.
function hold(room: GameRoom, projectile: ServerProjectile | ServerProjectile[] | null, ms = 10, enemy: Point = ENEMY_FAR) {
  place(room, 'p1', enemy);
  for (const p of room.players.values()) {
    if (!p.isBot) continue;
    p.hp = 100; // os tiros repetidos não podem matar o bot no meio do teste
    place(room, p.id, BOT_SPOT);
  }
  internals(room).combat.projectiles = [projectile ?? []].flat().map((p) => ({ ...p }));
  internals(room).playingElapsedMs = 0; // testes longos não podem chegar à morte súbita
  advance(room, ms);
}

describe('Bot: ameaça (comp. 10, 11 e 15)', () => {
  // Borda esquerda do corpo, já com o raio do tiro: x = 623.
  it.each([
    { name: 'tiro a 100 ms do corpo', projectile: { x: 563 }, defends: true },
    { name: 'tiro a mais de 110 ms do corpo', projectile: { x: 533 }, defends: false },
    { name: 'tiro que se afasta', projectile: { x: 600, vx: -10 }, defends: false },
    { name: 'tiro que passa longe', projectile: { y: SKY_Y - 100 }, defends: false },
    { name: 'tiro do próprio bot', projectile: { ownerId: 'self' }, defends: false },
  ])('comp. 10: $name, defende = $defends', ({ projectile, defends }) => {
    const { room, bot } = duel();
    random.mockReturnValue(0);
    const owner = 'ownerId' in projectile ? { ownerId: bot.id } : {};

    hold(room, shot({ ...projectile, ...owner }));

    expect(inputOf(room, bot.id).block).toBe(defends);
  });

  it.each([
    { name: 'carga 0.8 ao alcance', charge: 0.8, x: 600, defends: true },
    { name: 'carga 0.5 ao alcance', charge: 0.5, x: 600, defends: false },
    { name: 'carga 0.8 fora do alcance', charge: 0.8, x: 300, defends: false },
  ])('comp. 11: martelo com $name, defende = $defends', ({ charge, x, defends }) => {
    const { room, bot } = duel();
    random.mockReturnValue(0);
    Object.assign(room.players.get('p1')!, { weapon: 'hammer', ammo: 8, chargeLevel: charge });

    hold(room, null, 10, { x, y: SKY_Y });

    expect(inputOf(room, bot.id).block).toBe(defends);
  });

  it('comp. 15: sem ameaça, o bot não defende', () => {
    const { room, bot } = duel();
    random.mockReturnValue(0);
    let blocked = 0;

    for (let i = 0; i < 60; i++) {
      hold(room, null);
      blocked += Number(inputOf(room, bot.id).block);
    }

    expect(blocked).toBe(0);
  });
});

describe('Bot: decisão e botão (comp. 12, 13 e 14)', () => {
  it.each([
    { roll: 0.34, defends: true },
    { roll: 0.36, defends: false },
  ])('comp. 12: com sorteio $roll, defende = $defends', ({ roll, defends }) => {
    const { room, bot } = duel();
    random.mockReturnValue(roll);

    hold(room, shot());

    expect(inputOf(room, bot.id).block).toBe(defends);
  });

  it('comp. 12: em 200 ameaças com semente fixa, defende perto de 35%', () => {
    random.mockImplementation(seeded(7));
    const { room, bot } = duel();
    let defended = 0;

    for (let i = 0; i < 200; i++) {
      hold(room, shot());
      defended += Number(inputOf(room, bot.id).block);
      for (let step = 0; step < 50; step++) hold(room, null); // mais de 400 ms
    }

    expect(defended / 200).toBeGreaterThan(0.25);
    expect(defended / 200).toBeLessThan(0.45);
  });

  it('comp. 12: a recusa não se repete para a mesma ameaça', () => {
    const { room, bot } = duel();
    const projectile = shot();
    hold(room, projectile);
    random.mockReturnValue(0);
    let blocked = 0;

    for (let i = 0; i < 30; i++) {
      hold(room, projectile);
      blocked += Number(inputOf(room, bot.id).block);
    }

    expect(blocked).toBe(0);
  });

  it('comp. 13: segura o botão por 250 ms e solta', () => {
    const { room, bot } = duel();
    const projectile = shot();
    random.mockReturnValue(0);
    const held: boolean[] = [];

    for (let i = 0; i < 60; i++) {
      hold(room, projectile);
      held.push(inputOf(room, bot.id).block);
      random.mockReturnValue(NEVER);
    }

    expect(held.slice(0, 23).every(Boolean)).toBe(true);
    expect(held.slice(28).some(Boolean)).toBe(false);
  });

  it('comp. 12: uma ameaça nova tem uma decisão nova', () => {
    const { room, bot } = duel();
    hold(room, shot());
    for (let i = 0; i < 45; i++) hold(room, null);
    random.mockReturnValue(0);

    hold(room, shot());

    expect(inputOf(room, bot.id).block).toBe(true);
  });

  it('comp. 13 e Nunca: apara o tiro real pela janela e pela stamina normais', () => {
    const { room, bot } = duel();
    random.mockReturnValue(0);
    place(room, 'p1', ENEMY_FAR);
    internals(room).combat.projectiles = [shot()];
    const events: GameEvent[] = [];
    let widestWindow = 0;

    for (let i = 0; i < 10; i++) {
      place(room, bot.id, BOT_SPOT);
      advance(room);
      widestWindow = Math.max(widestWindow, bot.parryWindowMs);
      events.push(...room.getSnapshot().events);
    }

    expect(events.filter((e) => e.type === 'parry')).toMatchObject([{ playerId: bot.id }]);
    expect(bot.hp).toBe(100);
    expect(widestWindow).toBeLessThanOrEqual(160);
    expect(bot.blockStamina).toBeLessThan(100);
  });

  it.each(['frozenTimer', 'stunTimer'] as const)('comp. 14: com %s, não decide defesa', (status) => {
    const { room, bot } = duel();
    const projectile = shot();
    bot[status] = 1;
    random.mockReturnValue(0);
    hold(room, projectile);
    const during = inputOf(room, bot.id).block;
    bot[status] = 0;

    hold(room, projectile);

    expect(during).toBe(false);
    // Se tivesse decidido durante o efeito, a ameaça já estaria gasta ou o botão já estaria apertado.
    expect(inputOf(room, bot.id).block).toBe(true);
  });

  it('Nunca: a decisão de um bot não gasta a decisão do outro', () => {
    const { room, bots } = duel(2);
    random.mockReturnValue(0);

    hold(room, shot());

    expect(bots.map((b) => inputOf(room, b.id).block)).toEqual([true, true]);
  });

  it('decisão: a memória do bot zera na rodada nova', () => {
    const { room, bot } = duel();
    const projectile = shot();
    hold(room, projectile);
    room.players.get('p1')!.hp = 0;
    advance(room);
    while (room.phase !== 'playing') advance(room, 100);
    removePickups(room);
    random.mockReturnValue(0);

    hold(room, projectile);

    expect(inputOf(room, bot.id).block).toBe(true);
  });
});

describe('Bot: uma decisão por ataque (comp. 24 a 26)', () => {
  const idle = (room: GameRoom, steps: number) => {
    for (let i = 0; i < steps; i++) hold(room, null);
  };

  it.each([
    { gap: 380, defends: false },
    { gap: 420, defends: true },
  ])('comp. 24: recusa e, $gap ms depois, outro tiro do mesmo inimigo: defende = $defends', ({ gap, defends }) => {
    const { room, bot } = duel();
    hold(room, shot());
    idle(room, gap / 10 - 1);
    random.mockReturnValue(0);

    hold(room, shot());

    expect(inputOf(room, bot.id).block).toBe(defends);
  });

  it('comp. 24: o tiro de outro inimigo tem decisão própria', () => {
    const { room, bots } = duel(2);
    hold(room, shot());
    idle(room, 9);
    random.mockReturnValue(0);

    hold(room, shot({ ownerId: bots[1].id }));

    expect(inputOf(room, bots[0].id).block).toBe(true);
  });

  it.each([
    { name: '5 balins juntos', volleys: () => [Array.from({ length: 5 }, () => shot())] },
    { name: 'rajada de 5 tiros em 50 ms', volleys: () => Array.from({ length: 5 }, () => [shot()]) },
  ])('comp. 25: contra $name, defende perto de 35% dos ataques', ({ volleys }) => {
    random.mockImplementation(seeded(11));
    const { room, bot } = duel();
    let defended = 0;

    for (let attack = 0; attack < 200; attack++) {
      let blocked = false;
      for (const volley of volleys()) {
        hold(room, volley);
        blocked ||= inputOf(room, bot.id).block;
      }
      defended += Number(blocked);
      idle(room, 50);
    }

    expect(defended / 200).toBeGreaterThan(0.25);
    expect(defended / 200).toBeLessThan(0.45);
  });

  // Martelo carregado por `threatSteps` passos de 10 ms; devolve o botão em cada passo.
  function hammerThreat(threatSteps: number) {
    const { room, bot } = duel();
    random.mockReturnValue(0);
    const enemy = room.players.get('p1')!;
    const held: boolean[] = [];
    for (let i = 0; i < 150; i++) {
      Object.assign(enemy, { weapon: 'hammer', ammo: 8, chargeLevel: i < threatSteps ? 0.8 : 0 });
      hold(room, null, 10, { x: 600, y: SKY_Y });
      held.push(inputOf(room, bot.id).block);
      random.mockReturnValue(NEVER);
    }
    return held;
  }

  it('comp. 26: segura enquanto o martelo ameaça e por mais 250 ms', () => {
    const held = hammerThreat(60);

    expect(held.slice(0, 83).every(Boolean)).toBe(true);
    expect(held.slice(87).some(Boolean)).toBe(false);
  });

  it('comp. 26: o botão fica apertado no máximo 1200 ms', () => {
    const held = hammerThreat(150);

    expect(held.slice(0, 118).every(Boolean)).toBe(true);
    expect(held.slice(122).some(Boolean)).toBe(false);
  });
});

// ---------- Fuga da lava ----------

// Deixa só as plataformas pedidas; as outras ficam caídas, sem colisão.
function keepPlatforms(room: GameRoom, ids: string[]) {
  for (const [id, plat] of internals(room).physics.platforms) {
    if (ids.includes(id)) continue;
    plat.collapsed = true;
    plat.collapseTimer = Number.MAX_SAFE_INTEGER;
    plat.body.collisionFilter.mask = 0;
  }
}

function isStandingOn(room: GameRoom, id: string, platformId: string, half = HALF_BODY) {
  const player = room.players.get(id)!;
  const platform = internals(room).physics.platforms.get(platformId);
  if (!player.body || !platform) return false; // o bot morreu ou a rodada mudou de mapa
  const { bounds } = platform.body;
  const { x, y } = player.body!.position;
  return player.grounded && x >= bounds.min.x && x <= bounds.max.x && Math.abs(y + half - bounds.min.y) < 4;
}

// Roda com o adversário parado e a lava fixa; devolve o que o bot fez.
function escape(room: GameRoom, botId: string, enemy: Point, lavaY: number, target: string, steps: number) {
  const seen = { reached: false, jumps: 0, usedBothJumps: false, attacks: 0 };
  for (let i = 0; i < steps; i++) {
    place(room, 'p1', enemy);
    room.players.get('p1')!.hp = 100;
    internals(room).lavaY = lavaY;
    advance(room);
    const events = room.getSnapshot().events;
    seen.jumps += events.filter((e) => e.type === 'jump' && e.playerId === botId).length;
    seen.attacks += events.filter((e) => e.type === 'melee' && e.playerId === botId).length;
    seen.usedBothJumps ||= room.players.get(botId)!.jumpsLeft === 0;
    seen.reached ||= isStandingOn(room, botId, target);
  }
  return seen;
}

const C_MAIN_SPOT = { x: 640, y: 547 };

describe('Bot: fuga da lava (comp. 1 a 6)', () => {
  it.each([
    { name: 'a 169 px', distance: 169, leaves: true },
    { name: 'a 171 px', distance: 171, leaves: false },
    { name: 'sem lava', distance: null, leaves: false },
  ])('comp. 1: lava $name dos pés, o bot sai do lugar = $leaves', ({ distance, leaves }) => {
    const { room, bot } = start();
    removePickups(room);
    place(room, bot.id, C_MAIN_SPOT);
    for (let i = 0; i < 20; i++) {
      place(room, 'p1', { x: 670, y: 547 });
      advance(room);
    }
    room.getSnapshot();
    let left = false;

    for (let i = 0; i < 90; i++) {
      place(room, 'p1', { x: bot.body!.position.x + 30, y: bot.body!.position.y });
      internals(room).lavaY = distance === null ? null : bot.body!.position.y + HALF_BODY + distance;
      advance(room);
      const jumped = room.getSnapshot().events.some((e) => e.type === 'jump' && e.playerId === bot.id);
      left ||= jumped || Math.abs(bot.body!.position.x - 640) > 20;
    }

    expect(left).toBe(leaves);
  });

  it.each([
    { target: 'c_right_low', enemy: { x: 150, y: 547 }, pickup: { x: 450, y: 540 } },
    { target: 'c_left_low', enemy: { x: 1130, y: 547 }, pickup: { x: 830, y: 540 } },
  ])('comp. 2 e 5: sobe na $target, a única de pé, apesar da arma e do inimigo do outro lado', ({ target, enemy, pickup }) => {
    const { room, bot } = start();
    removePickups(room);
    keepPlatforms(room, ['c_main', target]);
    place(room, bot.id, C_MAIN_SPOT);
    internals(room).spawnSpecificWeapon('pistol', 12, pickup.x, pickup.y);

    const seen = escape(room, bot.id, enemy, 726, target, 360);

    expect(seen.reached).toBe(true);
  });

  it('comp. 3: embaixo da plataforma escolhida, sai pelo lado e sobe', () => {
    const { room, bot } = start('ice');
    removePickups(room);
    keepPlatforms(room, ['i_main', 'i_mid']);
    place(room, bot.id, { x: 640, y: 542 });

    const seen = escape(room, bot.id, { x: 640, y: 100 }, 721, 'i_mid', 480);

    expect(seen.reached).toBe(true);
  });

  it('comp. 4: solta o botão entre os pulos e usa o pulo duplo', () => {
    const { room, bot } = start();
    removePickups(room);
    keepPlatforms(room, ['c_main', 'c_right_mid']); // 212 px de altura: um pulo não basta
    place(room, bot.id, C_MAIN_SPOT);

    const seen = escape(room, bot.id, { x: 150, y: 100 }, 726, 'c_right_mid', 480);

    expect(seen.jumps).toBeGreaterThanOrEqual(2);
    expect(seen.usedBothJumps).toBe(true);
    expect(seen.reached).toBe(true);
  });

  it('comp. 5: em alerta, o bot ainda ataca o inimigo colado', () => {
    const { room, bot } = start();
    removePickups(room);
    keepPlatforms(room, ['c_main']);
    place(room, bot.id, C_MAIN_SPOT);
    random.mockReturnValue(0.1);

    const seen = escape(room, bot.id, { x: 672, y: 547 }, 726, 'c_main', 30);

    expect(seen.attacks).toBeGreaterThan(0);
  });

  it('comp. 6: sem plataforma alcançável, fica na atual e longe das bordas', () => {
    const { room, bot } = start();
    removePickups(room);
    keepPlatforms(room, ['c_main']); // c_main vai de x=380 a x=900
    place(room, bot.id, { x: 400, y: 547 });
    const enemy = { x: 150, y: 547 };
    escape(room, bot.id, enemy, 726, 'c_main', 180);

    for (let i = 0; i < 60; i++) {
      escape(room, bot.id, enemy, 726, 'c_main', 1);
      expect(bot.alive).toBe(true);
      expect(bot.body!.position.x).toBeGreaterThan(440);
      expect(bot.body!.position.x).toBeLessThan(840);
    }
  });
});

// Deixa o bot no chão, dá um único passo em perigo e o devolve ao mesmo lugar.
function alertOnce(room: GameRoom, botId: string, spot: Point, enemy: Point) {
  const step = (lavaY: number | null) => {
    place(room, botId, spot);
    place(room, 'p1', enemy);
    internals(room).lavaY = lavaY;
    advance(room);
  };
  for (let i = 0; i < 10; i++) step(null);
  step(spot.y + HALF_BODY + 150);
  place(room, botId, spot);
  room.getSnapshot();
}

// Roda com a lava fixa e devolve o caminho do bot.
function walk(room: GameRoom, botId: string, enemy: Point, lavaY: number, steps: number) {
  const path: Point[] = [];
  for (let i = 0; i < steps; i++) {
    place(room, 'p1', enemy);
    room.players.get('p1')!.hp = 100;
    internals(room).lavaY = lavaY;
    advance(room);
    const bot = room.players.get(botId)!;
    expect(bot.alive).toBe(true);
    path.push({ x: bot.body!.position.x, y: bot.body!.position.y });
  }
  return path;
}

function arenaWith(platforms: string[], map: 'classic' | 'bridge' = 'classic') {
  const arena = start(map);
  removePickups(arena.room);
  keepPlatforms(arena.room, platforms);
  return arena;
}

const LEFT_IN_AIR = { x: 150, y: 547 };

describe('Bot: alerta em estado seguro (comp. 18, 20, 21 e 22)', () => {
  it.each([
    { name: 'depois do perigo, fica na plataforma', alerted: true, leaves: false },
    { name: 'sem ter passado por perigo, sai dela', alerted: false, leaves: true },
  ])('comp. 18 e 21: com a lava a 300 px, $name', ({ alerted, leaves }) => {
    const { room, bot } = arenaWith(['c_main']); // c_main vai de x=380 a x=900
    if (alerted) alertOnce(room, bot.id, C_MAIN_SPOT, LEFT_IN_AIR);
    else place(room, bot.id, C_MAIN_SPOT);
    let smallestX = C_MAIN_SPOT.x;

    for (let i = 0; i < 90 && smallestX >= 440; i++) {
      place(room, 'p1', LEFT_IN_AIR);
      internals(room).lavaY = 876;
      advance(room);
      smallestX = Math.min(smallestX, bot.body!.position.x);
    }

    expect(smallestX < 440).toBe(leaves);
  });

  it('comp. 18: o alerta acaba na rodada nova', () => {
    const { room, bot } = arenaWith(['c_main']);
    alertOnce(room, bot.id, C_MAIN_SPOT, LEFT_IN_AIR);
    room.currentMap = 'conveyor'; // a rodada seguinte volta para o 'classic'
    room.players.get('p1')!.hp = 0;
    advance(room);
    while (room.phase !== 'playing') advance(room, 100);
    removePickups(room);
    keepPlatforms(room, ['c_main']);
    place(room, bot.id, C_MAIN_SPOT);
    let left = false;

    for (let i = 0; i < 90 && !left; i++) {
      place(room, 'p1', LEFT_IN_AIR);
      internals(room).lavaY = 876;
      advance(room);
      left = bot.body!.position.x < 440;
    }

    expect(left).toBe(true);
  });

  it('comp. 20 e 21: não desce para plataforma insegura e anda até a margem', () => {
    const { room, bot } = arenaWith(['c_right_mid', 'c_right_low']); // c_right_mid: x de 785 a 995
    const spot = { x: 850, y: 335 };
    const enemyBelow = { x: 1070, y: 459 };
    alertOnce(room, bot.id, spot, enemyBelow);

    const path = walk(room, bot.id, enemyBelow, 564, 120); // c_right_low fica a 76 px da lava

    expect(Math.max(...path.map((p) => p.y))).toBeLessThan(340);
    expect(Math.max(...path.map((p) => p.x))).toBeLessThanOrEqual(936);
    expect(path.at(-1)!.x).toBeGreaterThan(900);
  });

  it.each([
    { level: 'abaixo', map: 'classic' as const, from: 'c_right_mid', to: 'c_right_low', spot: { x: 890, y: 335 }, enemy: { x: 1070, y: 459 }, lavaY: 688 },
    { level: 'acima', map: 'classic' as const, from: 'c_right_low', to: 'c_right_mid', spot: { x: 1070, y: 459 }, enemy: { x: 890, y: 335 }, lavaY: 688 },
    { level: 'no mesmo nível', map: 'bridge' as const, from: 'b_up_l', to: 'b_up_c', spot: { x: 380, y: 271 }, enemy: { x: 640, y: 251 }, lavaY: 500 },
  ])('comp. 20: vai até o inimigo em plataforma segura $level', ({ map, from, to, spot, enemy, lavaY }) => {
    const { room, bot } = arenaWith([from, to], map);
    alertOnce(room, bot.id, spot, enemy);

    const seen = escape(room, bot.id, enemy, lavaY, to, 360);

    expect(seen.reached).toBe(true);
  });

  it('comp. 20: vai até a arma em plataforma segura', () => {
    const { room, bot } = arenaWith(['c_right_mid', 'c_right_low']);
    const spot = { x: 890, y: 335 };
    const enemyInSky = { x: 640, y: SKY_Y };
    alertOnce(room, bot.id, spot, enemyInSky);
    internals(room).spawnSpecificWeapon('pistol', 12, 1000, 474);

    escape(room, bot.id, enemyInSky, 688, 'c_right_low', 240);

    expect(bot.weapon).toBe('pistol');
  });

  it('comp. 22: chega ao inimigo na margem da mesma plataforma, sem passar da borda', () => {
    const { room, bot } = arenaWith(['c_main']);
    const spot = { x: 700, y: 547 };
    const enemyNearEdge = { x: 892, y: 547 };
    alertOnce(room, bot.id, spot, enemyNearEdge);

    const path = walk(room, bot.id, enemyNearEdge, 776, 120);

    expect(Math.max(...path.map((p) => p.x))).toBeGreaterThan(850);
    expect(Math.max(...path.map((p) => p.x))).toBeLessThanOrEqual(900);
  });

  it.each([0, 1])('comp. 28 e Nunca: o alerta do bot %i não passa para o outro', (alertedIndex) => {
    const { room, bots } = start('classic', 2);
    removePickups(room);
    keepPlatforms(room, ['c_main', 'c_right_mid']); // c_right_mid: x de 785 a 995
    const alerted = bots[alertedIndex];
    const calm = bots[1 - alertedIndex];
    const calmSpot = { x: 890, y: 335 };
    // Sem plataforma embaixo do inimigo: um bot em alerta não vai atrás dele.
    const enemyOverVoid = { x: 1150, y: 335 };
    const holdBoth = (lavaY: number) => {
      place(room, alerted.id, C_MAIN_SPOT);
      place(room, calm.id, calmSpot);
      place(room, 'p1', enemyOverVoid);
      internals(room).lavaY = lavaY;
      advance(room);
    };
    for (let i = 0; i < 10; i++) holdBoth(2000);
    holdBoth(726); // perigo só para quem está na c_main
    place(room, calm.id, calmSpot);
    let left = false;

    for (let i = 0; i < 60 && !left; i++) {
      place(room, alerted.id, C_MAIN_SPOT);
      place(room, 'p1', enemyOverVoid);
      internals(room).lavaY = 876;
      advance(room);
      left = calm.body!.position.x > 960;
    }

    expect(left).toBe(true);
  });
});

// ---------- Segunda revisão ----------

// Rodada nova no 'classic' com o sorteio da regra dos gigantes.
function giantArena() {
  const arena = start('classic');
  const { room, bot } = arena;
  room.currentMap = 'conveyor'; // a rodada seguinte volta para o 'classic'
  room.players.get('p1')!.hp = 0;
  advance(room);
  random.mockReturnValueOnce(0).mockReturnValueOnce(0.99);
  while (room.phase !== 'playing') advance(room, 100);
  removePickups(room);
  expect(bot.body!.area).toBeCloseTo(26 * 58 * 1.5 * 1.5, -2);
  return arena;
}

describe('Bot: volta à plataforma de apoio (comp. 29 e 30)', () => {
  it.each([
    { size: 'normal', half: HALF_BODY, arena: () => arenaWith(['c_main', 'c_right_mid']) },
    { size: 'gigante', half: HALF_BODY * 1.5, arena: giantArena },
  ])('comp. 29: o bot $size jogado para cima volta a pousar na c_right_mid', ({ half, arena }) => {
    const { room, bot } = arena();
    const spot = { x: 860, y: 364 - half };
    const enemy = { x: 935, y: 364 - half };
    const step = (lavaY: number | null) => {
      place(room, 'p1', enemy);
      room.players.get('p1')!.hp = 100;
      internals(room).lavaY = lavaY;
      advance(room);
    };
    for (let i = 0; i < 10; i++) {
      place(room, bot.id, spot);
      step(null);
    }
    place(room, bot.id, spot);
    step(364 + 150); // um passo em perigo liga o alerta
    place(room, bot.id, spot);
    for (let i = 0; i < 10; i++) step(614);
    Matter.Body.setVelocity(bot.body!, { x: 0, y: -9 });
    let lowestFeet = 0;

    for (let i = 0; i < 120; i++) {
      step(614);
      expect(bot.alive).toBe(true);
      lowestFeet = Math.max(lowestFeet, bot.body!.position.y + half);
    }

    expect(lowestFeet).toBeLessThan(368);
    expect(isStandingOn(room, bot.id, 'c_right_mid', half)).toBe(true);
  });

  it('comp. 30: a plataforma cai e o bot vai até a outra, com pulo duplo só na descida', () => {
    const { room, bot } = arenaWith(['c_left_mid', 'c_right_mid']); // vão de 290 px, mesma altura
    const spot = { x: 890, y: 335 };
    const enemy = { x: 1150, y: 100 };
    alertOnce(room, bot.id, spot, enemy);
    walk(room, bot.id, enemy, 614, 10);
    keepPlatforms(room, ['c_left_mid']);
    room.getSnapshot();
    const jumpSpeeds: number[] = [];
    let reached = false;

    for (let i = 0; i < 180 && !reached; i++) {
      const speedBefore = bot.body?.velocity.y ?? 0;
      place(room, 'p1', enemy);
      internals(room).lavaY = 614;
      advance(room);
      const jumped = room.getSnapshot().events.some((e) => e.type === 'jump' && e.playerId === bot.id);
      if (jumped) jumpSpeeds.push(speedBefore);
      reached = isStandingOn(room, bot.id, 'c_left_mid');
    }

    expect(reached).toBe(true);
    expect(jumpSpeeds.length).toBeGreaterThan(0);
    expect(Math.min(...jumpSpeeds)).toBeGreaterThan(-0.5);
  });
});

describe('Bot: queda em perigo (comp. 33)', () => {
  it('comp. 33: em queda, aperta para a única plataforma mais alta, a mais de 260 px', () => {
    const { room, bot } = arenaWith(['c_left_mid']); // x de 285 a 495, topo em 364
    const enemyOnTheOtherSide = { x: 1150, y: 431 };
    place(room, bot.id, { x: 800, y: 431 }); // pés em 460, no ar, a 305 px na horizontal
    Matter.Body.setVelocity(bot.body!, { x: 0, y: 2 });
    let pressedLeft = 0;

    for (let i = 0; i < 20; i++) {
      place(room, 'p1', enemyOnTheOtherSide);
      internals(room).lavaY = 610; // pés a 150 px da lava
      advance(room);
      pressedLeft += Number(inputOf(room, bot.id).left && !inputOf(room, bot.id).right);
    }

    expect(pressedLeft).toBe(20);
    expect(bot.body!.position.x).toBeLessThan(700);
  });
});

describe('Bot: defesa e efeitos (comp. 31 e 32)', () => {
  // Um passo com o efeito ligado e sem ameaça.
  function suffer(room: GameRoom, botId: string, status: 'frozenTimer' | 'stunTimer') {
    const bot = room.players.get(botId)!;
    bot[status] = 1;
    hold(room, null);
    bot[status] = 0;
  }

  it.each(['frozenTimer', 'stunTimer'] as const)('comp. 31: %s apaga o bloqueio em andamento', (status) => {
    const { room, bot } = duel();
    random.mockReturnValue(0);
    hold(room, shot());
    random.mockReturnValue(NEVER);

    suffer(room, bot.id, status);
    hold(room, null);

    expect(inputOf(room, bot.id).block).toBe(false);
  });

  it.each(['frozenTimer', 'stunTimer'] as const)('comp. 31: depois de %s, a ameaça tem decisão nova', (status) => {
    const { room, bot } = duel();
    hold(room, shot());

    suffer(room, bot.id, status);
    random.mockReturnValue(0);
    hold(room, shot());

    expect(inputOf(room, bot.id).block).toBe(true);
  });

  it('comp. 32: tiros que compartilham a decisão não reiniciam os 250 ms', () => {
    const { room, bot } = duel();
    random.mockReturnValue(0);
    const held: boolean[] = [];

    for (let i = 0; i < 39; i++) {
      hold(room, shot());
      held.push(inputOf(room, bot.id).block);
      random.mockReturnValue(NEVER);
    }

    expect(held.slice(0, 23).every(Boolean)).toBe(true);
    expect(held.slice(28).some(Boolean)).toBe(false);
  });
});

describe('Bot: mira (Nunca)', () => {
  it('Nunca: no mesmo ponto que o inimigo, a mira não vira NaN', () => {
    const { room, bot } = duel();

    hold(room, null, 10, BOT_SPOT);

    expect(Number.isFinite(inputOf(room, bot.id).aimAngle)).toBe(true);
  });
});

// ---------- O que não muda ----------

describe('Bot: comportamento normal (comp. 16 e 17)', () => {
  // Um passo com bot e inimigo parados no ar, a uma distância horizontal dada.
  function face(dx: number, weapon: WeaponId = 'fists', ammo = -1, modifier: RoundModifierId | null = null) {
    const { room, bot } = duel();
    internals(room).modifier = modifier;
    Object.assign(bot, { weapon, ammo });
    random.mockReturnValue(0.1);
    hold(room, null, 10, { x: BOT_SPOT.x + dx, y: SKY_Y });
    return { room, bot, input: inputOf(room, bot.id) };
  }

  it.each([
    { name: 'sem arma, longe, aproxima', dx: 300, weapon: 'fists' as const, left: false, right: true },
    { name: 'com pistola, a 150 px, fica', dx: 150, weapon: 'pistol' as const, left: false, right: false },
    { name: 'com pistola, a 60 px, recua', dx: 60, weapon: 'pistol' as const, left: true, right: false },
  ])('comp. 16: $name', ({ dx, weapon, left, right }) => {
    const { input } = face(dx, weapon, weapon === 'fists' ? -1 : 12);

    expect({ left: input.left, right: input.right }).toEqual({ left, right });
  });

  it('comp. 16: mira no inimigo com erro de até 0.08', () => {
    const { input } = face(300);

    expect(Math.abs(input.aimAngle)).toBeLessThanOrEqual(0.08);
  });

  it('comp. 16: arremessa a arma vazia', () => {
    const { input } = face(300, 'pistol', 0);

    expect(input.throwWeapon).toBe(true);
  });

  it('comp. 16: pega a arma ao alcance', () => {
    const { room, bot } = duel();
    internals(room).spawnSpecificWeapon('pistol', 12, BOT_SPOT.x + 20, SKY_Y);

    hold(room, null);

    expect(inputOf(room, bot.id).pickup).toBe(true);
  });

  it.each([
    { name: 'corpo normal a 60 px', dx: 60, modifier: null, attacks: true },
    { name: 'corpo normal a 80 px', dx: 80, modifier: null, attacks: false },
    { name: 'gigante a 95 px', dx: 95, modifier: 'giants' as const, attacks: true },
    { name: 'gigante a 103 px', dx: 103, modifier: 'giants' as const, attacks: false },
  ])('comp. 17: $name, ataca = $attacks', ({ dx, modifier, attacks }) => {
    const { input } = face(dx, 'fists', -1, modifier);

    expect(input.attack).toBe(attacks);
  });
});
