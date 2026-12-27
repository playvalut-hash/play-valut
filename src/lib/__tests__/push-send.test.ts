import {
  createDecipheriv,
  createECDH,
  createPublicKey,
  createVerify,
  hkdfSync,
  randomBytes,
} from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  b64urlDecode,
  b64urlEncode,
  encryptPushPayload,
  sendPush,
  vapidJwt,
  type VapidConfig,
} from "../push-send";

/** A fresh VAPID keypair in web-push base64url format. */
function vapidKeys(): VapidConfig {
  const ecdh = createECDH("prime256v1");
  const pub = ecdh.generateKeys();
  return {
    publicKey: b64urlEncode(pub),
    privateKey: b64urlEncode(ecdh.getPrivateKey()),
    subject: "mailto:test@example.com",
  };
}

/** A browser-style subscription + the private half for decryption. */
function subscription() {
  const ecdh = createECDH("prime256v1");
  const pub = ecdh.generateKeys();
  const auth = randomBytes(16);
  return {
    sub: {
      endpoint: "https://push.example.com/send/abc",
      p256dh: b64urlEncode(pub),
      auth: b64urlEncode(auth),
    },
    ecdh,
    uaPublic: pub,
    auth,
  };
}

/** Receiver-side RFC 8291 decryption — proves the wire format. */
function decrypt(
  body: Buffer,
  ecdh: ReturnType<typeof createECDH>,
  uaPublic: Buffer,
  auth: Buffer,
): string {
  const salt = body.subarray(0, 16);
  const idLen = body[20];
  const asPublic = body.subarray(21, 21 + idLen);
  const ciphertext = body.subarray(21 + idLen);
  const shared = ecdh.computeSecret(asPublic);
  const ikm = Buffer.from(
    hkdfSync(
      "sha256",
      shared,
      auth,
      Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]),
      32,
    ),
  );
  const cek = Buffer.from(
    hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16),
  );
  const nonce = Buffer.from(
    hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12),
  );
  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
  const plain = Buffer.concat([
    decipher.update(ciphertext.subarray(0, ciphertext.length - 16)),
    decipher.final(),
  ]);
  // Last byte is the 0x02 padding delimiter.
  expect(plain[plain.length - 1]).toBe(2);
  return plain.subarray(0, plain.length - 1).toString("utf8");
}

describe("encryptPushPayload", () => {
  it("round-trips through receiver decryption", () => {
    const { sub, ecdh, uaPublic, auth } = subscription();
    const payload = JSON.stringify({ title: "Hi Ahmed", url: "/app/chat?promo=x" });
    const body = encryptPushPayload(sub, payload);
    expect(body.readUInt32BE(16)).toBe(4096);
    expect(decrypt(body, ecdh, uaPublic, auth)).toBe(payload);
  });
});

describe("vapidJwt", () => {
  it("signs aud/exp/sub verifiable with the public key", () => {
    const cfg = vapidKeys();
    const jwt = vapidJwt("https://fcm.googleapis.com/fcm/send/xyz", cfg, 1_700_000_000);
    const [h, p, s] = jwt.split(".");
    expect(JSON.parse(b64urlDecode(h).toString())).toEqual({
      typ: "JWT",
      alg: "ES256",
    });
    const claims = JSON.parse(b64urlDecode(p).toString());
    expect(claims.aud).toBe("https://fcm.googleapis.com");
    expect(claims.sub).toBe("mailto:test@example.com");
    expect(claims.exp).toBe(1_700_000_000 + 12 * 3600);

    const pub = b64urlDecode(cfg.publicKey);
    const key = createPublicKey({
      key: {
        kty: "EC",
        crv: "P-256",
        x: b64urlEncode(pub.subarray(1, 33)),
        y: b64urlEncode(pub.subarray(33, 65)),
      },
      format: "jwk",
    });
    const verifier = createVerify("sha256");
    verifier.update(`${h}.${p}`);
    expect(
      verifier.verify({ key, dsaEncoding: "ieee-p1363" }, b64urlDecode(s)),
    ).toBe(true);
  });
});

describe("sendPush", () => {
  it("posts encrypted body with vapid auth; 410 marks gone", async () => {
    const cfg = vapidKeys();
    const { sub } = subscription();
    let seen: { url: string; init: RequestInit } | null = null;
    const fakeFetch = (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return { ok: false, status: 410 } as Response;
    }) as typeof fetch;
    const res = await sendPush(sub, { title: "x" }, cfg, fakeFetch);
    expect(res).toMatchObject({ ok: false, status: 410, gone: true });
    expect(seen!.url).toBe(sub.endpoint);
    const headers = seen!.init.headers as Record<string, string>;
    expect(headers.Authorization).toMatch(/^vapid t=.+, k=/);
    expect(headers["Content-Encoding"]).toBe("aes128gcm");
  });
  it("never throws on network failure", async () => {
    const cfg = vapidKeys();
    const { sub } = subscription();
    const res = await sendPush(sub, {}, cfg, (async () => {
      throw new Error("boom");
    }) as typeof fetch);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/boom/);
  });
});
