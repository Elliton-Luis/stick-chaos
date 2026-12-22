# Explicação 05: junção com a `origin/main`

O merge junta as tasks 01 a 04 com 5 commits que só estavam no GitHub: modo local, 3 mapas e 3 armas.

## Problema
O trabalho das tasks começou sem um pull. Os dois lados mudaram os mesmos arquivos, e o GitHub recusou o push.

## Conflitos (7, em 4 arquivos)
- `types.ts`, `ui.ts` e 3 dos 4 de `game.ts`: os dois lados acrescentaram linhas no mesmo lugar. Ficaram as duas partes.
- `game.ts`, lava: `advanceLava` substitui o bloco antigo, porque já cobre o Vulcão e a morte súbita.
- `combat.ts`: o aparo é julgado antes da explosão, e a granada entrou na lista do que explode.

## Correções que o Git não acusa
`src/server/parry.ts`:
```ts
// null faz o projétil inverter a direção; sem isso, a cobra aparada pelo dono voltaria para ele
reflectVelocity(projectile, shooter === parrier ? null : shooter);
```
`src/client/network.ts`, na sala local:
```ts
this.handleRoomState(state);   // limpa os snapshots antigos na volta ao lobby, como na sala em rede
```
`src/server/game.ts`: `advanceWind` recebe o passo da simulação. Assim, o vento também fica lento na câmera lenta.

## Revisão e provas
- 258 testes passam. O revisor aprovou.
- Um roteiro no navegador testou a sala em rede e o modo local de 2 jogadores nos 3 mapas novos.
- Os testes da task 03 mudaram só o cenário: a ordem dos mapas e o número fixo do sorteio de armas.

## Limites conhecidos
- Modo local: depois de adicionar o jogador 2, o botão continua "+ Jogador 2". O defeito já existia na `origin/main`.
- O convidado com ping alto pode ver pequenas correções de posição nos mapas de vento e esteira.
- O aparo da própria cobra conta para o prêmio Muralha.
