import { createServer } from "node:http";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { WebSocketServer } from "ws";
import { authorizeSignal, keyPattern, maxMessage, maxPhones, protocol, routeSignal, sendSignal } from "./protocol.mjs";

const hostKey = process.env.HOST_KEY?.trim().toLowerCase() ?? "";
if (!keyPattern.test(hostKey)) throw new Error("HOST_KEY must contain 64 hexadecimal characters");

const rooms = new Map();
const phoneAssets = new Map([
  ["", { name: "phone.html", type: "text/html; charset=utf-8" }],
  ["phone.js", { name: "phone.js", type: "text/javascript; charset=utf-8" }],
  ["signal.js", { name: "signal.js", type: "text/javascript; charset=utf-8" }],
  ["style.css", { name: "style.css", type: "text/css; charset=utf-8" }],
]);

const server = createServer((request, response) => {
  const path = request.url.split("?", 1)[0];
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("Content-Type", "text/plain; charset=utf-8");
  if (path === "/signal") {
    response.writeHead(426).end("WebSocket required");
    return;
  }
  const match = /^\/signal\/([A-Za-z0-9_-]{43})\/([^/]*)$/.exec(path);
  const asset = match && phoneAssets.get(match[2]);
  if (!asset) return response.writeHead(404).end("Not found");
  if (request.method !== "GET" && request.method !== "HEAD") {
    return response.writeHead(405, { Allow: "GET, HEAD" }).end("Method not allowed");
  }
  relayPhoneAsset(request, response, rooms.get(match[1])?.host, asset);
});

function relayPhoneAsset(request, response, host, asset) {
  if (host?.readyState !== 1) return response.writeHead(503).end("电脑未连接，请确认 LanCam 已开启或重新扫码。");
  if (host.assetRequests.size >= 32) return response.writeHead(429).end("网页请求太多，请稍后重试。");
  const id = randomUUID();
  const finish = (status, content) => {
    if (!host.assetRequests.delete(id)) return;
    clearTimeout(timeout);
    if (response.destroyed) return;
    if (status !== 200 || typeof content !== "string") {
      const code = [404, 429, 504].includes(status) ? status : 503;
      return response.writeHead(code).end("暂时无法从电脑读取网页，请稍后重试。");
    }
    response.writeHead(200, {
      "Content-Type": asset.type,
      "Content-Length": Buffer.byteLength(content),
      "Permissions-Policy": "camera=(self), microphone=()",
      "X-Frame-Options": "DENY",
    });
    response.end(request.method === "HEAD" ? undefined : content);
  };
  const timeout = setTimeout(() => finish(504), 5000);
  host.assetRequests.set(id, finish);
  response.once("close", () => finish(503));
  sendSignal(host, { type: "asset", id, asset: asset.name });
}

const sockets = new WebSocketServer({
  noServer: true, maxPayload: maxMessage, handleProtocols: (offered) => offered.has(protocol) && protocol,
});

function reject(socket, status, message) {
  socket.end(`HTTP/1.1 ${status} ${message}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

server.on("upgrade", async (request, socket, head) => {
  socket.on("error", () => socket.destroy());
  if (request.method !== "GET" || request.url !== "/signal") return reject(socket, 404, "Not found");
  const access = await authorizeSignal((name) => request.headers[name.toLowerCase()], hostKey, timingSafeEqual);
  if (socket.destroyed) return;
  if (access.error) return reject(socket, access.status, access.error);
  if (sockets.clients.size >= 256) return reject(socket, 503, "Service busy");

  const isHost = access.role === "host";
  const room = rooms.get(access.room) ?? (isHost ? { host: undefined, phones: new Map() } : undefined);
  if (!room) return reject(socket, 404, "Room not found");
  if (!isHost && room.phones.size >= maxPhones) return reject(socket, 429, "Room full");
  sockets.handleUpgrade(request, socket, head, (ws) => {
    const sender = isHost ? { host: true } : { peer: randomUUID(), since: Date.now(), requests: 0 };
    if (isHost) {
      ws.assetRequests = new Map();
      rooms.set(access.room, room);
      room.host?.close(1012, "Host reconnected");
      room.host = ws;
    } else {
      room.phones.set(sender.peer, ws);
    }

    ws.alive = true;
    ws.on("pong", () => { ws.alive = true; });
    ws.on("error", () => ws.terminate());
    ws.on("close", () => {
      if (room.host === ws) room.host = undefined;
      if (isHost) {
        for (const finish of ws.assetRequests.values()) finish(503);
      } else {
        room.phones.delete(sender.peer);
      }
      if (!room.host && !room.phones.size) rooms.delete(access.room);
    });
    ws.on("message", (data, binary) => {
      if (isHost && room.host !== ws) return;
      routeSignal(binary ? null : data.toString("utf8"), ws, sender, {
        host: () => room.host, phone: (peer) => room.phones.get(peer),
        asset: (id, status, content) => ws.assetRequests.get(id)?.(status, content),
      });
    });
    if (isHost) sendSignal(ws, { type: "ready", phoneRelay: true });
  });
});

setInterval(() => {
  for (const socket of sockets.clients) {
    if (!socket.alive) socket.terminate();
    else if (socket.readyState === 1) {
      socket.alive = false;
      socket.ping();
    }
  }
}, 45000).unref();

const port = Number(process.env.PORT ?? 8080);
const bindHost = process.env.BIND_HOST ?? "127.0.0.1";
server.listen(port, bindHost, () => {
  console.log(`LanCam signaling service listening on ${bindHost}:${server.address().port}`);
});
