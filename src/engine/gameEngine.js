// Pure deterministic game engine for Chinchoke (5x5 Board Game)

export const BOARD_SIZE = 5;

export const SAFE_CELLS = new Set(['0,2', '2,0', '4,2', '2,4', '2,2']);

export const PLAYER_META = [
  {
    id: 0,
    name: 'Red',
    color: 'red',
    start: [4, 2],
    bg: 'bg-red-600',
    ring: 'ring-red-400',
    light: 'bg-red-50',
    border: 'border-red-500',
    text: 'text-red-700',
  },
  {
    id: 1,
    name: 'Blue',
    color: 'blue',
    start: [2, 4],
    bg: 'bg-blue-600',
    ring: 'ring-blue-400',
    light: 'bg-blue-50',
    border: 'border-blue-500',
    text: 'text-blue-700',
  },
  {
    id: 2,
    name: 'Green',
    color: 'green',
    start: [0, 2],
    bg: 'bg-emerald-600',
    ring: 'ring-emerald-400',
    light: 'bg-emerald-50',
    border: 'border-emerald-500',
    text: 'text-emerald-700',
  },
  {
    id: 3,
    name: 'Yellow',
    color: 'yellow',
    start: [2, 0],
    bg: 'bg-amber-500',
    ring: 'ring-amber-300',
    light: 'bg-amber-50',
    border: 'border-amber-500',
    text: 'text-amber-700',
  },
];

// Counter-clockwise outer ring (16 cells)
const OUTER_RING = [
  [4, 2], [4, 3], [4, 4], [3, 4],
  [2, 4], [1, 4], [0, 4], [0, 3],
  [0, 2], [0, 1], [0, 0], [1, 0],
  [2, 0], [3, 0], [4, 0], [4, 1],
];

// Clockwise inner ring (8 cells)
const INNER_RING = [
  [3, 1], [2, 1], [1, 1], [1, 2],
  [1, 3], [2, 3], [3, 3], [3, 2],
];

const OUTER_START_IDX = [0, 4, 8, 12]; // Red(4,2), Blue(2,4), Green(0,2), Yellow(2,0)
const INNER_START_IDX = [0, 6, 4, 2];  // Red(3,1), Blue(3,3), Green(1,3), Yellow(1,1)

export function getPlayerPath(playerId) {
  const outer = [];
  for (let i = 0; i < 16; i++) {
    outer.push(OUTER_RING[(OUTER_START_IDX[playerId] + i) % 16]);
  }
  const inner = [];
  for (let i = 0; i < 8; i++) {
    inner.push(INNER_RING[(INNER_START_IDX[playerId] + i) % 8]);
  }
  return [...outer, ...inner, [2, 2]]; // 25 steps: 0..15 outer, 16..23 inner, 24 destination
}

export const PLAYER_PATHS = [0, 1, 2, 3].map(getPlayerPath);

export function getTokenCoords(playerId, step) {
  return PLAYER_PATHS[playerId][step];
}

export function cellKey(r, c) {
  return `${r},${c}`;
}

export function rollImliSeeds(rng = Math.random) {
  const seeds = [0, 1, 2, 3].map(() => rng() < 0.5);
  const whites = seeds.filter(Boolean).length;
  const value = whites === 0 ? 8 : whites;
  return { seeds, value, isBonus: value === 4 || value === 8 };
}

export function createInitialGameState(playerConfigs) {
  const players = playerConfigs.map((cfg) => ({
    id: cfg.id,
    name: cfg.name || PLAYER_META[cfg.id].name,
    color: PLAYER_META[cfg.id].color,
    isBot: Boolean(cfg.isBot),
    uid: cfg.uid || null,
    hasKill: false,
    tokens: [0, 1, 2, 3].map((tIdx) => ({
      id: `P${cfg.id}-T${tIdx + 1}`,
      index: tIdx + 1,
      playerId: cfg.id,
      step: 0,
    })),
  }));

  return {
    players,
    activePlayerIndex: 0,
    phase: 'ROLLING', // 'ROLLING' | 'SELECTING_MOVE' | 'GAME_OVER'
    lastSeeds: [true, false, true, false],
    lastRollValue: null,
    bankedRolls: [],
    selectedRollMode: { type: 'single', index: 0 }, // { type: 'single', index } | { type: 'total' }
    consecutiveBonusCount: 0,
    winnerId: null,
    statusMessage: `${players[0].name}'s turn — toss the imli seeds!`,
    log: ['Match started. Capture an opponent token to earn your Kill Ticket!'],
  };
}

/**
 * Evaluates a candidate move for a token given a roll value.
 * Enforces:
 * - Kill Ticket rule: cannot cross step 15 into inner matrix without hasKill === true.
 * - Inner-ring overshoot: allowed to loop around inner ring (steps 16..23), flagged as isOvershootLoop.
 */
export function evaluateTokenMove(state, playerIndex, tokenId, rollValue) {
  const player = state.players[playerIndex];
  const token = player.tokens.find((t) => t.id === tokenId);
  if (!token || token.step === 24) return null;

  const targetStep = token.step + rollValue;

  // Kill Ticket Rule: cannot enter inner matrix (step >= 16) without a kill
  if (!player.hasKill && targetStep >= 16) {
    return null;
  }

  let finalStep = targetStep;
  let isOvershootLoop = false;
  let isFinish = false;

  if (targetStep === 24) {
    finalStep = 24;
    isFinish = true;
  } else if (targetStep > 24) {
    // Inner-ring overshoot loop
    finalStep = 16 + ((targetStep - 16) % 8);
    isOvershootLoop = true;
  }

  const [r, c] = getTokenCoords(player.id, finalStep);
  const key = cellKey(r, c);
  const isSafe = SAFE_CELLS.has(key);

  let capturableVictim = null;
  if (!isSafe) {
    for (let pIdx = 0; pIdx < state.players.length; pIdx++) {
      if (pIdx === playerIndex) continue;
      const opp = state.players[pIdx];
      const victimToken = opp.tokens.find((t) => {
        if (t.step === 0 || t.step === 24) return false;
        const [or, oc] = getTokenCoords(opp.id, t.step);
        return or === r && oc === c;
      });
      if (victimToken) {
        capturableVictim = { playerIndex: pIdx, tokenId: victimToken.id, playerName: opp.name };
        break;
      }
    }
  }

  return {
    tokenId,
    fromStep: token.step,
    toStep: finalStep,
    coords: [r, c],
    rollValue,
    isFinish,
    isOvershootLoop,
    capturableVictim,
  };
}

export function getActiveRollValue(state) {
  if (!state.bankedRolls.length) return null;
  if (state.selectedRollMode?.type === 'total') {
    return state.bankedRolls.reduce((sum, r) => sum + r, 0);
  }
  const idx = state.selectedRollMode?.index ?? 0;
  return state.bankedRolls[idx] ?? state.bankedRolls[0];
}

export function getAllValidMovesForRoll(state, rollValue) {
  const player = state.players[state.activePlayerIndex];
  const moves = [];
  for (const token of player.tokens) {
    const move = evaluateTokenMove(state, state.activePlayerIndex, token.id, rollValue);
    if (move) moves.push(move);
  }
  return moves;
}

export function hasAnyLegalMove(state) {
  // Check individual banked rolls
  for (const r of state.bankedRolls) {
    if (getAllValidMovesForRoll(state, r).length > 0) return true;
  }
  // Check accumulated total
  if (state.bankedRolls.length > 1) {
    const total = state.bankedRolls.reduce((a, b) => a + b, 0);
    if (getAllValidMovesForRoll(state, total).length > 0) return true;
  }
  return false;
}

export function areAllLegalMovesOvershoot(state) {
  const activeVal = getActiveRollValue(state);
  if (activeVal == null) return false;
  const moves = getAllValidMovesForRoll(state, activeVal);
  return moves.length > 0 && moves.every((m) => m.isOvershootLoop);
}

export function applyRoll(state, rng = Math.random) {
  if (state.phase !== 'ROLLING') return state;

  const { seeds, value, isBonus } = rollImliSeeds(rng);
  const player = state.players[state.activePlayerIndex];
  const nextLog = [...state.log];

  if (isBonus) {
    const nextStreak = state.consecutiveBonusCount + 1;
    if (nextStreak >= 3) {
      // 3-in-a-row forfeit rule
      const nextPlayerIdx = (state.activePlayerIndex + 1) % state.players.length;
      nextLog.unshift(
        `${player.name} rolled ${value} (3rd bonus in a row!) — turn forfeited.`
      );
      return {
        ...state,
        activePlayerIndex: nextPlayerIdx,
        phase: 'ROLLING',
        lastSeeds: seeds,
        lastRollValue: value,
        bankedRolls: [],
        selectedRollMode: { type: 'single', index: 0 },
        consecutiveBonusCount: 0,
        statusMessage: `${player.name} forfeited (3× 4/8 in a row)! ${state.players[nextPlayerIdx].name}'s turn.`,
        log: nextLog.slice(0, 40),
      };
    }

    const nextBanked = [...state.bankedRolls, value];
    nextLog.unshift(`${player.name} rolled ${value} — bonus roll earned!`);
    return {
      ...state,
      phase: 'ROLLING',
      lastSeeds: seeds,
      lastRollValue: value,
      bankedRolls: nextBanked,
      selectedRollMode: { type: 'single', index: 0 },
      consecutiveBonusCount: nextStreak,
      statusMessage: `${player.name} rolled ${value}! Roll again (${nextStreak}/3 streak).`,
      log: nextLog.slice(0, 40),
    };
  }

  // Non-bonus roll (1, 2, or 3) -> move to SELECTING_MOVE
  const nextBanked = [...state.bankedRolls, value];
  const candidateState = {
    ...state,
    phase: 'SELECTING_MOVE',
    lastSeeds: seeds,
    lastRollValue: value,
    bankedRolls: nextBanked,
    selectedRollMode: { type: 'single', index: 0 },
    consecutiveBonusCount: 0,
  };

  if (!hasAnyLegalMove(candidateState)) {
    const nextPlayerIdx = (state.activePlayerIndex + 1) % state.players.length;
    nextLog.unshift(
      `${player.name} rolled ${value} — no legal moves (Kill Ticket required). Turn passed.`
    );
    return {
      ...candidateState,
      activePlayerIndex: nextPlayerIdx,
      phase: 'ROLLING',
      bankedRolls: [],
      statusMessage: `No legal moves for ${player.name}. ${state.players[nextPlayerIdx].name}'s turn.`,
      log: nextLog.slice(0, 40),
    };
  }

  nextLog.unshift(
    `${player.name} rolled ${value}. Banked: [${nextBanked.join(', ')}].`
  );
  return {
    ...candidateState,
    statusMessage: `${player.name}, select a token to move.`,
    log: nextLog.slice(0, 40),
  };
}

export function applyMove(state, tokenId) {
  if (state.phase !== 'SELECTING_MOVE') return state;

  const rollValue = getActiveRollValue(state);
  if (rollValue == null) return state;

  const evaluation = evaluateTokenMove(state, state.activePlayerIndex, tokenId, rollValue);
  if (!evaluation) return state;

  const players = state.players.map((p) => ({
    ...p,
    tokens: p.tokens.map((t) => ({ ...t })),
  }));
  const activePlayer = players[state.activePlayerIndex];
  const movedToken = activePlayer.tokens.find((t) => t.id === tokenId);
  movedToken.step = evaluation.toStep;

  const nextLog = [...state.log];
  let earnedBonusRoll = false;

  // Handle single-token capture & dissolved kill
  if (evaluation.capturableVictim) {
    const { playerIndex: vIdx, tokenId: vTokenId } = evaluation.capturableVictim;
    const victimPlayer = players[vIdx];
    const victimToken = victimPlayer.tokens.find((t) => t.id === vTokenId);
    victimToken.step = 0;

    activePlayer.hasKill = true;
    earnedBonusRoll = true;
    nextLog.unshift(
      `${activePlayer.name} captured ${victimPlayer.name}'s token! Kill Ticket unlocked + bonus roll.`
    );

    // Dissolved Kill check: if all 4 of victim's tokens are back at start (step 0)
    const allVictimAtStart = victimPlayer.tokens.every((t) => t.step === 0);
    if (allVictimAtStart && victimPlayer.hasKill) {
      victimPlayer.hasKill = false;
      nextLog.unshift(
        `${victimPlayer.name}'s Kill Ticket was DISSOLVED (all 4 tokens at start)!`
      );
    }
  } else if (evaluation.isFinish) {
    nextLog.unshift(`${activePlayer.name} brought a token home to (2,2)!`);
  } else if (evaluation.isOvershootLoop) {
    nextLog.unshift(`${activePlayer.name} looped in the inner ring (+${rollValue}).`);
  } else {
    nextLog.unshift(`${activePlayer.name} moved token #${movedToken.index} by ${rollValue}.`);
  }

  // Check win condition
  const hasWon = activePlayer.tokens.every((t) => t.step === 24);
  if (hasWon) {
    nextLog.unshift(`🏆 ${activePlayer.name} WINS the match!`);
    return {
      ...state,
      players,
      phase: 'GAME_OVER',
      bankedRolls: [],
      winnerId: activePlayer.id,
      statusMessage: `🏆 ${activePlayer.name} wins Chinchoke!`,
      log: nextLog.slice(0, 40),
    };
  }

  // Consume roll(s)
  let remainingRolls = [];
  if (state.selectedRollMode?.type === 'total') {
    remainingRolls = [];
  } else {
    const idx = state.selectedRollMode?.index ?? 0;
    remainingRolls = state.bankedRolls.filter((_, i) => i !== idx);
  }

  // If capture occurred, grant immediate bonus roll (keeping any remaining banked rolls)
  if (earnedBonusRoll) {
    return {
      ...state,
      players,
      phase: 'ROLLING',
      bankedRolls: remainingRolls,
      selectedRollMode: { type: 'single', index: 0 },
      consecutiveBonusCount: 0,
      statusMessage: `${activePlayer.name} scored a capture! Toss again for bonus roll.`,
      log: nextLog.slice(0, 40),
    };
  }

  // If more banked rolls remain, stay in SELECTING_MOVE (unless no legal moves exist)
  if (remainingRolls.length > 0) {
    const nextState = {
      ...state,
      players,
      phase: 'SELECTING_MOVE',
      bankedRolls: remainingRolls,
      selectedRollMode: { type: 'single', index: 0 },
      statusMessage: `${activePlayer.name}, spend remaining roll(s): [${remainingRolls.join(', ')}].`,
      log: nextLog.slice(0, 40),
    };
    if (hasAnyLegalMove(nextState)) return nextState;

    const nextPlayerIdx = (state.activePlayerIndex + 1) % players.length;
    nextLog.unshift(`No legal moves left for ${activePlayer.name}. Turn passed.`);
    return {
      ...nextState,
      activePlayerIndex: nextPlayerIdx,
      phase: 'ROLLING',
      bankedRolls: [],
      statusMessage: `${players[nextPlayerIdx].name}'s turn.`,
      log: nextLog.slice(0, 40),
    };
  }

  // Otherwise pass turn to next player
  const nextPlayerIdx = (state.activePlayerIndex + 1) % players.length;
  return {
    ...state,
    players,
    activePlayerIndex: nextPlayerIdx,
    phase: 'ROLLING',
    bankedRolls: [],
    selectedRollMode: { type: 'single', index: 0 },
    consecutiveBonusCount: 0,
    statusMessage: `${players[nextPlayerIdx].name}'s turn — toss the imli seeds!`,
    log: nextLog.slice(0, 40),
  };
}

/**
 * Only allowed when all remaining legal moves for the selected roll are inner-ring overshoots.
 */
export function holdOvershootPosition(state) {
  if (state.phase !== 'SELECTING_MOVE' || !areAllLegalMovesOvershoot(state)) {
    return state;
  }
  const activePlayer = state.players[state.activePlayerIndex];
  const nextLog = [...state.log];
  nextLog.unshift(`${activePlayer.name} held position in the inner ring to wait for an exact roll.`);

  let remainingRolls = [];
  if (state.selectedRollMode?.type === 'total') {
    remainingRolls = [];
  } else {
    const idx = state.selectedRollMode?.index ?? 0;
    remainingRolls = state.bankedRolls.filter((_, i) => i !== idx);
  }

  if (remainingRolls.length > 0) {
    const nextState = {
      ...state,
      bankedRolls: remainingRolls,
      selectedRollMode: { type: 'single', index: 0 },
      log: nextLog.slice(0, 40),
    };
    if (hasAnyLegalMove(nextState)) return nextState;
  }

  const nextPlayerIdx = (state.activePlayerIndex + 1) % state.players.length;
  return {
    ...state,
    activePlayerIndex: nextPlayerIdx,
    phase: 'ROLLING',
    bankedRolls: [],
    selectedRollMode: { type: 'single', index: 0 },
    consecutiveBonusCount: 0,
    statusMessage: `${state.players[nextPlayerIdx].name}'s turn.`,
    log: nextLog.slice(0, 40),
  };
}

/**
 * Heuristic AI Bot move selector
 */
export function chooseBotMove(state) {
  const rollValue = getActiveRollValue(state);
  const moves = getAllValidMovesForRoll(state, rollValue);
  if (!moves.length) return null;

  let best = moves[0];
  let bestScore = -Infinity;

  for (const m of moves) {
    let score = 0;
    if (m.isFinish) score += 100;
    if (m.capturableVictim) score += 80;
    if (m.fromStep < 16 && m.toStep >= 16) score += 45; // Entering inner ring
    if (SAFE_CELLS.has(cellKey(m.coords[0], m.coords[1]))) score += 20;
    if (m.isOvershootLoop) score -= 25;
    score += m.toStep * 0.5;

    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return best.tokenId;
}
