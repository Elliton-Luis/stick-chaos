# Contrato 03: rodadas malucas

## Objetivo e porquê
Fonte: proposta aprovada pelo usuário em 2026-12-22. As rodadas só variam pelo mapa. Uma regra sorteada muda o jeito de jogar.

## Decisões
- A chance é de 40% por rodada. A primeira rodada da partida é sempre normal.
- Não há botão para desligar as rodadas malucas nesta task.

## Reaproveitar
- `startNextRound`, `spawnWeaponDrop`, `spawnSpecificWeapon`, `createPlayerBody` e `loadMap`.
- `gravityScale` do mapa e o banner da contagem.

## Onde cada peça vai
- Arquivo novo `src/shared/modifiers.ts`: `ROUND_MODIFIERS: Record<RoundModifierId, { id; name; description }>` e `pickRoundModifier(roundNumber: number, previous: RoundModifierId | null, mapId: MapId, random: () => number): RoundModifierId | null`.
- `RoundModifierId = 'low_gravity' | 'hammer_time' | 'one_hp' | 'weapon_rain' | 'giants'` em `src/shared/types.ts`. A ordem das chaves de `ROUND_MODIFIERS` é essa.
- `GameRoom` ganha um 5º parâmetro opcional no construtor: `random: () => number = Math.random`. Só o sorteio da regra usa esse parâmetro.
- Campos novos de `GameSnapshot`: `modifier: RoundModifierId | null` e `gravityScale: number`.
- Campo novo de `PlayerSnapshot`: `bodyScale: number` (1 ou 1.5).
- Constantes em `src/shared/config.ts`: `MODIFIER_CHANCE: 0.4`, `LOW_GRAVITY_SCALE: 0.45`, `GIANT_BODY_SCALE: 1.5`, `GIANT_MAX_HP: 150`, `WEAPON_RAIN_INTERVAL_MS: 900`, `WEAPON_RAIN_MAX_GROUND_WEAPONS: 14`.

## Comportamentos: sorteio
1. Na rodada 1, `pickRoundModifier` devolve `null` e não chama `random`.
2. Nas outras, a primeira chamada de `random` decide a chance: valor menor que 0.4 dá rodada maluca. Valor igual a 0.4 não dá.
3. A segunda chamada escolhe por `floor(valor * quantidade)` entre as regras permitidas, na ordem de `ROUND_MODIFIERS`.
4. A regra da rodada anterior não é permitida. Se a rodada anterior foi normal, todas são permitidas.
5. `low_gravity` não é permitida no mapa `space`.
6. A regra vale por uma rodada. Uma partida nova começa sem regra e sem regra anterior.

## Comportamentos: efeitos
7. `low_gravity`: a gravidade é a do mapa vezes 0.45.
8. `hammer_time`: todos começam com `hammer` e a munição cheia dela (8). Toda arma que surge na rodada é `hammer`.
9. `one_hp`: todos têm `hp` 1 e `maxHp` 1. O golpe defendido causa 0 de dano. O golpe não defendido, o fogo e a explosão não defendida matam.
10. `weapon_rain`: uma arma nova surge a cada 900 ms, em x aleatório entre 100 e 1180, e em y=-20. O limite no chão é 14.
11. `giants`: o corpo tem 1.5x a largura e a altura. Todos têm `hp` 150 e `maxHp` 150. O jogador nasce acima da plataforma, sem ficar preso nela.
12. Sem regra, ou nas outras regras, `maxHp` é 100, `bodyScale` é 1, o intervalo de armas é 4500 ms e o limite no chão é 5.
13. `gravityScale` do snapshot é o valor em uso na rodada: o do mapa (1 se ausente) vezes o da regra.
14. As armas iniciais de cada rodada (2) seguem a regra da rodada.
15. A morte por lava de um gigante usa a altura real do corpo dele: `centro + altura * 0.4`.

## Comportamentos: cliente (sem teste automático)
16. O banner da contagem mostra o nome e a descrição da regra. O HUD mostra o nome dela ao lado do mapa durante a rodada.
17. O boneco é desenhado com `bodyScale`, e a barra de vida usa `maxHp`.
18. `LocalPredictor` usa `gravityScale` do snapshot e o tamanho do corpo com `bodyScale`.
19. Nomes e descrições em português:
   - `low_gravity`: "Gravidade Baixa", "Pule até a Lua."
   - `hammer_time`: "Hora do Martelo", "Só vale martelada."
   - `one_hp`: "Um Toque", "Um golpe e acabou."
   - `weapon_rain`: "Chuva de Armas", "Olhe para cima."
   - `giants`: "Gigantes", "Maiores, mais fortes e mais fáceis de acertar."

## Nunca
- Nunca a mesma regra sai em duas rodadas seguidas.
- Nunca o efeito de uma regra passa para a rodada seguinte.
- Nunca uma rodada `one_hp` começa com um jogador com mais de 1 de vida.

## Corridas em par
- Morte súbita dentro de rodada maluca: as duas regras valem juntas.
- Chuva de armas com morte súbita: a lava remove as armas, como hoje.

## Não mexer
- `src/server/index.ts`, `src/server/rooms.ts`, `src/client/network.ts`, a tabela `WEAPONS` e os mapas.

## Cuidados
- Os testes novos ficam em `tests/round-modifiers.test.ts`.
- `game.ts` e `renderer.ts` já passam de 200 linhas. Ponha a lógica nova em arquivo próprio quando ela couber lá.

## Esclarecimentos (depois das dúvidas do agente de testes)
- `weapon_rain`: a primeira arma da chuva surge 900 ms depois do início de `playing`.
- `weapon_rain`: as 2 armas iniciais surgem nas zonas do mapa, como hoje. Só as armas da chuva caem de y=-20.
- `one_hp`: a explosão defendida também causa 0 de dano.

## Correção depois da revisão
20. O alcance do golpe corpo a corpo inteiro (`range + 18`, com a carga incluída) é multiplicado por `bodyScale`. Exemplo: o punho do gigante alcança 93 px entre os centros (62 * 1.5), e não 62.
21. O raio de pegar arma também é multiplicado por `bodyScale` (58 vira 87 para o gigante).
22. Com `bodyScale` 1, os dois alcances continuam iguais aos de hoje.
