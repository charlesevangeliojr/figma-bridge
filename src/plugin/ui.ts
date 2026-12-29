import {
  ChunkAssembler,
  CLOSE_REPLACED,
  DEFAULT_PORT,
  encodeFrame,
  RequestFrame,
  ServerFrame,
} from "../shared/protocol.js";
import type { CodeToUi, ConnectionState as State, UiToCode } from "./messages.js";

const URL = `ws://localhost:${DEFAULT_PORT}`;
const RECONNECT_MS = 2000;

const LABELS: Record<State, string> = {
  connecting: "Connecting…",
  connected: "AI connected",
  disconnected: "Waiting for server",
  pairing: "Not paired",
  replaced: "Paused",
};

const $ = (id: string) => document.getElementById(id) as HTMLElement;

let token = "";
let fileName = "";
let editorType = "figma";
let pairingCode = "";
let currentState: State = "connecting";
let isCompact = true;
let socket: WebSocket | undefined;
let reconnectTimer: number | undefined;

function toCode(message: UiToCode) {
  parent.postMessage({ pluginMessage: message }, "*");
}

function updateHeaderRight() {
  if (currentState === "connected") {
    $("header-right").textContent = isCompact ? "Details" : "Fold";
    $("status").textContent = isCompact ? "AI connected · keep open" : "AI connected";
  } else {
    $("header-right").textContent = `:${DEFAULT_PORT}`;
    $("status").textContent = LABELS[currentState];
  }
}

function setState(state: State, detail = "") {
  currentState = state;
  toCode({ kind: "state", state });
  $("dot").dataset.state = state;
  $("pairing").hidden = state !== "pairing";
  $("offline").hidden = state !== "disconnected" && state !== "replaced";
  $("banner").hidden = state !== "connected";
  $("live-badge").hidden = state !== "connected";
  $("retry-note").hidden = state !== "disconnected";
  $("last-tile").hidden = state === "pairing";
  $("count").classList.toggle("is-active", state === "connected");
  if (state === "replaced") {
    $("alert-title").textContent = "Connection moved to another file";
    $("detail").textContent = detail || "Another plugin window took over port 3055.";
  } else if (state === "disconnected") {
    $("alert-title").textContent = `No MCP server listening on port ${DEFAULT_PORT}`;
    $("detail").textContent =
      detail || "Open Antigravity, Claude, Cursor, or VS Code to start figma-bridge, or run diagnostics:";
  }
  updateHeaderRight();
}

function connect() {
  window.clearTimeout(reconnectTimer);
  socket?.close();
  const ws = new WebSocket(URL);
  socket = ws;
  const assembler = new ChunkAssembler();
  setState("connecting");

  ws.onopen = () => ws.send(JSON.stringify({ type: "hello", token: token || undefined, fileName, editorType }));

  ws.onmessage = (event) => {
    const message = assembler.accept(String(event.data));
    if (message === undefined) return;
    const server = ServerFrame.safeParse(message);
    if (server.success) {
      const frame = server.data;
      if (frame.type === "pair") {
        pairingCode = frame.code;
        $("code").textContent = frame.code;
        setState("pairing");
      } else if (frame.type === "paired") {
        token = frame.token;
        toCode({ kind: "token:set", token });
      } else setState("connected");
      return;
    }
    const request = RequestFrame.safeParse(message);
    if (request.success) toCode({ kind: "request", frame: request.data });
  };

  ws.onclose = (event) => {
    if (socket !== ws) return;
    socket = undefined;
    if (event.code === CLOSE_REPLACED) {
      setState("replaced", "Another plugin window took over the connection.");
      return;
    }
    setState("disconnected");
    reconnectTimer = window.setTimeout(connect, RECONNECT_MS);
  };
}

window.onmessage = (event: MessageEvent<{ pluginMessage?: CodeToUi }>) => {
  const message = event.data.pluginMessage;
  if (!message) return;
  switch (message.kind) {
    case "token":
      token = message.token;
      connect();
      break;
    case "file":
      fileName = message.fileName;
      editorType = message.editorType;
      $("file").textContent = fileName;
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "file", fileName }));
      break;
    case "last":
      $("last").textContent = message.text;
      if (message.count !== undefined) $("count").textContent = `${message.count} completed`;
      break;
    case "context":
      $("page").textContent = message.page;
      $("selection").textContent =
        message.selection === 0 ? "nothing" : `${message.selection} layer${message.selection === 1 ? "" : "s"}`;
      break;
    case "layout":
      isCompact = message.compact;
      document.body.classList.toggle("compact", message.compact);
      updateHeaderRight();
      break;
    case "frame":
      if (socket?.readyState === WebSocket.OPEN) for (const part of encodeFrame(message.frame)) socket.send(part);
      break;
  }
};

function copyText(text: string): boolean {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand("copy");
  document.body.removeChild(area);
  return ok;
}

const copyTimers = new Map<string, number>();
function flashButton(id: string, label: string, reset: string) {
  const btn = $(id);
  window.clearTimeout(copyTimers.get(id));
  btn.textContent = label;
  copyTimers.set(
    id,
    window.setTimeout(() => {
      btn.textContent = reset;
    }, 1500),
  );
}

$("code").onclick = () => {
  if (pairingCode && copyText(pairingCode)) flashButton("copy-code", "Copied!", "Copy code");
};
$("copy-code").onclick = () => {
  if (pairingCode && copyText(pairingCode)) flashButton("copy-code", "Copied!", "Copy code");
};
$("copy-prompt").onclick = () => {
  if (pairingCode && copyText(`pair Figma with code ${pairingCode}`)) {
    flashButton("copy-prompt", "Copied prompt!", "Copy prompt");
  }
};
$("copy-doctor").onclick = () => {
  const cmd = $("doctor-cmd").textContent ?? "";
  if (cmd && copyText(cmd)) flashButton("copy-doctor", "Copied", "Copy");
};
$("reconnect").onclick = connect;
document.querySelector("header")!.onclick = () => toCode({ kind: "toggle" });
toCode({ kind: "token:get" });
