# Contrato 01: rodada com clímax

## Objetivo e porquê
Fonte: pedido do usuário de 2026-12-22 ("tornar ele ainda mais interessante e divertido"). Ele aprovou a proposta com "pode fazer direto e ir commitando".
- Hoje a rodada pode não acabar: dois jogadores podem fugir sem limite de tempo. A lava do Vulcão também para em y=270.
- A última morte passa sem destaque.

## Decisões
- A morte súbita usa a lava que já existe, em todos os mapas.
- A câmera lenta roda na simulação, para todos os jogadores verem a mesma cena.

## Reaproveitar
- `lavaY`, a morte por lava e a limpeza de armas na lava em `GameRoom.step` (`src/server/game.ts`).
- `drawLava`, `addShake` (`src/client/renderer.ts`), `playTone` (`src/client/audio.ts`), `center-banner` (`src/client/ui.ts`).

## Onde cada peça vai
- Constantes em `src/shared/config.ts`: `SUDDEN_DEATH_AFTER_MS: 45000`, `SUDDEN_DEATH_WARNING_MS: 5000`, `SUDDEN_DEATH_LAVA_SPEED: 30` (px/s), `SUDDEN_DEATH_LAVA_MIN_Y: -200`, `FINAL_KILL_SLOW_MOTION_MS: 1200`, `FINAL_KILL_TIME_SCALE: 0.3`.
- Tipos em `src/shared/types.ts`. Campos novos e sempre presentes de `GameSnapshot`:
  - `suddenDeathInMs: number | null`
  - `slowMotion: boolean`
  - `finalKill: { x: number; y: number } | null`
- Evento novo de `GameEvent`: `{ type: 'sudden_death' }`.
- Regra em `src/server/game.ts`. Câmera em arquivo novo `src/client/camera.ts`.

## Comportamentos: morte súbita
1. O relógio conta só o tempo simulado (`dtMs`) da fase `playing`. Ele volta a zero em cada rodada.
2. Na fase `playing`, `suddenDeathInMs` é o tempo que falta, arredondado, com mínimo 0. Nas outras fases, é `null`.
3. Quando o relógio chega a 45000 ms, a morte súbita começa. O evento `sudden_death` sai uma única vez na rodada.
4. Em mapa sem lava, `lavaY` é `null` antes da morte súbita. Quando ela começa, a lava parte de `WORLD_HEIGHT` (720).
5. No Vulcão, a lava continua da altura em que está. Ela nunca desce nem salta.
6. Durante a morte súbita, a lava sobe 30 px/s em todos os mapas, até y=-200. Ela ignora `lavaMinY` e `lavaRiseSpeed`.
7. Antes da morte súbita, a lava do Vulcão se comporta como hoje.
8. Na rodada seguinte, `lavaY` volta ao valor inicial do mapa novo.

## Comportamentos: última morte
9. Se uma eliminação encerra a rodada, `finalKill` recebe a posição da última vítima eliminada naquele passo. A posição fica limitada a 0..1280 em x e 0..720 em y.
10. Se a rodada acaba porque um jogador saiu da sala, `finalKill` é `null` e não há câmera lenta.
11. Com `finalKill`, `slowMotion` é `true` nos primeiros 1200 ms de `round_end` ou de `match_end`. Depois é `false`.
12. Durante `slowMotion`, a física e os projéteis avançam com `dtMs * 0.3`. O tempo da fase (`phaseTimerMs`) avança com `dtMs` inteiro.
13. A duração de `round_end` continua 3200 ms.
14. No início da rodada seguinte, `finalKill` é `null` e `slowMotion` é `false`.

## Comportamentos: cliente (sem teste automático)
15. Quando faltam 5000 ms ou menos, o HUD mostra "MORTE SÚBITA EM N". Durante a morte súbita, o texto do HUD é "MORTE SÚBITA! A LAVA ESTÁ SUBINDO". O texto fica num elemento próprio no topo e não cobre a arena.
16. O evento `sudden_death` toca um alarme e treme a tela.
17. Durante `slowMotion`, a câmera aproxima até 1.6x o ponto `finalKill`, com transição suave. Depois ela volta a 1x, também com transição suave. A imagem nunca mostra área fora da arena.
18. Em `match_end`, a tela final só aparece quando `slowMotion` é `false`. O banner "venceu a rodada" segue a mesma regra em `round_end`.
19. Na fase `playing`, a câmera fica em 1x. Assim, `screenToWorld` e a mira não mudam.

## Nunca
- Nunca uma rodada em `playing` fica sem fim: com todos parados, a lava encerra a rodada.
- Nunca o evento `sudden_death` sai duas vezes na mesma rodada.
- Nunca a morte súbita começa em `countdown`, `round_end` ou `match_end`.

## Corridas em par
- Última morte no mesmo passo em que a morte súbita começa: o evento sai e a rodada acaba normalmente.
- Dois últimos jogadores morrem no mesmo passo: empate, como hoje, com `finalKill` na posição da segunda vítima.

## Não mexer
- `src/server/index.ts`, `src/server/rooms.ts`, `src/client/network.ts`, pontuação e regras de armas.

## Cuidados
- `game.ts`, `renderer.ts` e `combat.ts` já passam de 200 linhas. Essa exceção existe antes da task. Não divida esses arquivos agora.
- Os testes novos ficam em `tests/round-climax.test.ts`. Eles usam `room.step(1000 / 60)` depois de `room.stopLoop()`.
