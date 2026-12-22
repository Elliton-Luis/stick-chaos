import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Matter from 'matter-js';
import { GameRoom } from '../src/server/game.js';
import { pickRoundModifier } from '../src/shared/modifiers.js';
import type { GameEvent, MapId, PlayerInput, RoundModifierId } from '../src/shared/types.js';

const DT = 1000 / 60;
const SKY_Y = 100; // acima de todas as plataformas do mapa 'classic'
const IDLE: PlayerInput = {
  left: false, right: false, jump: false, crouch: false, attack: false,
  block: false, pickup: false, throwWeapon: false, aimAngle: 0, seq: 0,
};

// Sem regra anterior e fora do mapa 'space', o 2º sorteio escolhe entre 5 regras.
const PICK: Record<RoundModifierId, number> = {
  low_gravity: 0.1,
  hammer_time: 0.3,
  one_hp: 0.5,
  weapon_rain: 0.7,
  giants: 0.9,
};
const ROLL = 0; // menor que 0.4: rodada maluca
const NO_ROLL = 0.9;

// 0.1 faz o sorteio de armas dar 'pistol', e nunca 'hammer'.
beforeEach(() => {
  vi.spyOn(Math, 'random').mockReturnValue(0.1);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const sequence = (...values: number[]) => vi.fn(() => values.shift() ?? NO_ROLL);

// O mapa seguinte a 'trampoline' é 'classic': a rodada 2 acontece no 'classic'.
function startMatch(random: () => number, map: MapId = 'trampoline', playerCount = 2) {
  const room = new GameRoom('TEST', 'p1', () => {}, () => {}, random);
  for (let i = 1; i <= playerCount; i++) room.addPlayer(`p${i}`, `Player${i}`);
  room.setPreferredMap(map);
  room.startGame('p1');
  room.stopLoop();
  return room;
}

function skipCountdown(room: GameRoom) {
  while (room.phase === 'countdown') room.step(DT);
  room.getSnapshot();
}

const player = (room: GameRoom, id: string) => room.players.get(id)!;

function place(room: GameRoom, id: string, x: number, y = SKY_Y) {
  const body = player(room, id).body!;
  Matter.Body.setPosition(body, { x, y });
  Matter.Body.setVelocity(body, { x: 0, y: 0 });
}

// Derruba todos menos p1 na zona de morte e para no countdown da rodada seguinte.
function advanceToNextRound(room: GameRoom) {
  if (room.phase === 'countdown') skipCountdown(room);
  for (const p of room.players.values()) {
    if (p.id !== 'p1' && p.body) place(room, p.id, 500, 1100);
  }
  room.step(DT);
  while (room.phase === 'round_end') room.step(DT);
}

// Rodada 2 em andamento com a regra pedida (null = rodada normal).
function startSecondRound(rule: RoundModifierId | null, map: MapId = 'trampoline', playerCount = 2) {
  const random = rule === null ? sequence(NO_ROLL) : sequence(ROLL, PICK[rule]);
  const room = startMatch(random, map, playerCount);
  advanceToNextRound(room);
  skipCountdown(room);
  return room;
}

// Mantém todos acima de tudo, para a rodada continuar em 'playing'.
function hover(room: GameRoom, times = 1): GameEvent[] {
  const events: GameEvent[] = [];
  for (let i = 0; i < times; i++) {
    let x = 500;
    for (const p of room.players.values()) {
      if (p.body) place(room, p.id, (x += 100), -600);
    }
    room.step(DT);
    events.push(...room.getSnapshot().events);
  }
  return events;
}

// Devolve cada arma nova e o número do passo em que ela surgiu.
function watchDrops(room: GameRoom, steps: number) {
  const known = new Set(room.getSnapshot().pickups.map((p) => p.id));
  const drops: { step: number; x: number; y: number }[] = [];
  let mostOnGround = known.size;
  for (let step = 1; step <= steps; step++) {
    hover(room);
    const { pickups } = room.getSnapshot();
    mostOnGround = Math.max(mostOnGround, pickups.length);
    for (const p of pickups) {
      if (known.has(p.id)) continue;
      known.add(p.id);
      drops.push({ step, x: p.x, y: p.y });
    }
  }
  const gaps = drops.slice(1).map((drop, i) => drop.step - drops[i].step);
  return { drops, gaps, mostOnGround };
}

function fallDistance(room: GameRoom) {
  place(room, 'p1', 100, 0);
  place(room, 'p2', 1180, 0);
  for (let i = 0; i < 30; i++) room.step(DT);
  return player(room, 'p1').body!.position.y;
}

function bodySize(room: GameRoom, id: string) {
  const { min, max } = player(room, id).body!.bounds;
  return { width: Math.round(max.x - min.x), height: Math.round(max.y - min.y) };
}

// Põe p2 a 'aboveLava' px acima da lava e avança um passo.
function dipNearLava(room: GameRoom, aboveLava: number) {
  place(room, 'p1', 640, -600);
  place(room, 'p2', 100, room.getSnapshot().lavaY! - aboveLava);
  room.step(DT);
  return player(room, 'p2').alive;
}

function input(room: GameRoom, id: string, changes: Partial<PlayerInput>) {
  room.setInput(id, { ...IDLE, ...changes });
}

// Cada passo recoloca os jogadores, para que eles não caiam nem se afastem.
function tick(room: GameRoom, positions: Record<string, number>, times = 1): GameEvent[] {
  const events: GameEvent[] = [];
  for (let i = 0; i < times; i++) {
    for (const [id, x] of Object.entries(positions)) {
      if (player(room, id).body) place(room, id, x);
    }
    room.step(DT);
    events.push(...room.getSnapshot().events);
  }
  return events;
}

// p1 (600) bate para a direita; p2 (632) é o alvo.
const DUEL = { p1: 600, p2: 632 };

describe('Rodadas malucas: sorteio', () => {
  it('comp. 1: na rodada 1 devolve null e não chama random', () => {
    const random = vi.fn(() => 0);

    const rule = pickRoundModifier(1, null, 'classic', random);

    expect(rule).toBeNull();
    expect(random).not.toHaveBeenCalled();
  });

  it.each([
    [0.3999, 'low_gravity'],
    [0.4, null],
  ])('comp. 2: com o primeiro sorteio %s, o resultado é %s', (chance, expected) => {
    expect(pickRoundModifier(2, null, 'classic', sequence(chance, 0))).toBe(expected);
  });

  it.each([
    [0, 'low_gravity'],
    [0.1999, 'low_gravity'],
    [0.2, 'hammer_time'],
    [0.4, 'one_hp'],
    [0.6, 'weapon_rain'],
    [0.8, 'giants'],
    [0.9999, 'giants'],
  ])('comp. 3: o segundo sorteio %s escolhe %s', (choice, expected) => {
    expect(pickRoundModifier(2, null, 'classic', sequence(ROLL, choice))).toBe(expected);
  });

  it.each([
    ['low_gravity', 'classic', ['hammer_time', 'one_hp', 'weapon_rain', 'giants']],
    ['one_hp', 'classic', ['low_gravity', 'hammer_time', 'weapon_rain', 'giants']],
    ['giants', 'classic', ['low_gravity', 'hammer_time', 'one_hp', 'weapon_rain']],
  ] as const)('comp. 4: depois de %s, essa regra não sai', (previous, map, allowed) => {
    const picked = [0, 0.25, 0.5, 0.75].map((v) =>
      pickRoundModifier(3, previous, map, sequence(ROLL, v))
    );

    expect(picked).toEqual(allowed);
  });

  it('comp. 5: no mapa space, low_gravity não sai', () => {
    const picked = [0, 0.25, 0.5, 0.75].map((v) =>
      pickRoundModifier(2, null, 'space', sequence(ROLL, v))
    );

    expect(picked).toEqual(['hammer_time', 'one_hp', 'weapon_rain', 'giants']);
  });

  it('comp. 1 e 6: a primeira rodada da partida é normal e não usa random', () => {
    const random = vi.fn(() => 0);

    const room = startMatch(random);

    expect(room.getSnapshot().modifier).toBeNull();
    expect(random).not.toHaveBeenCalled();
  });

  it('comp. 6: a partida nova começa sem regra e sem regra anterior', () => {
    const room = startMatch(sequence(ROLL, PICK.low_gravity, ROLL, PICK.low_gravity));
    advanceToNextRound(room);
    player(room, 'p1').score = 4;
    advanceToNextRound(room);
    expect(room.phase).toBe('match_end');

    room.rematch('p1');
    room.stopLoop();
    const firstRound = room.getSnapshot();
    advanceToNextRound(room);

    expect(firstRound.modifier).toBeNull();
    expect(firstRound.gravityScale).toBe(1);
    expect(room.getSnapshot().modifier).toBe('low_gravity');
  });
});

describe('Rodadas malucas: efeitos', () => {
  it('comp. 7: em low_gravity a queda usa 0.45 da gravidade do mapa', () => {
    const normal = fallDistance(startSecondRound(null));

    const low = fallDistance(startSecondRound('low_gravity'));

    expect(low / normal).toBeCloseTo(0.45, 2);
  });

  it('comp. 8 e 14: em hammer_time os jogadores e as 2 armas iniciais são hammer com 8', () => {
    const room = startMatch(sequence(ROLL, PICK.hammer_time));

    advanceToNextRound(room);

    const { players, pickups } = room.getSnapshot();
    expect(players.map((p) => [p.weapon, p.ammo])).toEqual([['hammer', 8], ['hammer', 8]]);
    expect(pickups.map((p) => [p.weapon, p.ammo])).toEqual([['hammer', 8], ['hammer', 8]]);
  });

  it('comp. 8: em hammer_time a arma que surge durante a rodada é hammer', () => {
    const room = startSecondRound('hammer_time');

    const { drops } = watchDrops(room, 400);

    expect(drops.length).toBeGreaterThan(0);
    expect(room.getSnapshot().pickups.filter((p) => p.weapon !== 'hammer' || p.ammo !== 8)).toEqual([]);
  });

  it('comp. 9: em one_hp todos têm hp 1 e maxHp 1', () => {
    const room = startSecondRound('one_hp', 'trampoline', 3);

    const { players } = room.getSnapshot();

    expect(players.map((p) => [p.hp, p.maxHp])).toEqual([[1, 1], [1, 1], [1, 1]]);
  });

  it.each(['fists', 'katana'] as const)('comp. 9: em one_hp o golpe defendido de %s causa 0', (weapon) => {
    const room = startSecondRound('one_hp');
    player(room, 'p1').weapon = weapon;
    player(room, 'p1').ammo = weapon === 'fists' ? -1 : 14;
    input(room, 'p2', { block: true, aimAngle: Math.PI });
    tick(room, DUEL, 20); // 333 ms: fora da janela de aparo

    input(room, 'p1', { attack: true });
    const events = tick(room, DUEL);

    expect(events.find((e) => e.type === 'hit')).toMatchObject({ blocked: true, damage: 0 });
    expect(player(room, 'p2')).toMatchObject({ alive: true, hp: 1 });
  });

  it('comp. 9: em one_hp a explosão defendida causa 0', () => {
    const room = startSecondRound('one_hp');
    const positions = { p1: 300, p2: 600 };
    player(room, 'p1').weapon = 'rocket';
    player(room, 'p1').ammo = 3;
    input(room, 'p2', { block: true, aimAngle: Math.PI });
    tick(room, positions, 20); // 333 ms: fora da janela de aparo

    input(room, 'p1', { attack: true });
    const events = tick(room, positions, 40);

    expect(events.find((e) => e.type === 'hit')).toMatchObject({ blocked: true, damage: 0 });
    expect(player(room, 'p2')).toMatchObject({ alive: true, hp: 1 });
  });

  it('comp. 9: em one_hp o golpe não defendido mata', () => {
    const room = startSecondRound('one_hp');

    input(room, 'p1', { attack: true });
    tick(room, DUEL);

    expect(player(room, 'p2').alive).toBe(false);
  });

  it('comp. 9: em one_hp o fogo mata', () => {
    const room = startSecondRound('one_hp');
    player(room, 'p2').burnTimer = 2;

    tick(room, { p1: 300, p2: 900 }, 40);

    expect(player(room, 'p2').alive).toBe(false);
  });

  it('comp. 9: em one_hp a explosão não defendida mata', () => {
    const room = startSecondRound('one_hp');
    player(room, 'p1').weapon = 'rocket';
    player(room, 'p1').ammo = 3;
    input(room, 'p1', { attack: true });

    tick(room, { p1: 300, p2: 600 }, 40);

    expect(player(room, 'p2').alive).toBe(false);
    expect(player(room, 'p1').alive).toBe(true);
  });

  it('comp. 10: em weapon_rain a primeira arma da chuva surge 900 ms depois do início de playing', () => {
    const [first] = watchDrops(startSecondRound('weapon_rain'), 100).drops;

    expect(first.step).toBeGreaterThanOrEqual(54);
    expect(first.step).toBeLessThanOrEqual(55);
  });

  it('comp. 14: em weapon_rain as 2 armas iniciais surgem nas zonas do mapa', () => {
    const room = startMatch(sequence(ROLL, PICK.weapon_rain));
    const classicZones = [[640, 120], [390, 200], [890, 200], [210, 300], [1070, 300], [640, 420]];

    advanceToNextRound(room);

    const { pickups } = room.getSnapshot();
    const outsideZones = pickups.filter(
      (p) => !classicZones.some(([x, y]) => Math.abs(p.x - x) <= 30 && p.y === y)
    );
    expect(pickups).toHaveLength(2);
    expect(outsideZones).toEqual([]);
  });

  it('comp. 10: em weapon_rain surge uma arma a cada 900 ms', () => {
    const { gaps } = watchDrops(startSecondRound('weapon_rain'), 500);

    expect(gaps.length).toBeGreaterThanOrEqual(7);
    expect(gaps.filter((g) => g < 54 || g > 55)).toEqual([]);
  });

  it.each([0, 0.9999])('comp. 10: a arma surge em y=-20 com x entre 100 e 1180 (sorteio %s)', (value) => {
    const room = startSecondRound('weapon_rain');
    vi.mocked(Math.random).mockReturnValue(value);

    const [drop] = watchDrops(room, 100).drops;

    expect(drop.y).toBeCloseTo(-20, 0);
    expect(drop.x).toBeGreaterThanOrEqual(100);
    expect(drop.x).toBeLessThanOrEqual(1180);
  });

  it('comp. 10: o x da arma da chuva varia com o sorteio', () => {
    const dropX = (value: number) => {
      const room = startSecondRound('weapon_rain');
      vi.mocked(Math.random).mockReturnValue(value);
      const x = watchDrops(room, 100).drops[0].x;
      vi.mocked(Math.random).mockReturnValue(0.1);
      return x;
    };

    expect(dropX(0.9999) - dropX(0)).toBeGreaterThan(900);
  });

  it('comp. 10: em weapon_rain o limite no chão é 14', () => {
    const { mostOnGround } = watchDrops(startSecondRound('weapon_rain'), 1200);

    expect(mostOnGround).toBe(14);
  });

  it('comp. 11: em giants o corpo tem 1.5x o tamanho, com hp e maxHp 150', () => {
    const room = startSecondRound('giants');

    const { players } = room.getSnapshot();

    expect(players.map((p) => [p.hp, p.maxHp, p.bodyScale])).toEqual([[150, 150, 1.5], [150, 150, 1.5]]);
    expect(bodySize(room, 'p1')).toEqual({ width: 39, height: 87 });
  });

  it('comp. 11: o gigante nasce acima da plataforma, sem ficar preso', () => {
    const room = startMatch(sequence(ROLL, PICK.giants), 'trampoline', 8);
    advanceToNextRound(room);
    const { platforms } = room.getSnapshot();
    const stuck = [...room.players.values()].filter((p) =>
      platforms.some(({ x, y, width, height }) =>
        Matter.Bounds.overlaps(p.body!.bounds, {
          min: { x: x - width / 2, y: y - height / 2 },
          max: { x: x + width / 2, y: y + height / 2 },
        })
      )
    );

    skipCountdown(room);
    room.step(DT);

    expect(stuck.map((p) => p.id)).toEqual([]);
    expect(room.getSnapshot().players.filter((p) => !p.grounded)).toEqual([]);
  });

  it.each([null, 'low_gravity', 'hammer_time', 'weapon_rain'] as const)(
    'comp. 12: com a regra %s, maxHp é 100 e bodyScale é 1',
    (rule) => {
      const room = startSecondRound(rule);

      const { players, modifier } = room.getSnapshot();

      expect(modifier).toBe(rule);
      expect(players.map((p) => [p.hp, p.maxHp, p.bodyScale])).toEqual([[100, 100, 1], [100, 100, 1]]);
      expect(bodySize(room, 'p1')).toEqual({ width: 26, height: 58 });
    }
  );

  it('comp. 12: em one_hp bodyScale é 1', () => {
    const room = startSecondRound('one_hp');

    expect(room.getSnapshot().players.map((p) => p.bodyScale)).toEqual([1, 1]);
  });

  it.each([null, 'giants'] as const)(
    'comp. 12: com a regra %s, o intervalo é 4500 ms e o limite é 5',
    (rule) => {
      const { gaps, mostOnGround } = watchDrops(startSecondRound(rule), 1500);

      expect(gaps.length).toBeGreaterThanOrEqual(2);
      expect(gaps.filter((g) => g < 270 || g > 271)).toEqual([]);
      expect(mostOnGround).toBe(5);
    }
  );

  it.each([
    [null, 'trampoline', 1],
    [null, 'ice', 0.48],
    ['low_gravity', 'trampoline', 0.45],
    ['giants', 'trampoline', 1],
  ] as const)('comp. 13: regra %s, mapa anterior %s: gravityScale %s', (rule, map, expected) => {
    const room = startSecondRound(rule, map);

    expect(room.getSnapshot().gravityScale).toBeCloseTo(expected, 5);
  });

  it('comp. 13: no space com regra, gravityScale continua 0.48', () => {
    // No 'space' há 4 regras permitidas; 0.3 escolhe one_hp.
    const room = startMatch(sequence(ROLL, 0.3), 'ice');
    advanceToNextRound(room);

    const { modifier, gravityScale } = room.getSnapshot();

    expect(modifier).toBe('one_hp');
    expect(gravityScale).toBeCloseTo(0.48, 5);
  });

  // O mapa seguinte a 'classic' é 'volcano'. 0.4 da altura: gigante 34.8 px, normal 23.2 px.
  it.each([
    ['giants', 33, false],
    ['giants', 37, true],
    [null, 33, true],
  ] as const)('comp. 15: regra %s, centro %s px acima da lava: vivo = %s', (rule, above, alive) => {
    const room = startSecondRound(rule, 'classic');

    expect(dipNearLava(room, above)).toBe(alive);
  });
});

describe('Rodadas malucas: nunca', () => {
  it('nunca: a mesma regra sai em duas rodadas seguidas', () => {
    const room = startMatch(() => 0);
    const rules: (RoundModifierId | null)[] = [];

    for (let i = 0; i < 3; i++) {
      advanceToNextRound(room);
      rules.push(room.getSnapshot().modifier);
    }

    expect(rules).toEqual(['low_gravity', 'hammer_time', 'low_gravity']);
  });

  it.each(['low_gravity', 'hammer_time', 'one_hp', 'weapon_rain', 'giants'] as const)(
    'nunca: o efeito de %s passa para a rodada seguinte',
    (rule) => {
      const room = startSecondRound(rule);

      advanceToNextRound(room);
      const { modifier, gravityScale, players, pickups } = room.getSnapshot();
      skipCountdown(room);

      expect(modifier).toBeNull();
      expect(gravityScale).toBe(1);
      expect(players.map((p) => [p.hp, p.maxHp, p.bodyScale, p.weapon])).toEqual([
        [100, 100, 1, 'fists'],
        [100, 100, 1, 'fists'],
      ]);
      expect(pickups.map((p) => p.weapon)).toEqual(['pistol', 'pistol']);
      expect(bodySize(room, 'p1')).toEqual({ width: 26, height: 58 });
    }
  );

  it('nunca: a gravidade baixa continua na física da rodada seguinte', () => {
    const reference = startSecondRound(null);
    advanceToNextRound(reference);
    skipCountdown(reference);
    const room = startSecondRound('low_gravity');

    advanceToNextRound(room);
    skipCountdown(room);

    expect(fallDistance(room)).toBeCloseTo(fallDistance(reference), 5);
  });

  it('nunca: o intervalo da chuva de armas continua na rodada seguinte', () => {
    const room = startSecondRound('weapon_rain');
    advanceToNextRound(room);
    skipCountdown(room);

    const { gaps } = watchDrops(room, 700);

    expect(gaps.length).toBeGreaterThanOrEqual(1);
    expect(gaps.filter((g) => g < 270 || g > 271)).toEqual([]);
  });

  it('nunca: uma rodada one_hp começa com mais de 1 de vida, mesmo depois de giants', () => {
    // Depois de giants sobram 4 regras; 0.6 escolhe one_hp.
    const room = startMatch(sequence(ROLL, PICK.giants, ROLL, 0.6));
    advanceToNextRound(room);

    advanceToNextRound(room);

    const { modifier, players } = room.getSnapshot();
    expect(modifier).toBe('one_hp');
    expect(players.map((p) => [p.hp, p.maxHp])).toEqual([[1, 1], [1, 1]]);
  });
});

describe('Rodadas malucas: corridas em par', () => {
  const STEPS_PAST_SUDDEN_DEATH = 2701; // 45017 ms

  it('corrida: na morte súbita com giants, a lava usa a altura do gigante', () => {
    const room = startSecondRound('giants');

    const events = hover(room, STEPS_PAST_SUDDEN_DEATH);

    expect(events.filter((e) => e.type === 'sudden_death')).toHaveLength(1);
    expect(room.getSnapshot().modifier).toBe('giants');
    expect(dipNearLava(room, 33)).toBe(false);
  });

  it('corrida: na chuva de armas, a lava da morte súbita remove as armas', () => {
    const room = startSecondRound('weapon_rain');
    hover(room, STEPS_PAST_SUDDEN_DEATH);
    const resting = room.getSnapshot().pickups.map((p) => p.id);

    hover(room, 24 * 60); // a lava sobe 720 px

    const { pickups, lavaY, modifier } = room.getSnapshot();
    expect(resting).toHaveLength(14);
    expect(modifier).toBe('weapon_rain');
    expect(pickups.filter((p) => resting.includes(p.id))).toEqual([]);
    expect(pickups.filter((p) => p.y > lavaY! + 10)).toEqual([]);
  });
});

describe('Rodadas malucas: alcance do gigante', () => {
  // Golpe a partir de x=300; o alvo fica 'distance' px à direita, na mesma altura.
  const punchHits = (rule: RoundModifierId | null, distance: number) => {
    const room = startSecondRound(rule);
    input(room, 'p1', { attack: true });
    return tick(room, { p1: 300, p2: 300 + distance }).some((e) => e.type === 'hit');
  };

  // p1 aperta pegar a 'distance' px de uma arma inicial, já parada na plataforma.
  const picksWeapon = (rule: RoundModifierId | null, distance: number) => {
    const room = startSecondRound(rule);
    const [weapon] = room.getSnapshot().pickups;
    place(room, 'p1', weapon.x - distance, weapon.y);
    place(room, 'p2', 1180);
    input(room, 'p1', { pickup: true });
    room.step(DT);
    return player(room, 'p1').weapon !== 'fists';
  };

  // Punho: 62 px com o corpo normal e 93 px no gigante.
  it.each([
    ['giants', 91, true],
    ['giants', 95, false],
    [null, 60, true],
    [null, 64, false],
  ] as const)('comp. 20 e 22: regra %s, soco a %s px acerta = %s', (rule, distance, hits) => {
    expect(punchHits(rule, distance)).toBe(hits);
  });

  // Martelo com carga cheia: (64 + 26 + 18) * 1.5 = 162 px no gigante.
  it.each([
    [160, true],
    [165, false],
  ])('comp. 20: martelo carregado do gigante a %s px acerta = %s', (distance, hits) => {
    const room = startSecondRound('giants');
    const positions = { p1: 300, p2: 300 + distance };
    player(room, 'p1').weapon = 'hammer';
    player(room, 'p1').ammo = 8;
    input(room, 'p1', { attack: true });
    tick(room, positions, 80); // carga cheia

    input(room, 'p1', {});
    const events = tick(room, positions);

    expect(events.some((e) => e.type === 'hit')).toBe(hits);
  });

  // Pegar arma: 58 px com o corpo normal e 87 px no gigante.
  it.each([
    ['giants', 85, true],
    ['giants', 89, false],
    [null, 57, true],
    [null, 59, false],
  ] as const)('comp. 21 e 22: regra %s, arma a %s px é pega = %s', (rule, distance, picks) => {
    expect(picksWeapon(rule, distance)).toBe(picks);
  });
});
