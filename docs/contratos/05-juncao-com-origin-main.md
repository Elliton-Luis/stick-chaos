# Contrato 05: junção com a `origin/main`

## Objetivo e porquê
Fonte: pedido do usuário de 2026-12-22 ("resolver os conflitos e faça o merge"). A `origin/main` tem 5 commits com modo local, 3 mapas (`elevator`, `wind`, `conveyor`) e 3 armas (`snake_minigun`, `grenade_launcher`, `saw_launcher`). A `main` local tem as tasks 01 a 04.

## Regra geral
- As duas versões valem inteiras. Nenhuma funcionalidade de nenhum lado some.
- Onde os dois lados só acrescentaram linhas, ficam as linhas dos dois.

## Conflitos
1. `src/shared/types.ts`: o snapshot tem `lavaY`, `suddenDeathInMs`, `slowMotion`, `finalKill` e `windX`.
2. `src/client/ui.ts`: o HUD mostra a regra da rodada e também o texto do modo local.
3. `src/server/combat.ts`: o aparo é julgado antes da explosão. Foguete, buraco negro e granada explodem no contato se não houve aparo.
4. `src/server/game.ts`: ficam os campos dos dois lados. `advanceLava` substitui o bloco antigo da lava. O vento e a esteira continuam depois dela.

## Comportamentos que cruzam os dois lados
5. Granada, serra e cobra das duas armas podem ser aparadas, com as regras do contrato 02.
6. A cobra pode atingir o próprio dono depois de 350 ms. Se o dono a apara, ela inverte a direção com velocidade 1.25x, e não segue na direção dele. O dono continua o mesmo.
7. A cobra aparada recomeça a idade. Por isso, ela não atinge quem aparou nos 350 ms seguintes.
8. A granada aparada não explode no contato com quem aparou.
9. A morte súbita funciona nos 3 mapas novos: a lava parte de 720 e encerra a rodada.
10. As plataformas móveis e o vento seguem o passo reduzido na câmera lenta.
11. As 5 regras de rodada funcionam nos 3 mapas novos. O gigante não nasce preso neles.
12. A sala local usa o mesmo tratamento de estado da sala em rede: ao voltar ao lobby, a lista de snapshots esvazia.
13. No modo local, a volta ao lobby mantém o jogador 2, com nome, cor e controles.
14. No modo local, o jogador 1 é o anfitrião e vê "Jogar Novamente" e "Voltar ao Lobby".
15. O dano da cobra no próprio dono não conta para o prêmio Demolidor.

## Testes
16. `tests/game.test.ts` fica com a versão da `origin/main`.
17. Os testes das tasks 01 a 04 podem supor a lista antiga de mapas, armas ou o movimento antigo da cobra. O agente de testes adapta o cenário, sem enfraquecer a regra provada.
18. Os itens 5 a 11 e 15 ganham testes em `tests/merge-integration.test.ts`. O item 12 e o 13 ganham teste se der para testar sem navegador.

## Nunca
- Nunca sobra marcador de conflito em arquivo nenhum.
- Nunca um subagente executa comando do Git que altera algo. O merge está aberto e só o orquestrador o fecha.

## Não mexer
- Dano, munição e movimento das armas novas. Desenho e controles do modo local.
