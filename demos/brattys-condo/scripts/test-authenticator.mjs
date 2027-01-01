// A software stand-in for Face ID / Touch ID that speaks WebAuthn. For tests only.
import { webcrypto as wc } from "node:crypto";
const subtle = wc.subtle;
const b64u = (b) => Buffer.from(b).toString("base64url");
function rawToDer(raw) {
  const enc = (v) => { let i = 0; while (i < v.length - 1 && v[i] === 0) i++; v = v.slice(i); if (v[0] & 0x80) v = Buffer.concat([Buffer.from([0]), v]); return Buffer.concat([Buffer.from([2, v.length]), v]); };
  const r = enc(Buffer.from(raw.slice(0, 32))), s = enc(Buffer.from(raw.slice(32)));
  return Buffer.concat([Buffer.from([0x30, r.length + s.length]), r, s]);
}
function makeAuthenticator({ origin, rpId, uv = true, onPrompt } = {}) {
  const creds = new Map(); let counter = 0;
  const toAB = (b) => { const u = Uint8Array.from(b); return u.buffer; };
  return {
    creds,
    async create({ publicKey }) {
      if (onPrompt && onPrompt("create", publicKey) === false) { const e = new Error("cancelled"); e.name = "NotAllowedError"; throw e; }
      const kp = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
      const id = wc.getRandomValues(new Uint8Array(16)); const spki = new Uint8Array(await subtle.exportKey("spki", kp.publicKey));
      creds.set(b64u(id), { kp, spki, user: publicKey.user.name });
      return { id: b64u(id), rawId: toAB(id), type: "public-key", response: { getPublicKey: () => toAB(spki), getPublicKeyAlgorithm: () => -7, clientDataJSON: toAB(Buffer.from(JSON.stringify({ type: "webauthn.create", challenge: b64u(publicKey.challenge), origin }))) } };
    },
    async get({ publicKey }) {
      if (onPrompt && onPrompt("get", publicKey) === false) { const e = new Error("cancelled"); e.name = "NotAllowedError"; throw e; }
      const allowed = (publicKey.allowCredentials || []).map((c) => b64u(new Uint8Array(c.id.buffer ? c.id.buffer.slice(c.id.byteOffset, c.id.byteOffset + c.id.byteLength) : c.id)));
      const idb = allowed.find((a) => creds.has(a)); if (!idb) { const e = new Error("no key"); e.name = "NotAllowedError"; throw e; }
      const c = creds.get(idb);
      const rpHash = new Uint8Array(await subtle.digest("SHA-256", Buffer.from(rpId)));
      counter++; const auth = Buffer.concat([Buffer.from(rpHash), Buffer.from([uv ? 0x05 : 0x01]), Buffer.from([0, 0, 0, counter])]);
      const cd = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge: b64u(new Uint8Array(publicKey.challenge)), origin, crossOrigin: false }));
      const cdh = Buffer.from(await subtle.digest("SHA-256", cd));
      const raw = new Uint8Array(await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, c.kp.privateKey, Buffer.concat([auth, cdh])));
      return { id: idb, rawId: toAB(Buffer.from(idb, "base64url")), type: "public-key", response: { clientDataJSON: toAB(cd), authenticatorData: toAB(auth), signature: toAB(rawToDer(raw)), userHandle: null } };
    },
  };
}
export { makeAuthenticator };
