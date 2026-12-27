/**
 * Web Push sender — VAPID (RFC 8292) + aes128gcm payload encryption
 * (RFC 8291) implemented with node:crypto only, so no `web-push`
 * dependency is needed. Server-only: holds VAPID_PRIVATE_KEY.
 *
 * Keys are the standard base64url pair from
 * `npx web-push generate-vapid-keys`:
 *   NEXT_PUBLIC_VAPID_PUBLIC_KEY  (65-byte uncompressed P-256 point)
 *   VAPID_PRIVATE_KEY             (32-byte P-256 scalar)
 *   VAPID_SUBJECT                 (mailto:… or https://… contact)
 */

import {
  createCipheriv,
  createECDH,
  createPrivateKey,
  hkdfSync,
  randomBytes,
  sign as cryptoSign,
  type KeyObject,
} from "node:crypto";

export interface PushSubscriptionRow {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export function b64urlDecode(s: string): Buffer {
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

export function b64urlEncode(b: Buffer): string {
  return b.toString("base64url");
}

/** VAPID config from env, or null when push is not configured yet. */
export function vapidFromEnv(): VapidConfig | null {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return null;
  return {
    publicKey,
    privateKey,
    subject: process.env.VAPID_SUBJECT || "mailto:support@play-valut.vercel.app",
  };
}

function privateKeyObject(cfg: VapidConfig): KeyObject {
  const pub = b64urlDecode(cfg.publicKey);
  if (pub.length !== 65 || pub[0] !== 0x04) {
    throw new Error("VAPID public key must be a 65-byte uncompressed point");
  }
  return createPrivateKey({
    key: {
      kty: "EC",
      crv: "P-256",
      x: b64urlEncode(pub.subarray(1, 33)),
      y: b64urlEncode(pub.subarray(33, 65)),
      d: cfg.privateKey,
    },
    format: "jwk",
  });
}

/** Signed VAPID JWT for one push endpoint origin. */
export function vapidJwt(
  endpoint: string,
  cfg: VapidConfig,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): string {
  const aud = new URL(endpoint).origin;
  const header = b64urlEncode(
    Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })),
  );
  const payload = b64urlEncode(
    Buffer.from(
      JSON.stringify({ aud, exp: nowSeconds + 12 * 60 * 60, sub: cfg.subject }),
    ),
  );
  const signingInput = `${header}.${payload}`;
  const signature = cryptoSign("sha256", Buffer.from(signingInput), {
    key: privateKeyObject(cfg),
    dsaEncoding: "ieee-p1363",
  });
  return `${signingInput}.${b64urlEncode(signature)}`;
}

/**
 * Encrypt one payload for one subscription (RFC 8291 aes128gcm).
 * Returns the exact POST body: salt ‖ record-size ‖ key-id ‖ ciphertext.
 */
export function encryptPushPayload(
  sub: PushSubscriptionRow,
  payload: string,
): Buffer {
  const uaPublic = b64urlDecode(sub.p256dh);
  const authSecret = b64urlDecode(sub.auth);
  if (uaPublic.length !== 65) throw new Error("Invalid p256dh key");
  if (authSecret.length < 16) throw new Error("Invalid auth secret");

  const ecdh = createECDH("prime256v1");
  const asPublic = ecdh.generateKeys();
  const shared = ecdh.computeSecret(uaPublic);

  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0", "utf8"),
    uaPublic,
    asPublic,
  ]);
  const ikm = Buffer.from(hkdfSync("sha256", shared, authSecret, keyInfo, 32));

  const salt = randomBytes(16);
  const cek = Buffer.from(
    hkdfSync(
      "sha256",
      ikm,
      salt,
      Buffer.from("Content-Encoding: aes128gcm\0", "utf8"),
      16,
    ),
  );
  const nonce = Buffer.from(
    hkdfSync(
      "sha256",
      ikm,
      salt,
      Buffer.from("Content-Encoding: nonce\0", "utf8"),
      12,
    ),
  );

  // Single record: payload + 0x02 last-record padding delimiter.
  const plaintext = Buffer.concat([Buffer.from(payload, "utf8"), Buffer.from([2])]);
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext),
    cipher.final(),
    cipher.getAuthTag(),
  ]);

  const header = Buffer.alloc(16 + 4 + 1);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16); // record size
  header.writeUInt8(asPublic.length, 20); // key id length
  return Buffer.concat([header, asPublic, ciphertext]);
}

export interface PushResult {
  ok: boolean;
  status: number;
  /** Endpoint is dead (404/410) — caller should delete the row. */
  gone: boolean;
  error: string | null;
}

/** Send one push. Never throws: failures come back as {ok:false}. */
export async function sendPush(
  sub: PushSubscriptionRow,
  payload: Record<string, unknown>,
  cfg: VapidConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<PushResult> {
  try {
    const body = encryptPushPayload(sub, JSON.stringify(payload));
    const res = await fetchImpl(sub.endpoint, {
      method: "POST",
      headers: {
        Authorization: `vapid t=${vapidJwt(sub.endpoint, cfg)}, k=${cfg.publicKey}`,
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "86400",
        Urgency: "normal",
      },
      body: new Uint8Array(body),
    });
    return {
      ok: res.ok,
      status: res.status,
      gone: res.status === 404 || res.status === 410,
      error: res.ok ? null : `Push service returned ${res.status}`,
    };
  } catch (e) {
    return {
      ok: false,
      status: 0,
      gone: false,
      error: e instanceof Error ? e.message : "Push failed",
    };
  }
}
