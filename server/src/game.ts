import { randomInt, randomUUID } from "node:crypto";
import type { Cell, Move, PlayerView, RoomView, Stone } from "../../shared/protocol";

export interface Player {
  token: string;
  name: string;
  color: Stone;
  socketId: string | null;
}

export interface Room {
  id: string;
  board: Cell[][];
  players: Player[];
  turn: Stone;
  status: "waiting" | "playing" | "finished";
  winner: Stone | null;
  winningLine: { row: number; col: number }[];
  moves: Move[];
  pendingUndo: { requester: Stone; id: string } | null;
  rematchRequester: Stone | null;
}

export function createRoom(id: string, token: string, name: string, socketId: string): Room {
  return {
    id,
    board: Array.from({ length: 15 }, () => Array<Cell>(15).fill(null)),
    players: [{ token, name, color: "black", socketId }],
    turn: "black",
    status: "waiting",
    winner: null,
    winningLine: [],
    moves: [],
    pendingUndo: null,
    rematchRequester: null,
  };
}

export function createRoomId(rooms: Map<string, Room>): string {
  let id = "";
  do {
    id = randomInt(100000, 1000000).toString();
  } while (rooms.has(id));
  return id;
}

export function cleanName(input: unknown): string {
  if (typeof input !== "string") return "小棋手";
  const cleaned = input.replace(/[<>]/g, "").trim().slice(0, 12);
  return cleaned || "小棋手";
}

export function makeToken(): string {
  return randomUUID();
}

export function publicState(room: Room, myColor: Stone): RoomView {
  const players: PlayerView[] = room.players.map((player) => ({
    name: player.name,
    color: player.color,
    connected: player.socketId !== null,
  }));
  return {
    roomId: room.id,
    board: room.board.map((row) => [...row]),
    turn: room.turn,
    status: room.status,
    winner: room.winner,
    winningLine: room.winningLine.map((point) => ({ ...point })),
    lastMove: room.moves.length ? { ...room.moves[room.moves.length - 1] } : null,
    moves: room.moves.map((move) => ({ ...move })),
    players,
    myColor,
  };
}

const DIRECTIONS: [number, number][] = [[0, 1], [1, 0], [1, 1], [1, -1]];

export function findWinningLine(room: Room, row: number, col: number, color: Stone) {
  for (const [dr, dc] of DIRECTIONS) {
    const line = [{ row, col }];
    for (const sign of [-1, 1]) {
      let r = row + sign * dr;
      let c = col + sign * dc;
      while (r >= 0 && r < 15 && c >= 0 && c < 15 && room.board[r][c] === color) {
        line.push({ row: r, col: c });
        r += sign * dr;
        c += sign * dc;
      }
    }
    if (line.length >= 5) return line.slice(0, 5);
  }
  return null;
}

export function resetRoom(room: Room) {
  room.board = Array.from({ length: 15 }, () => Array<Cell>(15).fill(null));
  room.turn = "black";
  room.status = "playing";
  room.winner = null;
  room.winningLine = [];
  room.moves = [];
  room.pendingUndo = null;
  room.rematchRequester = null;
}
