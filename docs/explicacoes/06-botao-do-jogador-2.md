# Explicação 06: botão do jogador 2

## Problema
No modo local, depois de adicionar o jogador 2, o botão continuava "+ Jogador 2" e o selo J2 não aparecia. A tela só acertava no aviso seguinte da sala.

## Causa e correção (`src/client/network.ts`)
`addPlayer` avisa a tela na mesma hora, e a tela lê `localPlayer2Id`. O código gravava o id depois do aviso.
```ts
this.localPlayer2Id = p2Id;            // grava antes, para o aviso já levar o id certo
const added = this.hostRoom.addPlayer(p2Id, p2Name, false, p2Color);
if (!added) {
  this.localPlayer2Id = null;          // sala cheia: o jogador 2 não existe, então desfaz
  return { ok: false, error: 'Sala cheia (máximo 8 jogadores).' };
}
```
Na remoção, a ordem é a inversa:
```ts
const p2Id = this.localPlayer2Id;
this.localPlayer2Id = null;            // apaga antes, para o aviso não mostrar mais o J2
this.hostRoom.removePlayer(p2Id);      // o aviso sai daqui
```

## Provas
- 8 testes em `tests/local-player-two.test.ts`. O revisor aprovou.
- No navegador, o clique troca o texto do botão e mostra o selo; o segundo clique desfaz.
