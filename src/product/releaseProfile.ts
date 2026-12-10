/** Game availability is shared by the accepted candidate and the store build. */
export function productProfile(mode: string) {
  const candidate = mode === 'release-candidate';
  const storeRelease = mode === 'store-release';
  const fullGame = candidate || storeRelease;
  const win = mode === 'win-rv-lab';
  const leagueLab = mode === 'league-lab' || win;
  const lab = mode === 'content-lab' || leagueLab;
  return {
    candidate, storeRelease, fullGame, lab, leagueLab,
    winBonusCandidate: fullGame || win,
    demoCommerce: candidate,
    adCommerce: fullGame,
    issuance: fullGame || mode === 'issuance-pilot' || lab ? 'd4-v2' as const : 'legacy' as const,
    additionalBank: fullGame,
    league: fullGame || leagueLab,
  };
}

export const product = productProfile(import.meta.env?.MODE ?? 'development');
