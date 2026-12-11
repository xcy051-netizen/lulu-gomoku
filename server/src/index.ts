import "dotenv/config";
import express from "express";
import { createServer } from "node:http";
import path from "node:path";
import { Server } from "socket.io";
import type { Cell } from "../../shared/protocol";
import {
  cleanName,
  createRoom,
  createRoomId,
  findWinningLine,
  makeToken,
  publicState,
  resetRoom,
  type Player,
  type Room,
} from "./game";

const app = express();
app.disable("x-powered-by");
app.get("/health", (_req, res) => res.json({ ok: true, service: "lulu-gomoku" }));

const clientDist = path.resolve(process.cwd(), "client/dist");
app.use(express.static(clientDist));
app.get("*", (_req, res) => {
  res.sendFile(path.join(clientDist, "index.html"), (error) => {
    if (error && !res.headersSent) res.status(404).send("Build the client with npm run build:client first.");
  });
});

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: true, credentials: true },
  transports: ["websocket", "polling"],
  pingInterval: 25000,
  pingTimeout: 20000,
});
const rooms = new Map<string, Room>();

function sendError(socketId: string, message: string) {
  io.to(socketId).emit("game_error", { message });
}

function emitState(room: Room) {
  for (const player of room.players) {
    if (player.socketId) io.to(player.socketId).emit("room_state", publicState(room, player.color));
  }
}

function findPlayer(room: Room, socketId: string): Player | undefined {
  return room.players.find((player) => player.socketId === socketId);
}

function roomForSocket(socketId: string, roomId: unknown): { room: Room; player: Player } | null {
  if (typeof roomId !== "string") return null;
  const room = rooms.get(roomId.toUpperCase());
  if (!room) return null;
  const player = findPlayer(room, socketId);
  return player ? { room, player } : null;
}

io.on("connection", (socket) => {
  socket.on("create_room", (payload: { token?: unknown; name?: unknown } = {}) => {
    const token = typeof payload.token === "string" && payload.token.length > 0 ? payload.token.slice(0, 80) : makeToken();
    const roomId = createRoomId(rooms);
    const room = createRoom(roomId, token, cleanName(payload.name), socket.id);
    rooms.set(roomId, room);
    socket.join(roomId);
    socket.emit("room_created", { roomId, token });
    emitState(room);
  });

  socket.on("join_room", (payload: { roomId?: unknown; token?: unknown; name?: unknown } = {}) => {
    const roomId = typeof payload.roomId === "string" ? payload.roomId.trim().toUpperCase() : "";
    const room = rooms.get(roomId);
    if (!room) {
      sendError(socket.id, "没找到这个房间号，检查一下再试试吧。");
      return;
    }
    const token = typeof payload.token === "string" ? payload.token.slice(0, 80) : "";
    let player = room.players.find((candidate) => candidate.token === token);
    if (!player) {
      if (room.players.length >= 2) {
        sendError(socket.id, "这个房间已经坐满啦。");
        return;
      }
      if (room.status !== "waiting") {
        sendError(socket.id, "这局已经开始了，暂时不能中途加入。");
        return;
      }
      player = {
        token: token || makeToken(),
        name: cleanName(payload.name),
        color: "white",
        socketId: null,
      };
      room.players.push(player);
    }

    if (player.socketId && player.socketId !== socket.id) {
      const oldSocket = io.sockets.sockets.get(player.socketId);
      io.to(player.socketId).emit("session_replaced");
      oldSocket?.leave(room.id);
    }
    player.socketId = socket.id;
    player.name = cleanName(payload.name) || player.name;
    socket.join(room.id);
    if (room.players.length === 2 && room.status === "waiting") room.status = "playing";
    socket.emit("room_joined", { roomId: room.id, token: player.token });
    emitState(room);
  });

  socket.on("place_stone", (payload: { roomId?: unknown; row?: unknown; col?: unknown } = {}) => {
    const entry = roomForSocket(socket.id, payload.roomId);
    if (!entry) return sendError(socket.id, "请先加入一个房间。");
    const { room, player } = entry;
    const row = payload.row;
    const col = payload.col;
    if (room.status !== "playing") return sendError(socket.id, "现在还不能落子。");
    if (room.pendingUndo) return sendError(socket.id, "悔棋申请正在等待回复，请先处理申请。");
    if (player.color !== room.turn) return sendError(socket.id, "还没轮到你哦。");
    if (!Number.isInteger(row) || !Number.isInteger(col) || (row as number) < 0 || (row as number) >= 15 || (col as number) < 0 || (col as number) >= 15) {
      return sendError(socket.id, "这个位置不在棋盘上。");
    }
    const r = row as number;
    const c = col as number;
    if (room.board[r][c] !== null) return sendError(socket.id, "这里已经有棋子啦。");
    room.board[r][c] = player.color as Cell;
    const move = { row: r, col: c, color: player.color, at: Date.now() };
    room.moves.push(move);
    room.pendingUndo = null;
    const winningLine = findWinningLine(room, r, c, player.color);
    if (winningLine) {
      room.status = "finished";
      room.winner = player.color;
      room.winningLine = winningLine;
      room.rematchRequester = null;
      io.to(room.id).emit("game_finished", { winner: player.color });
    } else if (room.moves.length === 225) {
      room.status = "finished";
      room.winner = null;
      room.winningLine = [];
      io.to(room.id).emit("game_finished", { winner: null });
    } else {
      room.turn = player.color === "black" ? "white" : "black";
    }
    emitState(room);
  });

  socket.on("send_emoji", (payload: { roomId?: unknown; emoji?: unknown } = {}) => {
    const entry = roomForSocket(socket.id, payload.roomId);
    if (!entry) return;
    const available = [
      { emoji: "😀", label: "你好呀" },
      { emoji: "😂", label: "哈哈" },
      { emoji: "😮", label: "哇哦" },
      { emoji: "👍", label: "厉害" },
      { emoji: "😭", label: "等等我" },
      { emoji: "🎉", label: "太棒啦" },
    ];
    const item = available.find((candidate) => candidate.emoji === payload.emoji);
    if (item) io.to(entry.room.id).emit("emoji_event", { ...item, from: entry.player.name, color: entry.player.color, id: makeToken() });
  });

  socket.on("leave_room", (payload: { roomId?: unknown } = {}) => {
    const entry = roomForSocket(socket.id, payload.roomId);
    if (!entry) return;
    const { room, player } = entry;
    if (room.pendingUndo) io.to(room.id).emit("undo_result", { accepted: false, by: player.name });
    if (room.rematchRequester) io.to(room.id).emit("rematch_result", { accepted: false, by: player.name });
    player.socketId = null;
    room.pendingUndo = null;
    room.rematchRequester = null;
    socket.leave(room.id);
    io.to(room.id).emit("player_disconnected", { color: player.color, name: player.name });
    emitState(room);
  });

  socket.on("undo_request", (payload: { roomId?: unknown } = {}) => {
    const entry = roomForSocket(socket.id, payload.roomId);
    if (!entry) return;
    const { room, player } = entry;
    if (room.status !== "playing") return sendError(socket.id, "对局结束后不能悔棋。");
    if (room.moves.length === 0) return sendError(socket.id, "还没有落子可以悔棋。");
    if (room.pendingUndo) return sendError(socket.id, "已经有一个悔棋申请在等待回复啦。");
    const id = makeToken();
    room.pendingUndo = { requester: player.color, id };
    const opponent = room.players.find((candidate) => candidate.color !== player.color);
    if (opponent?.socketId) io.to(opponent.socketId).emit("undo_incoming", { id, from: player.name });
    socket.emit("undo_sent", { id });
  });

  socket.on("undo_response", (payload: { roomId?: unknown; id?: unknown; accept?: unknown } = {}) => {
    const entry = roomForSocket(socket.id, payload.roomId);
    if (!entry) return;
    const { room, player } = entry;
    const pending = room.pendingUndo;
    if (!pending || pending.id !== payload.id || pending.requester === player.color) return;
    const accepted = payload.accept === true;
    room.pendingUndo = null;
    if (accepted && room.moves.length > 0 && room.status === "playing") {
      const move = room.moves.pop()!;
      room.board[move.row][move.col] = null;
      room.turn = move.color;
    }
    io.to(room.id).emit("undo_result", { accepted, by: player.name });
    emitState(room);
  });

  socket.on("rematch_request", (payload: { roomId?: unknown } = {}) => {
    const entry = roomForSocket(socket.id, payload.roomId);
    if (!entry) return;
    const { room, player } = entry;
    if (room.status !== "finished") return sendError(socket.id, "这局还没结束呢。");
    if (room.rematchRequester) return sendError(socket.id, "再来一局的申请正在等待回复。");
    room.rematchRequester = player.color;
    const opponent = room.players.find((candidate) => candidate.color !== player.color);
    if (opponent?.socketId) io.to(opponent.socketId).emit("rematch_incoming", { from: player.name });
    socket.emit("rematch_sent");
  });

  socket.on("rematch_response", (payload: { roomId?: unknown; accept?: unknown } = {}) => {
    const entry = roomForSocket(socket.id, payload.roomId);
    if (!entry) return;
    const { room, player } = entry;
    if (!room.rematchRequester || room.rematchRequester === player.color || room.status !== "finished") return;
    const accepted = payload.accept === true;
    if (accepted) resetRoom(room);
    else room.rematchRequester = null;
    io.to(room.id).emit("rematch_result", { accepted, by: player.name });
    emitState(room);
  });

  socket.on("disconnect", () => {
    for (const room of rooms.values()) {
      const player = findPlayer(room, socket.id);
      if (!player) continue;
      if (room.pendingUndo) io.to(room.id).emit("undo_result", { accepted: false, by: player.name });
      if (room.rematchRequester) io.to(room.id).emit("rematch_result", { accepted: false, by: player.name });
      player.socketId = null;
      room.pendingUndo = null;
      room.rematchRequester = null;
      io.to(room.id).emit("player_disconnected", { color: player.color, name: player.name });
      emitState(room);
      break;
    }
  });
});

const port = Number(process.env.PORT || 3001);
httpServer.listen(port, "0.0.0.0", () => {
  console.log("Lulu Gomoku server listening on port " + port);
});
