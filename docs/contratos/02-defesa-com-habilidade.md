# Contrato 02: defesa com habilidade

## Objetivo e porquê
Fonte: proposta aprovada pelo usuário em 2026-12-22.
- Hoje a defesa é só segurar o botão. Defender no instante certo não traz ganho.
- O Raio Congelante prende o alvo por 2,3 s e pode congelar o alvo de novo logo depois, até acabar a munição.

## Decisões
- O aparo ("parry") vale para qualquer direção, como a defesa atual.
- A explosão não pode ser aparada. O projétil que a causa pode.

## Reaproveitar
- `applyDamage`, `updateProjectiles`, `resolveMelee` e `normalizeAngle` em `src/server/combat.ts`.
- O bloco "FROZEN" de `updatePlayer` em `src/server/game.ts` é o modelo para o atordoamento.
- `spawnBurst`, `addShake`, `floatingTexts` no renderizador e `playTone` no som.

## Onde cada peça vai
- Constantes em `src/shared/config.ts`: `PARRY_WINDOW_MS: 160`, `PARRY_COOLDOWN_MS: 600`, `PARRY_REFLECT_SPEED_MULTIPLIER: 1.25`, `PARRY_STUN_SEC: 0.7`, `PARRY_PUSHBACK: 9`, `FREEZE_IMMUNITY_SEC: 1.5`.
- Campos de `ServerPlayer`, todos zerados no início da rodada: `parryWindowMs`, `parryCooldownMs`, `stunTimer` (s), `freezeImmunityTimer` (s), `prevBlockHeld` (boolean).
- Campos novos de `PlayerSnapshot`: `stunTimer: number` e `freezeImmunityTimer: number`, arredondados a 2 casas.
- Evento novo de `GameEvent`: `{ type: 'parry'; x: number; y: number; playerId: string; attackerId: string }`. `playerId` é quem aparou.
- Regra de aparo em arquivo novo `src/server/parry.ts`, com funções pequenas que `combat.ts` chama.

## Comportamentos: janela de aparo
1. A janela abre quando o jogador começa a defender: o botão passa de solto a apertado, há stamina e `parryCooldownMs` é 0. Ela dura 160 ms de tempo simulado.
2. Ao abrir a janela, `parryCooldownMs` recebe 600. Apertar o botão de novo antes do fim defende, mas não apara.
3. Um golpe só é aparado se o jogador está em `blocking` e a janela está aberta. Soltar o botão fecha a janela.
4. Segurar o botão depois de 160 ms dá a defesa normal de hoje.

## Comportamentos: aparo de projétil
5. O projétil aparado não causa dano, empurrão, fogo nem gelo. Ele não some e não gasta stamina além do gasto normal por segundo.
6. O dono do projétil passa a ser quem aparou.
7. Se o atirador está vivo, o projétil segue na direção dele. Se não, o projétil inverte a direção. A velocidade é a anterior vezes 1.25.
8. O tempo de vida do projétil volta ao valor máximo dele.
9. A regra vale para todos os projéteis: arma arremessada, foguete e buraco negro incluídos. O foguete aparado não explode em quem aparou.
10. O projétil refletido pode ferir o atirador original e pode ser aparado de novo por ele.

## Comportamentos: aparo corpo a corpo
11. O golpe aparado não causa dano nem empurrão em quem aparou.
12. O atacante fica com `stunTimer` 0.7 e é empurrado com velocidade horizontal 9, para longe de quem aparou.
13. O jogador atordoado não anda, não pula, não ataca, não defende, não pega e não arremessa. A carga do martelo zera. A gravidade continua a agir.
14. Um golpe que atinge vários jogadores é julgado por jogador: quem não aparou sofre o dano normal.
15. Cada aparo gera exatamente um evento `parry`.

## Comportamentos: proteção contra gelo
16. Quando o congelamento acaba, por tempo, por fogo ou por estilhaço, o jogador recebe `freezeImmunityTimer` 1.5.
17. Com a proteção ativa, o raio causa o dano e o empurrão normais, mas não congela.
18. Atingir um jogador congelado com o raio causa o dano de estilhaço de hoje (`damage * 1.4`, empurrão 14) e acaba com o congelamento.
19. A proteção não vale contra a plataforma congelada.

## Comportamentos: bots
20. O bot nunca apara de propósito. O comportamento dele não muda.

## Comportamentos: cliente (sem teste automático)
21. O evento `parry` mostra "APAROU!", solta partículas claras, treme a tela e toca um som metálico agudo.
22. O jogador atordoado mostra estrelas que giram sobre a cabeça.
23. O jogador com proteção contra gelo mostra um contorno azul fino.
24. O README e a dica de controles do menu explicam: defender no instante certo devolve o ataque.

## Nunca
- Nunca apertar o botão em sequência rápida mantém a janela sempre aberta.
- Nunca o projétil refletido fere quem aparou enquanto essa pessoa é a dona dele. A exceção é a explosão, que já fere o dono com 60% do dano.
- Nunca um jogador é congelado duas vezes em menos de 1.5 s depois de descongelar.
- Nunca o dano por explosão é aparado.

## Corridas em par
- Dois jogadores se golpeiam no mesmo passo: vale a ordem atual de `players`. Quem fica atordoado antes da sua vez não ataca naquele passo.
- Dois projéteis atingem o jogador na mesma janela: os dois são aparados.

## Não mexer
- `src/server/index.ts`, `src/server/rooms.ts`, `src/client/network.ts`, dano e munição das armas.

## Cuidados
- Os temporizadores usam tempo simulado (`dtMs`), não `Date.now()`.
- `game.ts`, `renderer.ts` e `combat.ts` já passam de 200 linhas. Essa exceção existe antes da task.
- Os testes novos ficam em `tests/parry.test.ts`.

## Esclarecimentos (depois das dúvidas do agente de testes)
- O aparo vale com qualquer stamina acima de 0. O limite de 5 vale só para a defesa normal.
- O jogador atordoado perde `blocking` e a janela no próprio passo dele, no máximo um passo depois.
- Comportamento 19: o jogador protegido ainda escorrega na plataforma congelada.
- Se todos os alvos aparam o martelo carregado, a onda de choque não aparece.
- Um jogador que ataca não está em defesa. Por isso, ninguém fica atordoado por corpo a corpo antes da própria vez no passo.
