import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Matter from 'matter-js';
import { GameRoom } from '../src/server/game.js';
import { CombatSystem, type ServerProjectile } from '../src/server/combat.js';
import { PhysicsWorld } from '../src/server/physics.js';
import { NetworkClient } from '../src/client/network.js';
import type { GameEvent, MapId, PlayerInput, RoundModifierId, WeaponId } from '../src/shared/types.js';

const DT = 1000 / 60;
const SKY_Y = 100; // acima de todas as plataformas do mapa 'classic'
const NEW_MAPS = ['elevator', 'wind', 'conveyor'] as const;
// O mapa anterior a cada mapa novo: a rodada 2 acontece no mapa novo.
const MAP_BEFORE = { elevator: 'trampoline', wind: 'elevator', conveyor: 'wind' } as const;
const SNAKES = ['snake_launcher', 'snake_minigun'] as const;
const IDLE: PlayerInput = {
  left: false, right: false, jump: false, crouch: false, attack: false,
  block: false, pickup: false, throwWeapon: false, aimAngle: 0, seq: 0,
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(1_000_000);
  vi.spyOn(Math, 'random').mockReturnValue(0.05);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const player = (room: GameRoom, id: string) => room.players.get(id)!;
const combatOf = (room: GameRoom) => (room as unknown as { combat: CombatSystem }).combat;
const ofType = (events: GameEvent[], type: GameEvent['type']) => events.filter((e) => e.type === type);

function place(room: GameRoom, id: string, x: number, y = SKY_Y) {
  const body = player(room, id).body!;
  Matter.Body.setPosition(body, { x, y });
  Matter.Body.setVelocity(body, { x: 0, y: 0 });
}

function skipCountdown(room: GameRoom) {
  while (room.phase === 'countdown') room.step(DT);
  room.getSnapshot();
}

function startRound(map: MapId = 'classic', playerCount = 2) {
  const room = new GameRoom('TEST', 'p1', () => {}, () => {}, () => 0.99);
  for (let i = 1; i <= playerCount; i++) room.addPlayer(`p${i}`, `Player${i}`);
  room.setPreferredMap(map);
  room.startGame('p1');
  room.stopLoop();
  skipCountdown(room);
  return room;
}

// Mantém todos acima de tudo, para a rodada continuar em 'playing'.
function hover(room: GameRoom, times: number) {
  for (let i = 0; i < times; i++) {
    let x = 500;
    for (const p of room.players.values()) {
      if (p.body) place(room, p.id, (x += 100), -600);
    }
    room.step(DT);
    room.getSnapshot();
  }
}

// p1 (400) atira para a direita; p2 (520) recebe; p3 fica longe. Sem plataformas.
function arena() {
  const room = startRound('classic', 3);
  place(room, 'p1', 400);
  place(room, 'p2', 520);
  place(room, 'p3', 1100);
  const combat = new CombatSystem();
  const physics = new PhysicsWorld();
  const events: GameEvent[] = [];
  const [p1, p2] = [player(room, 'p1'), player(room, 'p2')];

  const shoot = (weapon: WeaponId) => {
    Object.assign(p1, { weapon, ammo: 50, lastFireAt: 0, aimAngle: 0 });
    combat.tryAttack(p1, room.players, physics, events, Date.now());
    Matter.Body.setVelocity(p1.body!, { x: 0, y: 0 });
    return combat.projectiles.at(-1)!;
  };
  const update = () => combat.updateProjectiles(DT, room.players, physics, events, Date.now());
  const updateUntil = (type: GameEvent['type']) => {
    for (let i = 0; i < 40 && ofType(events, type).length === 0; i++) update();
  };
  const openParry = (p = p2) => Object.assign(p, { blocking: true, parryWindowMs: 100 });
  const closeParry = (p = p2) => Object.assign(p, { blocking: false, parryWindowMs: 0 });

  return { room, combat, events, p1, p2, shoot, update, updateUntil, openParry, closeParry };
}

// Deixa o projétil parado sobre o alvo, sem gravidade.
function pin(proj: ServerProjectile, x: number, y = SKY_Y) {
  Object.assign(proj, { x, y, vx: 0, vy: 0, gravityScale: 0 });
}

describe('Junção: aparo das armas novas (comp. 5)', () => {
  it.each(['grenade_launcher', 'saw_launcher', 'snake_launcher', 'snake_minigun'] as const)(
    'comp. 5: %s aparado não fere, troca de dono, volta a 1.25x e recomeça a vida',
    (weapon) => {
      const a = arena();
      a.openParry();
      const proj = a.shoot(weapon);
      Object.assign(proj, { vx: 12, vy: 0, gravityScale: 0 });

      a.updateUntil('parry');

      expect(a.p2.hp).toBe(100);
      expect(a.p2.body!.velocity).toMatchObject({ x: 0, y: 0 });
      expect(ofType(a.events, 'parry')).toHaveLength(1);
      expect(ofType(a.events, 'explosion')).toHaveLength(0);
      expect(a.combat.projectiles).toHaveLength(1);
      expect(proj.ownerId).toBe('p2');
      expect(proj.vx).toBeLessThan(0);
      expect(Math.hypot(proj.vx, proj.vy)).toBeCloseTo(15, 1);
      expect(proj.lifeMs).toBe(proj.maxLifeMs);
    }
  );

  it('comp. 3 e 5: granada sem aparo explode no contato', () => {
    const a = arena();
    a.shoot('grenade_launcher');

    a.updateUntil('explosion');

    expect(ofType(a.events, 'explosion')).toHaveLength(1);
    expect(a.p2.hp).toBeLessThan(100);
    expect(a.combat.projectiles).toHaveLength(0);
  });
});

describe('Junção: cobra contra o próprio dono (comp. 6 e 7)', () => {
  // Cobra do p1 com 'ageMs' de idade, parada sobre o p1.
  function snakeOnOwner(weapon: WeaponId, ageMs: number) {
    const a = arena();
    const proj = a.shoot(weapon);
    pin(proj, 400);
    proj.lifeMs = proj.maxLifeMs - ageMs;
    return { ...a, proj };
  }

  it.each(SNAKES)('comp. 6: %s com 357 ms fere o próprio dono', (weapon) => {
    const a = snakeOnOwner(weapon, 340);

    a.update();

    expect(a.p1.hp).toBeLessThan(100);
  });

  it.each(SNAKES)('comp. 6: %s com 347 ms não fere o próprio dono', (weapon) => {
    const a = snakeOnOwner(weapon, 330);

    a.update();

    expect(a.p1.hp).toBe(100);
    expect(a.combat.projectiles).toHaveLength(1);
  });

  it.each(SNAKES)('comp. 6: o dono que apara a %s inverte a cobra a 1.25x e continua dono', (weapon) => {
    const a = arena();
    const proj = a.shoot(weapon);
    Object.assign(proj, { x: 430, y: SKY_Y, vx: -6, vy: 0, gravityScale: 0 });
    proj.lifeMs = proj.maxLifeMs - 400;
    a.openParry(a.p1);

    a.update();
    a.update();

    expect(ofType(a.events, 'parry')).toHaveLength(1);
    expect(proj.ownerId).toBe('p1');
    expect(proj.vx).toBeCloseTo(7.85, 1); // (6 + 2 passos de 0.14 de perseguição) * 1.25
    expect(proj.vy).toBeCloseTo(0, 5);
    expect(a.p1.hp).toBe(100);
  });

  it.each([
    { who: 'do rival', parrierId: 'p2' },
    { who: 'própria', parrierId: 'p1' },
  ])('comp. 7: a cobra $who aparada não atinge quem aparou em 333 ms, e atinge depois', ({ parrierId }) => {
    const a = snakeOnOwner('snake_launcher', 400);
    const parrier = player(a.room, parrierId);
    pin(a.proj, parrier.body!.position.x);
    a.openParry(parrier);
    a.update();
    a.closeParry(parrier);
    const stayOnParrier = (steps: number) => {
      for (let i = 0; i < steps; i++) {
        pin(a.proj, parrier.body!.position.x);
        a.update();
      }
    };

    stayOnParrier(20); // 333 ms
    const hpAt333Ms = parrier.hp;
    stayOnParrier(2);

    expect(ofType(a.events, 'parry')).toHaveLength(1);
    expect(hpAt333Ms).toBe(100);
    expect(parrier.hp).toBe(88);
  });
});

describe('Junção: granada aparada (comp. 8)', () => {
  it('comp. 8: não explode no contato com quem aparou', () => {
    const a = arena();
    a.openParry();
    const proj = a.shoot('grenade_launcher');
    a.updateUntil('parry');
    a.closeParry();

    for (let i = 0; i < 5; i++) {
      pin(proj, 520);
      a.update();
    }

    expect(ofType(a.events, 'explosion')).toHaveLength(0);
    expect(a.combat.projectiles).toHaveLength(1);
    expect(a.p2.hp).toBe(100);
  });
});

describe('Junção: morte súbita nos mapas novos (comp. 9)', () => {
  it.each(NEW_MAPS)('comp. 9: em %s a lava parte de 720 e encerra a rodada', (map) => {
    const room = startRound(map);
    hover(room, 2699); // 44983 ms
    const before = room.getSnapshot().lavaY;
    hover(room, 2);
    const start = room.getSnapshot().lavaY!;
    place(room, 'p1', 640, -600);
    place(room, 'p2', 100, start - 10);

    room.step(DT);

    expect(before).toBeNull();
    expect(start).toBeGreaterThanOrEqual(718.9);
    expect(start).toBeLessThanOrEqual(720);
    expect(player(room, 'p2').alive).toBe(false);
    expect(room.phase).toBe('round_end');
  });
});

describe('Junção: câmera lenta nos mapas novos (comp. 10)', () => {
  it('comp. 10: a plataforma móvel anda 0.3 do passo na câmera lenta', () => {
    const shuttleX = (room: GameRoom) => room.getSnapshot().platforms.find((p) => p.id === 'el_h_c')!.x;
    const reference = startRound('elevator');
    hover(reference, 1);
    const startX = shuttleX(reference);
    hover(reference, 18);
    const room = startRound('elevator');
    place(room, 'p2', 640, -600);
    player(room, 'p2').hp = 0;
    room.step(DT);

    for (let i = 0; i < 60; i++) room.step(DT);

    expect(room.getSnapshot().slowMotion).toBe(true);
    expect(Math.abs(shuttleX(room) - startX)).toBeGreaterThan(10);
    expect(shuttleX(room)).toBeCloseTo(shuttleX(reference), 0);
  });

  it('comp. 10: o vento empurra o projétil com 0.3 da força na câmera lenta', () => {
    const room = startRound('wind');
    hover(room, 60);
    Object.assign(player(room, 'p1'), { weapon: 'pistol', ammo: 12 });
    place(room, 'p1', 100, 100);
    place(room, 'p2', 900, 100);
    player(room, 'p2').hp = 0;
    room.setInput('p1', { ...IDLE, attack: true });
    room.step(DT);
    const proj = combatOf(room).projectiles[0];
    const before = proj.vx;

    room.step(DT);

    const { windX, slowMotion } = room.getSnapshot();
    expect(slowMotion).toBe(true);
    expect(Math.abs(windX ?? 0)).toBeGreaterThan(0.1);
    expect(proj.vx - before).toBeCloseTo(windX! * 0.32 * 0.3, 3);
  });
});

describe('Junção: regras de rodada nos mapas novos (comp. 11)', () => {
  // Sem regra anterior há 5 regras; o 2º sorteio escolhe pela posição.
  const PICK: Record<RoundModifierId, number> = {
    low_gravity: 0.1,
    hammer_time: 0.3,
    one_hp: 0.5,
    weapon_rain: 0.7,
    giants: 0.9,
  };

  function startRuleRound(rule: RoundModifierId, map: (typeof NEW_MAPS)[number], playerCount = 2) {
    const values = [0, PICK[rule]];
    const room = new GameRoom('TEST', 'p1', () => {}, () => {}, () => values.shift() ?? 0.9);
    for (let i = 1; i <= playerCount; i++) room.addPlayer(`p${i}`, `Player${i}`);
    room.setPreferredMap(MAP_BEFORE[map]);
    room.startGame('p1');
    room.stopLoop();
    skipCountdown(room);
    for (const p of room.players.values()) if (p.id !== 'p1') place(room, p.id, 500, 1100);
    room.step(DT);
    while (room.phase === 'round_end') room.step(DT);
    return room;
  }

  const EFFECTS: { rule: RoundModifierId; gravityScale: number; fighter: object }[] = [
    { rule: 'low_gravity', gravityScale: 0.45, fighter: { hp: 100, weapon: 'fists', bodyScale: 1 } },
    { rule: 'hammer_time', gravityScale: 1, fighter: { hp: 100, weapon: 'hammer', ammo: 8 } },
    { rule: 'one_hp', gravityScale: 1, fighter: { hp: 1, maxHp: 1 } },
    { rule: 'weapon_rain', gravityScale: 1, fighter: { hp: 100, weapon: 'fists' } },
    { rule: 'giants', gravityScale: 1, fighter: { hp: 150, maxHp: 150, bodyScale: 1.5 } },
  ];
  const CASES = NEW_MAPS.flatMap((map) => EFFECTS.map((effect) => ({ map, ...effect })));

  it.each(CASES)('comp. 11: $rule vale em $map', ({ map, rule, gravityScale, fighter }) => {
    const room = startRuleRound(rule, map);

    const snapshot = room.getSnapshot();

    expect(room.getRoomState().currentMap).toBe(map);
    expect(snapshot.modifier).toBe(rule);
    expect(snapshot.gravityScale).toBeCloseTo(gravityScale, 5);
    expect(snapshot.players).toHaveLength(2);
    for (const p of snapshot.players) expect(p).toMatchObject(fighter);
  });

  it.each(NEW_MAPS)('comp. 11: a chuva de armas solta arma em %s', (map) => {
    const room = startRuleRound('weapon_rain', map);
    const starters = room.getSnapshot().pickups.map((p) => p.id);
    skipCountdown(room);

    hover(room, 60);

    const rained = room.getSnapshot().pickups.filter((p) => !starters.includes(p.id));
    expect(rained.length).toBeGreaterThan(0);
  });

  it.each(NEW_MAPS)('comp. 11: em %s o gigante não nasce nem fica preso', (map) => {
    const room = startRuleRound('giants', map, 8);
    const SINK = 3; // o contato de repouso do Matter afunda um pouco
    const stuck = () => {
      const { platforms } = room.getSnapshot();
      return [...room.players.values()].filter((p) =>
        platforms.some(({ x, y, width, height }) =>
          Matter.Bounds.overlaps(p.body!.bounds, {
            min: { x: x - width / 2 + SINK, y: y - height / 2 + SINK },
            max: { x: x + width / 2 - SINK, y: y + height / 2 - SINK },
          })
        )
      ).map((p) => p.id);
    };
    const atSpawn = stuck();

    skipCountdown(room);

    expect(atSpawn).toEqual([]);
    expect(stuck()).toEqual([]);
  });
});

describe('Junção: modo local (comp. 12 a 14)', () => {
  const sendSnapshot = (room: GameRoom) =>
    (room as unknown as { broadcastSnapshot(): void }).broadcastSnapshot();

  // Partida local de p1 contra o jogador 2, já na tela de fim.
  async function localMatchEnd() {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
    const network = new NetworkClient();
    network.createLocalRoom('Ana');
    network.addLocalPlayer2('Bia', '#123456');
    await network.startGame();
    const room = (network as unknown as { hostRoom: GameRoom }).hostRoom;
    skipCountdown(room);
    player(room, network.playerId!).score = 4;
    player(room, network.localPlayer2Id!).hp = 0;
    room.step(DT);
    sendSnapshot(room);
    expect(room.phase).toBe('match_end');
    return { network, room };
  }

  it('comp. 12: ao voltar ao lobby, a lista de snapshots esvazia e ignora atrasados', async () => {
    const { network, room } = await localMatchEnd();
    const before = network.getLatestSnapshot();

    network.returnToLobby();
    sendSnapshot(room);

    expect(before).not.toBeNull();
    expect(network.getLatestSnapshot()).toBeNull();
  });

  it('comp. 13 e 14: o anfitrião volta ao lobby e o jogador 2 continua, com nome, cor e controle', async () => {
    const { network, room } = await localMatchEnd();

    network.returnToLobby();

    const state = room.getRoomState();
    expect(state.hostId).toBe(network.playerId);
    expect(state.phase).toBe('lobby');
    expect(network.localPlayer2Id).not.toBeNull();
    expect(state.players.find((p) => p.id === network.localPlayer2Id)).toMatchObject({
      name: 'Bia',
      color: '#123456',
    });

    await network.startGame();
    skipCountdown(room);
    const second = player(room, network.localPlayer2Id!);
    network.sendPlayer2Input({ ...IDLE, right: true });
    room.step(DT);
    expect(second.body!.velocity.x).toBeGreaterThan(0);
  });
});

describe('Junção: prêmio Demolidor (comp. 15)', () => {
  it('comp. 15: o dano da cobra no próprio dono não conta', () => {
    const room = startRound();
    const duel = () => {
      place(room, 'p1', 600);
      place(room, 'p2', 632);
    };
    duel();
    room.setInput('p1', { ...IDLE, attack: true }); // soco: 11 de dano no p2
    room.step(DT);
    room.setInput('p1', IDLE);
    room.step(DT); // solta o botão
    vi.setSystemTime(Date.now() + 1000);
    place(room, 'p1', 100);
    place(room, 'p2', 1100);
    Object.assign(player(room, 'p1'), { weapon: 'snake_launcher', ammo: 1 });
    room.setInput('p1', { ...IDLE, attack: true, aimAngle: -Math.PI / 2 });
    room.step(DT);
    room.setInput('p1', IDLE);
    const snake = combatOf(room).projectiles[0];
    place(room, 'p1', 100);
    pin(snake, 100);
    snake.lifeMs = snake.maxLifeMs - 400;
    room.step(DT);
    expect(player(room, 'p1').hp).toBe(88);
    player(room, 'p1').score = 4;
    player(room, 'p2').hp = 0;

    room.step(DT);

    const demolisher = room.getSnapshot().awards.find((a) => a.id === 'most_damage');
    expect(demolisher).toMatchObject({ playerId: 'p1', value: 11 });
  });
});
