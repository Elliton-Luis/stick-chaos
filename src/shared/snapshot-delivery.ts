import type { GameEvent, GameSnapshot } from './types.js';

// O snapshot pode se perder na rede; os eventos viajam à parte, no canal confiável.
export function separateEvents(snapshot: GameSnapshot): { snapshot: GameSnapshot; events: GameEvent[] } {
  return { snapshot: { ...snapshot, events: [] }, events: snapshot.events };
}
