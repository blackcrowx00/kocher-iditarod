// A small made-up season for rule tests. Each test copies it and changes what it needs.
export function fixtureSeason() {
  const mushers = [
    ['ann', false], ['bo', false], ['cy', false], ['di', false], ['ed', false], ['flo', false],
    ['gus', false], ['hal', false], ['ivy', false], ['jo', false], ['kai', false], ['lu', false],
    ['rook1', true], ['rook2', true], ['rook3', true], ['rook4', true],
  ].map(([id, rookie]) => ({ id, name: id.toUpperCase(), rookie }));
  return {
    config: {
      year: 1999,
      players: [
        { id: 'p1', name: 'P1', color: '#111111' },
        { id: 'p2', name: 'P2', color: '#222222' },
      ],
      draft: { mainPicks: 3, rookiePicks: 2, exclusive: true, snake: true },
      scoring: { scratchPenaltyOverStarters: 10, tiesShareRank: true },
    },
    roster: { mushers },
    picks: {
      locked: true,
      picks: [
        { player: 'p1', main: ['ann', 'cy', 'ed'], rookiePrimary: 'rook1', rookieBackup: 'rook3', finishGuess: { days: 9, hours: 0 } },
        { player: 'p2', main: ['bo', 'di', 'flo'], rookiePrimary: 'rook2', rookieBackup: 'rook4', finishGuess: { days: 10, hours: 0 } },
      ],
    },
    // Positions equal the roster order: ann 1, bo 2, ... rook4 16.
    standings: mushers.map((m, i) => ({ id: m.id, pos: i + 1, status: 'Racing', checkpoint: 'Nikolai' })),
    winnerElapsedSeconds: null,
  };
}

export function scratch(season, id) {
  const s = season.standings.find((x) => x.id === id);
  s.status = 'Scratched';
  s.pos = null;
}

export function remove(season, id) {
  season.standings = season.standings.filter((x) => x.id !== id);
}

export const row = (rows, player) => rows.find((r) => r.player === player);
