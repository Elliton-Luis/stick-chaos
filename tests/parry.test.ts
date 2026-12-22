import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Matter from 'matter-js';
import { GameRoom } from '../src/server/game.js';
import { CombatSystem } from '../src/server/combat.js';
import { PhysicsWorld } from '../src/server/physics.js';
import { GAME_CONFIG } from '../src/shared/config.js';
import type { GameEvent, PlayerInput, WeaponId } from '../src/shared/types.js';

const DT = 1000 / 60;
const SKY_Y = 100; // acima de todas as plataformas do mapa 'classic'
const IDLE: PlayerInput = {
  left: false, right: false, jump: false, crouch: false, attack: false,
  block: false, pickup: false, throwWeapon: false, aimAngle: 0, seq: 0,
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(1_000_000);
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function startRound(playerCount = 2) {
  const room = new GameRoom('TEST', 'p1', () => {}, () => {});
  for (let i = 1; i <= playerCount; i++) room.addPlayer(`p${i}`, `Player${i}`);
  room.setPreferredMap('classic');
  room.startGame('p1');
  room.stopLoop();
  while (room.phase === 'countdown') room.step(DT);
  room.getSnapshot();
  return room;
}

const player = (room: GameRoom, id: string) => room.players.get(id)!;

function place(room: GameRoom, id: string, x: number, y = SKY_Y) {
  const body = player(room, id).body!;
  Matter.Body.setPosition(body, { x, y });
  Matter.Body.setVelocity(body, { x: 0, y: 0 });
}

function input(room: GameRoom, id: string, changes: Partial<PlayerInput>) {
  room.setInput(id, { ...IDLE, ...changes });
}

// Cada passo recoloca os jogadores, para que eles não caiam nem se afastem.
function tick(room: GameRoom, positions: Record<string, number>, times = 1, dt = 10): GameEvent[] {
  const events: GameEvent[] = [];
  for (let i = 0; i < times; i++) {
    for (const [id, x] of Object.entries(positions)) place(room, id, x);
    vi.setSystemTime(Date.now() + dt);
    room.step(dt);
    events.push(...room.getSnapshot().events);
  }
  return events;
}

const ofType = <T extends GameEvent['type']>(events: GameEvent[], type: T) =>
  events.filter((e) => e.type === type);

// p1 (600) soca para a direita; p2 (632) é o defensor.
const DUEL = { p1: 600, p2: 632 };

function pressBlock(room: GameRoom, id = 'p2') {
  input(room, id, { block: true, aimAngle: Math.PI });
}

function punch(room: GameRoom, positions: Record<string, number> = DUEL) {
  input(room, 'p1', { attack: true });
  const events = tick(room, positions);
  input(room, 'p1', {});
  return events;
}

describe('Aparo — janela', () => {
  it('comp. 1: golpe 150 ms depois de apertar a defesa é aparado', () => {
    const room = startRound();
    pressBlock(room);
    tick(room, DUEL, 14);

    const events = punch(room);

    expect(ofType(events, 'parry')).toHaveLength(1);
    expect(player(room, 'p2').hp).toBe(100);
  });

  it('comp. 1 e 4: golpe depois de 160 ms recebe a defesa normal', () => {
    const room = startRound();
    pressBlock(room);
    tick(room, DUEL, 17);

    const events = punch(room);

    expect(ofType(events, 'parry')).toHaveLength(0);
    expect(player(room, 'p2').hp).toBe(97);
    expect(player(room, 'p1').stunTimer).toBe(0);
  });

  it('comp. 1: a janela usa o tempo simulado e expira com o relógio parado', () => {
    const room = startRound();
    pressBlock(room);
    for (let i = 0; i < 17; i++) {
      place(room, 'p1', DUEL.p1);
      place(room, 'p2', DUEL.p2);
      room.step(10);
    }

    const events = punch(room);

    expect(ofType(events, 'parry')).toHaveLength(0);
  });

  it('comp. 1: sem stamina a janela não abre e a espera não começa', () => {
    const room = startRound();
    player(room, 'p2').blockStamina = 0;
    pressBlock(room);

    tick(room, DUEL);

    expect(player(room, 'p2').parryWindowMs).toBe(0);
    expect(player(room, 'p2').parryCooldownMs).toBe(0);
  });

  it('comp. 2: apertar de novo antes de 600 ms defende, mas não apara', () => {
    const room = startRound();
    pressBlock(room);
    tick(room, DUEL, 5);
    input(room, 'p2', {});
    tick(room, DUEL, 50);
    pressBlock(room);
    tick(room, DUEL, 2);

    const events = punch(room);

    expect(ofType(events, 'parry')).toHaveLength(0);
    expect(player(room, 'p2').hp).toBe(97);
  });

  it('comp. 2: apertar de novo depois de 600 ms apara', () => {
    const room = startRound();
    pressBlock(room);
    tick(room, DUEL, 5);
    input(room, 'p2', {});
    tick(room, DUEL, 58);
    pressBlock(room);
    tick(room, DUEL, 2);

    const events = punch(room);

    expect(ofType(events, 'parry')).toHaveLength(1);
  });

  it('comp. 3: com stamina entre 0 e 5, o golpe também é aparado', () => {
    const room = startRound();
    player(room, 'p2').blockStamina = 3;
    pressBlock(room);
    tick(room, DUEL);

    const events = punch(room);

    expect(ofType(events, 'parry')).toHaveLength(1);
    expect(player(room, 'p2').hp).toBe(100);
  });

  it('comp. 3: soltar o botão fecha a janela', () => {
    const room = startRound();
    pressBlock(room);
    tick(room, DUEL, 3);
    input(room, 'p2', {});
    tick(room, DUEL);

    const events = punch(room);

    expect(player(room, 'p2').parryWindowMs).toBe(0);
    expect(ofType(events, 'parry')).toHaveLength(0);
    expect(player(room, 'p2').hp).toBe(89);
  });

  it('Nunca: apertar em sequência rápida não mantém a janela sempre aberta', () => {
    const room = startRound();
    let openSteps = 0;

    for (let i = 0; i < 59; i++) {
      if (i % 4 < 2) pressBlock(room);
      else input(room, 'p2', {});
      tick(room, DUEL);
      openSteps += Number(player(room, 'p2').parryWindowMs > 0);
    }

    expect(openSteps).toBeGreaterThan(0);
    expect(openSteps).toBeLessThanOrEqual(16);
  });

  it.each([
    { phase: 'round_end', score: 0 },
    { phase: 'match_end', score: GAME_CONFIG.POINTS_TO_WIN - 1 },
  ])('a janela aberta no fim da rodada continua a diminuir e fecha em $phase', ({ phase, score }) => {
    const room = startRound();
    player(room, 'p1').score = score;
    player(room, 'p2').hp = 0;
    room.step(DT); // começa a câmera lenta
    Object.assign(player(room, 'p1'), { parryWindowMs: 100, parryCooldownMs: 600 });

    for (let i = 0; i < 40; i++) room.step(10);

    expect(room.phase).toBe(phase);
    expect(player(room, 'p1').parryWindowMs).toBe(0);
    expect(player(room, 'p1').parryCooldownMs).toBeCloseTo(480, 0); // 400 ms a 0.3
  });

  it('os campos de aparo, atordoamento e proteção voltam a zero na rodada nova', () => {
    const room = startRound();
    Object.assign(player(room, 'p1'), {
      parryWindowMs: 100, parryCooldownMs: 500, stunTimer: 0.5,
      freezeImmunityTimer: 1, prevBlockHeld: true,
    });
    player(room, 'p2').hp = 0;
    room.step(DT);

    while (room.phase !== 'countdown') room.step(100);

    expect(player(room, 'p1')).toMatchObject({
      parryWindowMs: 0, parryCooldownMs: 0, stunTimer: 0,
      freezeImmunityTimer: 0, prevBlockHeld: false,
    });
  });
});

describe('Aparo — corpo a corpo', () => {
  function parriedPunch() {
    const room = startRound();
    pressBlock(room);
    tick(room, DUEL, 3);
    const events = punch(room);
    return { room, events };
  }

  it('comp. 11: o golpe aparado não causa dano nem empurrão', () => {
    const { room, events } = parriedPunch();

    expect(player(room, 'p2').hp).toBe(100);
    expect(player(room, 'p2').body!.velocity.x).toBeCloseTo(0, 1);
    expect(ofType(events, 'hit')).toHaveLength(0);
  });

  it('comp. 12: o atacante fica atordoado 0.7 s e é empurrado com velocidade 9', () => {
    const { room } = parriedPunch();

    expect(player(room, 'p1').stunTimer).toBeCloseTo(0.7, 2);
    expect(player(room, 'p1').body!.velocity.x).toBeLessThan(-8.5);
    expect(player(room, 'p1').body!.velocity.x).toBeGreaterThan(-9.2);
  });

  it('comp. 12: o atacante à direita é empurrado para a direita', () => {
    const room = startRound();
    const positions = { p1: 664, p2: 632 };
    input(room, 'p2', { block: true });
    tick(room, positions, 3);

    input(room, 'p1', { attack: true, aimAngle: Math.PI });
    tick(room, positions);

    expect(player(room, 'p1').body!.velocity.x).toBeGreaterThan(8.5);
    expect(player(room, 'p1').body!.velocity.x).toBeLessThan(9.2);
  });

  it('comp. 14: quem não aparou sofre o dano normal do mesmo golpe', () => {
    const room = startRound(3);
    const positions = { ...DUEL, p3: 645 };
    pressBlock(room);
    tick(room, positions, 3);

    const events = punch(room, positions);

    expect(player(room, 'p2').hp).toBe(100);
    expect(player(room, 'p3').hp).toBe(89);
    expect(ofType(events, 'parry')).toHaveLength(1);
  });

  // Solta o martelo já carregado contra p2 e p3.
  function releaseHammer(defenders: string[]) {
    const room = startRound(3);
    const positions = { ...DUEL, p3: 645 };
    for (const id of defenders) pressBlock(room, id);
    tick(room, positions, 3);
    Object.assign(player(room, 'p1'), { weapon: 'hammer', ammo: 8, chargeLevel: 0.8, prevAttackHeld: true });
    return tick(room, positions);
  }

  it('o martelo carregado sem aparo gera a onda de choque', () => {
    const events = releaseHammer([]);

    expect(ofType(events, 'explosion')).toHaveLength(1);
  });

  it('o martelo carregado aparado por todos os alvos não gera a onda de choque', () => {
    const events = releaseHammer(['p2', 'p3']);

    expect(ofType(events, 'parry')).toHaveLength(2);
    expect(ofType(events, 'explosion')).toHaveLength(0);
  });

  it('comp. 15: cada aparo gera um evento parry com quem aparou e o atacante', () => {
    const { events } = parriedPunch();

    expect(ofType(events, 'parry')).toEqual([
      { type: 'parry', x: expect.any(Number), y: expect.any(Number), playerId: 'p2', attackerId: 'p1' },
    ]);
  });

  it('corrida: no golpe mútuo sem defesa, os dois sofrem o golpe e ninguém apara', () => {
    const room = startRound();
    input(room, 'p2', { attack: true, aimAngle: Math.PI });

    const events = punch(room);

    expect(ofType(events, 'melee')).toHaveLength(2);
    expect(ofType(events, 'parry')).toHaveLength(0);
    expect([player(room, 'p1').hp, player(room, 'p2').hp]).toEqual([89, 89]);
    expect([player(room, 'p1').stunTimer, player(room, 'p2').stunTimer]).toEqual([0, 0]);
  });
});

describe('Aparo — atordoamento (comp. 13)', () => {
  const ALONE = { p1: 500, p2: 800 };

  function stunnedRoom() {
    const room = startRound();
    player(room, 'p1').stunTimer = 0.7;
    return room;
  }

  it('comp. 13: atordoado não anda e continua a cair', () => {
    const room = stunnedRoom();
    input(room, 'p1', { right: true });

    tick(room, ALONE);

    expect(player(room, 'p1').body!.velocity.x).toBeCloseTo(0, 2);
    expect(player(room, 'p1').body!.velocity.y).toBeGreaterThan(0);
  });

  it('comp. 13: atordoado não pula', () => {
    const room = stunnedRoom();
    input(room, 'p1', { jump: true });

    const events = tick(room, ALONE);

    expect(ofType(events, 'jump')).toHaveLength(0);
    expect(player(room, 'p1').body!.velocity.y).toBeGreaterThan(0);
  });

  it('comp. 13: atordoado não ataca', () => {
    const room = stunnedRoom();

    const events = punch(room, ALONE);

    expect(ofType(events, 'melee')).toHaveLength(0);
  });

  it('comp. 13: atordoado não defende nem abre a janela', () => {
    const room = stunnedRoom();
    input(room, 'p1', { block: true });

    tick(room, ALONE);

    expect(player(room, 'p1').blocking).toBe(false);
    expect(player(room, 'p1').parryWindowMs).toBe(0);
  });

  it('comp. 13: atordoado não arremessa', () => {
    const room = stunnedRoom();
    Object.assign(player(room, 'p1'), { weapon: 'pistol', ammo: 12 });
    input(room, 'p1', { throwWeapon: true });

    const events = tick(room, ALONE);

    expect(ofType(events, 'throw')).toHaveLength(0);
    expect(player(room, 'p1').weapon).toBe('pistol');
  });

  it('comp. 13: atordoado não pega arma do chão', () => {
    const room = stunnedRoom();
    const pickup = room.getSnapshot().pickups[0];
    place(room, 'p1', pickup.x, pickup.y);
    input(room, 'p1', { pickup: true });

    room.step(10);

    expect(player(room, 'p1').weapon).toBe('fists');
  });

  it('comp. 13: o atordoamento zera a carga do martelo', () => {
    const room = stunnedRoom();
    Object.assign(player(room, 'p1'), { weapon: 'hammer', ammo: 8, chargeLevel: 0.5 });
    input(room, 'p1', { attack: true });

    tick(room, ALONE);

    expect(player(room, 'p1').chargeLevel).toBe(0);
  });

  it('comp. 13: depois de 0.7 s o jogador volta a atacar', () => {
    const room = stunnedRoom();
    tick(room, ALONE, 72);

    const events = punch(room, ALONE);

    expect(player(room, 'p1').stunTimer).toBe(0);
    expect(ofType(events, 'melee')).toHaveLength(1);
  });

  it('o snapshot leva stunTimer e freezeImmunityTimer com 2 casas', () => {
    const room = startRound();
    Object.assign(player(room, 'p1'), { stunTimer: 0.12345, freezeImmunityTimer: 1.23456 });

    const snapshot = room.getSnapshot().players.find((p) => p.id === 'p1');

    expect(snapshot).toMatchObject({ stunTimer: 0.12, freezeImmunityTimer: 1.23 });
  });
});

// p1 (400) atira para a direita; p2 (520) recebe; p3 fica longe.
function arena() {
  const room = startRound(3);
  place(room, 'p1', 400);
  place(room, 'p2', 520);
  place(room, 'p3', 900);
  const combat = new CombatSystem();
  const physics = new PhysicsWorld(); // sem plataformas
  const events: GameEvent[] = [];
  const [p1, p2] = [player(room, 'p1'), player(room, 'p2')];

  const shoot = (weapon: WeaponId) => {
    Object.assign(p1, { weapon, ammo: 50, lastFireAt: 0, aimAngle: 0 });
    Matter.Body.setVelocity(p1.body!, { x: 0, y: 0 });
    combat.tryAttack(p1, room.players, physics, events, Date.now());
    Matter.Body.setVelocity(p1.body!, { x: 0, y: 0 });
  };
  const update = () => combat.updateProjectiles(DT, room.players, physics, events, Date.now());
  const updateUntil = (type: GameEvent['type']) => {
    for (let i = 0; i < 40 && ofType(events, type).length === 0; i++) update();
  };
  const openParry = (p = p2) => Object.assign(p, { blocking: true, parryWindowMs: 100 });

  return { room, combat, physics, events, p1, p2, shoot, update, updateUntil, openParry };
}

describe('Aparo — projétil', () => {
  it('comp. 5: não causa dano nem empurrão, não some e não gasta stamina', () => {
    const a = arena();
    a.openParry();
    a.shoot('pistol');

    a.updateUntil('parry');

    expect(a.p2.hp).toBe(100);
    expect(a.p2.body!.velocity).toMatchObject({ x: 0, y: 0 });
    expect(a.combat.projectiles).toHaveLength(1);
    expect(a.p2.blockStamina).toBe(100);
  });

  it.each(['flamethrower', 'freeze_ray'] as const)('comp. 5: %s aparado não queima nem congela', (weapon) => {
    const a = arena();
    a.openParry();
    a.shoot(weapon);

    a.updateUntil('parry');

    expect(ofType(a.events, 'parry').length).toBeGreaterThan(0);
    expect(a.p2).toMatchObject({ hp: 100, burnTimer: 0, frozenTimer: 0 });
  });

  it('comp. 6 e 15: o projétil passa a ser de quem aparou, com um só evento', () => {
    const a = arena();
    a.openParry();
    a.shoot('pistol');

    a.updateUntil('parry');

    expect(a.combat.projectiles[0].ownerId).toBe('p2');
    expect(ofType(a.events, 'parry')).toEqual([
      { type: 'parry', x: expect.any(Number), y: expect.any(Number), playerId: 'p2', attackerId: 'p1' },
    ]);
  });

  it('comp. 7: com o atirador vivo, segue na direção dele a 1.25 vezes a velocidade', () => {
    const a = arena();
    a.openParry();
    a.shoot('pistol');
    a.combat.projectiles[0].gravityScale = 0;
    place(a.room, 'p1', 350, 300);

    a.updateUntil('parry');

    const proj = a.combat.projectiles[0];
    const toShooter = Math.atan2(300 - proj.y, 350 - proj.x);
    expect(Math.hypot(proj.vx, proj.vy)).toBeCloseTo(27.5, 1);
    expect(Math.abs(Math.atan2(proj.vy, proj.vx) - toShooter)).toBeLessThan(0.15);
  });

  it('comp. 7: com o atirador morto, inverte a direção a 1.25 vezes a velocidade', () => {
    const a = arena();
    a.openParry();
    a.shoot('pistol');
    Object.assign(a.combat.projectiles[0], { vx: 22, vy: 2, gravityScale: 0 });
    a.p1.alive = false;

    a.updateUntil('parry');

    expect(a.combat.projectiles[0].vx).toBeCloseTo(-27.5, 5);
    expect(a.combat.projectiles[0].vy).toBeCloseTo(-2.5, 5);
  });

  it('comp. 8: o tempo de vida volta ao máximo', () => {
    const a = arena();
    a.openParry();
    a.shoot('pistol');
    a.combat.projectiles[0].lifeMs = 200;

    a.updateUntil('parry');

    const proj = a.combat.projectiles[0];
    expect(proj.lifeMs).toBeGreaterThanOrEqual(proj.maxLifeMs - DT);
  });

  it.each([
    'shotgun', 'machinegun', 'sniper', 'rocket', 'banana_gun', 'blackhole',
    'minigun_recoil', 'flamethrower', 'snake_launcher', 'freeze_ray',
  ] as const)('comp. 9: %s é aparado', (weapon) => {
    const a = arena();
    a.openParry();
    a.shoot(weapon);

    a.updateUntil('parry');

    expect(ofType(a.events, 'parry').length).toBeGreaterThan(0);
    expect(ofType(a.events, 'explosion')).toHaveLength(0);
    expect(a.p2.hp).toBe(100);
  });

  it('comp. 9: a arma arremessada é aparada', () => {
    const a = arena();
    a.openParry();
    Object.assign(a.p1, { weapon: 'pistol', aimAngle: 0 });
    a.combat.throwWeapon(a.p1, a.events);

    a.updateUntil('parry');

    expect(a.combat.projectiles[0].ownerId).toBe('p2');
    expect(a.p2.hp).toBe(100);
  });

  it('comp. 10: o projétil refletido fere o atirador original', () => {
    const a = arena();
    a.openParry();
    a.shoot('pistol');
    a.updateUntil('parry');

    a.updateUntil('hit');

    expect(a.p1.hp).toBe(81);
    expect(a.p1.lastDamagerId).toBe('p2');
  });

  it('comp. 10: o atirador original apara o projétil de volta', () => {
    const a = arena();
    a.openParry();
    a.shoot('pistol'); // quem está em defesa não atira
    a.openParry(a.p1);

    for (let i = 0; i < 12 && ofType(a.events, 'parry').length < 2; i++) a.update();

    expect(ofType(a.events, 'parry')).toHaveLength(2);
    expect(a.combat.projectiles[0].ownerId).toBe('p1');
    expect(a.p1.hp).toBe(100);
  });

  it('Nunca: o projétil refletido não fere quem aparou', () => {
    const a = arena();
    a.openParry();
    a.shoot('pistol');
    a.updateUntil('parry');
    Object.assign(a.p2, { blocking: false, parryWindowMs: 0 });
    const proj = a.combat.projectiles[0];
    Object.assign(proj, { x: 520, y: SKY_Y, vx: 0.1, vy: 0, gravityScale: 0 });

    a.update();

    expect(a.p2.hp).toBe(100);
    expect(a.combat.projectiles).toHaveLength(1);
  });

  it('Nunca: o dano por explosão não é aparado', () => {
    const a = arena();
    a.openParry();

    a.combat.explode(520, SKY_Y, 'p1', a.room.players, a.physics, a.events, Date.now());

    expect(a.p2.hp).toBe(86);
    expect(ofType(a.events, 'parry')).toHaveLength(0);
  });

  it('corrida: dois projéteis na mesma janela são aparados', () => {
    const a = arena();
    a.openParry();
    a.shoot('pistol');
    a.shoot('pistol');

    // Para no segundo aparo, antes de o projétil refletido chegar ao p1.
    for (let i = 0; i < 10 && ofType(a.events, 'parry').length < 2; i++) a.update();

    expect(ofType(a.events, 'parry')).toHaveLength(2);
    expect(a.combat.projectiles.map((p) => p.ownerId)).toEqual(['p2', 'p2']);
    expect(a.p2.hp).toBe(100);
  });
});

describe('Proteção contra gelo', () => {
  const APART = { p1: 400, p2: 800 };

  it('comp. 16: o congelamento que acaba por tempo dá 1.5 s de proteção', () => {
    const room = startRound();
    player(room, 'p2').frozenTimer = 0.02;

    tick(room, APART, 3);

    expect(player(room, 'p2').frozenTimer).toBe(0);
    expect(player(room, 'p2').freezeImmunityTimer).toBeGreaterThan(1.45);
    expect(player(room, 'p2').freezeImmunityTimer).toBeLessThanOrEqual(1.5);
  });

  it.each(['flamethrower', 'freeze_ray'] as const)(
    'comp. 16: o congelamento que acaba por %s dá 1.5 s de proteção',
    (weapon) => {
      const a = arena();
      a.p2.frozenTimer = 2;
      a.shoot(weapon);

      a.updateUntil('hit');

      expect(a.p2.frozenTimer).toBe(0);
      expect(a.p2.freezeImmunityTimer).toBe(1.5);
    }
  );

  it('comp. 16: o fogo em quem não está congelado não dá proteção', () => {
    const a = arena();
    a.shoot('flamethrower');

    a.updateUntil('hit');

    expect(a.p2.freezeImmunityTimer).toBe(0);
  });

  it('comp. 17: com proteção, o raio causa dano e empurrão, mas não congela', () => {
    const a = arena();
    a.p2.freezeImmunityTimer = 1;
    a.shoot('freeze_ray');

    a.updateUntil('hit');

    expect(a.p2.hp).toBe(89);
    expect(a.p2.frozenTimer).toBe(0);
    expect(a.p2.body!.velocity.x).toBeCloseTo(4, 1);
  });

  it('comp. 18: o raio em jogador congelado estilhaça e descongela', () => {
    const a = arena();
    a.p2.frozenTimer = 2;
    a.shoot('freeze_ray');

    a.updateUntil('hit');

    expect(a.p2.hp).toBe(85);
    expect(a.p2.body!.velocity.x).toBeCloseTo(14, 1);
    expect(a.p2.frozenTimer).toBe(0);
  });

  it.each([
    { waitSteps: 140, frozenTimer: 0, when: '1.4 s' },
    { waitSteps: 160, frozenTimer: 2.3, when: '1.6 s' },
  ])('Nunca: $when depois de descongelar, o raio deixa frozenTimer $frozenTimer', ({ waitSteps, frozenTimer }) => {
    const a = arena();
    a.p2.frozenTimer = 0.01;
    tick(a.room, APART, 1);
    tick(a.room, APART, waitSteps);
    place(a.room, 'p1', 400);
    place(a.room, 'p2', 520);
    a.shoot('freeze_ray');

    a.updateUntil('hit');

    expect(a.p2.frozenTimer).toBeCloseTo(frozenTimer, 5);
  });

  it('comp. 19: com proteção, o jogador ainda escorrega na plataforma congelada', () => {
    const room = startRound();
    Object.assign(player(room, 'p1'), { weapon: 'freeze_ray', ammo: 10 });
    input(room, 'p1', { attack: true, aimAngle: Math.PI / 2 });
    place(room, 'p1', 700, 480);
    place(room, 'p2', 900, SKY_Y);
    for (let i = 0; i < 8; i++) room.step(DT);
    expect(room.getSnapshot().platforms.find((p) => p.id === 'c_main')!.frozen).toBe(true);
    player(room, 'p2').freezeImmunityTimer = 1.5;
    const restY = 576 - GAME_CONFIG.PLAYER_HEIGHT / 2;
    place(room, 'p2', 550, restY);
    Matter.Body.setVelocity(player(room, 'p2').body!, { x: 6, y: 0 });

    room.step(DT);

    expect(player(room, 'p2').body!.velocity.x).toBeGreaterThan(5.5);
  });
});

describe('Aparo — bots', () => {
  // p1 (500) atira no bot (632). O contrato 07 revogou o comportamento 20 do contrato 02.
  it.each([
    { roll: 0.1, parries: 1, hp: 100 },
    { roll: 0.5, parries: 0, hp: 81 },
  ])('contrato 07, comp. 12 e 13: com sorteio $roll, o bot sob tiro apara $parries vez', ({ roll, parries, hp }) => {
    vi.spyOn(Math, 'random').mockReturnValue(roll);
    const room = new GameRoom('TEST', 'p1', () => {}, () => {});
    room.addPlayer('p1', 'Alice');
    const bot = room.addBot()!;
    room.setPreferredMap('classic');
    room.startGame('p1');
    room.stopLoop();
    while (room.phase === 'countdown') room.step(DT);
    Object.assign(player(room, 'p1'), { weapon: 'pistol', ammo: 12 });
    const positions = { p1: 500, [bot.id]: 632 };
    input(room, 'p1', { attack: true });
    const events = tick(room, positions);
    input(room, 'p1', {});

    events.push(...tick(room, positions, 20));

    expect(ofType(events, 'parry').filter((e) => 'playerId' in e && e.playerId === bot.id)).toHaveLength(parries);
    expect(bot.hp).toBe(hp);
  });
});
