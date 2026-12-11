import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Copy,
  Heart,
  Link2,
  LoaderCircle,
  RotateCcw,
  Share2,
  Sparkles,
  Wifi,
  WifiOff,
} from "lucide-react";
import type { RoomView, Stone } from "../../shared/protocol";
import { QUICK_EMOJIS } from "../../shared/protocol";
import { CHARACTER, Character } from "./components/Character";

type AskDialog = { kind: "undo"; from: string; id: string } | { kind: "rematch"; from: string } | null;
type FloatingEmoji = { id: string; emoji: string; label: string; from: string; color: Stone } | null;

function getSavedToken() {
  let token = localStorage.getItem("gomoku-token");
  if (!token) {
    token = typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem("gomoku-token", token);
  }
  return token;
}

function makeSocket(): Socket {
  const url = import.meta.env.VITE_SERVER_URL || window.location.origin;
  return io(url, { autoConnect: true, transports: ["websocket", "polling"] });
}

function App() {
  const socket = useMemo(makeSocket, []);
  const [connected, setConnected] = useState(socket.connected);
  const [room, setRoom] = useState<RoomView | null>(null);
  const [name, setName] = useState(() => localStorage.getItem("gomoku-name") || "");
  const [joinCode, setJoinCode] = useState("");
  const [toast, setToast] = useState("");
  const [ask, setAsk] = useState<AskDialog>(null);
  const [floatingEmoji, setFloatingEmoji] = useState<FloatingEmoji>(null);
  const [pendingRequest, setPendingRequest] = useState<"undo" | "rematch" | null>(null);
  const [selectedMove, setSelectedMove] = useState<{ row: number; col: number } | null>(null);
  const [placingMove, setPlacingMove] = useState(false);
  const [copied, setCopied] = useState(false);
  const [joining, setJoining] = useState(false);
  const activeRoomId = useRef<string | null>(null);
  const joinedQuery = useRef(false);
  const hasConnectedOnce = useRef(false);
  const toastTimer = useRef<number | undefined>(undefined);
  const emojiTimer = useRef<number | undefined>(undefined);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2800);
  }, []);

  const currentName = () => {
    const cleaned = name.trim().slice(0, 12) || "小棋手";
    localStorage.setItem("gomoku-name", cleaned);
    setName(cleaned);
    return cleaned;
  };

  const enterRoom = useCallback((roomId: string) => {
    if (!socket.connected) {
      showToast("正在连接棋盘，请稍等一下…");
      return;
    }
    setJoining(true);
    activeRoomId.current = roomId.trim().toUpperCase();
    socket.emit("join_room", {
      roomId: activeRoomId.current,
      token: getSavedToken(),
      name: localStorage.getItem("gomoku-name") || name.trim() || "小棋手",
    });
  }, [name, showToast, socket]);

  useEffect(() => {
    const onConnect = () => {
      setConnected(true);
      if (hasConnectedOnce.current && activeRoomId.current) {
        socket.emit("join_room", {
          roomId: activeRoomId.current,
          token: getSavedToken(),
          name: localStorage.getItem("gomoku-name") || "小棋手",
        });
      }
      hasConnectedOnce.current = true;
    };
    const onDisconnect = () => setConnected(false);
    const onCreated = (data: { roomId: string; token: string }) => {
      localStorage.setItem("gomoku-token", data.token);
      activeRoomId.current = data.roomId;
      joinedQuery.current = true;
      window.history.replaceState({}, "", "?room=" + data.roomId);
    };
    const onJoined = (data: { roomId: string; token: string }) => {
      localStorage.setItem("gomoku-token", data.token);
      activeRoomId.current = data.roomId;
      joinedQuery.current = true;
      setJoining(false);
      window.history.replaceState({}, "", "?room=" + data.roomId);
    };
    const onState = (data: RoomView) => {
      activeRoomId.current = data.roomId;
      setRoom(data);
      setJoining(false);
    };
    const onError = (data: { message?: string }) => {
      setJoining(false);
      setPendingRequest(null);
      setSelectedMove(null);
      setPlacingMove(false);
      showToast(data.message || "出了点小问题，请再试一次。");
    };
    const onUndoIncoming = (data: { id: string; from: string }) => setAsk({ kind: "undo", from: data.from, id: data.id });
    const onRematchIncoming = (data: { from: string }) => setAsk({ kind: "rematch", from: data.from });
    const onUndoResult = (data: { accepted: boolean; by: string }) => {
      setAsk(null);
      setPendingRequest(null);
      showToast(data.accepted ? "悔棋成功，棋盘已同步。" : data.by + " 暂时不想悔棋。");
    };
    const onRematchResult = (data: { accepted: boolean; by: string }) => {
      setAsk(null);
      setPendingRequest(null);
      showToast(data.accepted ? "新的一局开始啦，黑棋先手。" : data.by + " 这次先休息一下。");
    };
    const onEmoji = (data: { id: string; emoji: string; label: string; from: string; color: Stone }) => {
      setFloatingEmoji(data);
      window.clearTimeout(emojiTimer.current);
      emojiTimer.current = window.setTimeout(() => setFloatingEmoji(null), 2200);
    };
    const onDisconnected = (data: { name: string }) => showToast(data.name + " 暂时掉线了，等 TA 回来就能继续。");
    const onSessionReplaced = () => showToast("这个棋手身份已在另一处页面重新连接。");

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("room_created", onCreated);
    socket.on("room_joined", onJoined);
    socket.on("room_state", onState);
    socket.on("game_error", onError);
    socket.on("undo_incoming", onUndoIncoming);
    socket.on("rematch_incoming", onRematchIncoming);
    socket.on("undo_result", onUndoResult);
    socket.on("rematch_result", onRematchResult);
    socket.on("emoji_event", onEmoji);
    socket.on("player_disconnected", onDisconnected);
    socket.on("session_replaced", onSessionReplaced);

    if (socket.connected) onConnect();
    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("room_created", onCreated);
      socket.off("room_joined", onJoined);
      socket.off("room_state", onState);
      socket.off("game_error", onError);
      socket.off("undo_incoming", onUndoIncoming);
      socket.off("rematch_incoming", onRematchIncoming);
      socket.off("undo_result", onUndoResult);
      socket.off("rematch_result", onRematchResult);
      socket.off("emoji_event", onEmoji);
      socket.off("player_disconnected", onDisconnected);
      socket.off("session_replaced", onSessionReplaced);
      window.clearTimeout(toastTimer.current);
      window.clearTimeout(emojiTimer.current);
    };
  }, [showToast, socket]);

  useEffect(() => {
    setSelectedMove(null);
    setPlacingMove(false);
  }, [room?.moves.length, room?.turn, room?.status]);

  useEffect(() => {
    if (!connected || joinedQuery.current || room) return;
    const params = new URLSearchParams(window.location.search);
    const invite = params.get("room");
    if (invite) {
      joinedQuery.current = true;
      activeRoomId.current = invite.toUpperCase();
      socket.emit("join_room", {
        roomId: invite,
        token: getSavedToken(),
        name: localStorage.getItem("gomoku-name") || "小棋手",
      });
    }
  }, [connected, room, socket]);

  const createRoom = () => {
    if (!socket.connected) return showToast("正在连接棋盘，请稍等一下…");
    const playerName = currentName();
    socket.emit("create_room", { name: playerName, token: getSavedToken() });
    setJoining(true);
  };

  const goHome = () => {
    if (room) socket.emit("leave_room", { roomId: room.roomId });
    setRoom(null);
    setAsk(null);
    setPendingRequest(null);
    activeRoomId.current = null;
    joinedQuery.current = true;
    window.history.replaceState({}, "", window.location.pathname);
  };

  const inviteUrl = room ? window.location.origin + window.location.pathname + "?room=" + room.roomId : "";
  const copyInvite = async () => {
    if (!inviteUrl) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(inviteUrl);
      } else {
        const field = document.createElement("textarea");
        field.value = inviteUrl;
        field.style.position = "fixed";
        field.style.opacity = "0";
        document.body.appendChild(field);
        field.select();
        document.execCommand("copy");
        field.remove();
      }
      setCopied(true);
      showToast("邀请链接复制好啦，发给微信好友吧。");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast("复制没有成功，请长按地址栏复制链接。");
    }
  };

  const shareInvite = async () => {
    if (!inviteUrl) return;
    if (navigator.share) {
      try {
        await navigator.share({ title: "来和我下一盘噜噜五子棋", text: "点开链接就能加入我的房间～", url: inviteUrl });
      } catch {
        // A dismissed native share sheet needs no follow-up.
      }
    } else {
      await copyInvite();
    }
  };

  const selectOrPlaceStone = (row: number, col: number) => {
    if (!room) return;
    if (room.status !== "playing") return;
    if (room.turn !== room.myColor || placingMove) return;
    if (selectedMove?.row === row && selectedMove.col === col) {
      setPlacingMove(true);
      setSelectedMove(null);
      navigator.vibrate?.([12, 24, 18]);
      socket.emit("place_stone", { roomId: room.roomId, row, col });
      return;
    }
    setSelectedMove({ row, col });
    navigator.vibrate?.(8);
  };

  const requestUndo = () => {
    if (!room) return;
    setPendingRequest("undo");
    socket.emit("undo_request", { roomId: room.roomId });
  };

  const requestRematch = () => {
    if (!room) return;
    setPendingRequest("rematch");
    socket.emit("rematch_request", { roomId: room.roomId });
  };

  const respond = (accept: boolean) => {
    if (!room || !ask) return;
    if (ask.kind === "undo") {
      socket.emit("undo_response", { roomId: room.roomId, id: ask.id, accept });
    } else {
      socket.emit("rematch_response", { roomId: room.roomId, accept });
    }
    setAsk(null);
  };

  const screen = room ? (room.status === "waiting" ? "waiting" : "game") : "home";

  return (
    <main className="app-shell">
      <header className="topbar">
        {screen === "home" ? (
          <a className="brand" href="/" onClick={(event) => event.preventDefault()} aria-label="噜噜五子棋首页">
            <span className="brand-mark"><Character piece="white" /></span>
            <span className="brand-text">噜噜五子棋<small>LULU GOMOKU</small></span>
          </a>
        ) : (
          <button className="back-button" onClick={goHome} aria-label="返回首页"><ArrowLeft size={19} /></button>
        )}
        <div className={"connection-pill " + (connected ? "is-online" : "is-offline")}>
          {connected ? <Wifi size={14} /> : <WifiOff size={14} />}
          <span>{connected ? "在线" : "连接中"}</span>
        </div>
      </header>

      {screen === "home" && (
        <section className="home-screen">
          <div className="home-copy">
            <div className="eyebrow"><Sparkles size={14} /> 好久不见，一起下盘棋吧</div>
            <h1>噜噜五子棋<span>棋逢好友，刚刚好。</span></h1>
            <p className="subtitle">发给好友，一起下一盘吧</p>
          </div>
          <div className="home-mascot-wrap">
            <div className="mascot-caption"><Heart size={13} fill="currentColor" /> 你的专属小棋友 · 噜噜</div>
            <div className="home-mascot"><Character className="mascot-photo" /></div>
            <div className="floating-sparkle sparkle-one">✦</div>
            <div className="floating-sparkle sparkle-two">✧</div>
          </div>
          <div className="home-card">
            <label className="input-label" htmlFor="nickname">给自己起个名字 <span>最多 12 个字</span></label>
            <input
              id="nickname"
              className="nickname-input"
              value={name}
              maxLength={12}
              onChange={(event) => setName(event.target.value)}
              placeholder="比如：橙子同学"
            />
            <button className="primary-button" onClick={createRoom} disabled={joining}>
              {joining ? <LoaderCircle className="spin" size={19} /> : <Sparkles size={18} />}
              <span>创建一个房间</span><ChevronRight size={18} />
            </button>
            <div className="split-label"><span />或者加入好友的房间<span /></div>
            <div className="join-row">
              <input
                aria-label="房间号"
                className="room-input"
                inputMode="numeric"
                autoComplete="off"
                maxLength={6}
                value={joinCode}
                onChange={(event) => setJoinCode(event.target.value.replace(/\D/g, ""))}
                onKeyDown={(event) => { if (event.key === "Enter" && joinCode.length === 6) { currentName(); enterRoom(joinCode); } }}
                placeholder="输入 6 位房间号"
              />
              <button
                className="join-button"
                disabled={joinCode.length !== 6 || joining}
                onClick={() => { currentName(); enterRoom(joinCode); }}
              >
                加入 <ChevronRight size={16} />
              </button>
            </div>
          </div>
          <div className="feature-note">
            <span><span className="feature-dot" /> 15 × 15 棋盘</span>
            <i />
            <span>只和好友玩，不用注册</span>
          </div>
        </section>
      )}

      {screen === "waiting" && room && (
        <section className="waiting-screen">
          <div className="page-kicker">ROOM {room.roomId}</div>
          <h1>房间准备好啦<span>就等好友来一决高下</span></h1>
          <div className="waiting-card">
            <div className="room-number-label">你的房间号</div>
            <div className="room-number">{room.roomId.split("").join(" ")}</div>
            <div className="player-seats">
              {room.players.map((player) => (
                <div className="seat-card" key={player.color}>
                  <Character piece={player.color} />
                  <div><strong>{player.name}</strong><span>{player.color === "black" ? "黑棋 · 先手" : "白棋 · 后手"}</span></div>
                  <Check size={16} className="seat-check" />
                </div>
              ))}
              {room.players.length < 2 && (
                <div className="seat-card seat-empty">
                  <div className="empty-avatar"><span>?</span></div>
                  <div><strong>等待好友加入</strong><span>分享邀请链接给 TA</span></div>
                  <span className="seat-waiting"><i /> 等待中</span>
                </div>
              )}
            </div>
            <div className="invite-actions">
              <button className="primary-button" onClick={copyInvite}>
                {copied ? <Check size={18} /> : <Copy size={17} />}
                <span>{copied ? "链接已复制" : "复制邀请链接"}</span>
              </button>
              <button className="share-button" onClick={shareInvite} aria-label="分享邀请链接"><Share2 size={19} /></button>
            </div>
            <div className="wechat-hint"><Link2 size={14} /> 粘贴到微信聊天，对方点开就能加入</div>
          </div>
          <div className="waiting-mascot-card">
            <div className="waiting-message"><span>噜噜正在热身</span><strong>准备好你的第一步了吗？</strong><div className="loading-dots"><i /><i /><i /></div></div>
            <div className="waiting-mascot"><Character className="mascot-photo" /></div>
          </div>
        </section>
      )}

      {screen === "game" && room && (
        <section className="game-screen">
          <div className="game-roomline"><span>房间 {room.roomId}</span><span>·</span><span>{room.moves.length} 手</span><button onClick={copyInvite}><Copy size={13} /> 邀请</button></div>
          <div className="players-row">
            {(["black", "white"] as Stone[]).map((color) => {
              const player = room.players.find((entry) => entry.color === color);
              const isActive = room.status === "playing" && room.turn === color;
              return (
                <div key={color} className={"player-card " + (isActive ? "player-active" : "") + (color === room.myColor ? " player-me" : "")}>
                  <div className={"player-stone player-stone-" + color}><Character piece={color} /></div>
                  <div className="player-name"><strong>{player?.name || "等待好友"}</strong><span>{color === "black" ? "黑棋 · 先手" : "白棋 · 后手"}{color === room.myColor ? " · 我" : ""}</span></div>
                  <div className={"player-presence " + (player?.connected ? "online" : "offline")} title={player?.connected ? "在线" : "等待重新连接"} />
                  {isActive && <span className="turn-tag">落子中</span>}
                </div>
              );
            })}
          </div>
          <div className={"turn-banner " + (room.status === "finished" ? "turn-finished" : "")}>
            <span className="turn-breath" />
            <span>
              {room.status === "finished"
                ? room.winner ? (room.winner === room.myColor ? "这一局你赢啦！" : "对方赢得了这一局") : "棋盘满啦，平局！"
                : room.turn === room.myColor ? "轮到你啦，落下一颗棋子吧" : "噜噜陪你等对方走一步"}
            </span>
            {room.status !== "finished" && <span className="turn-hint">{room.turn === "black" ? "黑棋" : "白棋"}回合</span>}
          </div>

          <div className="board-wrap">
            <div className="board-frame">
              <div className="board">
                <svg className="board-grid" viewBox="0 0 600 600" aria-hidden="true">
                  {Array.from({ length: 15 }, (_, index) => {
                    const point = 22 + index * (556 / 14);
                    return <g key={index}><line x1={point} y1="22" x2={point} y2="578" /><line x1="22" y1={point} x2="578" y2={point} /></g>;
                  })}
                  {[3, 7, 11].flatMap((row) => [3, 7, 11].map((col) => {
                    const point = 22 + (556 / 14) * col;
                    const vertical = 22 + (556 / 14) * row;
                    return <circle key={row + "-" + col} cx={point} cy={vertical} r="4.1" className="star-point" />;
                  }))}
                </svg>
                <img className="board-watermark" src={CHARACTER} alt="" aria-hidden="true" />
                {room.winningLine.length > 1 && (
                  <svg className="winning-stroke" viewBox="0 0 600 600" aria-hidden="true">
                    <line
                      x1={22 + (556 / 14) * room.winningLine[0].col}
                      y1={22 + (556 / 14) * room.winningLine[0].row}
                      x2={22 + (556 / 14) * room.winningLine[room.winningLine.length - 1].col}
                      y2={22 + (556 / 14) * room.winningLine[room.winningLine.length - 1].row}
                    />
                  </svg>
                )}
                {room.board.map((row, r) => row.map((cell, c) => {
                  if (!cell) {
                    return (
                      <button
                        key={r + "-" + c}
                        className={"board-point " + (room.status === "playing" ? "point-live" : "") + (selectedMove?.row === r && selectedMove.col === c ? " point-selected" : "")}
                        style={{ left: ((22 + (556 / 14) * c) / 6) + "%", top: ((22 + (556 / 14) * r) / 6) + "%" }}
                        onClick={() => selectOrPlaceStone(r, c)}
                        aria-label={"第" + (r + 1) + "行第" + (c + 1) + "列" + (selectedMove?.row === r && selectedMove.col === c ? "，已选，再点一次落子" : "")}
                        aria-pressed={selectedMove?.row === r && selectedMove.col === c}
                        disabled={room.status !== "playing" || room.turn !== room.myColor || placingMove}
                      >
                        {selectedMove?.row === r && selectedMove.col === c && <span className="selected-preview"><Character piece={room.myColor} /></span>}
                      </button>
                    );
                  }
                  const isWinning = room.winningLine.some((point) => point.row === r && point.col === c);
                  const isLast = room.lastMove?.row === r && room.lastMove.col === c;
                  return (
                    <div
                      key={r + "-" + c}
                      className={"board-stone " + (isWinning ? "stone-winning " : "") + (isLast ? "stone-latest " : "")}
                      style={{ left: ((22 + (556 / 14) * c) / 6) + "%", top: ((22 + (556 / 14) * r) / 6) + "%" }}
                      aria-label={(cell === "black" ? "黑棋" : "白棋") + (isLast ? "，最新落子" : "")}
                    >
                      <Character piece={cell} />
                      {isLast && <i className="latest-dot" />}
                    </div>
                  );
                }))}
                {floatingEmoji && (
                  <div key={floatingEmoji.id} className="emoji-float">
                    <span>{floatingEmoji.emoji}</span><strong>{floatingEmoji.from} · {floatingEmoji.label}</strong>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="game-controls">
            {room.status === "finished" ? (
              <button className="primary-button rematch-button" onClick={requestRematch} disabled={pendingRequest === "rematch"}>
                <RotateCcw size={16} /> {pendingRequest === "rematch" ? "等好友回复…" : "再来一局"}
              </button>
            ) : (
              <button className="secondary-button" onClick={requestUndo} disabled={!room.moves.length || pendingRequest === "undo"}>
                <RotateCcw size={15} /> {pendingRequest === "undo" ? "等好友同意…" : "申请悔棋"}
              </button>
            )}
            <button className="secondary-button" onClick={goHome}>返回首页</button>
          </div>
          {room.status !== "finished" && (
            <div className="emoji-bar">
              <span className="emoji-label">打个招呼</span>
              {QUICK_EMOJIS.map((item) => (
                <button key={item.emoji} title={item.label} onClick={() => socket.emit("send_emoji", { roomId: room.roomId, emoji: item.emoji })}>
                  {item.emoji}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      <footer className="app-footer"><span>轻轻松松 · 好好玩一局</span><span>✦</span><span>GOOD LUCK, HAVE FUN</span></footer>

      {room?.status === "finished" && (
        <div className="modal-scrim end-scrim">
          <div className="end-modal">
            <div className="celebrate-burst"><span>✦</span><Sparkles size={22} /><span>✦</span></div>
            <div className="winner-avatar"><Character className="mascot-photo" /></div>
            <div className="end-kicker">{room.winner ? (room.winner === room.myColor ? "YOU DID IT" : "GOOD GAME") : "NICE GAME"}</div>
            <h2>{room.winner ? (room.winner === room.myColor ? "太棒啦，你赢了！" : room.players.find((p) => p.color === room.winner)?.name + " 赢啦！") : "打成平手，也很精彩！"}</h2>
            <p>{room.winner === room.myColor ? "噜噜都忍不住为你鼓掌了" : "再下一盘，说不定就轮到你赢啦"}</p>
            <button className="primary-button" onClick={requestRematch} disabled={pendingRequest === "rematch"}>
              <RotateCcw size={17} /> {pendingRequest === "rematch" ? "等待好友回应…" : "和好友再来一局"}
            </button>
            <button className="end-home-button" onClick={goHome}>返回首页</button>
          </div>
        </div>
      )}

      {ask && (
        <div className="modal-scrim">
          <div className="request-modal">
            <div className="request-icon">{ask.kind === "undo" ? <RotateCcw size={22} /> : <Sparkles size={23} />}</div>
            <div className="request-kicker">好友请求</div>
            <h2>{ask.kind === "undo" ? ask.from + " 想悔一步棋" : ask.from + " 邀请你再下一局"}</h2>
            <p>{ask.kind === "undo" ? "同意后，会撤回刚才落下的那颗棋子。" : "同意后会清空棋盘，并由黑棋重新先手。"}</p>
            <div className="request-actions">
              <button className="secondary-button" onClick={() => respond(false)}>暂时不了</button>
              <button className="primary-button" onClick={() => respond(true)}><Check size={16} /> 同意</button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="toast-message"><Sparkles size={15} /> {toast}</div>}
    </main>
  );
}

export default App;
