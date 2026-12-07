export const protocol = "lancam.v1";
export const keyPattern = /^[0-9a-f]{64}$/;
export const maxMessage = 192 * 1024;
export const maxPhones = 20;
const noncePattern = /^[A-Za-z0-9_-]{32}$/;
const roomPattern = /^[A-Za-z0-9_-]{43}$/;
const uuid = /^[0-9a-f-]{36}$/;
const paths = new Set(["/api/slots", "/api/video", "/api/offer", "/api/orientation", "/api/disconnect"]);
const encoder = new TextEncoder();

export async function authorizeSignal(header, hostKey, equal) {
  const protocols = (header("Sec-WebSocket-Protocol") ?? "").split(",").map((value) => value.trim());
  if (protocols[0] !== protocol) return { status: 400, error: "Unsupported protocol" };

  const nonce = header("X-LanCam-Host") ?? "";
  if (nonce) {
    const authorization = header("Authorization") ?? "";
    const supplied = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (protocols.length !== 1 || !noncePattern.test(nonce) || !keyPattern.test(supplied) ||
        !keyPattern.test(hostKey ?? "") || !equal(encoder.encode(supplied), encoder.encode(hostKey))) {
      return { status: 401, error: "Unauthorized" };
    }
    const digest = await crypto.subtle.digest("SHA-256", encoder.encode(nonce));
    const room = btoa(String.fromCharCode(...new Uint8Array(digest))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
    return { role: "host", room };
  }
  const room = protocols[1]?.startsWith("room.") ? protocols[1].slice(5) : "";
  if (protocols.length !== 2 || !roomPattern.test(room)) return { status: 400, error: "Invalid invitation" };
  return { role: "phone", room };
}

export function sendSignal(socket, message) {
  if (socket?.readyState === 1) socket.send(JSON.stringify(message));
}

export function routeSignal(payload, socket, sender, room) {
  if (typeof payload !== "string" || payload.length > maxMessage || encoder.encode(payload).byteLength > maxMessage) {
    socket.close(1009, "Invalid signaling message");
    return;
  }
  let message;
  try { message = JSON.parse(payload); } catch { return; }
  if (!message || typeof message !== "object") return;

  if (sender.host) {
    if (message.type === "ping") sendSignal(socket, { type: "pong" });
    else if (message.type === "asset-result" && typeof message.id === "string" && uuid.test(message.id)) {
      room.asset(message.id, message.status, message.content);
    } else if (typeof message.peer === "string" && uuid.test(message.peer) && typeof message.id === "string" &&
        uuid.test(message.id) && Number.isInteger(message.status)) {
      sendSignal(room.phone(message.peer), { id: message.id, status: message.status, data: message.data, error: message.error });
    }
    return;
  }

  if (typeof message.id !== "string" || !uuid.test(message.id) || !paths.has(message.path)) return;
  const now = Date.now();
  if (now - sender.since >= 10000) {
    sender.since = now;
    sender.requests = 0;
  }
  sender.requests++;
  if (sender.requests > 24) {
    sendSignal(socket, { id: message.id, status: 429, error: "配对请求太多，请稍后重试。" });
    return;
  }
  const host = room.host();
  if (host?.readyState === 1) {
    sendSignal(host, { peer: sender.peer, id: message.id, path: message.path, body: message.body });
  } else {
    sendSignal(socket, { id: message.id, status: 503, error: "电脑尚未连接到配对服务。请确认 LanCam 已开启，或重新扫码。" });
  }
}
