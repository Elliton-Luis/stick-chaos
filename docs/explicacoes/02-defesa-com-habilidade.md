# Explicação 02: defesa com habilidade

A task premia quem defende no instante certo e limita o Raio Congelante.

## Problema, antes e depois
- **Antes:** defender era só segurar o botão. O golpe defendido tirava menos vida, e nada mais.
- **Agora:** defender até 160 ms antes do golpe é um aparo. O projétil volta para o atirador. O atacante corpo a corpo fica atordoado por 0,7 s.
- **Antes:** o raio podia congelar o mesmo alvo várias vezes seguidas, por 2,3 s cada.
- **Agora:** quem descongela tem 1,5 s de proteção. Um segundo raio no alvo congelado quebra o gelo.

## Janela do aparo (`src/server/parry.ts`)
```ts
if (!player.blocking) {
  player.parryWindowMs = 0;                                   // soltar o botão fecha a janela
  return;
}
if (blockPressed && player.parryCooldownMs === 0) {           // só no aperto do botão e fora da espera
  player.parryWindowMs = GAME_CONFIG.PARRY_WINDOW_MS;         // 160 ms para aparar
  player.parryCooldownMs = GAME_CONFIG.PARRY_COOLDOWN_MS;     // 600 ms até a próxima janela
}
```
A espera de 600 ms impede que apertar o botão sem parar mantenha a janela aberta.

## Projétil aparado (`src/server/parry.ts`)
```ts
reflectVelocity(projectile, shooter);          // mira o atirador vivo e multiplica a velocidade por 1.25
projectile.ownerId = parrier.id;               // o dono passa a ser quem aparou
projectile.lifeMs = projectile.maxLifeMs;      // o tempo de vida recomeça
```
A troca de dono dá três resultados sem código extra: o projétil não fere quem aparou, fere o atirador e credita o abate a quem aparou.

## Proteção contra gelo (`src/server/combat.ts`)
```ts
export function endFreeze(player: ServerPlayer): void {
  if (player.frozenTimer <= 0) return;                               // sem gelo, sem proteção
  player.frozenTimer = 0;                                            // acaba com o gelo
  player.freezeImmunityTimer = GAME_CONFIG.FREEZE_IMMUNITY_SEC;      // 1.5 s sem congelar de novo
}
```
O fim por tempo, por fogo e por estilhaço passa por essa função.

## Escolhas de arquitetura
- A regra do aparo ficou em `src/server/parry.ts`, porque `combat.ts` já tem mais de 200 linhas.
- O atordoamento usa o mesmo bloco do congelamento em `updatePlayer`. Os dois impedem as mesmas ações.
- Os contadores usam tempo simulado. Assim, a câmera lenta e a lentidão do computador não mudam a regra.
- A explosão não pode ser aparada. O foguete que a causa pode.

## Sobra algo solto? Abre brecha?
- Os 5 campos novos do jogador zeram no início de cada rodada.
- O convidado manda só o botão de defesa. O anfitrião decide o aparo.

## Revisão e provas
- O revisor aprovou. As duas faltas de teste que ele achou já têm teste.
- 62 testes cobrem a task. Os 13 mutantes aplicados morrem.
- **Sem prova automática:** o texto "APAROU!", o som, as estrelas e o contorno azul.
- **Limite conhecido:** a cobra refletida perde os 1.25x de velocidade quando persegue um alvo, por causa do teto de 11.5 dela.
- **Limite conhecido:** o convidado atordoado com ping acima de 50 ms pode ver um pequeno efeito elástico por 0,7 s.
- **Exceção:** `combat.ts`, `game.ts`, `renderer.ts`, `prediction.ts` e `main.ts` já passavam de 200 linhas antes da task.
