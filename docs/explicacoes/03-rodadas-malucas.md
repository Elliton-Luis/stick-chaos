# Explicação 03: rodadas malucas

A task sorteia uma regra especial em parte das rodadas.

## Problema, antes e depois
- **Antes:** só o mapa mudava de uma rodada para outra.
- **Agora:** da segunda rodada em diante, há 40% de chance de sair uma de 5 regras. A mesma regra nunca sai duas vezes seguidas.

| Regra | Efeito |
|---|---|
| Gravidade Baixa | A gravidade cai para 45% da gravidade do mapa. Ela não sai na Estação Espacial. |
| Hora do Martelo | Todos começam com o martelo, e só caem martelos. |
| Um Toque | Todos têm 1 de vida. O golpe defendido não tira vida. |
| Chuva de Armas | Uma arma cai do céu a cada 0,9 s, com até 14 no chão. |
| Gigantes | O corpo tem 1,5x o tamanho, e a vida é 150. |

## Sorteio (`src/shared/modifiers.ts`)
```ts
if (roundNumber <= 1) return null;                          // a primeira rodada é sempre normal
if (random() >= GAME_CONFIG.MODIFIER_CHANCE) return null;   // 60% das rodadas ficam normais
const allowed = (Object.keys(ROUND_MODIFIERS) as RoundModifierId[]).filter(
  (id) => id !== previous                                   // tira a regra da rodada anterior
    && !(id === 'low_gravity' && mapId === 'space')         // o espaço já tem gravidade baixa
);
return allowed[Math.floor(random() * allowed.length)];      // escolhe uma das permitidas
```

## Efeitos (`src/shared/modifiers.ts`)
```ts
return modifier
  ? { ...NORMAL_RULES, ...RULE_CHANGES[modifier] }          // parte da rodada normal e troca só o que a regra muda
  : NORMAL_RULES;                                           // sem regra, tudo fica normal
```
`game.ts` lê esses valores no lugar das constantes fixas. A rodada seguinte recalcula tudo, então nenhum efeito passa adiante.

## Gigante (`src/server/game.ts`)
```ts
const spawnY = sp.y - (GAME_CONFIG.PLAYER_HEIGHT * (rules.bodyScale - 1)) / 2;  // sobe o centro para os pés ficarem no mesmo lugar
```

## Escolhas de arquitetura
- As regras são dados em uma tabela. Uma regra nova é uma linha na tabela, se ela só muda valores que já existem.
- `GameRoom` recebe a função de sorteio no construtor. Assim, o teste escolhe a regra sem depender da sorte.
- O snapshot leva `gravityScale` e `bodyScale`. A previsão do convidado usa os mesmos valores do anfitrião.
- A posição da queda de armas ficou em `src/server/weapon-drop.ts`, porque `game.ts` já é grande.

## Sobra algo solto? Abre brecha?
- Uma partida nova começa na rodada 1, que limpa a regra anterior.
- O anfitrião faz o sorteio. O convidado não manda nada novo.
- Em "Um Toque", o fogo mata mesmo quem defendeu a chama. O aparo evita o fogo.

## Revisão e provas
- O revisor aprovou e achou um problema: o gigante batia com o alcance do corpo normal. Agora o alcance do golpe e o de pegar arma crescem 1,5x com o corpo.
- 71 testes cobrem a task. Os 14 mutantes aplicados morrem. O ajuste de alcance veio depois dos mutantes e tem testes dos dois lados do limite.
- O revisor simulou o gigante em todos os pontos de nascimento dos 7 mapas. Nenhum nasce preso.
- **Sem prova automática:** o banner, o HUD e o desenho do gigante.
- **Limite conhecido:** o bot gigante ataca um pouco mais perto do que o alcance real dele.
- **Exceção:** `game.ts`, `combat.ts`, `physics.ts`, `renderer.ts`, `ui.ts` e `prediction.ts` já passavam de 200 linhas antes da task.
