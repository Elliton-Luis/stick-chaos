# Explicação 04: grupo e rivalidade

A task mantém o grupo junto depois da partida, dá prêmios e garante que o convidado receba todos os eventos.

## Problema, antes e depois
- **Antes:** no fim da partida, só havia "Jogar Novamente" e "Sair".
- **Agora:** o anfitrião pode levar todos ao lobby para trocar mapa e bots ou receber um amigo.
- **Antes:** a tela final só mostrava pontos.
- **Agora:** ela mostra até 4 prêmios: Carrasco (abates), Demolidor (dano), Muralha (aparos) e Amigo do Abismo (quedas).
- **Antes:** os eventos viajavam dentro do snapshot, no canal que pode perder pacotes. O convidado podia não ver uma morte ou uma explosão.
- **Agora:** os eventos viajam no canal confiável.

## Entrega dos eventos
`src/shared/snapshot-delivery.ts`:
```ts
return {
  snapshot: { ...snapshot, events: [] },   // cópia sem eventos: vai pelo canal rápido, que pode perder pacotes
  events: snapshot.events,                 // os eventos seguem à parte, na mesma ordem
};
```
`src/client/network.ts`:
```ts
if (events.length > 0 && ctrlConn.open) {
  ctrlConn.send({ type: 'events', events }); // canal com entrega garantida e em ordem
}
```
O convidado só toca os eventos dessa mensagem. O snapshot dele chega com a lista vazia, então nada toca duas vezes.

## Prêmios (`src/server/match-stats.ts`)
```ts
if (!this.isCounting()) return;     // em match_end a contagem fecha
if (value > best) {                 // ">" e não ">=": no empate, fica quem entrou antes
  best = value;                     // best começa em 0, então valor 0 não dá prêmio
  winner = player;
}
```

## Volta ao lobby (`src/server/game.ts`)
```ts
if (requesterId !== this.hostId || this.phase !== 'match_end') return false; // só o anfitrião, só no fim da partida
this.returnToLobby();                                                        // reaproveita a volta que já existia
return true;
```

## Escolhas de arquitetura
- A contagem ficou em `match-stats.ts`, fora de `game.ts`. O combate avisa o dano e o aparo, e a sala avisa a morte.
- No lobby, o cliente ignora snapshots. Um snapshot atrasado da partida anterior não entra na lista.
- Os eventos não vão nos dois canais. Isso evita um filtro de repetidos no convidado.

## Sobra algo solto? Abre brecha?
- `startGame` zera a contagem. Quem sai da sala não recebe prêmio.
- O convidado não tem mensagem para pedir o lobby. O nome do jogador passa por `escapeHtml` nos prêmios.

## Revisão e provas
- O revisor aprovou sem achados.
- 40 testes cobrem a task. Os 16 mutantes aplicados morrem. Um sobreviveu no início e ganhou um teste.
- Um roteiro no navegador, com anfitrião e convidado reais por WebRTC, provou a tela final, a volta ao lobby e a nova partida. O convidado recebeu cada evento conferido uma vez.
- O cartão final tem rolagem. Com 8 jogadores e 4 prêmios, ele cabe em uma janela de 560 px de altura.
- **Sem prova:** perda real de pacotes na rede e os sons.
- **Exceção:** `game.ts`, `combat.ts`, `network.ts`, `ui.ts` e `renderer.ts` já passavam de 200 linhas antes da task.
