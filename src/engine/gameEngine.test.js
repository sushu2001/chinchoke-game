import { describe, it, expect } from 'vitest';
import {
  createInitialGameState,
  evaluateTokenMove,
  applyRoll,
  applyMove,
  PLAYER_PATHS,
} from './gameEngine';

describe('Chinchoke Game Engine', () => {
  it('generates 25-step paths ending at (2,2) for all 4 players', () => {
    for (let p = 0; p < 4; p++) {
      expect(PLAYER_PATHS[p]).toHaveLength(25);
      expect(PLAYER_PATHS[p][24]).toEqual([2, 2]);
    }
    expect(PLAYER_PATHS[0][0]).toEqual([4, 2]); // Red start
    expect(PLAYER_PATHS[0][15]).toEqual([4, 1]); // Red gate
    expect(PLAYER_PATHS[0][16]).toEqual([3, 1]); // Red inner entry
  });

  it('blocks inner-matrix entry without a Kill Ticket', () => {
    const state = createInitialGameState([
      { id: 0, name: 'Red', isBot: false },
      { id: 1, name: 'Blue', isBot: false },
    ]);
    state.players[0].tokens[0].step = 14;
    state.players[0].hasKill = false;

    // 14 + 2 = 16 -> blocked without kill
    expect(evaluateTokenMove(state, 0, 'P0-T1', 2)).toBeNull();
    // 14 + 1 = 15 -> allowed
    expect(evaluateTokenMove(state, 0, 'P0-T1', 1)).not.toBeNull();
  });

  it('forfeits turn on 3 consecutive bonus rolls (4 or 8)', () => {
    let state = createInitialGameState([
      { id: 0, name: 'Red', isBot: false },
      { id: 1, name: 'Blue', isBot: false },
    ]);
    const alwaysWhite = () => 0.1; // 4 whites = roll 4
    state = applyRoll(state, alwaysWhite);
    expect(state.consecutiveBonusCount).toBe(1);
    state = applyRoll(state, alwaysWhite);
    expect(state.consecutiveBonusCount).toBe(2);
    state = applyRoll(state, alwaysWhite);
    expect(state.activePlayerIndex).toBe(1);
    expect(state.bankedRolls).toEqual([]);
  });

  it('dissolves victim Kill Ticket when all 4 victim tokens return to start', () => {
    let state = createInitialGameState([
      { id: 0, name: 'Red', isBot: false },
      { id: 1, name: 'Blue', isBot: false },
    ]);
    // Place Blue's only active token at Red's step 2: (4,4)
    // Blue starts at (2,4) [index 4 in outer], so (4,4) is Blue's step 14
    state.players[1].hasKill = true;
    state.players[1].tokens[0].step = 14;
    state.players[0].tokens[0].step = 1;
    state.phase = 'SELECTING_MOVE';
    state.bankedRolls = [1];

    const next = applyMove(state, 'P0-T1');
    expect(next.players[0].hasKill).toBe(true);
    expect(next.players[1].tokens[0].step).toBe(0);
    expect(next.players[1].hasKill).toBe(false);
  });
});
