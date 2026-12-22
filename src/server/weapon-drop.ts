import { GAME_CONFIG } from '../shared/config.js';
import type { MapDefinition } from '../shared/maps.js';

const ZONE_JITTER_WIDTH = 60;

export function pickDropPosition(mapDef: MapDefinition, fromSky: boolean): { x: number; y: number } {
  if (fromSky) {
    const width = GAME_CONFIG.WEAPON_RAIN_MAX_X - GAME_CONFIG.WEAPON_RAIN_MIN_X;
    return { x: GAME_CONFIG.WEAPON_RAIN_MIN_X + Math.random() * width, y: GAME_CONFIG.WEAPON_RAIN_Y };
  }
  const zones = mapDef.weaponDropZones;
  const zone = zones[Math.floor(Math.random() * zones.length)];
  return { x: zone.x + (Math.random() - 0.5) * ZONE_JITTER_WIDTH, y: zone.y };
}
