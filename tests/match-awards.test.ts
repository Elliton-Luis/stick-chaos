import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Matter from 'matter-js';
import { GameRoom } from '../src/server/game.js';
import type { PlayerInput } from '../src/shared/types.js';

const DT = 1000 / 60;
const SKY_Y = 100; // acima de todas as plataformas do mapa 'classic'
const OUT_Y = 1000; // abaixo do limite do mapa
const IDLE: PlayerInput = {
  left: false, right: false, jump: false, crouch: false, attack: false,
  block: false, pickup: false, throwWeapon: false, aimAngle: 0, seq: 0,
};
// p1 (600) soca para a direita; p2 (632) é o alvo.
const DUEL = { p1: 600, p2: 632 };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(1_000_000);
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function startMatch(playerCount = 2) {
  const room = new GameRoom('TEST', 'p1', () => {}, () => {}, () => 0.99);
  for (let i = 1; i <= playerCount; i++) room.addPlayer(`p${i}`, `Player${i}`);
  room.setPreferredMap('classic');
  room.startGame('p1');
  room.stopLoop();
  skipCountdown(room);
  return room;
}

function skipCountdown(room: GameRoom) {
  while (room.phase === 'countdown') room.step(DT);
  room.getSnapshot();
}

const player = (room: GameRoom, id: string) => room.players.get(id)!;
const awards = (room: GameRoom) => room.getSnapshot().awards;

function place(room: GameRoom, id: string, x: number, y = SKY_Y) {
  const body = player(room, id).body!;
  Matter.Body.setPosition(body, { x, y });
  Matter.Body.setVelocity(body, { x: 0, y: 0 });
}

function input(room: GameRoom, id: string, changes: Partial<PlayerInput>) {
  room.setInput(id, { ...IDLE, ...changes });
}

// Cada passo recoloca os jogadores, para que eles não caiam nem se afastem.
function tick(room: GameRoom, positions: Record<string, number>, times = 1) {
  for (let i = 0; i < times; i++) {
    for (const [id, x] of Object.entries(positions)) place(room, id, x);
    vi.setSystemTime(Date.now() + 10);
    room.step(10);
    room.getSnapshot();
  }
}

function punch(room: GameRoom, positions: Record<string, number> = DUEL) {
  input(room, 'p1', { attack: true });
  tick(room, positions);
  input(room, 'p1', {});
  tick(room, positions, 60); // espera o intervalo entre golpes e o atordoamento
}

function parriedPunch(room: GameRoom, positions: Record<string, number> = DUEL) {
  input(room, 'p2', { block: true, aimAngle: Math.PI });
  tick(room, positions);
  punch(room, positions);
  input(room, 'p2', {});
  tick(room, positions, 30);
}

function fall(room: GameRoom, ...ids: string[]) {
  for (const id of ids) place(room, id, 600, OUT_Y);
  room.step(10);
}

// Deixa p1 a um ponto da vitória e elimina todos os outros no mesmo passo.
function finishByHp(room: GameRoom) {
  player(room, 'p1').score = 4;
  place(room, 'p1', 600);
  for (const p of room.players.values()) if (p.id !== 'p1') p.hp = 0;
  room.step(10);
  expect(room.phase).toBe('match_end');
}

function finishByFall(room: GameRoom, ...ids: string[]) {
  player(room, 'p1').score = 4;
  place(room, 'p1', 600);
  fall(room, ...ids);
  expect(room.phase).toBe('match_end');
}

function nextRound(room: GameRoom) {
  while (room.phase === 'round_end') room.step(DT);
  skipCountdown(room);
}

const award = (room: GameRoom, id: string) => awards(room).find((a) => a.id === id);

describe('Prêmios — contagem', () => {
  it('comp. 5: a contagem soma todas as rodadas da partida', () => {
    const room = startMatch();
    fall(room, 'p2');
    nextRound(room);

    finishByFall(room, 'p2');

    expect(award(room, 'most_falls')).toMatchObject({ playerId: 'p2', value: 2 });
  });

  it('comp. 5 e Nunca: a revanche começa com a contagem zerada', () => {
    const room = startMatch(3);
    punch(room, { ...DUEL, p3: 200 });
    finishByFall(room, 'p2', 'p3');
    room.rematch('p1');
    room.stopLoop();
    skipCountdown(room);
    fall(room, 'p3');

    finishByHp(room);

    expect(awards(room).map((a) => [a.id, a.playerId, a.value])).toEqual([['most_falls', 'p3', 1]]);
  });

  it('comp. 5 e Nunca: a partida depois do lobby começa com a contagem zerada', () => {
    const room = startMatch();
    finishByFall(room, 'p2');
    room.returnToLobby();
    room.startGame('p1');
    room.stopLoop();
    skipCountdown(room);

    finishByHp(room);

    expect(awards(room)).toEqual([]);
  });

  it.each([
    { waitMs: 5000, kills: 1 },
    { waitMs: 5001, kills: undefined },
  ])('comp. 6: queda $waitMs ms depois do golpe dá abates $kills ao agressor', ({ waitMs, kills }) => {
    const room = startMatch();
    input(room, 'p1', { attack: true });
    tick(room, DUEL);
    input(room, 'p1', {});
    vi.setSystemTime(Date.now() + waitMs);

    finishByFall(room, 'p2');

    expect(award(room, 'most_kills')?.value).toBe(kills);
  });

  it('comp. 7: o dano soma a vida que os golpes tiraram do outro', () => {
    const room = startMatch();
    punch(room);
    punch(room);
    expect(player(room, 'p2').hp).toBe(78);

    finishByHp(room);

    expect(award(room, 'most_damage')).toMatchObject({ playerId: 'p1', value: 22 });
  });

  it('comp. 7 e 13: golpe defendido conta só a vida tirada', () => {
    const room = startMatch();
    input(room, 'p2', { block: true, aimAngle: Math.PI });
    tick(room, DUEL, 30); // a janela de aparo acaba
    punch(room);
    expect(player(room, 'p2').hp).toBe(97);

    finishByHp(room);

    expect(award(room, 'most_damage')?.value).toBe(3);
    expect(award(room, 'most_parries')).toBeUndefined();
  });

  it('comp. 7: dano em si mesmo não conta', () => {
    const room = startMatch();
    Object.assign(player(room, 'p1'), { weapon: 'rocket', ammo: 1 });
    input(room, 'p1', { attack: true });
    tick(room, { p1: 600, p2: 660 });
    input(room, 'p1', {});
    tick(room, { p1: 600, p2: 660 }, 10);
    expect(player(room, 'p1').hp).toBeLessThan(100);
    const lostByTarget = 100 - player(room, 'p2').hp;
    expect(lostByTarget).toBeGreaterThan(0);

    finishByHp(room);

    expect(award(room, 'most_damage')).toMatchObject({ playerId: 'p1', value: lostByTarget });
  });

  it('comp. 7: dano do fogo ao longo do tempo não conta', () => {
    const room = startMatch();
    Object.assign(player(room, 'p2'), { burnTimer: 1, lastDamagerId: 'p1', lastDamagedAt: Date.now() });
    tick(room, DUEL, 100);
    expect(player(room, 'p2').hp).toBeLessThan(100);

    finishByHp(room);

    expect(award(room, 'most_damage')).toBeUndefined();
  });

  it('comp. 7 e 14: o golpe final conta, sem o dano acima da vida restante', () => {
    const room = startMatch();
    player(room, 'p1').score = 4;
    player(room, 'p2').hp = 4;
    input(room, 'p1', { attack: true });

    tick(room, DUEL);

    expect(room.phase).toBe('match_end');
    expect(award(room, 'most_damage')?.value).toBe(4);
    expect(award(room, 'most_kills')?.value).toBe(1);
  });

  it('comp. 8: cada aparo conta 1 para quem aparou', () => {
    const room = startMatch();
    parriedPunch(room);
    parriedPunch(room);

    finishByHp(room);

    expect(award(room, 'most_parries')).toMatchObject({ playerId: 'p2', value: 2 });
  });

  it('comp. 9: queda do mapa sem agressor conta para a vítima e não dá abate', () => {
    const room = startMatch();

    finishByFall(room, 'p2');

    expect(awards(room).map((a) => [a.id, a.playerId, a.value])).toEqual([['most_falls', 'p2', 1]]);
  });

  it('comp. 9: queda depois de um golpe conta para a vítima e dá abate ao agressor', () => {
    const room = startMatch();
    punch(room);

    finishByFall(room, 'p2');

    expect(award(room, 'most_falls')).toMatchObject({ playerId: 'p2', value: 1 });
    expect(award(room, 'most_kills')).toMatchObject({ playerId: 'p1', value: 1 });
  });

  it('comp. 9: queda na lava conta para a vítima', () => {
    const room = startMatch();
    player(room, 'p1').score = 4;
    place(room, 'p1', 600);
    place(room, 'p2', 900, 300);
    (room as unknown as { lavaY: number }).lavaY = 300;

    room.step(10);

    expect(room.phase).toBe('match_end');
    expect(award(room, 'most_falls')).toMatchObject({ playerId: 'p2', value: 1 });
  });

  it('comp. 9: morte por golpe não é queda', () => {
    const room = startMatch();

    finishByHp(room);

    expect(award(room, 'most_falls')).toBeUndefined();
  });
});

describe('Prêmios — entrega', () => {
  it('comp. 10: awards é vazio em toda fase diferente de match_end', () => {
    const room = new GameRoom('TEST', 'p1', () => {}, () => {});
    room.addPlayer('p1', 'Alice');
    room.addPlayer('p2', 'Bob');
    expect(awards(room)).toEqual([]);
    room.startGame('p1');
    room.stopLoop();
    expect(awards(room)).toEqual([]);
    skipCountdown(room);
    fall(room, 'p2');
    expect(room.phase).toBe('round_end');
    expect(awards(room)).toEqual([]);
    nextRound(room);
    expect(awards(room)).toEqual([]);
    finishByFall(room, 'p2');

    room.returnToLobby();

    expect(awards(room)).toEqual([]);
  });

  it('comp. 11 e 13: os quatro prêmios saem na ordem fixa, com título e valor inteiro', () => {
    const room = startMatch(3);
    const positions = { ...DUEL, p3: 200 };
    parriedPunch(room, positions);
    punch(room, positions);
    player(room, 'p1').score = 4;
    player(room, 'p2').hp = 0;

    fall(room, 'p3');

    expect(awards(room)).toEqual([
      { id: 'most_kills', title: 'Carrasco', playerId: 'p1', playerName: 'Player1', value: 1 },
      { id: 'most_damage', title: 'Demolidor', playerId: 'p1', playerName: 'Player1', value: 11 },
      { id: 'most_parries', title: 'Muralha', playerId: 'p2', playerName: 'Player2', value: 1 },
      { id: 'most_falls', title: 'Amigo do Abismo', playerId: 'p3', playerName: 'Player3', value: 1 },
    ]);
  });

  it('comp. 12: no empate, ganha quem entrou antes na sala, não quem marcou antes', () => {
    const room = startMatch(3);
    fall(room, 'p3');

    finishByFall(room, 'p2');

    expect(award(room, 'most_falls')).toMatchObject({ playerId: 'p2', value: 1 });
  });

  it('comp. 13 e corrida: quem sai em match_end some dos prêmios e a tela continua', () => {
    const room = startMatch(3);
    finishByFall(room, 'p2', 'p3');

    room.removePlayer('p2');

    expect(room.phase).toBe('match_end');
    expect(awards(room).filter((a) => a.playerId === 'p2')).toEqual([]);
  });

  it('corrida: se sobra menos de 2 jogadores, a sala volta ao lobby sem prêmios', () => {
    const room = startMatch();
    finishByFall(room, 'p2');

    room.removePlayer('p2');

    expect(room.phase).toBe('lobby');
    expect(awards(room)).toEqual([]);
  });
});

// p2 atira em p1 e morre com a bala no ar; a bala chega depois do fim da rodada.
function lateBullet(room: GameRoom, p1Score: number, parries: boolean) {
  Object.assign(player(room, 'p2'), { weapon: 'pistol', ammo: 1 });
  input(room, 'p2', { attack: true, aimAngle: Math.PI });
  tick(room, { p1: 600, p2: 800 });
  input(room, 'p2', {});
  player(room, 'p1').score = p1Score;
  player(room, 'p2').hp = 0;
  place(room, 'p1', 600);
  room.step(10);
  const winner = player(room, 'p1');
  expect(winner.hp).toBe(100);
  if (parries) Object.assign(winner, { blocking: true, parryWindowMs: 10_000 });
  const types: string[] = [];
  for (let i = 0; i < 40; i++) {
    place(room, 'p1', 600);
    room.step(DT);
    types.push(...room.getSnapshot().events.map((e) => e.type));
  }
  expect(types).toContain(parries ? 'parry' : 'hit');
}

const LATE_BULLETS = [
  { what: 'golpe', parries: false, id: 'most_damage', playerId: 'p2' },
  { what: 'aparo', parries: true, id: 'most_parries', playerId: 'p1' },
];

describe('Prêmios — esclarecimentos', () => {
  it('esclarecimento 1: se o ganhador sai em match_end, o prêmio passa ao próximo', () => {
    const room = startMatch(3);
    fall(room, 'p2', 'p3');
    nextRound(room);
    player(room, 'p3').hp = 0; // morte sem queda
    finishByFall(room, 'p2');
    expect(award(room, 'most_falls')).toMatchObject({ playerId: 'p2', value: 2 });

    room.removePlayer('p2');

    expect(award(room, 'most_falls')).toMatchObject({ playerId: 'p3', value: 1 });
  });

  it.each(LATE_BULLETS)('esclarecimento 2: $what na câmera lenta final não conta', ({ parries, id }) => {
    const room = startMatch();

    lateBullet(room, 4, parries);

    expect(room.phase).toBe('match_end');
    expect(award(room, id)).toBeUndefined();
  });

  it.each(LATE_BULLETS)('esclarecimento 2: $what em round_end conta', ({ parries, id, playerId }) => {
    const room = startMatch();
    lateBullet(room, 0, parries);
    expect(room.phase).toBe('round_end');
    nextRound(room);

    finishByHp(room);

    expect(award(room, id)?.playerId).toBe(playerId);
  });
});
