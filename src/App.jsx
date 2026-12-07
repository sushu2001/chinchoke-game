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
  Copy,
  Check,
  Plus,
} from 'lucide-react';
import {
  collection,
  doc,
  setDoc,
  getDoc,
  updateDoc,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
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
import { db, isFirebaseConfigured, ensureGuestAuth } from './firebase';

const STORAGE_KEY = 'chinchoke_local_save_v1';

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export default function App() {
  const [screen, setScreen] = useState('lobby'); // 'lobby' | 'online_waiting' | 'game'
  const [guestName, setGuestName] = useState(
    () => `Guest_${Math.floor(1000 + Math.random() * 9000)}`
  );
  const [guestUid, setGuestUid] = useState(null);

  // Local seats
  const [seats, setSeats] = useState([
    { id: 0, enabled: true, isBot: false, name: 'Player 1' },
    { id: 1, enabled: true, isBot: true, name: 'Bot Blue' },
    { id: 2, enabled: true, isBot: true, name: 'Bot Green' },
    { id: 3, enabled: true, isBot: true, name: 'Bot Yellow' },
  ]);

  // Online multiplayer state
  const [openRooms, setOpenRooms] = useState([]);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [activeRoomCode, setActiveRoomCode] = useState(null);
  const [roomData, setRoomData] = useState(null);
  const [onlineError, setOnlineError] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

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

  const isOnlineMatch = Boolean(activeRoomCode && roomData);

  // Sign in anonymously for Firebase Guest Mode
  useEffect(() => {
    if (!isFirebaseConfigured) return;
    ensureGuestAuth()
      .then((u) => {
        if (u) setGuestUid(u.uid);
      })
      .catch((err) => setOnlineError(err.message));
  }, []);

  // Listen for open public rooms in lobby
  useEffect(() => {
    if (!isFirebaseConfigured || !db || screen !== 'lobby') return;
    const q = query(
      collection(db, 'rooms'),
      where('isPublic', '==', true),
      where('status', '==', 'waiting')
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
        setOpenRooms(list);
      },
      (err) => setOnlineError(err.message)
    );
    return () => unsub();
  }, [screen]);

  // Subscribe to active online room document
  useEffect(() => {
    if (!isFirebaseConfigured || !db || !activeRoomCode) return;
    const unsub = onSnapshot(doc(db, 'rooms', activeRoomCode), (snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      setRoomData(data);
      if (data.status === 'playing' && data.gameState) {
        setGame(data.gameState);
        setScreen('game');
      }
    });
    return () => unsub();
  }, [activeRoomCode]);

  // Save local game state
  useEffect(() => {
    if (game && !isOnlineMatch) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(game));
      } catch {}
    }
  }, [game, isOnlineMatch]);

  // Bot automation (runs locally or on the host client in online games)
  useEffect(() => {
    if (screen !== 'game' || !game || game.phase === 'GAME_OVER') return;
    const active = game.players[game.activePlayerIndex];
    if (!active?.isBot) return;
    if (isOnlineMatch && roomData?.hostUid !== guestUid) return;

    const timer = setTimeout(() => {
      if (game.phase === 'ROLLING') {
        commitNextGameState(applyRoll(game));
      } else if (game.phase === 'SELECTING_MOVE') {
        const tokenId = chooseBotMove(game);
        if (tokenId) {
          commitNextGameState(applyMove(game, tokenId));
        } else if (areAllLegalMovesOvershoot(game)) {
          commitNextGameState(holdOvershootPosition(game));
        }
      }
    }, 650);

    return () => clearTimeout(timer);
  }, [screen, game, isOnlineMatch, roomData, guestUid]);

  const commitNextGameState = async (updater) => {
    const nextState = typeof updater === 'function' ? updater(game) : updater;
    setGame(nextState);
    if (isOnlineMatch && db && activeRoomCode) {
      await updateDoc(doc(db, 'rooms', activeRoomCode), {
        gameState: nextState,
      });
    }
  };

  // Create an Online Room (Public or Private)
  const createOnlineRoom = async (isPublic) => {
    try {
      setOnlineError('');
      const user = await ensureGuestAuth();
      const uid = user?.uid || guestUid;
      const code = generateRoomCode();
      const roomDoc = {
        code,
        isPublic,
        status: 'waiting',
        hostUid: uid,
        createdAt: Date.now(),
        players: [{ id: 0, uid, name: guestName || 'Host', isBot: false }],
        gameState: null,
      };
      await setDoc(doc(db, 'rooms', code), roomDoc);
      setActiveRoomCode(code);
      setRoomData(roomDoc);
      setScreen('online_waiting');
    } catch (err) {
      setOnlineError(`Could not create room: ${err.message}`);
    }
  };

  // Join an existing Online Room by code
  const joinOnlineRoom = async (codeInput) => {
    try {
      setOnlineError('');
      const code = codeInput.trim().toUpperCase();
      if (!code) return;
      const user = await ensureGuestAuth();
      const uid = user?.uid || guestUid;
      const ref = doc(db, 'rooms', code);
      const snap = await getDoc(ref);

      if (!snap.exists()) {
        setOnlineError(`Room "${code}" not found.`);
        return;
      }
      const data = snap.data();
      const alreadySeated = data.players.some((p) => p.uid === uid);

      if (!alreadySeated) {
        if (data.status !== 'waiting') {
          setOnlineError('This match has already started.');
          return;
        }
        if (data.players.length >= 4) {
          setOnlineError('Room is full (4/4 players).');
          return;
        }
        const nextSeatId = data.players.length;
        const updatedPlayers = [
          ...data.players,
          { id: nextSeatId, uid, name: guestName || `Player ${nextSeatId + 1}`, isBot: false },
        ];
        await updateDoc(ref, { players: updatedPlayers });
      }

      setActiveRoomCode(code);
      setScreen(data.status === 'playing' ? 'game' : 'online_waiting');
    } catch (err) {
      setOnlineError(`Join failed: ${err.message}`);
    }
  };

  // Host starts online match (optionally filling empty seats with AI bots)
  const startOnlineMatch = async (fillWithBots = false) => {
    if (!roomData || !activeRoomCode) return;
    const seatConfigs = [...roomData.players];
    if (fillWithBots) {
      while (seatConfigs.length < 4) {
        const nextId = seatConfigs.length;
        seatConfigs.push({
          id: nextId,
          uid: null,
          name: `Bot ${PLAYER_META[nextId].name}`,
          isBot: true,
        });
      }
    }
    if (seatConfigs.length < 2) {
      setOnlineError('Need at least 2 players (or click "Start & Fill Bots").');
      return;
    }
    const initial = createInitialGameState(seatConfigs);
    await updateDoc(doc(db, 'rooms', activeRoomCode), {
      players: seatConfigs,
      status: 'playing',
      gameState: initial,
    });
  };

  const startLocalMatch = () => {
    setActiveRoomCode(null);
    setRoomData(null);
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

  const activePlayer = game ? game.players[game.activePlayerIndex] : null;
  const isMyTurn = useMemo(() => {
    if (!activePlayer) return false;
    if (activePlayer.isBot) return false;
    if (!isOnlineMatch) return true;
    return activePlayer.uid === guestUid;
  }, [activePlayer, isOnlineMatch, guestUid]);

  const handleToss = () => {
    if (!game || game.phase !== 'ROLLING' || isTossing || !isMyTurn) return;
    setIsTossing(true);
    setTimeout(() => {
      commitNextGameState((prev) => applyRoll(prev));
      setIsTossing(false);
    }, 350);
  };

  const activeRollVal = game ? getActiveRollValue(game) : null;

  const previewMove = useMemo(() => {
    if (!game || game.phase !== 'SELECTING_MOVE' || !hoveredTokenId || activeRollVal == null) {
      return null;
    }
    return evaluateTokenMove(game, game.activePlayerIndex, hoveredTokenId, activeRollVal);
  }, [game, hoveredTokenId, activeRollVal]);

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

  // SCREEN 1: LOBBY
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
            {game && !isOnlineMatch && (
              <button
                onClick={() => setScreen('game')}
                className="px-4 py-2 rounded-xl bg-amber-100 text-amber-900 font-semibold text-sm hover:bg-amber-200 transition"
              >
                Resume Local Match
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

          {/* Online Guest Mode & Private Rooms */}
          {isFirebaseConfigured && (
            <div className="p-5 rounded-2xl border-2 border-amber-300 bg-amber-50/60 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold uppercase tracking-wider text-amber-900 flex items-center gap-2">
                  <Globe className="w-4 h-4 text-amber-700" /> Online Guest Mode & Private Rooms
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold">
                  Connected
                </span>
              </div>

              {onlineError && (
                <p className="text-xs font-semibold text-red-600 bg-red-50 p-2 rounded-lg border border-red-200">
                  {onlineError}
                </p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  onClick={() => createOnlineRoom(true)}
                  className="py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-sm flex items-center justify-center gap-2 transition"
                >
                  <Plus className="w-4 h-4" /> Create Public Table
                </button>
                <button
                  onClick={() => createOnlineRoom(false)}
                  className="py-2.5 px-4 rounded-xl bg-stone-800 hover:bg-stone-700 text-white font-bold text-sm flex items-center justify-center gap-2 transition"
                >
                  <KeyRound className="w-4 h-4" /> Create Private Room
                </button>
              </div>

              {/* Join by 4-letter Room Code */}
              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={6}
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                  placeholder="Enter Room Code (e.g. AB12)"
                  className="flex-1 px-3 py-2 rounded-xl border border-amber-300 bg-white text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
                <button
                  onClick={() => joinOnlineRoom(joinCodeInput)}
                  className="px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white font-bold text-sm"
                >
                  Join Code
                </button>
              </div>

              {/* Live Open Public Tables */}
              <div className="space-y-2">
                <p className="text-xs font-bold text-stone-600">
                  Open Public Tables ({openRooms.length}):
                </p>
                {openRooms.length === 0 ? (
                  <p className="text-xs text-stone-500 italic">
                    No open public tables right now—create one above and share your site link!
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-32 overflow-y-auto">
                    {openRooms.map((rm) => (
                      <div
                        key={rm.code}
                        className="flex items-center justify-between bg-white px-3 py-2 rounded-xl border border-amber-200 text-xs"
                      >
                        <div>
                          <span className="font-bold text-stone-900">
                            {rm.players?.[0]?.name}'s Table
                          </span>{' '}
                          <span className="text-stone-500">
                            ({rm.players?.length || 1}/4 players)
                          </span>
                        </div>
                        <button
                          onClick={() => joinOnlineRoom(rm.code)}
                          className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                        >
                          Join
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Local / Solo Setup */}
          <div className="space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-stone-500 flex items-center gap-2">
              <Users className="w-4 h-4" /> Local / Solo Seats (2–4 Players)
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
        </div>
      </div>
    );
  }

  // SCREEN 2: ONLINE WAITING ROOM
  if (screen === 'online_waiting' && roomData) {
    const isHost = roomData.hostUid === guestUid;
    return (
      <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-stone-100 p-4 flex items-center justify-center">
        <div className="w-full max-w-md bg-white rounded-3xl shadow-xl border border-amber-200 p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-amber-700">
                {roomData.isPublic ? 'Public Table' : 'Private Room'}
              </span>
              <h2 className="text-2xl font-extrabold text-stone-900">
                Room Code: <span className="font-mono text-amber-700">{roomData.code}</span>
              </h2>
            </div>
            <button
              onClick={() => {
                navigator.clipboard?.writeText(roomData.code);
                setCopiedCode(true);
                setTimeout(() => setCopiedCode(false), 1500);
              }}
              className="px-3 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-xs font-bold flex items-center gap-1.5"
            >
              {copiedCode ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              {copiedCode ? 'Copied' : 'Copy Code'}
            </button>
          </div>

          <p className="text-xs text-stone-500">
            Share your site URL + Room Code <strong className="font-mono">{roomData.code}</strong> with friends so they can join!
          </p>

          {onlineError && (
            <p className="text-xs font-semibold text-red-600 bg-red-50 p-2 rounded-lg">
              {onlineError}
            </p>
          )}

          <div className="space-y-2">
            {[0, 1, 2, 3].map((idx) => {
              const seated = roomData.players[idx];
              const meta = PLAYER_META[idx];
              return (
                <div
                  key={idx}
                  className={`p-3 rounded-xl border flex items-center justify-between ${
                    seated ? `${meta.light} ${meta.border}` : 'bg-stone-50 border-dashed border-stone-300'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className={`w-3.5 h-3.5 rounded-full ${meta.bg}`} />
                    <span className="text-sm font-bold text-stone-800">
                      {seated ? seated.name : 'Waiting for guest...'}
                    </span>
                  </div>
                  {seated?.uid === roomData.hostUid && (
                    <span className="text-xs font-bold px-2 py-0.5 rounded bg-white border">
                      Host
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {isHost ? (
            <div className="space-y-2">
              <button
                onClick={() => startOnlineMatch(false)}
                disabled={roomData.players.length < 2}
                className="w-full py-3 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:bg-stone-300 text-white font-bold text-sm"
              >
                Start Match ({roomData.players.length}/4 Players)
              </button>
              <button
                onClick={() => startOnlineMatch(true)}
                className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-sm"
              >
                Start Now & Fill Empty Seats with AI Bots
              </button>
            </div>
          ) : (
            <p className="text-center text-xs font-semibold text-stone-500 py-2">
              Waiting for host to start the match...
            </p>
          )}

          <button
            onClick={() => {
              setActiveRoomCode(null);
              setRoomData(null);
              setScreen('lobby');
            }}
            className="w-full py-2 text-xs font-semibold text-stone-500 hover:text-stone-800"
          >
            ← Leave Room
          </button>
        </div>
      </div>
    );
  }

  // SCREEN 3: ACTIVE GAME BOARD
  const canHoldOvershoot =
    game.phase === 'SELECTING_MOVE' &&
    isMyTurn &&
    areAllLegalMovesOvershoot(game);

  const totalBanked = game.bankedRolls.reduce((a, b) => a + b, 0);

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-stone-100 p-3 md:p-6">
      <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: 5x5 Board */}
        <div className="lg:col-span-7 flex flex-col items-center">
          <div className="w-full max-w-[520px] flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-extrabold text-stone-900">Chinchoke</h1>
              {isOnlineMatch && (
                <span className="px-2.5 py-0.5 rounded-full bg-amber-200 text-amber-950 font-mono text-xs font-bold">
                  Room: {activeRoomCode}
                </span>
              )}
            </div>
            <button
              onClick={() => {
                setActiveRoomCode(null);
                setRoomData(null);
                setScreen('lobby');
              }}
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

                    <div className="relative z-10 flex flex-wrap items-center justify-center gap-1 p-1">
                      {tokensHere.map((t) => {
                        const meta = PLAYER_META[t.playerId];
                        const isMine =
                          game.phase === 'SELECTING_MOVE' &&
                          isMyTurn &&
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
                                commitNextGameState((prev) => applyMove(prev, t.id));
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
          <div className="bg-white rounded-2xl p-4 shadow-sm border border-amber-200">
            <p className="text-sm font-bold text-stone-800">{game.statusMessage}</p>
          </div>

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
                        disabled={!isMyTurn}
                        onClick={() =>
                          commitNextGameState((prev) => ({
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
                      disabled={!isMyTurn}
                      onClick={() =>
                        commitNextGameState((prev) => ({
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
                disabled={game.phase !== 'ROLLING' || !isMyTurn || isTossing}
                className="flex-1 py-3 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:bg-stone-300 text-white font-bold text-sm flex items-center justify-center gap-2 transition"
              >
                <Dices className="w-5 h-5" />
                {isTossing
                  ? 'Tossing...'
                  : !isMyTurn
                  ? `Waiting for ${activePlayer.name}...`
                  : 'Toss Imli Seeds'}
              </button>

              {canHoldOvershoot && (
                <button
                  onClick={() => commitNextGameState((prev) => holdOvershootPosition(prev))}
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
                        {p.name}{' '}
                        {p.isBot && <span className="text-xs font-normal text-stone-500">(Bot)</span>}
                        {isOnlineMatch && p.uid === guestUid && (
                          <span className="text-xs font-semibold text-amber-700"> (You)</span>
                        )}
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
