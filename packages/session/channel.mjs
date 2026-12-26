import { version } from "../../relay/protocols.mjs";

// The QR ticket (or a renewed lease) is a random 256-bit shared secret.
// Each endpoint contributes a fresh nonce even if the other side's is replayed.
const encoder = new TextEncoder(),
  decoder = new TextDecoder("utf-8", { fatal: true });
const nonce = () => crypto.getRandomValues(new Uint8Array(32));
export async function channel(secret, session, challenge, salt, host) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, [
    "deriveKey",
  ]);
  const key = await crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt,
      info: new Uint8Array([
        ...encoder.encode("Simpresentary/relay/" + version + "/" + session),
        ...challenge,
      ]),
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  let tx = 0,
    rx = 0;
  function params(direction, n) {
    if (n > 0xffffffff) throw Error("channel.exhausted");
    const iv = new Uint8Array(12);
    iv[0] = Number(direction);
    new DataView(iv.buffer).setUint32(8, n);
    return { name: "AES-GCM", iv };
  }
  return {
    encrypt: (text) => crypto.subtle.encrypt(params(host, tx++), key, encoder.encode(text)),
    decrypt: async (data) =>
      decoder.decode(await crypto.subtle.decrypt(params(!host, rx++), key, data)),
  };
}

// WebCrypto operations can resolve out of order. Bound retained bytes, preserve
// ordering, and never deliver work left behind by a disconnected socket.
export function protectedLink(ws, session, { lookup, secret, ready, receive }) {
  const host = Boolean(lookup),
    challenge = host ? nonce() : null;
  let cipher,
    tx = Promise.resolve(),
    rx = Promise.resolve(),
    queued = 0,
    bytes = 0;
  const run = (previous, length, work) => {
    if (queued >= 100 || bytes + length > 4194304) {
      ws.close(4008);
      return previous;
    }
    queued++;
    bytes += length;
    return previous.then(async () => {
      try {
        if (ws.readyState === 1) await work();
      } catch {
        if (ws.readyState === 1) ws.close(4003);
      } finally {
        queued--;
        bytes -= length;
      }
    });
  };
  ws.binaryType = "arraybuffer";
  const write = (data) => {
    if (ws.readyState !== 1) return;
    if (ws.bufferedAmount > 2097152) return ws.close(4008);
    ws.send(data);
  };
  if (host) write(challenge);
  ws.onmessage = ({ data }) => {
    if (!(data instanceof ArrayBuffer) || data.byteLength > (host ? 65552 : 1048592))
      return ws.close(4002);
    rx = run(rx, data.byteLength, async () => {
      if (!cipher) {
        if (data.byteLength !== (host ? 64 : 32)) throw Error("channel.handshake");
        if (host) {
          const key = lookup(new Uint8Array(data, 0, 32));
          if (!key) throw Error("channel.unknown");
          cipher = await channel(key, session, challenge, new Uint8Array(data, 32), true);
        } else {
          const salt = nonce();
          const id = await crypto.subtle.digest("SHA-256", encoder.encode(secret));
          cipher = await channel(secret, session, new Uint8Array(data), salt, false);
          if (ws.readyState !== 1) return;
          write(new Uint8Array([...new Uint8Array(id), ...salt]));
          if (ws.readyState === 1) ready();
        }
        return;
      }
      const text = await cipher.decrypt(data);
      if (ws.readyState === 1) await receive(text);
    });
  };
  return (text) => {
    tx = run(tx, text.length * 2, async () => write(await cipher.encrypt(text)));
  };
}
