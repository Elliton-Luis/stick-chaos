# Contrato 07: bots mais espertos

## Objetivo e porquê
Fonte: OK do usuário em 2026-12-22. Os bots morrem cedo na lava e nunca se defendem.
- Perto da lava, o bot segura o pulo. O jogo só pula quando o botão passa de solto a apertado, então ele pula uma vez só.
- O bot não procura plataforma mais alta.

## Decisões
- O bot decide só com o que um jogador vê: posições, projéteis, plataformas e lava. Ele usa os mesmos botões e as mesmas regras.
- O bot falha de propósito. Um bot que apara tudo não é divertido.
- Este contrato revoga o comportamento 20 do contrato 02 ("o bot nunca apara de propósito").

## Onde cada peça vai
- Toda a decisão do bot sai de `src/server/game.ts` para `src/server/bot-brain.ts`. A fuga da lava pode ficar em `src/server/bot-escape.ts` e a defesa em `src/server/bot-defense.ts`. Cada arquivo tem no máximo 200 linhas.
- `game.ts` só monta o que o bot vê, chama a decisão e grava o input.
- Constantes em `src/shared/config.ts`: `BOT_BLOCK_CHANCE: 0.35`, `BOT_REACTION_MS: 110`, `BOT_BLOCK_HOLD_MS: 250`, `BOT_LAVA_ALERT_DISTANCE: 170`.
- A memória do bot é por bot e zera em cada rodada.

## Comportamentos: fuga da lava
1. O alerta começa quando os pés do bot estão a 170 px ou menos da lava. Sem lava, não há alerta.
2. Em alerta, o bot escolhe uma plataforma mais alta que ele, que ele alcança com pulo e pulo duplo. Plataforma caída não vale.
3. As plataformas são sólidas por baixo. Se o bot está embaixo da plataforma escolhida, ele sai pelo lado antes de subir.
4. O bot solta o botão de pular entre dois pulos. Assim, o pulo e o pulo duplo funcionam.
5. Em alerta, fugir vale mais que buscar arma ou se aproximar do inimigo. O bot ainda pode atacar.
6. Se nenhuma plataforma mais alta é alcançável, o bot fica na plataforma atual e longe das bordas dela.
7. Resultado: no mapa `classic`, com a morte súbita ativa e o bot a partir de `c_main`, ele está vivo quando a lava chega a y=330 em pelo menos 8 de 10 sementes. O adversário fica parado e imune em `c_top`.
8. O mesmo resultado vale nos mapas `ice` e `wind`, a partir da plataforma mais baixa, também em pelo menos 8 de 10 sementes.
9. Em cada um dos 10 mapas, a sobrevivência média do bot novo na morte súbita não é menor que a do bot antigo.

## Comportamentos: defesa
10. Ameaça é um projétil de outro dono que vai atingir o corpo do bot em 110 ms ou menos, na trajetória atual. Projétil que se afasta ou que passa longe não é ameaça.
11. Também é ameaça um inimigo com o martelo carregado acima de 0.5, com o bot dentro do alcance do golpe.
12. O bot decide uma vez por ameaça: ele defende com 35% de chance. A decisão não se repete a cada passo para a mesma ameaça.
13. Quando defende, o bot segura o botão por 250 ms e solta. Por apertar perto do impacto, ele pode aparar pela regra normal.
14. Congelado ou atordoado, o bot não decide defesa.
15. Sem ameaça, o bot não defende.

## O que não muda
16. Fora do alerta e da defesa, o bot se comporta como hoje: busca de arma, distância, mira com erro, ataque e arremesso da arma vazia.
17. A distância em que o bot decide atacar corpo a corpo passa a crescer com `bodyScale`.

## Nunca
- Nunca o bot recebe vantagem fora das regras: vida, velocidade, munição ou janela maior.
- Nunca a memória de um bot afeta outro bot.
- Nunca o input do bot tem `NaN` na mira.

## Testes
- Arquivo `tests/bot-brain.test.ts`. O sorteio usa `Math.random` com semente fixa. A suíte nova roda em no máximo 15 s.
- O item 9 é uma medição, e não um teste da suíte. O agente de código faz a medição.
- `tests/parry.test.ts` tem o teste do comportamento 20 revogado. O agente de testes troca esse teste pela regra nova.

## Não mexer
- Física, armas, mapas, `src/client/`.

## Esclarecimentos (depois das dúvidas do agente de testes)
- "Pés" é a base do corpo: centro + metade da altura (29 px no corpo normal).
- Item 6: longe das bordas é a 60 px ou mais de cada borda. Se a plataforma tem menos de 120 px, o bot fica no centro.
- Itens 7 e 8: o adversário fica na plataforma mais alta do mapa (`c_top`, `i_top_l`, `w_top`).
- Item 12: o bot defende quando `Math.random() < BOT_BLOCK_CHANCE`.
- Item 17: a distância de hoje, multiplicada por `bodyScale`.
- A posição e o estado das plataformas vêm de `physics.platforms`, com `collapsed`.

## Luta durante o alerta (medição do orquestrador)
Partidas com 3 bots e 30 sementes no `volcano`: o bot da primeira entrega ficou parado 75% do tempo, e 30% das rodadas empataram. O bot antigo ficou parado 41% do tempo e não empatou.

18. O alerta vale até o fim da rodada, mas tem dois estados. Perigo: os pés estão a 170 px ou menos da lava. Seguro: os pés estão a mais de 170 px.
19. Em perigo, valem os itens 2 a 6.
20. Em estado seguro, o bot luta: ele se aproxima da arma ou do inimigo pela regra do item 16, com duas restrições.
    - Ele não sai da plataforma atual sem outra plataforma segura e alcançável como destino. Uma plataforma é segura se o topo está a mais de 170 px da lava.
    - Se a arma ou o inimigo está em outra plataforma segura e alcançável, o bot vai até ela, no mesmo nível, acima ou abaixo.
21. Sem destino seguro, o bot anda na direção do inimigo dentro da plataforma atual, com a margem de 60 px das bordas.
22. Se o inimigo está na mesma plataforma, a margem de 60 px não impede o ataque: o bot chega à distância normal de ataque, sem passar da borda.
23. Medição no `volcano` com 3 bots e pelo menos 30 sementes: parado no máximo 45% do tempo e empate em no máximo 15% das rodadas. Os itens 7, 8 e 9 continuam valendo.

## Uma decisão por ataque (achados da revisão)
24. Esta regra substitui a chave por projétil do item 12. Os projéteis do mesmo inimigo que ameaçam o bot em até 400 ms depois de uma decisão usam essa mesma decisão. Depois dos 400 ms, a próxima ameaça gera uma decisão nova.
25. Por isso, contra uma rajada ou uma arma de 5 balins, o bot defende em cerca de 35% dos ataques, e não por balim.
26. Contra o martelo, se o bot decide defender, ele segura enquanto a ameaça do item 11 durar e por mais 250 ms, com teto de 1200 ms no total.
27. Os arquivos ficam em UTF-8 válido.
28. A suíte `tests/bot-brain.test.ts` roda em no máximo 15 s. Os testes provam que a memória de fuga de um bot não afeta outro.

## Correções da segunda revisão
29. Se um golpe, um recuo ou uma explosão joga o bot para o ar, e o destino dele é a própria plataforma de apoio, ele volta a pousar nela.
30. Se a plataforma de apoio cai em estado seguro, o bot anda na direção da plataforma segura alcançável mais próxima. Ele usa o pulo duplo só quando começa a descer.
31. Congelamento e atordoamento apagam as decisões de defesa do bot.
32. Os tiros que compartilham uma decisão (item 24) não reiniciam os 250 ms. O bloqueio dura 250 ms a partir da decisão.
33. Sem apoio e em queda, o bot não usa o limite de vão de 260 px. Se nenhuma plataforma segura está dentro do limite, ele tenta uma mesmo assim. Em estado seguro, ele escolhe a mais próxima. Em perigo, ele usa a mesma pontuação da fuga: altura menos metade da distância.
