/**
 * Zero-Knowledge End-to-End Encryption (EPU-E2EE-v1) built strictly on W3C Web Crypto API.
 *
 * Cryptographic Design:
 * - Identity Keys: ECDH NIST P-256 (client-generated; private key NEVER leaves browser in plaintext)
 * - Private Key Vault: PBKDF2-HMAC-SHA256 (310,000 iterations) + AES-256-GCM (AAD-bound)
 * - Shared Secret: ECDH(privA, pubB) -> HKDF-SHA256(salt=conversation_id, info="epulab-e2ee-v1:<low>:<high>")
 * - Per-Message Envelope: Fresh random 256-bit DEK wrapped by K_conv (AES-256-GCM + AAD),
 *   message JSON {text, attachment metadata} & binary media (image/video) encrypted by DEK (AES-256-GCM + AAD).
 */

import type { E2eePublicJwk, E2eeUserKeyBundle } from "./types";

const ECDH_PARAMS: EcKeyGenParams = { name: "ECDH", namedCurve: "P-256" };
const VAULT_AAD = new TextEncoder().encode("epulab-e2ee-vault-v1");
export const DEFAULT_KDF_ITERATIONS = 310_000;

export interface DecryptedAttachmentMeta {
  file_name: string;
  mime_type: string;
  size: number;
  media_iv: string;
  media_sha256: string;
}

export interface DecryptedMessagePayload {
  v: 1;
  text: string;
  attachment?: DecryptedAttachmentMeta | null;
}

export interface EncryptedMessagePackage {
  ciphertext_b64: string;
  msg_iv: string;
  wrapped_key_b64: string;
  wrap_iv: string;
  encrypted_media_bytes: Uint8Array<ArrayBuffer> | null;
  media_sha256: string | null;
}

function getSubtle(): SubtleCrypto {
  const c = globalThis.crypto;
  if (!c || !c.subtle) {
    throw new Error(
      "Trình duyệt không hỗ trợ Web Crypto API (yêu cầu HTTPS hoặc localhost).",
    );
  }
  return c.subtle;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

function utf8(text: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(text);
  const copy = new Uint8Array(new ArrayBuffer(encoded.byteLength));
  copy.set(encoded);
  return copy;
}

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const buf = new Uint8Array(new ArrayBuffer(length));
  globalThis.crypto.getRandomValues(buf);
  return buf;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await getSubtle().digest("SHA-256", toArrayBuffer(bytes));
  return bytesToHex(new Uint8Array(digest));
}

export function normalizePublicJwk(jwk: JsonWebKey | E2eePublicJwk): E2eePublicJwk {
  if (jwk.kty !== "EC" || jwk.crv !== "P-256" || !jwk.x || !jwk.y) {
    throw new Error("Khóa công khai không đúng chuẩn ECDH P-256");
  }
  return {
    crv: "P-256",
    kty: "EC",
    x: jwk.x,
    y: jwk.y,
  };
}

export async function computeKeyFingerprint(
  jwk: JsonWebKey | E2eePublicJwk,
): Promise<string> {
  const norm = normalizePublicJwk(jwk);
  const canonical = JSON.stringify({
    crv: norm.crv,
    kty: norm.kty,
    x: norm.x,
    y: norm.y,
  });
  return sha256Hex(utf8(canonical));
}

/**
 * Symmetric 60-digit Safety Number (12 groups of 5 digits) for out-of-band MITM verification.
 * computeSafetyNumber(fpA, fpB) === computeSafetyNumber(fpB, fpA).
 */
export async function computeSafetyNumber(
  fpA: string,
  fpB: string,
): Promise<string> {
  const [low, high] = [fpA.toLowerCase(), fpB.toLowerCase()].sort();
  const digest = new Uint8Array(
    await getSubtle().digest("SHA-256", toArrayBuffer(utf8(`${low}:${high}`))),
  );
  const groups: string[] = [];
  for (let i = 0; i < 12; i++) {
    const offset = (i * 2) % digest.length;
    const val =
      ((digest[offset] << 16) |
        (digest[(offset + 1) % digest.length] << 8) |
        digest[(offset + 2) % digest.length]) %
      100_000;
    groups.push(String(val).padStart(5, "0"));
  }
  return groups.join(" ");
}

async function deriveVaultKek(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
  usages: KeyUsage[],
): Promise<CryptoKey> {
  const subtle = getSubtle();
  const baseKey = await subtle.importKey(
    "raw",
    toArrayBuffer(utf8(passphrase)),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return subtle.deriveKey(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: toArrayBuffer(salt),
      iterations,
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    usages,
  );
}

/**
 * Generate a fresh ECDH P-256 identity keypair, encrypt PKCS#8 private key into a Zero-Knowledge Vault,
 * and return a non-extractable runtime CryptoKey + uploadable payload.
 */
export async function createIdentityKeyBundle(
  passphrase: string,
  iterations = DEFAULT_KDF_ITERATIONS,
): Promise<{
  privateKey: CryptoKey;
  publicKeyJwk: E2eePublicJwk;
  keyFingerprint: string;
  uploadPayload: {
    algorithm: "ECDH-P256-AES256GCM";
    public_key_jwk: E2eePublicJwk;
    encrypted_private_key: string;
    kdf_salt: string;
    kdf_iv: string;
    kdf_iterations: number;
  };
}> {
  const subtle = getSubtle();
  const keyPair = await subtle.generateKey(ECDH_PARAMS, true, ["deriveBits"]);
  const exportedPub = await subtle.exportKey("jwk", keyPair.publicKey);
  const publicKeyJwk = normalizePublicJwk(exportedPub);
  const keyFingerprint = await computeKeyFingerprint(publicKeyJwk);

  const pkcs8Bytes = new Uint8Array(
    await subtle.exportKey("pkcs8", keyPair.privateKey),
  );
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const kek = await deriveVaultKek(passphrase, salt, iterations, ["encrypt"]);
  const encryptedVault = new Uint8Array(
    await subtle.encrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(iv),
        additionalData: toArrayBuffer(VAULT_AAD),
        tagLength: 128,
      },
      kek,
      toArrayBuffer(pkcs8Bytes),
    ),
  );

  // Re-import private key as non-extractable for RAM session usage
  const runtimePrivateKey = await subtle.importKey(
    "pkcs8",
    toArrayBuffer(pkcs8Bytes),
    ECDH_PARAMS,
    false,
    ["deriveBits"],
  );
  pkcs8Bytes.fill(0);

  return {
    privateKey: runtimePrivateKey,
    publicKeyJwk,
    keyFingerprint,
    uploadPayload: {
      algorithm: "ECDH-P256-AES256GCM",
      public_key_jwk: publicKeyJwk,
      encrypted_private_key: bytesToBase64(encryptedVault),
      kdf_salt: bytesToBase64(salt),
      kdf_iv: bytesToBase64(iv),
      kdf_iterations: iterations,
    },
  };
}

/**
 * Unlock the user's encrypted private key vault locally in browser RAM using their E2EE passphrase.
 */
export async function unlockPrivateKeyVault(
  bundle: Pick<
    E2eeUserKeyBundle,
    "encrypted_private_key" | "kdf_salt" | "kdf_iv" | "kdf_iterations"
  >,
  passphrase: string,
): Promise<CryptoKey> {
  if (!bundle.encrypted_private_key || !bundle.kdf_salt || !bundle.kdf_iv) {
    throw new Error("Két khóa E2EE thiếu dữ liệu mã hóa");
  }
  const subtle = getSubtle();
  const salt = base64ToBytes(bundle.kdf_salt);
  const iv = base64ToBytes(bundle.kdf_iv);
  const cipher = base64ToBytes(bundle.encrypted_private_key);
  const kek = await deriveVaultKek(
    passphrase,
    salt,
    bundle.kdf_iterations || DEFAULT_KDF_ITERATIONS,
    ["decrypt"],
  );

  let pkcs8Plain: ArrayBuffer;
  try {
    pkcs8Plain = await subtle.decrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(iv),
        additionalData: toArrayBuffer(VAULT_AAD),
        tagLength: 128,
      },
      kek,
      toArrayBuffer(cipher),
    );
  } catch {
    throw new Error(
      "Sai khẩu lệnh E2EE. Máy chủ không lưu khóa bí mật nên không thể giải mã hộ.",
    );
  }

  const pkcs8View = new Uint8Array(pkcs8Plain);
  const runtimePrivateKey = await subtle.importKey(
    "pkcs8",
    toArrayBuffer(pkcs8View),
    ECDH_PARAMS,
    false,
    ["deriveBits"],
  );
  pkcs8View.fill(0);
  return runtimePrivateKey;
}

/**
 * Derive deterministic 256-bit conversation key via ECDH P-256 + HKDF-SHA256.
 */
export async function deriveConversationKey(
  myPrivateKey: CryptoKey,
  peerPublicJwk: E2eePublicJwk,
  conversationId: string,
  userIdA: string,
  userIdB: string,
): Promise<CryptoKey> {
  const subtle = getSubtle();
  const peerPub = await subtle.importKey(
    "jwk",
    normalizePublicJwk(peerPublicJwk),
    ECDH_PARAMS,
    false,
    [],
  );
  const sharedSecret = await subtle.deriveBits(
    { name: "ECDH", public: peerPub },
    myPrivateKey,
    256,
  );
  const [lowId, highId] = [userIdA, userIdB].sort();
  const hkdfBase = await subtle.importKey("raw", sharedSecret, "HKDF", false, [
    "deriveKey",
  ]);
  return subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: toArrayBuffer(utf8(conversationId)),
      info: toArrayBuffer(utf8(`epulab-e2ee-v1:${lowId}:${highId}`)),
    },
    hkdfBase,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

function buildMessageAad(
  conversationId: string,
  senderId: string,
  recipientId: string,
): Uint8Array<ArrayBuffer> {
  return utf8(`epulab-e2ee-msg-v1|${conversationId}|${senderId}|${recipientId}`);
}

function buildMediaAad(
  conversationId: string,
  senderId: string,
  recipientId: string,
): Uint8Array<ArrayBuffer> {
  return utf8(
    `epulab-e2ee-media-v1|${conversationId}|${senderId}|${recipientId}`,
  );
}

/**
 * Encrypt message text + optional binary media (image/video) with a fresh random 256-bit DEK.
 */
export async function encryptMessageAndMedia(params: {
  conversationKey: CryptoKey;
  conversationId: string;
  senderId: string;
  recipientId: string;
  text: string;
  media?: {
    bytes: Uint8Array;
    fileName: string;
    mimeType: string;
  } | null;
}): Promise<EncryptedMessagePackage> {
  const subtle = getSubtle();
  const { conversationKey, conversationId, senderId, recipientId, text, media } =
    params;

  const rawDek = randomBytes(32);
  const wrapIv = randomBytes(12);
  const msgIv = randomBytes(12);
  const msgAad = buildMessageAad(conversationId, senderId, recipientId);

  const wrappedDek = new Uint8Array(
    await subtle.encrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(wrapIv),
        additionalData: toArrayBuffer(msgAad),
        tagLength: 128,
      },
      conversationKey,
      toArrayBuffer(rawDek),
    ),
  );

  const dekKey = await subtle.importKey(
    "raw",
    toArrayBuffer(rawDek),
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"],
  );
  rawDek.fill(0);

  let encryptedMediaBytes: Uint8Array<ArrayBuffer> | null = null;
  let mediaSha256: string | null = null;
  let attachment: DecryptedAttachmentMeta | null = null;

  if (media) {
    const mediaIv = randomBytes(12);
    const mediaAad = buildMediaAad(conversationId, senderId, recipientId);
    const encryptedBuf = await subtle.encrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(mediaIv),
        additionalData: toArrayBuffer(mediaAad),
        tagLength: 128,
      },
      dekKey,
      toArrayBuffer(media.bytes),
    );
    encryptedMediaBytes = new Uint8Array(encryptedBuf);
    mediaSha256 = await sha256Hex(encryptedMediaBytes);
    attachment = {
      file_name: media.fileName,
      mime_type: media.mimeType || "application/octet-stream",
      size: media.bytes.byteLength,
      media_iv: bytesToBase64(mediaIv),
      media_sha256: mediaSha256,
    };
  }

  const envelope: DecryptedMessagePayload = {
    v: 1,
    text,
    ...(attachment ? { attachment } : {}),
  };

  const ciphertext = new Uint8Array(
    await subtle.encrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(msgIv),
        additionalData: toArrayBuffer(msgAad),
        tagLength: 128,
      },
      dekKey,
      toArrayBuffer(utf8(JSON.stringify(envelope))),
    ),
  );

  return {
    ciphertext_b64: bytesToBase64(ciphertext),
    msg_iv: bytesToBase64(msgIv),
    wrapped_key_b64: bytesToBase64(wrappedDek),
    wrap_iv: bytesToBase64(wrapIv),
    encrypted_media_bytes: encryptedMediaBytes,
    media_sha256: mediaSha256,
  };
}

/**
 * Unwrap per-message DEK and decrypt the JSON envelope payload.
 */
export async function decryptMessageEnvelope(params: {
  conversationKey: CryptoKey;
  conversationId: string;
  senderId: string;
  recipientId: string;
  ciphertext_b64: string;
  msg_iv: string;
  wrapped_key_b64: string;
  wrap_iv: string;
}): Promise<{
  payload: DecryptedMessagePayload;
  dekKey: CryptoKey;
}> {
  const subtle = getSubtle();
  const msgAad = buildMessageAad(
    params.conversationId,
    params.senderId,
    params.recipientId,
  );
  const rawDekBuf = await subtle.decrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(base64ToBytes(params.wrap_iv)),
      additionalData: toArrayBuffer(msgAad),
      tagLength: 128,
    },
    params.conversationKey,
    toArrayBuffer(base64ToBytes(params.wrapped_key_b64)),
  );
  const rawDek = new Uint8Array(rawDekBuf);
  const dekKey = await subtle.importKey(
    "raw",
    toArrayBuffer(rawDek),
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"],
  );
  rawDek.fill(0);

  const plainBuf = await subtle.decrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(base64ToBytes(params.msg_iv)),
      additionalData: toArrayBuffer(msgAad),
      tagLength: 128,
    },
    dekKey,
    toArrayBuffer(base64ToBytes(params.ciphertext_b64)),
  );
  const payload = JSON.parse(
    new TextDecoder().decode(plainBuf),
  ) as DecryptedMessagePayload;
  return { payload, dekKey };
}

/**
 * Verify ciphertext SHA-256 integrity and decrypt binary image/video bytes in browser RAM.
 */
export async function decryptMediaBytes(params: {
  encryptedBytes: Uint8Array;
  dekKey: CryptoKey;
  mediaIv: string;
  expectedSha256?: string;
  conversationId: string;
  senderId: string;
  recipientId: string;
}): Promise<Uint8Array<ArrayBuffer>> {
  if (params.expectedSha256) {
    const actualHash = await sha256Hex(params.encryptedBytes);
    if (actualHash !== params.expectedSha256.toLowerCase()) {
      throw new Error(
        "Cảnh báo toàn vẹn: Mã băm SHA-256 tệp mã hóa không khớp (nghi bị sửa đổi trên server).",
      );
    }
  }
  const mediaAad = buildMediaAad(
    params.conversationId,
    params.senderId,
    params.recipientId,
  );
  const plainBuf = await getSubtle().decrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(base64ToBytes(params.mediaIv)),
      additionalData: toArrayBuffer(mediaAad),
      tagLength: 128,
    },
    params.dekKey,
    toArrayBuffer(params.encryptedBytes),
  );
  return new Uint8Array(plainBuf);
}
