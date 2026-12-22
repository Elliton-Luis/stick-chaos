import { GAME_CONFIG } from './config.js';
import type { MapId, RoundModifierId, WeaponId } from './types.js';

export interface RoundModifier {
  id: RoundModifierId;
  name: string;
  description: string;
}

// A ordem das chaves define o sorteio.
export const ROUND_MODIFIERS: Record<RoundModifierId, RoundModifier> = {
  low_gravity: { id: 'low_gravity', name: 'Gravidade Baixa', description: 'Pule até a Lua.' },
  hammer_time: { id: 'hammer_time', name: 'Hora do Martelo', description: 'Só vale martelada.' },
  one_hp: { id: 'one_hp', name: 'Um Toque', description: 'Um golpe e acabou.' },
  weapon_rain: { id: 'weapon_rain', name: 'Chuva de Armas', description: 'Olhe para cima.' },
  giants: { id: 'giants', name: 'Gigantes', description: 'Maiores, mais fortes e mais fáceis de acertar.' },
};

export function pickRoundModifier(
  roundNumber: number,
  previous: RoundModifierId | null,
  mapId: MapId,
  random: () => number
): RoundModifierId | null {
  if (roundNumber <= 1) return null;
  if (random() >= GAME_CONFIG.MODIFIER_CHANCE) return null;

  const allowed = (Object.keys(ROUND_MODIFIERS) as RoundModifierId[]).filter(
    (id) => id !== previous && !(id === 'low_gravity' && mapId === 'space')
  );
  return allowed[Math.floor(random() * allowed.length)];
}

export interface RoundRules {
  gravityMultiplier: number;
  maxHp: number;
  bodyScale: number;
  blockDamageMultiplier: number;
  forcedWeapon: WeaponId | null;
  rainsWeapons: boolean;
  firstDropMs: number;
  dropIntervalMs: number;
  maxGroundWeapons: number;
}

const NORMAL_RULES: RoundRules = {
  gravityMultiplier: 1,
  maxHp: GAME_CONFIG.MAX_HP,
  bodyScale: 1,
  blockDamageMultiplier: GAME_CONFIG.BLOCK_DAMAGE_MULTIPLIER,
  forcedWeapon: null,
  rainsWeapons: false,
  firstDropMs: GAME_CONFIG.FIRST_WEAPON_DROP_MS,
  dropIntervalMs: GAME_CONFIG.WEAPON_DROP_INTERVAL_MS,
  maxGroundWeapons: GAME_CONFIG.MAX_GROUND_WEAPONS,
};

const RULE_CHANGES: Record<RoundModifierId, Partial<RoundRules>> = {
  low_gravity: { gravityMultiplier: GAME_CONFIG.LOW_GRAVITY_SCALE },
  hammer_time: { forcedWeapon: 'hammer' },
  one_hp: { maxHp: 1, blockDamageMultiplier: 0 },
  weapon_rain: {
    rainsWeapons: true,
    firstDropMs: GAME_CONFIG.WEAPON_RAIN_INTERVAL_MS,
    dropIntervalMs: GAME_CONFIG.WEAPON_RAIN_INTERVAL_MS,
    maxGroundWeapons: GAME_CONFIG.WEAPON_RAIN_MAX_GROUND_WEAPONS,
  },
  giants: { bodyScale: GAME_CONFIG.GIANT_BODY_SCALE, maxHp: GAME_CONFIG.GIANT_MAX_HP },
};

export function getRoundRules(modifier: RoundModifierId | null): RoundRules {
  return modifier ? { ...NORMAL_RULES, ...RULE_CHANGES[modifier] } : NORMAL_RULES;
}
