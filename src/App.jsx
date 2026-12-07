import React, { useState, useEffect, useMemo } from 'react';
import {
  Dices,
  Users,
  Bot,
  Trophy,
  Lock,
  Unlock,
  RotateCcw,
  Globe,
  KeyRound,
  Play,
  ShieldAlert,
} from 'lucide-react';
import {
  BOARD_SIZE,
  SAFE_CELLS,
  PLAYER_META,
  getTokenCoords,
  cellKey,
  createInitialGameState,
  evaluateTokenMove,
  getActiveRollValue,
  areAllLegalMovesOvershoot,
  applyRoll,
  applyMove,
  holdOvershootPosition,
  chooseBotMove,
} from './engine/gameEngine';
import { isFirebaseConfigured } from './firebase';

const STORAGE_KEY = 'chinchoke_local_save_v1';

export default function App() {
  const [screen, setScreen] = useState('lobby'); // 'lobby' | 'game'
  const [guestName, setGuestName] = useState(
    () => `Guest_${Math.floor(1000 + Math.random() * 9000)}`
  );
  const [seats, setSeats] = useState([
    { id: 0, enabled: true, isBot: false, name: 'Player 1' },
    { id: 1, enabled: true, isBot: true, name: 'Bot Blue' },
    { id: 2, enabled: true, isBot: true, name: 'Bot Green' },
    { id: 3, enabled: true, isBot: true, name: 'Bot Yellow' },
  ]);

  const [game, setGame] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [isTossing, setIsTossing] = useState(false);
  const [hoveredTokenId, setHoveredTokenId] = useState(null);

  useEffect(() => {
    if (game) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(game));
      } catch {}
    }
  }, [game]);

  // Bot automation
  useEffect(() => {
    if (screen !== 'game' || !game || game.phase === 'GAME_OVER') return;
    const active = game.players[game.activePlayerIndex];
    if (!active?.isBot) return;

    const timer = setTimeout(() => {
      if (game.phase === 'ROLLING') {
        setGame((prev) => applyRoll(prev));
      } else if (game.phase === 'SELECTING_MOVE') {
        const tokenId = chooseBotMove(game);
        if (tokenId) {
          setGame((prev) => applyMove(prev, tokenId));
        } else if (areAllLegalMovesOvershoot(game)) {
          setGame((prev) => holdOvershootPosition(prev));
        }
      }
    }, 650);

    return () => clearTimeout(timer);
  }, [screen, game]);

  const startLocalMatch = () => {
    const activeSeats = seats.filter((s) => s.enabled);
    if (activeSeats.length < 2) return;
    const initial = createInitialGameState(
      activeSeats.map((s) => ({
        id: s.id,
        name: s.isBot ? s.name : s.id === 0 ? guestName : s.name,
        isBot: s.isBot,
      }))
    );
    setGame(initial);
    setScreen('game');
  };

  const handleToss = () => {
    if (!game || game.phase !== 'ROLLING' || isTossing) return;
    const active = game.players[game.activePlayerIndex];
    if (active.isBot) return;

    setIsTossing(true);
    setTimeout(() => {
      setGame((prev) => applyRoll(prev));
      setIsTossing(false);
    }, 350);
  };

  const activeRollVal = game ? getActiveRollValue(game) : null;
  const activePlayer = game ? game.players[game.activePlayerIndex] : null;

  const previewMove = useMemo(() => {
    if (!game || game.phase !== 'SELECTING_MOVE' || !hoveredTokenId || activeRollVal == null) {
      return null;
    }
    return evaluateTokenMove(game, game.activePlayerIndex, hoveredTokenId, activeRollVal);
  }, [game, hoveredTokenId, activeRollVal]);

  // Group tokens by cell
  const cellTokens = useMemo(() => {
    const map = {};
    if (!game) return map;
    for (const p of game.players) {
      for (const t of p.tokens) {
        const [r, c] = getTokenCoords(p.id, t.step);
        const k = cellKey(r, c);
        if (!map[k]) map[k] = [];
        map[k].push({ ...t, player: p });
      }
    }
    return map;
  }, [game]);

  if (screen === 'lobby') {
    return (
      <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-stone-100 p-4 md:p-8 flex items-center justify-center">
        <div className="w-full max-w-2xl bg-white rounded-3xl shadow-xl border border-amber-200/70 p-6 md:p-8 space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-3xl font-extrabold tracking-tight text-stone-900">
                Chinchoke
              </h1>
              <p className="text-sm text-stone-500">
                Traditional 5×5 Imli-Seed Strategy Board Game
              </p>
            </div>
            {game && (
              <button
                onClick={() => setScreen('game')}
                className="px-4 py-2 rounded-xl bg-amber-100 text-amber-900 font-semibold text-sm hover:bg-amber-200 transition"
              >
                Resume Match
              </button>
            )}
          </div>

          {/* Guest Nickname */}
          <div className="bg-stone-50 p-4 rounded-2xl border border-stone-200 flex flex-col sm:flex-row sm:items-center gap-3">
            <label className="text-sm font-semibold text-stone-700 whitespace-nowrap">
              Your Nickname:
            </label>
            <input
              type="text"
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              className="flex-1 px-3 py-2 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
              placeholder="Enter nickname"
            />
          </div>

          {/* Local / Solo Setup */}
          <div className="space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-stone-500 flex items-center gap-2">
              <Users className="w-4 h-4" /> Match Seats (2–4 Players)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {seats.map((seat, idx) => {
                const meta = PLAYER_META[seat.id];
                return (
                  <div
                    key={seat.id}
                    className={`p-3 rounded-2xl border transition flex items-center justify-between ${
                      seat.enabled ? `${meta.light} ${meta.border}` : 'bg-stone-50 border-stone-200 opacity-60'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={seat.enabled}
                        disabled={idx < 2}
                        onChange={(e) => {
                          const next = [...seats];
                          next[idx].enabled = e.target.checked;
                          setSeats(next);
                        }}
                        className="w-4 h-4 accent-amber-600"
                      />
                      <span className={`w-3.5 h-3.5 rounded-full ${meta.bg}`} />
                      <span className="font-semibold text-sm text-stone-800">
                        {meta.name}
                      </span>
                    </div>
                    <button
                      disabled={!seat.enabled}
                      onClick={() => {
                        const next = [...seats];
                        next[idx].isBot = !next[idx].isBot;
                        next[idx].name = next[idx].isBot
                          ? `Bot ${meta.name}`
                          : `Player ${idx + 1}`;
                        setSeats(next);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white border border-stone-300 text-xs font-semibold flex items-center gap-1 hover:bg-stone-100"
                    >
                      {seat.isBot ? <Bot className="w-3.5 h-3.5" /> : <Users className="w-3.5 h-3.5" />}
                      {seat.isBot ? 'AI Bot' : 'Human'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <button
            onClick={startLocalMatch}
            className="w-full py-3.5 rounded-2xl bg-stone-900 hover:bg-stone-800 text-white font-bold text-base flex items-center justify-center gap-2 shadow-lg transition"
          >
            <Play className="w-5 h-5" /> Start Local / Solo Match
          </button>

          {/* Online Guest Mode Status */}
          <div className="p-4 rounded-2xl border border-dashed border-stone-300 bg-stone-50/70 text-xs text-stone-600 flex items-start gap-3">
            <Globe className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-stone-800 mb-0.5">
                Online Guest Mode & Private Rooms {isFirebaseConfigured ? '(Connected)' : '(Setup Required)'}
              </p>
              <p>
                {isFirebaseConfigured
                  ? 'Firebase is connected and ready for online rooms.'
                  : 'Add your free Firebase keys in Vercel/Netlify Environment Variables (see .env.example & README.md) to enable live random guest matchmaking.'}
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const canHoldOvershoot =
    game.phase === 'SELECTING_MOVE' &&
    !activePlayer.isBot &&
    areAllLegalMovesOvershoot(game);

  const totalBanked = game.bankedRolls.reduce((a, b) => a + b, 0);

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-stone-100 p-3 md:p-6">
      <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: 5x5 Board */}
        <div className="lg:col-span-7 flex flex-col items-center">
          <div className="w-full max-w-[520px] flex items-center justify-between mb-3">
            <h1 className="text-xl font-extrabold text-stone-900">Chinchoke</h1>
            <button
              onClick={() => setScreen('lobby')}
              className="px-3 py-1.5 rounded-xl bg-white border border-stone-300 text-xs font-semibold hover:bg-stone-100 flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Lobby
            </button>
          </div>

          <div className="w-full max-w-[520px] aspect-square bg-amber-900/90 p-2.5 rounded-3xl shadow-2xl border-4 border-amber-950">
            <div className="w-full h-full grid grid-cols-5 grid-rows-5 gap-1.5">
              {Array.from({ length: BOARD_SIZE * BOARD_SIZE }).map((_, idx) => {
                const r = Math.floor(idx / BOARD_SIZE);
                const c = idx % BOARD_SIZE;
                const k = cellKey(r, c);
                const isSafe = SAFE_CELLS.has(k);
                const isCenter = r === 2 && c === 2;
                const tokensHere = cellTokens[k] || [];
                const isPreviewTarget =
                  previewMove && previewMove.coords[0] === r && previewMove.coords[1] === c;

                return (
                  <div
                    key={k}
                    className={`relative rounded-xl flex items-center justify-center transition ${
                      isCenter
                        ? 'bg-amber-300 border-2 border-amber-600'
                        : isSafe
                        ? 'bg-amber-200 border border-amber-500/60'
                        : 'bg-amber-50 border border-amber-900/20'
                    } ${isPreviewTarget ? 'ring-4 ring-emerald-500 scale-[1.03] z-10' : ''}`}
                  >
                    {/* Diagonal X for Safe / Home cells */}
                    {isSafe && (
                      <svg
                        viewBox="0 0 100 100"
                        className="absolute inset-0 w-full h-full pointer-events-none opacity-25"
                      >
                        <line x1="10" y1="10" x2="90" y2="90" stroke="#78350f" strokeWidth="4" />
                        <line x1="90" y1="10" x2="10" y2="90" stroke="#78350f" strokeWidth="4" />
                      </svg>
                    )}

                    {isCenter && (
                      <Trophy className="w-6 h-6 text-amber-800/40 absolute pointer-events-none" />
                    )}

                    {/* Tokens */}
                    <div className="relative z-10 flex flex-wrap items-center justify-center gap-1 p-1">
                      {tokensHere.map((t) => {
                        const meta = PLAYER_META[t.playerId];
                        const isMine =
                          game.phase === 'SELECTING_MOVE' &&
                          !activePlayer.isBot &&
                          t.playerId === activePlayer.id;
                        const legal =
                          isMine &&
                          activeRollVal != null &&
                          Boolean(
                            evaluateTokenMove(
                              game,
                              game.activePlayerIndex,
                              t.id,
                              activeRollVal
                            )
                          );

                        return (
                          <button
                            key={t.id}
                            disabled={!legal}
                            onMouseEnter={() => legal && setHoveredTokenId(t.id)}
                            onMouseLeave={() => setHoveredTokenId(null)}
                            onClick={() => {
                              if (legal) {
                                setHoveredTokenId(null);
                                setGame((prev) => applyMove(prev, t.id));
                              }
                            }}
                            className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full ${meta.bg} text-white text-xs font-extrabold shadow-md border-2 border-white flex items-center justify-center transition ${
                              legal
                                ? 'cursor-pointer ring-4 ring-offset-1 ring-emerald-400 animate-pulse hover:scale-110'
                                : 'cursor-default'
                            }`}
                            title={`${t.player.name} #${t.index} (Step ${t.step}/24)`}
                          >
                            {t.index}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Controls, Players & Log */}
        <div className="lg:col-span-5 space-y-4">
          {/* Status Banner */}
          <div className="bg-white rounded-2xl p-4 shadow-sm border border-amber-200">
            <p className="text-sm font-bold text-stone-800">{game.statusMessage}</p>
          </div>

          {/* Imli Seed Dice Panel */}
          <div className="bg-white rounded-2xl p-5 shadow-sm border border-amber-200 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-stone-500">
                4 Imli Seeds
              </span>
              {game.lastRollValue != null && (
                <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-xs font-extrabold">
                  Last Roll: {game.lastRollValue}
                </span>
              )}
            </div>

            <div className="flex items-center justify-center gap-3 py-2">
              {game.lastSeeds.map((isWhite, i) => (
                <div
                  key={i}
                  className={`w-12 h-14 rounded-full border-2 shadow-inner flex items-center justify-center transition ${
                    isTossing ? 'animate-seed' : ''
                  } ${
                    isWhite
                      ? 'bg-stone-100 border-stone-300'
                      : 'bg-amber-900 border-amber-950'
                  }`}
                >
                  <div
                    className={`w-5 h-7 rounded-full ${
                      isWhite ? 'bg-white shadow-sm' : 'bg-amber-800/80'
                    }`}
                  />
                </div>
              ))}
            </div>

            {/* Banked Rolls & Accumulated Total */}
            {game.bankedRolls.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-stone-100">
                <p className="text-xs font-semibold text-stone-500">
                  Choose a roll (or total) to play:
                </p>
                <div className="flex flex-wrap gap-2">
                  {game.bankedRolls.map((r, i) => {
                    const selected =
                      game.selectedRollMode?.type === 'single' &&
                      game.selectedRollMode?.index === i;
                    return (
                      <button
                        key={i}
                        onClick={() =>
                          setGame((prev) => ({
                            ...prev,
                            selectedRollMode: { type: 'single', index: i },
                          }))
                        }
                        className={`px-3 py-1.5 rounded-xl text-sm font-bold border transition ${
                          selected
                            ? 'bg-stone-900 text-white border-stone-900'
                            : 'bg-stone-100 text-stone-800 border-stone-300 hover:bg-stone-200'
                        }`}
                      >
                        +{r}
                      </button>
                    );
                  })}
                  {game.bankedRolls.length > 1 && (
                    <button
                      onClick={() =>
                        setGame((prev) => ({
                          ...prev,
                          selectedRollMode: { type: 'total' },
                        }))
                      }
                      className={`px-3 py-1.5 rounded-xl text-sm font-bold border transition ${
                        game.selectedRollMode?.type === 'total'
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                      }`}
                    >
                      Total (+{totalBanked})
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="flex gap-2">
              <button
                onClick={handleToss}
                disabled={game.phase !== 'ROLLING' || activePlayer.isBot || isTossing}
                className="flex-1 py-3 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:bg-stone-300 text-white font-bold text-sm flex items-center justify-center gap-2 transition"
              >
                <Dices className="w-5 h-5" />
                {isTossing ? 'Tossing...' : 'Toss Imli Seeds'}
              </button>

              {canHoldOvershoot && (
                <button
                  onClick={() => setGame((prev) => holdOvershootPosition(prev))}
                  className="px-4 py-3 rounded-xl bg-stone-800 hover:bg-stone-700 text-white font-bold text-xs flex items-center gap-1.5"
                >
                  <ShieldAlert className="w-4 h-4" /> Hold Position
                </button>
              )}
            </div>
          </div>

          {/* Players Panel */}
          <div className="bg-white rounded-2xl p-4 shadow-sm border border-amber-200 space-y-2.5">
            {game.players.map((p, idx) => {
              const meta = PLAYER_META[p.id];
              const isTurn = idx === game.activePlayerIndex && game.phase !== 'GAME_OVER';
              const finishedCount = p.tokens.filter((t) => t.step === 24).length;

              return (
                <div
                  key={p.id}
                  className={`p-3 rounded-xl border flex items-center justify-between transition ${
                    isTurn ? `${meta.light} ${meta.border} ring-2 ${meta.ring}` : 'bg-stone-50 border-stone-200'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className={`w-3.5 h-3.5 rounded-full ${meta.bg}`} />
                    <div>
                      <p className="text-sm font-bold text-stone-900">
                        {p.name} {p.isBot && <span className="text-xs font-normal text-stone-500">(Bot)</span>}
                      </p>
                      <p className="text-xs text-stone-500">Home: {finishedCount}/4</p>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 ${
                      p.hasKill
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-stone-200 text-stone-600'
                    }`}
                  >
                    {p.hasKill ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                    {p.hasKill ? 'Kill Ticket' : 'Locked'}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Move Log */}
          <div className="bg-white rounded-2xl p-4 shadow-sm border border-amber-200">
            <h3 className="text-xs font-bold uppercase tracking-wider text-stone-500 mb-2">
              Match Log
            </h3>
            <div className="max-h-36 overflow-y-auto space-y-1 text-xs text-stone-600">
              {game.log.map((entry, idx) => (
                <p key={idx} className="border-b border-stone-100 pb-1">
                  {entry}
                </p>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
