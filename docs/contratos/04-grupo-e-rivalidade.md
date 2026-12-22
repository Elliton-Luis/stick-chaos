# Contrato 04: grupo e rivalidade

## Objetivo e porquê
Fonte: proposta aprovada pelo usuário em 2026-12-22.
- No fim da partida, o grupo não consegue voltar ao lobby para trocar mapa e bots ou receber um amigo.
- A tela final só mostra pontos.
- Os eventos do jogo viajam no canal WebRTC sem garantia de entrega. Pacote perdido é som, efeito e morte que o convidado não vê.

## Reaproveitar
- `returnToLobby` e `rematch` (`src/server/game.ts`), `applyDamage` e o evento `parry`, `eliminatePlayer`.
- O canal `ctrl`, que é confiável (`src/client/network.ts`). `escapeHtml` (`src/client/ui.ts`).

## Onde cada peça vai
- Arquivo novo `src/server/match-stats.ts`: a contagem por jogador e o cálculo dos prêmios.
- Arquivo novo `src/shared/snapshot-delivery.ts`: `separateEvents(snapshot: GameSnapshot): { snapshot: GameSnapshot; events: GameEvent[] }`.
- Tipo em `src/shared/types.ts`: `MatchAward { id: 'most_kills' | 'most_damage' | 'most_parries' | 'most_falls'; title: string; playerId: string; playerName: string; value: number }`.
- Campo novo de `GameSnapshot`: `awards: MatchAward[]`.
- Mensagem nova em `network.ts`: `{ type: 'events'; events: GameEvent[] }`.

## Comportamentos: voltar ao lobby
1. `GameRoom.requestReturnToLobby(requesterId: string): boolean` leva a sala ao lobby só se o pedido é do anfitrião e a fase é `match_end`. Nesse caso, devolve `true`.
2. Nos outros casos, devolve `false` e nada muda.
3. No lobby, os jogadores e os bots continuam na sala. Os pontos são 0. Humanos ficam sem "pronto" e bots ficam prontos.
4. Depois disso, a sala aceita jogador novo, bot, troca de mapa e nova partida.

## Comportamentos: prêmios
5. A contagem zera em `startGame`, revanche incluída. Ela soma todas as rodadas da partida.
6. Abates: cada morte creditada a outro jogador pela regra atual de crédito (último agressor em até 5 s).
7. Dano: a vida que o golpe tirou de fato de outro jogador. Dano em si mesmo e dano por fogo ao longo do tempo não contam. Dano acima da vida restante não conta.
8. Aparos: cada evento `parry` conta 1 para quem aparou.
9. Quedas: cada morte com causa "caiu do mapa" ou "caiu na lava" conta 1 para a vítima, com ou sem agressor.
10. `awards` é `[]` em toda fase diferente de `match_end`.
11. Em `match_end`, a ordem é: `most_kills` "Carrasco", `most_damage` "Demolidor", `most_parries` "Muralha", `most_falls` "Amigo do Abismo".
12. Prêmio com valor máximo 0 não aparece. No empate, ganha quem entrou antes na sala.
13. `value` é inteiro. Quem saiu da sala não recebe prêmio.
14. O golpe final da partida conta.

## Comportamentos: entrega dos eventos
15. `separateEvents` devolve o snapshot com `events: []` e a lista original de eventos, na mesma ordem. Ela não altera o snapshot recebido.
16. O anfitrião manda o snapshot sem eventos no canal `udp`. Ele manda os eventos no canal `ctrl`, só quando a lista não está vazia.
17. Se o canal `udp` não está aberto, o snapshot e os eventos vão pelo canal `ctrl`, nas mesmas duas mensagens.
18. O convidado processa cada evento uma única vez. O anfitrião continua a processar os eventos localmente.

## Comportamentos: cliente (sem teste automático)
19. A tela final mostra os prêmios com título, nome e valor. O nome passa por `escapeHtml`.
20. O anfitrião vê o botão "Voltar ao Lobby" na tela final. O convidado vê "Aguardando o anfitrião".
21. Ao voltar ao lobby, a tela final some para todos e a lista de snapshots antigos do cliente é esvaziada.

## Nunca
- Nunca um convidado leva a sala ao lobby.
- Nunca um evento é mostrado duas vezes no convidado.
- Nunca um nome de jogador entra no HTML sem `escapeHtml`.
- Nunca a contagem de uma partida passa para a seguinte.

## Corridas em par
- Anfitrião pede revanche e depois lobby: o segundo pedido é recusado, porque a fase já não é `match_end`.
- Jogador sai em `match_end`: a tela continua e ele some dos prêmios. Se sobra menos de 2 jogadores, vale a volta ao lobby de hoje.

## Não mexer
- `src/server/index.ts` e `src/server/rooms.ts`. O cliente atual não usa Socket.IO.

## Cuidados
- Os testes novos ficam em `tests/match-awards.test.ts` e `tests/lobby-and-delivery.test.ts`.
- `game.ts`, `network.ts` e `ui.ts` já passam de 200 linhas. Essa exceção existe antes da task.

## Esclarecimentos (depois das dúvidas do agente de testes)
- Se o ganhador de um prêmio sai em `match_end`, o prêmio passa ao próximo colocado com valor acima de 0.
- A contagem fecha quando a fase vira `match_end`. Golpe ou aparo durante a câmera lenta final não conta. Em `round_end`, eles contam.
- Os pontos zeram em toda volta ao lobby, também quando sobram menos de 2 jogadores.
