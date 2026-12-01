// One shared XP level formula, used by Smart Quest, Mind Space and the Home dashboard.
export function computeLevelFromXp(totalXp: number): {
  level: number;
  xpIntoLevel: number;
  xpNeededForNext: number;
  nextLevelTotalXp: number;
} {
  let xp = Math.max(0, Math.round(totalXp));
  let level = 1;
  let threshold = 150;
  let cumulative = 0;

  while (xp >= cumulative + threshold && level < 50) {
    cumulative += threshold;
    level += 1;
    threshold = 150 + (level - 1) * 100;
  }

  return {
    level,
    xpIntoLevel: xp - cumulative,
    xpNeededForNext: threshold,
    nextLevelTotalXp: cumulative + threshold,
  };
}
