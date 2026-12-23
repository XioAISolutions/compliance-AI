// Sign-off with each lawyer's own device key (a passkey: Face ID, Touch ID,
// Windows Hello or a security key), using the browser's WebAuthn standard.
// Nothing here talks to a server: the key never leaves the device, the page
// keeps only the public half, and every signature can be checked again later
// from what the record holds.
import { sha256, canonical } from "./engine.mjs";

export const KEY_ALGS = [-7, -257, -8]; // ES256, RS256, Ed25519

export function b64u(bytes) {
  const b = ArrayBuffer.isView(bytes) ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : new Uint8Array(bytes);
  let s = ""; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function unb64u(str) {
  const s = String(str).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(s + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
const hexBytes = (hex) => Uint8Array.from(hex.match(/../g), (h) => parseInt(h, 16));

// What a signer signs: who, in which role, and the exact report and calls.
export function signoffStatement({ role, name, reportHash, decisions }) {
  return canonical({ what: "Maple Ridge Towers disclosure package review", role, name: String(name).trim(), reportHash, decisions: sha256(String(decisions)) });
}
export function signoffChallenge(stmt) { return hexBytes(sha256(stmt)); }

// A short, readable fingerprint of a public key.
export function keyPrint(spkiB64u) {
  const h = sha256(Array.from(unb64u(spkiB64u), (c) => String.fromCharCode(c)).join(""));
  return h.slice(0, 16).toUpperCase().match(/..../g).join(" ");
}

// ES256 signatures arrive DER-encoded; WebCrypto wants r||s, 32 bytes each.
function derToRaw(der) {
  let i = 2; if (der[1] & 0x80) i += der[1] & 0x7f;
  const part = () => { if (der[i] !== 0x02) throw new Error("bad signature"); const len = der[i + 1]; let v = der.slice(i + 2, i + 2 + len); i += 2 + len; while (v.length > 32 && v[0] === 0) v = v.slice(1); const out = new Uint8Array(32); out.set(v, 32 - v.length); return out; };
  const r = part(), s = part(), raw = new Uint8Array(64); raw.set(r); raw.set(s, 32); return raw;
}

async function digest(bytes, subtle) { return new Uint8Array(await subtle.digest("SHA-256", bytes)); }
const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// Checks one signature against the statement it claims to sign.
// Returns { ok, why } where why says in plain words what failed.
export async function checkSignature(sig, stmt, { origin, rpId, subtle = globalThis.crypto && globalThis.crypto.subtle } = {}) {
  try {
    if (!subtle) return { ok: false, why: "this browser can't check signatures" };
    if (!sig || !sig.spki || !sig.signature) return { ok: false, why: "no device signature" };
    const clientData = JSON.parse(new TextDecoder().decode(unb64u(sig.clientDataJSON)));
    if (clientData.type !== "webauthn.get") return { ok: false, why: "not a sign-in signature" };
    if (clientData.challenge !== b64u(signoffChallenge(stmt))) return { ok: false, why: "it signs a different report or different calls" };
    if (origin && clientData.origin !== origin) return { ok: false, why: `it was made on another site (${clientData.origin})` };
    const auth = unb64u(sig.authenticatorData);
    if (rpId && !eq(auth.slice(0, 32), await digest(new TextEncoder().encode(rpId), subtle))) return { ok: false, why: "it was made for another site" };
    if (!(auth[32] & 0x01)) return { ok: false, why: "the signer wasn't present" };
    if (!(auth[32] & 0x04)) return { ok: false, why: "the device didn't confirm who signed" };
    const signed = new Uint8Array([...auth, ...(await digest(unb64u(sig.clientDataJSON), subtle))]);
    let key, alg, sigBytes = unb64u(sig.signature);
    if (sig.alg === -7) { key = await subtle.importKey("spki", unb64u(sig.spki), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]); alg = { name: "ECDSA", hash: "SHA-256" }; sigBytes = derToRaw(sigBytes); }
    else if (sig.alg === -257) { key = await subtle.importKey("spki", unb64u(sig.spki), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]); alg = { name: "RSASSA-PKCS1-v1_5" }; }
    else if (sig.alg === -8) { key = await subtle.importKey("spki", unb64u(sig.spki), { name: "Ed25519" }, false, ["verify"]); alg = { name: "Ed25519" }; }
    else return { ok: false, why: "unknown key type" };
    const ok = await subtle.verify(alg, key, sigBytes, signed);
    return ok ? { ok: true, why: "" } : { ok: false, why: "the signature doesn't match the key" };
  } catch (e) { return { ok: false, why: "the signature couldn't be read" }; }
}
