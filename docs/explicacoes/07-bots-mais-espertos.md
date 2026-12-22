# Explicação 07: bots mais espertos

## Problema
Os bots morriam cedo na lava e nunca se defendiam. Perto da lava, o bot segurava o pulo, e o jogo só pula quando o botão passa de solto a apertado. Por isso, ele pulava uma vez só.

## Onde está cada peça (`src/server/`)
| Arquivo | O que faz |
|---|---|
| `game.ts` | Monta o que o bot vê (`buildBotView`), chama a decisão e grava os botões |
| `bot-brain.ts` | Junta tudo: andar, fugir, atacar e defender |
| `bot-escape.ts` | Decide para onde ir quando a lava está perto |
| `bot-platforms.ts` | Responde o que é perigoso, seguro e alcançável |
| `bot-moves.ts` | Transforma "vá para lá" em botões |
| `bot-defense.ts` | Decide quando segurar a defesa |

## O caminho da decisão
A cada passo do jogo, `decideBotInput` roda nesta ordem:
```ts
moveTowardGoal(view, enemy, input);                                    // regra antiga: arma, inimigo e distância
if (isLavaAlert(view, memory.escape)) fleeLava(view, memory, enemy, input);  // com alerta, troca os botões de andar e pular
if (enemy) attackEnemy(view, enemy, input);                            // mira e ataca, também durante a fuga
input.block = decideBlock(view, memory.defense);                       // defesa
```

### Fuga
- `isDanger` é verdadeiro quando os pés estão a 170 px ou menos da lava.
- `memory.isEscaping ||= isDanger(view)` liga o alerta e não o desliga mais na rodada. A lava só sobe.
- Em perigo, `findHigherPlatform` escolhe uma plataforma mais alta e alcançável.
- A salvo, `findFightGoal` procura a arma ou o inimigo, só em plataforma segura.
- Esta linha impede o bot golpeado de sair da própria plataforma. No ar não há apoio, então ela usa o último:
```ts
if (!target || target.id === (support?.id ?? memory.supportId)) {
```
- `wantsAirJump` segura o botão na subida, solta e só então usa o pulo duplo.

### Defesa
- `willHit` calcula se o tiro cruza o corpo do bot em 110 ms ou menos, em linha reta.
- O bot sorteia uma vez por ataque: `Math.random() < BOT_BLOCK_CHANCE` (35%). Os tiros do mesmo inimigo em até 400 ms usam essa decisão.
- Contra o martelo carregado, ele segura até 1200 ms.
- O aparo sai da regra normal do jogo. O bot não tem vantagem própria.

## O que a revisão mudou
1. Na primeira versão, os bots fugiam, mas ficavam parados no Vulcão. O alerta ganhou o estado seguro, em que eles lutam.
2. O sorteio por balim fazia o bot defender cerca de 88% dos tiros de escopeta. Agora o sorteio é por ataque.
3. O bot golpeado saía da própria plataforma e caía na lava.
4. Um teste passava com o código errado. O cenário mudou.

## Medições na versão final
Sobrevivência média na morte súbita, 24 partidas por mapa, adversário parado no alto:

| Mapa | Antigo | Novo |
|---|---|---|
| classic | 5,2 s | 16,6 s |
| volcano | 5,7 s | 16,0 s |
| bridge | 9,1 s | 14,2 s |
| ice | 4,9 s | 14,5 s |
| space | 5,4 s | 16,2 s |
| towers | 4,4 s | 12,7 s |
| trampoline | 4,9 s | 15,9 s |
| elevator | 2,5 s | 12,6 s |
| wind | 4,6 s | 16,2 s |
| conveyor | 3,8 s | 15,7 s |

No Vulcão com 3 bots, o tempo parado foi de 41% para 26%, e o empate foi de 0% para 3%.

## Limites conhecidos
- O bot calcula o tiro em linha reta. Ele erra com tiro que cai, vento ou plataforma no caminho.
- A salvo, o bot planeja um salto por vez, e não um caminho com várias plataformas.
- O Elevador é o mapa mais fraco: 16 de 24 bots chegam vivos à lava alta.
- Sem lava, os bots ainda caem em buracos, porque a regra antiga de andar não olha o chão. Em 40 rodadas com 3 bots, as quedas foram 70 de 80 mortes no Elevador, 66 de 81 no Vento, 45 de 80 no Clássico e 43 de 80 no Gelo. Cerca de metade caiu com a vida cheia.

## Como ajustar
Em `src/shared/config.ts`: `BOT_BLOCK_CHANCE` muda a defesa, e `BOT_LAVA_ALERT_DISTANCE` muda a distância do alerta.
