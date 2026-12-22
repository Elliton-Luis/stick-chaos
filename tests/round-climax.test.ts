import { describe, it, expect } from 'vitest';
import Matter from 'matter-js';
import { GameRoom } from '../src/server/game.js';
import type { GameEvent, MapId } from '../src/shared/types.js';

const DT = 1000 / 60;

function startRound(map: MapId = 'classic', playerCount = 2) {
  const room = new GameRoom('TEST', 'p1', () => {}, () => {});
  for (let i = 1; i <= playerCount; i++) room.addPlayer(`p${i}`, `Player${i}`);
  room.setPreferredMap(map);
  room.startGame('p1');
  room.stopLoop();
  skipCountdown(room);
  return room;
}

function skipCountdown(room: GameRoom) {
  while (room.phase === 'countdown') room.step(DT);
}

function stepTimes(room: GameRoom, times: number) {
  for (let i = 0; i < times; i++) room.step(DT);
}

function place(room: GameRoom, id: string, x: number, y: number) {
  const body = room.players.get(id)!.body!;
  Matter.Body.setPosition(body, { x, y });
  Matter.Body.setVelocity(body, { x: 0, y: 0 });
}

// Keeps everyone far above the lava, so the round stays in 'playing'.
function hover(room: GameRoom, times: number): GameEvent[] {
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

function eliminate(room: GameRoom, id: string, x = 500, y = 300) {
  place(room, id, x, y);
  room.players.get(id)!.hp = 0;
}

function endRound(room: GameRoom) {
  eliminate(room, 'p2');
  room.step(DT);
}

const suddenDeathEvents = (events: GameEvent[]) => events.filter((e) => e.type === 'sudden_death');

// 2699 steps = 44983 ms; 2701 steps = 45017 ms.
const STEPS_BEFORE_SUDDEN_DEATH = 2699;
const STEPS_AFTER_SUDDEN_DEATH = 2701;

describe('Rodada com clímax: morte súbita', () => {
  it('comp. 1: o relógio conta só o tempo simulado da fase playing', () => {
    const room = startRound();
    expect(room.getSnapshot().suddenDeathInMs).toBe(45000);

    stepTimes(room, 60);

    expect(room.getSnapshot().suddenDeathInMs).toBe(44000);
  });

  it('comp. 1: o relógio volta a zero na rodada seguinte', () => {
    const room = startRound();
    stepTimes(room, 300);
    endRound(room);

    stepTimes(room, 200); // round_end (3200 ms) acabou
    skipCountdown(room);

    expect(room.phase).toBe('playing');
    expect(room.getSnapshot().suddenDeathInMs).toBe(45000);
  });

  it('comp. 2: suddenDeathInMs é inteiro', () => {
    const room = startRound();

    room.step(10.6);

    expect(room.getSnapshot().suddenDeathInMs).toBe(44989);
  });

  it('comp. 2: suddenDeathInMs não fica abaixo de 0', () => {
    const room = startRound();

    hover(room, STEPS_AFTER_SUDDEN_DEATH + 60);

    expect(room.getSnapshot().suddenDeathInMs).toBe(0);
  });

  it('comp. 2: suddenDeathInMs é null em countdown, round_end e match_end', () => {
    const room = new GameRoom('TEST', 'p1', () => {}, () => {});
    room.addPlayer('p1', 'Alice');
    room.addPlayer('p2', 'Bob');
    room.startGame('p1');
    room.stopLoop();
    expect(room.getSnapshot().suddenDeathInMs).toBeNull();

    skipCountdown(room);
    endRound(room);
    expect(room.phase).toBe('round_end');
    expect(room.getSnapshot().suddenDeathInMs).toBeNull();

    stepTimes(room, 200);
    skipCountdown(room);
    room.players.get('p1')!.score = 4;
    endRound(room);
    expect(room.phase).toBe('match_end');
    expect(room.getSnapshot().suddenDeathInMs).toBeNull();
  });

  it('comp. 3: a morte súbita começa em 45000 ms e o evento sai uma única vez', () => {
    const room = startRound();

    const before = hover(room, STEPS_BEFORE_SUDDEN_DEATH);
    const atStart = hover(room, 2);
    const after = hover(room, 600);

    expect(suddenDeathEvents(before)).toHaveLength(0);
    expect(suddenDeathEvents(atStart)).toHaveLength(1);
    expect(suddenDeathEvents(after)).toHaveLength(0);
  });

  it('comp. 4: em mapa sem lava, a lava é null antes e parte de 720', () => {
    const room = startRound('classic');
    hover(room, STEPS_BEFORE_SUDDEN_DEATH);
    expect(room.getSnapshot().lavaY).toBeNull();

    hover(room, 2);

    const lavaY = room.getSnapshot().lavaY!;
    expect(lavaY).toBeGreaterThanOrEqual(718.9);
    expect(lavaY).toBeLessThanOrEqual(720);
  });

  it('comp. 5: no Vulcão, a lava continua da altura atual, sem descer nem saltar', () => {
    const room = startRound('volcano');
    hover(room, STEPS_BEFORE_SUDDEN_DEATH - 1);
    const heights = [room.getSnapshot().lavaY!];

    for (let i = 0; i < 5; i++) {
      hover(room, 1);
      heights.push(room.getSnapshot().lavaY!);
    }

    const rises = heights.slice(1).map((y, i) => heights[i] - y);
    expect(heights[0]).toBe(270);
    expect(Math.min(...rises)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...rises)).toBeLessThanOrEqual(0.6);
    expect(heights.at(-1)!).toBeLessThan(270);
  });

  it.each(['classic', 'volcano'] as const)(
    'comp. 6: na morte súbita a lava sobe 30 px/s e para em -200 (%s)',
    (map) => {
      const room = startRound(map);
      hover(room, STEPS_AFTER_SUDDEN_DEATH);
      const start = room.getSnapshot().lavaY!;

      hover(room, 60);
      const rise = start - room.getSnapshot().lavaY!;
      hover(room, 35 * 60);

      expect(rise).toBeCloseTo(30, 0);
      expect(room.getSnapshot().lavaY).toBe(-200);
    }
  );

  it('comp. 7: antes da morte súbita, a lava do Vulcão sobe 18 px/s e para em 270', () => {
    const room = startRound('volcano');
    const start = room.getSnapshot().lavaY!;

    hover(room, 60);
    const rise = start - room.getSnapshot().lavaY!;
    hover(room, 30 * 60);

    expect(start).toBe(700);
    expect(rise).toBeCloseTo(18, 0);
    expect(room.getSnapshot().lavaY).toBe(270);
  });

  it.each([
    ['round_end', 0],
    ['match_end', 4],
  ] as const)('comp. 7: em %s a lava fica parada', (phase, score) => {
    const room = startRound('volcano');
    room.players.get('p1')!.score = score;
    place(room, 'p1', 640, 160);
    endRound(room);
    expect(room.phase).toBe(phase);
    const lavaY = room.getSnapshot().lavaY;

    stepTimes(room, 120);

    expect(room.getSnapshot().lavaY).toBe(lavaY);
  });

  it.each([
    ['classic', 700], // próximo mapa: volcano
    ['volcano', null], // próximo mapa: bridge
  ] as const)('comp. 8: depois de %s, a lava volta ao valor inicial do mapa novo', (map, lavaY) => {
    const room = startRound(map);
    hover(room, STEPS_AFTER_SUDDEN_DEATH);
    endRound(room);

    stepTimes(room, 200);

    expect(room.phase).toBe('countdown');
    expect(room.getSnapshot().lavaY).toBe(lavaY);
  });
});

describe('Rodada com clímax: última morte', () => {
  it('comp. 9: finalKill recebe a posição da vítima que encerra a rodada', () => {
    const room = startRound();
    eliminate(room, 'p2', 500, 300);

    room.step(DT);

    const { finalKill } = room.getSnapshot();
    expect(finalKill!.x).toBeCloseTo(500, 0);
    expect(Math.abs(finalKill!.y - 300)).toBeLessThan(2);
  });

  it.each([
    ['abaixo', 640, 1100, { x: 640, y: 720 }],
    ['à esquerda', -500, 300, { x: 0 }],
    ['à direita', 2000, 300, { x: 1280 }],
    ['acima', 640, -300, { x: 640, y: 0 }],
  ])('comp. 9: finalKill fica dentro da arena (vítima %s)', (_side, x, y, expected) => {
    const room = startRound();
    eliminate(room, 'p2', x, y);

    room.step(DT);

    expect(room.getSnapshot().finalKill).toMatchObject(expected);
  });

  it('comp. 9: eliminação que não encerra a rodada não preenche finalKill', () => {
    const room = startRound('classic', 3);
    eliminate(room, 'p3');

    room.step(DT);

    const snap = room.getSnapshot();
    expect(room.phase).toBe('playing');
    expect(snap.finalKill).toBeNull();
    expect(snap.slowMotion).toBe(false);
  });

  it('corrida: os dois últimos morrem no mesmo passo, empate com a segunda vítima', () => {
    const room = startRound();
    eliminate(room, 'p1', 300, 300);
    eliminate(room, 'p2', 900, 300);

    room.step(DT);

    const snap = room.getSnapshot();
    expect(snap.roundWinnerName).toBe('Empate');
    expect(snap.finalKill!.x).toBeCloseTo(900, 0);
  });

  it('comp. 10: rodada encerrada por saída de jogador não tem finalKill nem câmera lenta', () => {
    const room = startRound('classic', 3);
    eliminate(room, 'p3');
    room.step(DT);

    room.removePlayer('p2');
    room.step(DT);

    const snap = room.getSnapshot();
    expect(room.phase).toBe('round_end');
    expect(snap.finalKill).toBeNull();
    expect(snap.slowMotion).toBe(false);
  });

  it('comp. 10: saída que devolve a sala ao lobby não tem finalKill nem câmera lenta', () => {
    const room = startRound();

    room.removePlayer('p2');

    const snap = room.getSnapshot();
    expect(snap.finalKill).toBeNull();
    expect(snap.slowMotion).toBe(false);
  });

  it.each([
    ['round_end', 0],
    ['match_end', 4],
  ] as const)('comp. 11: slowMotion dura os primeiros 1200 ms de %s', (phase, score) => {
    const room = startRound();
    room.players.get('p1')!.score = score;

    endRound(room);
    expect(room.phase).toBe(phase);
    expect(room.getSnapshot().slowMotion).toBe(true);
    stepTimes(room, 70); // 1167 ms
    expect(room.getSnapshot().slowMotion).toBe(true);
    stepTimes(room, 4); // 1233 ms
    expect(room.getSnapshot().slowMotion).toBe(false);
  });

  it.each([
    ['round_end', 0],
    ['match_end', 4],
  ] as const)('comp. 12: durante slowMotion a física avança mais devagar (%s)', (phase, score) => {
    const room = startRound();
    room.players.get('p1')!.score = score;
    endRound(room);
    expect(room.phase).toBe(phase);
    const fall = () => {
      place(room, 'p1', 100, 0);
      stepTimes(room, 30);
      return room.players.get('p1')!.body!.position.y;
    };

    const slowFall = fall();
    stepTimes(room, 50); // passa dos 1200 ms
    const normalFall = fall();

    expect(slowFall).toBeGreaterThan(0);
    expect(slowFall).toBeLessThan(normalFall * 0.5);
  });

  it('comp. 12: durante slowMotion o projétil avança a 30% da velocidade', () => {
    const room = startRound();
    const shooter = room.players.get('p1')!;
    shooter.weapon = 'pistol';
    shooter.ammo = 12;
    place(room, 'p1', 100, 100);
    eliminate(room, 'p2', 640, 1100);
    room.setInput('p1', {
      left: false, right: false, jump: false, crouch: false, attack: true,
      block: false, pickup: false, throwWeapon: false, aimAngle: 0, seq: 1,
    });
    room.step(DT);
    const before = room.getSnapshot().projectiles[0].x;

    stepTimes(room, 10);

    const travelled = room.getSnapshot().projectiles[0].x - before;
    expect(travelled).toBeCloseTo(22 * 0.3 * 10, -1); // pistola: 22 px por passo
  });

  it('comp. 12 e 13: round_end continua com 3200 ms, com slowMotion', () => {
    const room = startRound();
    endRound(room);

    stepTimes(room, 190); // 3167 ms
    expect(room.phase).toBe('round_end');
    stepTimes(room, 4); // 3233 ms

    expect(room.phase).toBe('countdown');
  });

  it('comp. 14: a rodada seguinte começa sem finalKill e sem slowMotion', () => {
    const room = startRound();
    endRound(room);

    stepTimes(room, 194);

    const snap = room.getSnapshot();
    expect(room.phase).toBe('countdown');
    expect(snap.finalKill).toBeNull();
    expect(snap.slowMotion).toBe(false);
  });
});

describe('Rodada com clímax: nunca', () => {
  it('nunca: com todos parados, a lava encerra a rodada', () => {
    const room = startRound('classic');

    for (let i = 0; i < 80 * 60 && room.phase === 'playing'; i++) room.step(DT);

    expect(room.phase).not.toBe('playing');
  });

  it('nunca: a morte súbita começa durante o countdown', () => {
    const room = new GameRoom('TEST', 'p1', () => {}, () => {});
    room.addPlayer('p1', 'Alice');
    room.addPlayer('p2', 'Bob');
    room.startGame('p1');
    room.stopLoop();

    room.step(46000);

    expect(suddenDeathEvents(room.getSnapshot().events)).toHaveLength(0);
  });

  it.each([
    ['round_end', 0],
    ['match_end', 4],
  ] as const)('nunca: a morte súbita começa em %s', (phase, score) => {
    const room = startRound();
    hover(room, STEPS_BEFORE_SUDDEN_DEATH);
    room.players.get('p1')!.score = score;
    endRound(room);
    expect(room.phase).toBe(phase);
    room.getSnapshot();

    stepTimes(room, 180);

    expect(suddenDeathEvents(room.getSnapshot().events)).toHaveLength(0);
  });

  it('corrida: última morte no passo em que a morte súbita começa', () => {
    const room = startRound();
    hover(room, STEPS_BEFORE_SUDDEN_DEATH);
    eliminate(room, 'p2');

    room.step(20);

    const snap = room.getSnapshot();
    expect(suddenDeathEvents(snap.events)).toHaveLength(1);
    expect(room.phase).toBe('round_end');
    expect(room.players.get('p1')!.score).toBe(1);
  });
});
