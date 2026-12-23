// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  base64ToBytes,
  bytesToBase64,
  computeKeyFingerprint,
  computeSafetyNumber,
  createIdentityKeyBundle,
  decryptMediaBytes,
  decryptMessageEnvelope,
  deriveConversationKey,
  encryptMessageAndMedia,
  unlockPrivateKeyVault,
} from "../src/lib/e2eeCrypto";

describe("Zero-Knowledge E2EE Web Crypto engine (EPU-E2EE-v1)", () => {
  it("creates ECDH P-256 identity vaults, rejects wrong passphrases, and unlocks accurately", async () => {
    const alice = await createIdentityKeyBundle("AlicePass@2026", 100_000);
    expect(alice.publicKeyJwk.kty).toBe("EC");
    expect(alice.publicKeyJwk.crv).toBe("P-256");
    expect("d" in alice.publicKeyJwk).toBe(false);
    expect(alice.keyFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(await computeKeyFingerprint(alice.publicKeyJwk)).toBe(
      alice.keyFingerprint,
    );

    // Wrong passphrase must fail GCM authentication
    await expect(
      unlockPrivateKeyVault(alice.uploadPayload, "WrongPassphrase"),
    ).rejects.toThrow(/Sai khẩu lệnh/);

    // Correct passphrase unlocks non-extractable runtime CryptoKey
    const unlocked = await unlockPrivateKeyVault(
      alice.uploadPayload,
      "AlicePass@2026",
    );
    expect(unlocked.extractable).toBe(false);
    expect(unlocked.type).toBe("private");
  });

  it("encrypts and decrypts text, binary image, and binary video end-to-end between two users", async () => {
    const alice = await createIdentityKeyBundle("AlicePass@2026", 100_000);
    const bob = await createIdentityKeyBundle("BobPass@2026", 100_000);

    // Safety number must be symmetric for MITM verification
    const snA = await computeSafetyNumber(
      alice.keyFingerprint,
      bob.keyFingerprint,
    );
    const snB = await computeSafetyNumber(
      bob.keyFingerprint,
      alice.keyFingerprint,
    );
    expect(snA).toBe(snB);
    expect(snA.split(" ")).toHaveLength(12);

    const convId = "550e8400-e29b-41d4-a716-446655440000";
    const aliceId = "11111111-1111-1111-1111-111111111111";
    const bobId = "22222222-2222-2222-2222-222222222222";

    const keyForAlice = await deriveConversationKey(
      alice.privateKey,
      bob.publicKeyJwk,
      convId,
      aliceId,
      bobId,
    );
    const keyForBob = await deriveConversationKey(
      bob.privateKey,
      alice.publicKeyJwk,
      convId,
      bobId,
      aliceId,
    );

    // Simulate fake MP4 header bytes ("....ftypisom")
    const fakeMp4 = new TextEncoder().encode(
      "\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isommp41VIDEO_PAYLOAD_SECRET_EPU",
    );
    const secretText = "Gửi thầy video thực hành mạch ESP32 bí mật!";

    const pkg = await encryptMessageAndMedia({
      conversationKey: keyForAlice,
      conversationId: convId,
      senderId: aliceId,
      recipientId: bobId,
      text: secretText,
      media: {
        bytes: fakeMp4,
        fileName: "video_thuc_hanh_esp32.mp4",
        mimeType: "video/mp4",
      },
    });

    // Neither text, original filename, nor MP4 magic header appears in ciphertext!
    expect(pkg.ciphertext_b64).not.toContain("ESP32");
    expect(pkg.ciphertext_b64).not.toContain("video_thuc_hanh");
    expect(pkg.encrypted_media_bytes).not.toBeNull();
    const cipherMediaStr = new TextDecoder("latin1").decode(
      pkg.encrypted_media_bytes!,
    );
    expect(cipherMediaStr).not.toContain("ftyp");
    expect(cipherMediaStr).not.toContain("VIDEO_PAYLOAD_SECRET_EPU");

    // Bob decrypts envelope + binary video bytes identically
    const { payload, dekKey } = await decryptMessageEnvelope({
      conversationKey: keyForBob,
      conversationId: convId,
      senderId: aliceId,
      recipientId: bobId,
      ciphertext_b64: pkg.ciphertext_b64,
      msg_iv: pkg.msg_iv,
      wrapped_key_b64: pkg.wrapped_key_b64,
      wrap_iv: pkg.wrap_iv,
    });
    expect(payload.text).toBe(secretText);
    expect(payload.attachment?.file_name).toBe("video_thuc_hanh_esp32.mp4");
    expect(payload.attachment?.mime_type).toBe("video/mp4");

    const decryptedVideo = await decryptMediaBytes({
      encryptedBytes: pkg.encrypted_media_bytes!,
      dekKey,
      mediaIv: payload.attachment!.media_iv,
      expectedSha256: payload.attachment!.media_sha256,
      conversationId: convId,
      senderId: aliceId,
      recipientId: bobId,
    });
    expect(decryptedVideo).toEqual(fakeMp4);

    // Third party (malicious Admin with own keypair) CANNOT decrypt!
    const admin = await createIdentityKeyBundle("AdminPass@2026", 100_000);
    const wrongKey = await deriveConversationKey(
      admin.privateKey,
      alice.publicKeyJwk,
      convId,
      "33333333-3333-3333-3333-333333333333",
      aliceId,
    );
    await expect(
      decryptMessageEnvelope({
        conversationKey: wrongKey,
        conversationId: convId,
        senderId: aliceId,
        recipientId: bobId,
        ciphertext_b64: pkg.ciphertext_b64,
        msg_iv: pkg.msg_iv,
        wrapped_key_b64: pkg.wrapped_key_b64,
        wrap_iv: pkg.wrap_iv,
      }),
    ).rejects.toThrow();

    // Tampering 1 byte of ciphertext MUST fail authentication
    const tampered = base64ToBytes(pkg.ciphertext_b64);
    tampered[0] ^= 0xff;
    await expect(
      decryptMessageEnvelope({
        conversationKey: keyForBob,
        conversationId: convId,
        senderId: aliceId,
        recipientId: bobId,
        ciphertext_b64: bytesToBase64(tampered),
        msg_iv: pkg.msg_iv,
        wrapped_key_b64: pkg.wrapped_key_b64,
        wrap_iv: pkg.wrap_iv,
      }),
    ).rejects.toThrow();

    // Tampering 1 byte of encrypted media MUST fail SHA-256 integrity check
    const tamperedMedia = new Uint8Array(pkg.encrypted_media_bytes!);
    tamperedMedia[5] ^= 0x01;
    await expect(
      decryptMediaBytes({
        encryptedBytes: tamperedMedia,
        dekKey,
        mediaIv: payload.attachment!.media_iv,
        expectedSha256: payload.attachment!.media_sha256,
        conversationId: convId,
        senderId: aliceId,
        recipientId: bobId,
      }),
    ).rejects.toThrow(/SHA-256/);
  });
});
