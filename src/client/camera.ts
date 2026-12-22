import { GAME_CONFIG } from '../shared/config.js';
import type { GameSnapshot } from '../shared/types.js';

const FINAL_KILL_ZOOM = 1.6;
const ZOOM_EASE_PER_SEC = 7;

export class ArenaCamera {
  private zoom = 1;
  private focusX: number = GAME_CONFIG.WORLD_WIDTH / 2;
  private focusY: number = GAME_CONFIG.WORLD_HEIGHT / 2;

  public reset(): void {
    this.zoom = 1;
  }

  public update(snapshot: GameSnapshot, dtSec: number): void {
    // A mira usa screenToWorld, que não conhece o zoom: em jogo a câmera fica em 1x.
    if (snapshot.phase === 'playing') {
      this.reset();
      return;
    }

    let targetZoom = 1;
    if (snapshot.slowMotion && snapshot.finalKill) {
      targetZoom = FINAL_KILL_ZOOM;
      this.focusX = snapshot.finalKill.x;
      this.focusY = snapshot.finalKill.y;
    }
    this.zoom += (targetZoom - this.zoom) * (1 - Math.exp(-ZOOM_EASE_PER_SEC * dtSec));
  }

  public apply(ctx: CanvasRenderingContext2D): void {
    const { WORLD_WIDTH, WORLD_HEIGHT } = GAME_CONFIG;
    const halfViewWidth = WORLD_WIDTH / (2 * this.zoom);
    const halfViewHeight = WORLD_HEIGHT / (2 * this.zoom);
    // O limite do centro impede que a imagem mostre área fora da arena.
    const centerX = Math.min(WORLD_WIDTH - halfViewWidth, Math.max(halfViewWidth, this.focusX));
    const centerY = Math.min(WORLD_HEIGHT - halfViewHeight, Math.max(halfViewHeight, this.focusY));

    ctx.translate(WORLD_WIDTH / 2, WORLD_HEIGHT / 2);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-centerX, -centerY);
  }
}
