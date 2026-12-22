import type { MatchAward } from '../shared/types.js';

export const FALL_CAUSES = { offMap: 'caiu do mapa', lava: 'caiu na lava' } as const;

type AwardId = MatchAward['id'];

// A ordem desta lista é a ordem dos prêmios na tela.
const AWARDS: ReadonlyArray<{ id: AwardId; title: string }> = [
  { id: 'most_kills', title: 'Carrasco' },
  { id: 'most_damage', title: 'Demolidor' },
  { id: 'most_parries', title: 'Muralha' },
  { id: 'most_falls', title: 'Amigo do Abismo' },
];

export class MatchStats {
  private tallies: Record<AwardId, Map<string, number>> = {
    most_kills: new Map(),
    most_damage: new Map(),
    most_parries: new Map(),
    most_falls: new Map(),
  };

  constructor(private readonly isCounting: () => boolean) {}

  public reset(): void {
    for (const tally of Object.values(this.tallies)) tally.clear();
  }

  public recordDamage(attackerId: string, targetId: string, lostHp: number): void {
    if (attackerId === targetId) return;
    this.add('most_damage', attackerId, lostHp);
  }

  public recordParry(parrierId: string): void {
    this.add('most_parries', parrierId, 1);
  }

  public recordDeath(victimId: string, killerId: string | null, cause: string): void {
    if (killerId && killerId !== victimId) this.add('most_kills', killerId, 1);
    if (cause === FALL_CAUSES.offMap || cause === FALL_CAUSES.lava) this.add('most_falls', victimId, 1);
  }

  // Os jogadores chegam na ordem de entrada: no empate, o primeiro fica com o prêmio.
  public computeAwards(players: ReadonlyArray<{ id: string; name: string }>): MatchAward[] {
    const awards: MatchAward[] = [];
    for (const { id, title } of AWARDS) {
      let winner: { id: string; name: string } | null = null;
      let best = 0;
      for (const player of players) {
        const value = Math.round(this.tallies[id].get(player.id) ?? 0);
        if (value > best) {
          best = value;
          winner = player;
        }
      }
      if (winner) awards.push({ id, title, playerId: winner.id, playerName: winner.name, value: best });
    }
    return awards;
  }

  private add(award: AwardId, playerId: string, amount: number): void {
    if (!this.isCounting()) return;
    const tally = this.tallies[award];
    tally.set(playerId, (tally.get(playerId) ?? 0) + amount);
  }
}
