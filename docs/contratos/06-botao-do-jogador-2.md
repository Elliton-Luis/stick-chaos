# Contrato 06: botão do jogador 2

## Objetivo e porquê
Fonte: OK do usuário em 2026-12-22. No modo local, depois de adicionar o jogador 2, o botão continua "+ Jogador 2" e o selo J2 não aparece. `addPlayer` avisa a tela antes de `localPlayer2Id` ser gravado.

## Comportamentos (`src/client/network.ts`)
1. Quando `addLocalPlayer2` avisa a tela pelo `onRoomState`, `localPlayer2Id` já é `'local_p2'`.
2. Se a sala está cheia, `addLocalPlayer2` devolve o erro de hoje e `localPlayer2Id` fica `null`.
3. Quando `removeLocalPlayer2` avisa a tela, `localPlayer2Id` já é `null`.
4. As outras recusas e mensagens não mudam.

## Nunca
- Nunca `localPlayer2Id` aponta para um jogador que não está na sala.

## Onde
Só `src/client/network.ts`. Testes em `tests/local-player-two.test.ts`.
