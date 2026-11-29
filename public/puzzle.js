const Sudoku = (() => {
  const indices = Array.from({length: 81}, (_, i) => i);
  const units = indices.map(i => [Math.floor(i / 9), 9 + i % 9, 18 + 3 * Math.floor(i / 27) + Math.floor(i % 9 / 3)]);
  function shuffle(items) {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }
  function searchSolutions(board, limit, solution) {
    const used = Array(27).fill(0);
    board.forEach((n, i) => { if (n) units[i].forEach(u => used[u] |= 1 << n); });
    function search() {
      let best = -1, choices = 0, minimum = 10;
      for (const i of indices) {
        if (board[i]) continue;
        const [r,c,b] = units[i];
        const mask = 1022 & ~(used[r] | used[c] | used[b]);
        if (!mask) return 0;
        let count = 0;
        for (let m = mask; m; m &= m - 1) count++;
        if (count < minimum) {
          best = i; choices = mask; minimum = count;
          if (count === 1) break;
        }
      }
      if (best < 0) {
        if (solution) solution.push(...board);
        return 1;
      }
      let found = 0;
      while (choices && found < limit) {
        const bit = choices & -choices;
        choices ^= bit;
        board[best] = Math.log2(bit);
        units[best].forEach(u => used[u] |= bit);
        found += search();
        units[best].forEach(u => used[u] ^= bit);
        board[best] = 0;
      }
      return found;
    }
    return search();
  }
  function solve(givens) {
    const solution = [];
    searchSolutions([...givens], 1, solution);
    return solution;
  }
  function unique(board) {
    return searchSolutions(board, 2) === 1;
  }
  function create(level) {
    const grouped = () => shuffle([0,1,2]).flatMap(g => shuffle([0,1,2]).map(k => 3*g+k));
    const rows = grouped(), cols = grouped(), digits = shuffle([1,2,3,4,5,6,7,8,9]);
    const solution = rows.flatMap(r => cols.map(c => digits[(3*r + Math.floor(r/3) + c) % 9]));
    const givens = [...solution];
    const target = [43,35,28,56][level];
    let count = 81;
    for (const i of shuffle(indices)) {
      if (level === 3) {
        // Removing a forced digit gives beginners a single-candidate path in reverse.
        const seen = new Set(indices.filter(j => j !== i && units[i].some(u => units[j].includes(u))).map(j => givens[j]));
        seen.delete(0);
        if (seen.size !== 8) continue;
      }
      givens[i] = 0;
      if (!unique(givens)) givens[i] = solution[i];
      else if (--count <= target) break;
    }
    return {solution, givens};
  }
  return {indices, units, create, solve};
})();
