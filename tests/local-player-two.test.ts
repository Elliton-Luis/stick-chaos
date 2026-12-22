import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { GameRoom } from '../src/server/game.js';
import { NetworkClient } from '../src/client/network.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function localRoom() {
  const network = new NetworkClient();
  network.createLocalRoom('Ana');
  const room = (network as unknown as { hostRoom: GameRoom }).hostRoom;
  // O que a tela vê no instante de cada aviso.
  const seen: { localPlayer2Id: string | null; playerIds: string[] }[] = [];
  network.onRoomState = (state) =>
    seen.push({ localPlayer2Id: network.localPlayer2Id, playerIds: state.players.map((p) => p.id) });
  return { network, room, seen };
}

const fill = (room: GameRoom, total: number) => {
  for (let i = room.players.size; i < total; i++) room.addPlayer(`extra${i}`, `Extra${i}`);
};

describe('Contrato 06: jogador 2 local', () => {
  it('comp. 1: no aviso da entrada, localPlayer2Id já é local_p2', () => {
    const { network, seen } = localRoom();

    const result = network.addLocalPlayer2('Bia');

    expect(result).toEqual({ ok: true });
    expect(seen).toEqual([{ localPlayer2Id: 'local_p2', playerIds: ['local_p1', 'local_p2'] }]);
    expect(network.localPlayer2Id).toBe('local_p2');
  });

  it('comp. 1: com 7 jogadores, o jogador 2 ainda entra como o oitavo', () => {
    const { network, room, seen } = localRoom();
    fill(room, 7);
    seen.length = 0;

    const result = network.addLocalPlayer2('Bia');

    expect(result).toEqual({ ok: true });
    expect(seen.map((s) => s.localPlayer2Id)).toEqual(['local_p2']);
  });

  it('comp. 2 e Nunca: com a sala cheia, devolve o erro e localPlayer2Id fica null', () => {
    const { network, room } = localRoom();
    fill(room, 8);

    const result = network.addLocalPlayer2('Bia');

    expect(result).toEqual({ ok: false, error: 'Sala cheia (máximo 8 jogadores).' });
    expect(network.localPlayer2Id).toBeNull();
    expect(room.players.has('local_p2')).toBe(false);
  });

  it('comp. 3: no aviso da saída, localPlayer2Id já é null', () => {
    const { network, seen } = localRoom();
    network.addLocalPlayer2('Bia');
    seen.length = 0;

    network.removeLocalPlayer2();

    expect(seen).toEqual([{ localPlayer2Id: null, playerIds: ['local_p1'] }]);
    expect(network.localPlayer2Id).toBeNull();
  });

  it('comp. 4: fora do modo local, recusa com a mesma mensagem', () => {
    const network = new NetworkClient();

    const result = network.addLocalPlayer2('Bia');

    expect(result).toEqual({ ok: false, error: 'Disponível apenas no Modo Local.' });
    expect(network.localPlayer2Id).toBeNull();
  });

  it('comp. 4: recusa o segundo jogador 2 e mantém o primeiro', () => {
    const { network } = localRoom();
    network.addLocalPlayer2('Bia');

    const result = network.addLocalPlayer2('Caio');

    expect(result).toEqual({ ok: false, error: 'Jogador 2 já está na sala.' });
    expect(network.localPlayer2Id).toBe('local_p2');
  });

  it('comp. 4 e Nunca: com a partida iniciada, recusa a entrada', async () => {
    const { network, room } = localRoom();
    room.addBot();
    await network.startGame();

    const result = network.addLocalPlayer2('Bia');

    expect(result).toEqual({ ok: false, error: 'A partida já começou.' });
    expect(network.localPlayer2Id).toBeNull();
  });

  it('comp. 4: com a partida iniciada, a saída não muda nada', async () => {
    const { network, room } = localRoom();
    network.addLocalPlayer2('Bia');
    await network.startGame();

    network.removeLocalPlayer2();

    expect(network.localPlayer2Id).toBe('local_p2');
    expect(room.players.has('local_p2')).toBe(true);
  });
});
