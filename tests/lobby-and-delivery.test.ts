import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Matter from 'matter-js';
import { GameRoom } from '../src/server/game.js';
import type { GameEvent, GameSnapshot, RoomState } from '../src/shared/types.js';

const DT = 1000 / 60;

beforeEach(() => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
});

const rooms: GameRoom[] = [];

afterEach(() => {
  for (const room of rooms.splice(0)) room.stopLoop();
  vi.restoreAllMocks();
});

// p1 é o anfitrião, p2 é convidado; os dois ficam "prontos" e há um bot.
function lobby() {
  const broadcasts: RoomState[] = [];
  const room = new GameRoom('TEST', 'p1', (state: RoomState) => broadcasts.push(state), () => {}, () => 0.99);
  rooms.push(room);
  room.addPlayer('p1', 'Alice');
  room.addPlayer('p2', 'Bob');
  const bot = room.addBot()!;
  room.toggleReady('p1');
  room.toggleReady('p2');
  room.setPreferredMap('classic');
  return { room, bot, broadcasts };
}

function skipCountdown(room: GameRoom) {
  while (room.phase === 'countdown') room.step(DT);
}

function playing() {
  const sala = lobby();
  sala.room.startGame('p1');
  sala.room.stopLoop();
  skipCountdown(sala.room);
  return sala;
}

// p1 vence: os outros saem do mapa.
function winRound(room: GameRoom) {
  for (const p of room.players.values()) {
    Matter.Body.setPosition(p.body!, { x: 600, y: p.id === 'p1' ? 100 : 1000 });
    Matter.Body.setVelocity(p.body!, { x: 0, y: 0 });
  }
  room.step(10);
}

function matchEnd() {
  const sala = playing();
  sala.room.players.get('p1')!.score = 4;
  winRound(sala.room);
  expect(sala.room.phase).toBe('match_end');
  return sala;
}

describe('Voltar ao lobby', () => {
  it('comp. 1: o anfitrião em match_end leva a sala ao lobby', () => {
    const { room, broadcasts } = matchEnd();

    const accepted = room.requestReturnToLobby('p1');

    expect(accepted).toBe(true);
    expect(room.phase).toBe('lobby');
    expect(broadcasts.at(-1)!.phase).toBe('lobby');
  });

  it.each(['p2', 'intruso', ''])('comp. 2 e Nunca: o pedido de "%s" em match_end é recusado', (requester) => {
    const { room, broadcasts } = matchEnd();
    const before = room.getRoomState();
    const sent = broadcasts.length;

    const accepted = room.requestReturnToLobby(requester);

    expect(accepted).toBe(false);
    expect(room.getRoomState()).toEqual(before);
    expect(broadcasts).toHaveLength(sent);
  });

  it.each([
    { phase: 'lobby', reach: () => lobby() },
    {
      phase: 'countdown',
      reach: () => {
        const sala = lobby();
        sala.room.startGame('p1');
        return sala;
      },
    },
    { phase: 'playing', reach: () => playing() },
    {
      phase: 'round_end',
      reach: () => {
        const sala = playing();
        winRound(sala.room);
        return sala;
      },
    },
  ])('comp. 2: o pedido do anfitrião em $phase é recusado', ({ phase, reach }) => {
    const { room, broadcasts } = reach();
    const before = room.getRoomState();
    const sent = broadcasts.length;
    expect(before.phase).toBe(phase);

    const accepted = room.requestReturnToLobby('p1');

    expect(accepted).toBe(false);
    expect(room.getRoomState()).toEqual(before);
    expect(broadcasts).toHaveLength(sent);
  });

  it('comp. 3: jogadores e bots continuam, sem pontos; só os bots ficam prontos', () => {
    const { room, bot } = matchEnd();

    room.requestReturnToLobby('p1');

    expect(room.getRoomState().players.map((p) => [p.id, p.score, p.ready])).toEqual([
      ['p1', 0, false],
      ['p2', 0, false],
      [bot.id, 0, true],
    ]);
  });

  it('esclarecimento 3: a volta ao lobby por falta de jogadores zera os pontos', () => {
    const { room, bot } = matchEnd();
    room.removePlayer('p2');

    room.removePlayer(bot.id);

    expect(room.phase).toBe('lobby');
    expect(room.getRoomState().players.map((p) => p.score)).toEqual([0]);
  });

  it('comp. 4: depois da volta, a sala aceita jogador, bot, mapa e nova partida', () => {
    const { room } = matchEnd();
    room.requestReturnToLobby('p1');

    expect(room.addPlayer('p3', 'Carol')).not.toBeNull();
    expect(room.addBot()).not.toBeNull();
    room.setPreferredMap('ice');
    expect(room.startGame('p1')).toEqual({ ok: true });

    expect(room.phase).toBe('countdown');
    expect(room.getRoomState().currentMap).toBe('ice');
    expect(room.players.size).toBe(5);
  });

  it('corrida: revanche e depois lobby, o segundo pedido é recusado', () => {
    const { room } = matchEnd();
    room.rematch('p1');

    const accepted = room.requestReturnToLobby('p1');

    expect(accepted).toBe(false);
    expect(room.phase).toBe('countdown');
  });

  it('corrida: lobby e depois revanche, a sala continua no lobby', () => {
    const { room } = matchEnd();
    room.requestReturnToLobby('p1');

    room.rematch('p1');

    expect(room.phase).toBe('lobby');
  });
});

describe('Entrega dos eventos', () => {
  const EVENTS: GameEvent[] = [
    { type: 'jump', x: 1, y: 2, playerId: 'p1' },
    { type: 'sudden_death' },
    { type: 'jump', x: 3, y: 4, playerId: 'p2' },
  ];

  async function separate(snapshot: GameSnapshot) {
    const { separateEvents } = await import('../src/shared/snapshot-delivery.js');
    return separateEvents(snapshot);
  }

  it.each([
    { name: 'com eventos', events: EVENTS },
    { name: 'sem eventos', events: [] as GameEvent[] },
  ])('comp. 15: snapshot $name sai sem eventos, com a lista à parte e o original intacto', async ({ events }) => {
    const original: GameSnapshot = { ...lobby().room.getSnapshot(), events: [...events] };
    const copy = structuredClone(original);

    const result = await separate(original);

    expect(result.snapshot).toEqual({ ...copy, events: [] });
    expect(result.events).toEqual(events);
    expect(original).toEqual(copy);
  });
});
