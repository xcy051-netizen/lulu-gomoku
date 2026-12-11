import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { io } from "socket.io-client";

const port = Number(process.env.GOMOKU_TEST_PORT || 3177);
const baseUrl = "http://127.0.0.1:" + port;
const server = spawn(process.execPath, ["server/dist/server/src/index.js"], {
  cwd: process.cwd(),
  env: { ...process.env, PORT: String(port) },
  stdio: "ignore",
});
const sockets = [];

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function untilServerReady() {
  const end = Date.now() + 10000;
  while (Date.now() < end) {
    if (server.exitCode !== null) throw new Error("The game server exited before the test started.");
    try {
      const response = await fetch(baseUrl + "/health");
      if (response.ok) return;
    } catch {
      // The server may need a moment to bind its port.
    }
    await delay(100);
  }
  throw new Error("Timed out waiting for the test server.");
}

function makePlayer(token, name) {
  const socket = io(baseUrl, {
    autoConnect: false,
    forceNew: true,
    transports: ["websocket"],
    reconnection: false,
  });
  const events = [];
  socket.onAny((event, ...args) => events.push({ event, data: args[0], used: false }));
  sockets.push(socket);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Socket connection timed out.")), 4000);
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve({
        socket,
        token,
        name,
        wait(eventName, predicate = () => true) {
          const started = Date.now();
          return new Promise((done, fail) => {
            const check = () => {
              const found = events.find((item) => !item.used && item.event === eventName && predicate(item.data));
              if (found) {
                found.used = true;
                done(found.data);
                return;
              }
              if (Date.now() - started > 4000) {
                const seen = events.filter((item) => item.event === eventName).map((item) => {
                  const data = item.data || {};
                  return [data.status, data.myColor, data.roomId, data.moves?.length].join("/");
                }).join(", ");
                fail(new Error("Timed out waiting for " + eventName + ". Seen: " + seen));
                return;
              }
              setTimeout(check, 10);
            };
            check();
          });
        },
      });
    });
    socket.connect();
  });
}

async function main() {
  await untilServerReady();
  const response = await fetch(baseUrl + "/");
  assert.equal(response.status, 200, "The production server should serve the home page.");
  assert.match(await response.text(), /噜噜五子棋/);
  const mascotResponse = await fetch(baseUrl + "/assets/mascot-reference.jpg");
  assert.equal(mascotResponse.status, 200, "The provided character image should be served.");

  const black = await makePlayer("test-black-token", "噜噜");
  black.socket.emit("create_room", { token: black.token, name: black.name });
  const { roomId } = await black.wait("room_created");
  const initialBlack = await black.wait("room_state", (state) => state.roomId === roomId);
  assert.equal(initialBlack.myColor, "black");
  assert.equal(initialBlack.status, "waiting");

  const white = await makePlayer("test-white-token", "小满");
  white.socket.emit("join_room", { roomId, token: white.token, name: white.name });
  const { myColor: whiteColor, status: startedStatus } = await white.wait("room_state", (state) => state.roomId === roomId);
  assert.equal(whiteColor, "white", "The second player receives white.");
  assert.equal(startedStatus, "playing");
  await black.wait("room_state", (state) => state.roomId === roomId && state.status === "playing");

  white.socket.emit("place_stone", { roomId, row: 7, col: 7 });
  assert.match((await white.wait("game_error")).message, /还没轮到你/);
  black.socket.emit("place_stone", { roomId, row: 7, col: 3 });
  await black.wait("room_state", (state) => state.roomId === roomId && state.moves.length === 1);

  black.socket.emit("place_stone", { roomId, row: 7, col: 4 });
  assert.match((await black.wait("game_error")).message, /还没轮到你/);
  white.socket.emit("place_stone", { roomId, row: -1, col: 0 });
  assert.match((await white.wait("game_error")).message, /不在棋盘上/);
  white.socket.emit("place_stone", { roomId, row: 15, col: 0 });
  assert.match((await white.wait("game_error")).message, /不在棋盘上/);
  white.socket.emit("place_stone", { roomId, row: 7, col: 3 });
  assert.match((await white.wait("game_error")).message, /已经有棋子/);
  white.socket.emit("place_stone", { roomId, row: 0, col: 0 });
  await white.wait("room_state", (state) => state.roomId === roomId && state.moves.length === 2);

  white.socket.emit("send_emoji", { roomId, emoji: "🎉" });
  assert.equal((await black.wait("emoji_event")).label, "太棒啦");

  const sequence = [
    ["black", 7, 4], ["white", 0, 1],
    ["black", 7, 5], ["white", 0, 2],
    ["black", 7, 6], ["white", 0, 3],
    ["black", 7, 7],
  ];
  let moveCount = 2;
  let finalView;
  for (const [color, row, col] of sequence) {
    const current = color === "black" ? black : white;
    current.socket.emit("place_stone", { roomId, row, col });
    moveCount += 1;
    const view = await current.wait("room_state", (state) => state.roomId === roomId && state.moves.length === moveCount);
    assert.equal(view.status, moveCount === 9 ? "finished" : "playing");
    if (view.status === "finished") finalView = view;
  }
  const won = finalView;
  assert.ok(won, "The final move should deliver a finished game state.");
  assert.equal(won.winner, "black");
  assert.equal(won.winningLine.length, 5);
  assert.equal(won.moves.length, 9);
  assert.equal((await white.wait("room_state", (state) => state.roomId === roomId && state.status === "finished")).winner, "black");
  black.socket.emit("place_stone", { roomId, row: 8, col: 7 });
  assert.match((await black.wait("game_error")).message, /现在还不能落子/);

  black.socket.emit("rematch_request", { roomId });
  await white.wait("rematch_incoming");
  white.socket.emit("rematch_response", { roomId, accept: true });
  const fresh = await black.wait("room_state", (state) => state.roomId === roomId && state.status === "playing" && state.moves.length === 0);
  assert.equal(fresh.turn, "black", "A rematch resets the board with black first.");

  black.socket.emit("undo_request", { roomId });
  assert.match((await black.wait("game_error")).message, /还没有落子/);
  black.socket.emit("place_stone", { roomId, row: 5, col: 5 });
  await black.wait("room_state", (state) => state.roomId === roomId && state.moves.length === 1);
  black.socket.emit("undo_request", { roomId });
  const undoRequest = await white.wait("undo_incoming");
  black.socket.emit("undo_request", { roomId });
  assert.match((await black.wait("game_error")).message, /已经有一个悔棋申请/);
  white.socket.emit("place_stone", { roomId, row: 6, col: 6 });
  assert.match((await white.wait("game_error")).message, /悔棋申请正在等待回复/);
  white.socket.emit("undo_response", { roomId, id: undoRequest.id, accept: true });
  const undone = await black.wait("room_state", (state) => state.roomId === roomId && state.moves.length === 0 && state.turn === "black");
  assert.equal(undone.board[5][5], null);
  black.socket.emit("place_stone", { roomId, row: 5, col: 5 });
  await black.wait("room_state", (state) => state.roomId === roomId && state.moves.length === 1);
  black.socket.emit("undo_request", { roomId });
  const declinedRequest = await white.wait("undo_incoming");
  white.socket.emit("undo_response", { roomId, id: declinedRequest.id, accept: false });
  const remains = await black.wait("room_state", (state) => state.roomId === roomId && state.moves.length === 1);
  assert.equal(remains.board[5][5], "black");

  white.socket.disconnect();
  await black.wait("player_disconnected");
  const rejoinedWhite = await makePlayer(white.token, "小满");
  rejoinedWhite.socket.emit("join_room", { roomId, token: rejoinedWhite.token, name: rejoinedWhite.name });
  const restored = await rejoinedWhite.wait("room_state", (state) => state.roomId === roomId);
  assert.equal(restored.myColor, "white");
  assert.equal(restored.board[5][5], "black", "Reconnect restores the current board.");
  assert.equal(restored.players.find((player) => player.color === "white").connected, true);

  const third = await makePlayer("test-third-token", "第三位");
  third.socket.emit("join_room", { roomId, token: third.token, name: third.name });
  assert.match((await third.wait("game_error")).message, /坐满/);

  console.log("Integration checks passed: static app and mascot, room creation/join, black-first turns, move validation, win line, emoji, undo accept/reject, rematch, reconnect, and two-player room limit.");
}

try {
  await main();
} finally {
  for (const socket of sockets) socket.disconnect();
  server.kill();
}
