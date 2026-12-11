export type Stone = "black" | "white";
export type Cell = Stone | null;
export type GameStatus = "waiting" | "playing" | "finished";

export interface PlayerView {
  name: string;
  color: Stone;
  connected: boolean;
}

export interface Move {
  row: number;
  col: number;
  color: Stone;
  at: number;
}

export interface RoomView {
  roomId: string;
  board: Cell[][];
  turn: Stone;
  status: GameStatus;
  winner: Stone | null;
  winningLine: { row: number; col: number }[];
  lastMove: Move | null;
  moves: Move[];
  players: PlayerView[];
  myColor: Stone;
}

export interface GameEmoji {
  emoji: string;
  label: string;
}

export const QUICK_EMOJIS: GameEmoji[] = [
  { emoji: "😀", label: "你好呀" },
  { emoji: "😂", label: "哈哈" },
  { emoji: "😮", label: "哇哦" },
  { emoji: "👍", label: "厉害" },
  { emoji: "😭", label: "等等我" },
  { emoji: "🎉", label: "太棒啦" },
];
