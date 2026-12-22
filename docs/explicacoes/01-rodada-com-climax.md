# Explicação 01: rodada com clímax

A task dá um limite de tempo para a rodada e destaca a última morte.

## Problema, antes e depois
- **Antes:** dois jogadores podiam fugir para sempre. A lava só existia no Vulcão e parava em y=270.
- **Agora:** depois de 45 s de jogo, a lava sobe em todos os mapas até y=-200, acima da arena.
- **Antes:** a última morte passava sem destaque.
- **Agora:** a última morte tem 1,2 s de câmera lenta, com zoom de até 1.6x.

## Morte súbita (`src/server/game.ts`)
```ts
this.playingElapsedMs += dtMs;                      // soma só o tempo da fase "playing"
if (!this.suddenDeathStarted && this.getSuddenDeathRemainingMs() === 0) {
  this.suddenDeathStarted = true;                   // impede um segundo evento na rodada
  this.lavaY ??= GAME_CONFIG.WORLD_HEIGHT;          // cria a lava em 720 só se o mapa não tem lava
  this.pendingEvents.push({ type: 'sudden_death' });
  return;                                           // neste passo a lava ainda não sobe
}
```
No Vulcão, `??=` mantém a altura atual da lava. Por isso ela não salta.

## Câmera lenta (`src/server/game.ts`)
```ts
if (!this.isSlowMotion()) return dtMs;              // sem câmera lenta, o passo é normal
this.slowMotionLeftMs -= dtMs;                      // o contador gasta tempo real
return dtMs * GAME_CONFIG.FINAL_KILL_TIME_SCALE;    // a física recebe 30% do passo
```
`phaseTimerMs` continua a descontar `dtMs` inteiro. O intervalo entre rodadas não muda: 3200 ms.

## Câmera (`src/client/camera.ts`)
```ts
if (snapshot.phase === 'playing') {
  this.reset();                                     // zoom 1x durante a luta
  return;
}
```
A mira usa `screenToWorld`, que não conhece o zoom. Por isso a câmera só se move fora da luta.

## Escolhas de arquitetura
- A câmera lenta fica na simulação do anfitrião. Assim, todos veem a mesma cena.
- A morte súbita reaproveita a lava, a morte por lava e a limpeza de armas. A alternativa descartada foi uma arena que encolhe pelos lados.
- A câmera ficou em arquivo próprio, porque `renderer.ts` já passa de 200 linhas.

## Sobra algo solto? Abre brecha?
- `returnToLobby` limpa a última morte e a câmera lenta. Nada passa para a partida seguinte.
- A mudança não recebe entrada nova do jogador. Ela não abre brecha.

## Revisão e provas
- O revisor aprovou. Ele achou uma falta de teste da câmera lenta em `match_end`, e o teste já existe.
- 36 testes cobrem a task. Os 8 mutantes aplicados em `game.ts` morrem.
- **Sem prova automática:** zoom, HUD, alarme e telas do cliente. O revisor conferiu essa parte só pela leitura.
- **Limite conhecido:** na câmera lenta, a chama do lança-chamas anda menos que o esperado, porque o arrasto dela vale por passo.
- **Exceção:** `game.ts`, `renderer.ts` e `ui.ts` já passavam de 200 linhas antes da task.
