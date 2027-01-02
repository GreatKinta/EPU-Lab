import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  App,
  Avatar,
  Badge,
  Button,
  Card,
  Descriptions,
  Drawer,
  Empty,
  Form,
  Image,
  Input,
  Modal,
  Select,
  Space,
  Spin,
  Switch,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import {
  CodeOutlined,
  DownloadOutlined,
  EyeOutlined,
  FileImageOutlined,
  KeyOutlined,
  LockOutlined,
  PaperClipOutlined,
  PlusOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  SendOutlined,
  StopOutlined,
  UnlockOutlined,
  VideoCameraOutlined,
} from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, date, json, request } from "../lib/api";
import {
  computeSafetyNumber,
  createIdentityKeyBundle,
  decryptMediaBytes,
  decryptMessageEnvelope,
  deriveConversationKey,
  encryptMessageAndMedia,
  unlockPrivateKeyVault,
  type DecryptedMessagePayload,
} from "../lib/e2eeCrypto";
import type {
  E2eeConversationItem,
  E2eeDirectoryUser,
  E2eeKeyStatusResponse,
  E2eeMessageItem,
  Page,
} from "../lib/types";
import { useAuth } from "./auth";

interface DecryptedMessageState {
  status: "decrypting" | "ready" | "error";
  payload?: DecryptedMessagePayload;
  mediaUrl?: string;
  mediaLoading?: boolean;
  error?: string;
}

const MAX_MEDIA_BYTES = 24 * 1024 * 1024; // 24 MiB plaintext (< 25 MiB encrypted limit)
const roleLabels: Record<string, string> = {
  admin: "Quản trị",
  staff: "Cán bộ Lab",
  student: "Sinh viên",
};
const roleColors: Record<string, string> = {
  admin: "volcano",
  staff: "geekblue",
  student: "green",
};

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(2)} MB`;
}

function classifyMediaKind(file: File): "image" | "video" | "file" {
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("video/")) return "video";
  return "file";
}

export default function SecureChatPage() {
  const { user } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();

  // Private key stays strictly in component RAM (never localStorage/sessionStorage/cookie)
  const [privateKey, setPrivateKey] = useState<CryptoKey | null>(null);
  const [myFingerprint, setMyFingerprint] = useState<string>("");
  const [vaultBusy, setVaultBusy] = useState(false);

  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [inspectorMode, setInspectorMode] = useState(false);
  const [inspectedMsg, setInspectedMsg] = useState<E2eeMessageItem | null>(
    null,
  );
  const [safetyModalOpen, setSafetyModalOpen] = useState(false);
  const [safetyNumber, setSafetyNumber] = useState<string>("");

  // New conversation directory modal
  const [dirOpen, setDirOpen] = useState(false);
  const [dirSearch, setDirSearch] = useState("");
  const [dirRole, setDirRole] = useState<string>("");
  const [dirPage, setDirPage] = useState(1);

  // Composer state
  const [draftText, setDraftText] = useState("");
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messageEndRef = useRef<HTMLDivElement | null>(null);

  // Quick Webcam E2EE Video Recorder state
  const [recordOpen, setRecordOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);

  // Decryption cache keyed by message ID
  const [decryptedMap, setDecryptedMap] = useState<
    Record<string, DecryptedMessageState>
  >({});
  const objectUrlsRef = useRef<Set<string>>(new Set());
  const convKeyCacheRef = useRef<Map<string, CryptoKey>>(new Map());
  const inFlightMsgIdsRef = useRef<Set<string>>(new Set());
  const vaultEpochRef = useRef<number>(0);

  const revokeAllObjectUrls = useCallback(() => {
    for (const url of objectUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    objectUrlsRef.current.clear();
  }, []);

  // Wipe RAM keys & blob URLs on unmount or user change
  useEffect(() => {
    return () => {
      vaultEpochRef.current += 1;
      revokeAllObjectUrls();
      convKeyCacheRef.current.clear();
    };
  }, [revokeAllObjectUrls]);

  useEffect(() => {
    vaultEpochRef.current += 1;
    setPrivateKey(null);
    setMyFingerprint("");
    setSelectedConvId(null);
    setDecryptedMap({});
    convKeyCacheRef.current.clear();
    inFlightMsgIdsRef.current.clear();
    revokeAllObjectUrls();
  }, [user?.id, revokeAllObjectUrls]);

  const keyStatusQuery = useQuery({
    queryKey: ["e2ee-key-me"],
    queryFn: () => api<E2eeKeyStatusResponse>("/e2ee/keys/me"),
  });

  const conversationsQuery = useQuery({
    queryKey: ["e2ee-conversations"],
    queryFn: () =>
      api<{ items: E2eeConversationItem[] }>("/e2ee/conversations"),
    enabled: Boolean(privateKey),
    refetchInterval: 5000,
  });

  const activeConversation = useMemo(() => {
    const list = conversationsQuery.data?.items || [];
    if (!selectedConvId) return list[0] || null;
    return list.find((c) => c.id === selectedConvId) || list[0] || null;
  }, [conversationsQuery.data, selectedConvId]);

  useEffect(() => {
    if (!selectedConvId && activeConversation) {
      setSelectedConvId(activeConversation.id);
    }
  }, [activeConversation, selectedConvId]);

  const messagesQuery = useQuery({
    queryKey: ["e2ee-messages", activeConversation?.id],
    queryFn: () =>
      api<{ conversation_id: string; items: E2eeMessageItem[] }>(
        `/e2ee/conversations/${activeConversation!.id}/messages?limit=100`,
      ),
    enabled: Boolean(privateKey && activeConversation?.id),
    refetchInterval: 4000,
  });

  const directoryQuery = useQuery({
    queryKey: ["e2ee-directory", dirSearch, dirRole, dirPage],
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(dirPage),
        page_size: "12",
        only_e2ee: "true",
      });
      if (dirSearch.trim()) params.set("q", dirSearch.trim());
      if (dirRole) params.set("role", dirRole);
      return api<Page<E2eeDirectoryUser>>(
        `/e2ee/directory?${params.toString()}`,
      );
    },
    enabled: dirOpen && Boolean(privateKey),
  });

  const getConversationKey = useCallback(
    async (conv: E2eeConversationItem): Promise<CryptoKey> => {
      if (!privateKey || !user || !conv.peer?.public_key_jwk) {
        throw new Error("Thiếu khóa công khai của người đối thoại");
      }
      const cacheKey = `${conv.id}:${conv.peer.key_fingerprint || ""}`;
      const cached = convKeyCacheRef.current.get(cacheKey);
      if (cached) return cached;
      const derived = await deriveConversationKey(
        privateKey,
        conv.peer.public_key_jwk,
        conv.id,
        user.id,
        conv.peer.id,
      );
      convKeyCacheRef.current.set(cacheKey, derived);
      return derived;
    },
    [privateKey, user],
  );

  // Compute Safety Number whenever conversation or safety modal opens
  useEffect(() => {
    if (
      !safetyModalOpen ||
      !myFingerprint ||
      !activeConversation?.peer?.key_fingerprint
    ) {
      return;
    }
    let active = true;
    computeSafetyNumber(myFingerprint, activeConversation.peer.key_fingerprint)
      .then((num) => {
        if (active) setSafetyNumber(num);
      })
      .catch(() => {
        if (active) setSafetyNumber("");
      });
    return () => {
      active = false;
    };
  }, [safetyModalOpen, myFingerprint, activeConversation]);

  // Decrypt incoming messages + encrypted media blobs locally in browser RAM
  useEffect(() => {
    const items = messagesQuery.data?.items || [];
    if (!privateKey || !activeConversation || items.length === 0) return;
    const epoch = vaultEpochRef.current;

    async function decryptBatch() {
      let convKey: CryptoKey;
      try {
        convKey = await getConversationKey(activeConversation!);
      } catch (err) {
        if (vaultEpochRef.current === epoch) {
          message.error((err as Error).message);
        }
        return;
      }

      for (const msg of items) {
        if (vaultEpochRef.current !== epoch) return;
        if (inFlightMsgIdsRef.current.has(msg.id)) continue;
        inFlightMsgIdsRef.current.add(msg.id);

        setDecryptedMap((prev) =>
          prev[msg.id]?.status === "ready"
            ? prev
            : { ...prev, [msg.id]: { status: "decrypting" } },
        );

        try {
          const { payload, dekKey } = await decryptMessageEnvelope({
            conversationKey: convKey,
            conversationId: msg.conversation_id,
            senderId: msg.sender_id,
            recipientId: msg.recipient_id,
            ciphertext_b64: msg.ciphertext_b64,
            msg_iv: msg.msg_iv,
            wrapped_key_b64: msg.wrapped_key_b64,
            wrap_iv: msg.wrap_iv,
          });

          if (vaultEpochRef.current !== epoch) return;
          setDecryptedMap((prev) => ({
            ...prev,
            [msg.id]: {
              status: "ready",
              payload,
              mediaLoading: Boolean(msg.media_id && payload.attachment),
            },
          }));

          // Fetch & decrypt binary image/video ciphertext from /api/v1/e2ee/media/{id}
          if (msg.media_id && payload.attachment) {
            try {
              const res = await request(`/e2ee/media/${msg.media_id}`);
              const encryptedBytes = new Uint8Array(await res.arrayBuffer());
              const plainBytes = await decryptMediaBytes({
                encryptedBytes,
                dekKey,
                mediaIv: payload.attachment.media_iv,
                expectedSha256: payload.attachment.media_sha256,
                conversationId: msg.conversation_id,
                senderId: msg.sender_id,
                recipientId: msg.recipient_id,
              });
              const blob = new Blob([plainBytes], {
                type:
                  payload.attachment.mime_type || "application/octet-stream",
              });
              const url = URL.createObjectURL(blob);
              if (vaultEpochRef.current !== epoch) {
                URL.revokeObjectURL(url);
                return;
              }
              objectUrlsRef.current.add(url);
              setDecryptedMap((prev) => ({
                ...prev,
                [msg.id]: {
                  status: "ready",
                  payload,
                  mediaUrl: url,
                  mediaLoading: false,
                },
              }));
            } catch (mediaErr) {
              if (vaultEpochRef.current === epoch) {
                setDecryptedMap((prev) => ({
                  ...prev,
                  [msg.id]: {
                    status: "ready",
                    payload,
                    mediaLoading: false,
                    error: `Không thể giải mã tệp đính kèm: ${(mediaErr as Error).message}`,
                  },
                }));
              }
            }
          }
        } catch (err) {
          if (vaultEpochRef.current === epoch) {
            setDecryptedMap((prev) => ({
              ...prev,
              [msg.id]: {
                status: "error",
                error: `Giải mã thất bại (khóa đã xoay hoặc bản mã bị thay đổi): ${(err as Error).message}`,
              },
            }));
          }
        }
      }
    }

    void decryptBatch();
  }, [
    messagesQuery.data,
    privateKey,
    activeConversation,
    getConversationKey,
    message,
  ]);

  useEffect(() => {
    messageEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messagesQuery.data?.items?.length, activeConversation?.id]);

  // Setup brand-new E2EE Keypair & Zero-Knowledge Vault
  async function handleSetupVault(values: {
    passphrase: string;
    confirm: string;
  }) {
    setVaultBusy(true);
    try {
      const created = await createIdentityKeyBundle(values.passphrase);
      await api("/e2ee/keys/me", json("PUT", created.uploadPayload));
      setPrivateKey(created.privateKey);
      setMyFingerprint(created.keyFingerprint);
      await queryClient.invalidateQueries({ queryKey: ["e2ee-key-me"] });
      message.success(
        "Đã sinh cặp khóa ECDH P-256 và mã hóa két khóa bí mật thành công!",
      );
    } catch (err) {
      message.error((err as Error).message);
    } finally {
      setVaultBusy(false);
    }
  }

  // Unlock existing Zero-Knowledge Vault locally in browser RAM
  async function handleUnlockVault(values: { passphrase: string }) {
    const bundle = keyStatusQuery.data?.bundle;
    if (!bundle) return;
    setVaultBusy(true);
    try {
      const unlocked = await unlockPrivateKeyVault(bundle, values.passphrase);
      setPrivateKey(unlocked);
      setMyFingerprint(bundle.key_fingerprint);
      message.success("Đã mở khóa két E2EE trên RAM trình duyệt");
    } catch (err) {
      message.error((err as Error).message);
    } finally {
      setVaultBusy(false);
    }
  }

  function handleLockVault() {
    vaultEpochRef.current += 1;
    setPrivateKey(null);
    setDecryptedMap({});
    convKeyCacheRef.current.clear();
    inFlightMsgIdsRef.current.clear();
    revokeAllObjectUrls();
    setInspectedMsg(null);
    message.info("Đã khóa két E2EE và xóa toàn bộ khóa bí mật khỏi RAM");
  }

  async function handleStartConversation(peer: E2eeDirectoryUser) {
    try {
      const conv = await api<E2eeConversationItem>(
        "/e2ee/conversations",
        json("POST", { peer_user_id: peer.id }),
      );
      setDirOpen(false);
      setSelectedConvId(conv.id);
      await queryClient.invalidateQueries({ queryKey: ["e2ee-conversations"] });
    } catch (err) {
      message.error((err as Error).message);
    }
  }

  function handleFilePicked(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_MEDIA_BYTES) {
      message.error("Tệp vượt quá giới hạn 24 MB trước khi mã hóa E2EE.");
      return;
    }
    setPendingFile(file);
  }

  async function handleSend() {
    if (!activeConversation?.peer || !user || !privateKey) return;
    const text = draftText.trim();
    if (!text && !pendingFile) return;

    setSending(true);
    try {
      const convKey = await getConversationKey(activeConversation);
      let mediaInput: {
        bytes: Uint8Array;
        fileName: string;
        mimeType: string;
      } | null = null;
      let mediaKind: "none" | "image" | "video" | "file" = "none";

      if (pendingFile) {
        const bytes = new Uint8Array(await pendingFile.arrayBuffer());
        mediaKind = classifyMediaKind(pendingFile);
        mediaInput = {
          bytes,
          fileName: pendingFile.name,
          mimeType: pendingFile.type || "application/octet-stream",
        };
      }

      const encrypted = await encryptMessageAndMedia({
        conversationKey: convKey,
        conversationId: activeConversation.id,
        senderId: user.id,
        recipientId: activeConversation.peer.id,
        text,
        media: mediaInput,
      });

      let uploadedMediaId: string | null = null;
      if (encrypted.encrypted_media_bytes && mediaKind !== "none") {
        const form = new FormData();
        form.append("conversation_id", activeConversation.id);
        form.append("media_kind", mediaKind);
        // Send ONLY opaque encrypted bytes with anonymized filename (server never sees original filename!)
        const cipherBlob = new Blob([encrypted.encrypted_media_bytes], {
          type: "application/octet-stream",
        });
        form.append("file", cipherBlob, "ciphertext.enc");
        const uploaded = await api<{ id: string }>("/e2ee/media", {
          method: "POST",
          body: form,
        });
        uploadedMediaId = uploaded.id;
      }

      await api(
        `/e2ee/conversations/${activeConversation.id}/messages`,
        json("POST", {
          ciphertext_b64: encrypted.ciphertext_b64,
          msg_iv: encrypted.msg_iv,
          wrapped_key_b64: encrypted.wrapped_key_b64,
          wrap_iv: encrypted.wrap_iv,
          algorithm: "ECDH-P256-HKDF-AES256GCM",
          media_id: uploadedMediaId,
          media_kind: mediaKind,
          sender_key_fingerprint: myFingerprint,
          recipient_key_fingerprint:
            activeConversation.peer.key_fingerprint || myFingerprint,
        }),
      );

      setDraftText("");
      setPendingFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["e2ee-messages", activeConversation.id],
        }),
        queryClient.invalidateQueries({ queryKey: ["e2ee-conversations"] }),
      ]);
    } catch (err) {
      message.error((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  // Webcam quick video recording helpers
  const stopCameraStream = useCallback(() => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    setRecording(false);
  }, []);

  async function openWebcamRecorder() {
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      message.warning(
        "Trình duyệt không hỗ trợ quay video trực tiếp. Bạn có thể bấm biểu tượng kẹp giấy để chọn tệp MP4/WebM từ máy.",
      );
      return;
    }
    setRecordOpen(true);
    setRecordSeconds(0);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 360 },
        audio: true,
      });
      mediaStreamRef.current = stream;
      if (videoPreviewRef.current) {
        videoPreviewRef.current.srcObject = stream;
      }
    } catch {
      try {
        const videoOnly = await navigator.mediaDevices.getUserMedia({
          video: { width: 640, height: 360 },
        });
        mediaStreamRef.current = videoOnly;
        if (videoPreviewRef.current) {
          videoPreviewRef.current.srcObject = videoOnly;
        }
      } catch {
        message.error("Không thể truy cập camera/micro trên thiết bị này.");
        setRecordOpen(false);
      }
    }
  }

  function startRecording() {
    if (!mediaStreamRef.current) return;
    recordedChunksRef.current = [];
    const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp8")
      ? "video/webm;codecs=vp8"
      : "video/webm";
    const rec = new MediaRecorder(mediaStreamRef.current, { mimeType });
    rec.ondataavailable = (ev) => {
      if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
    };
    rec.onstop = () => {
      const blob = new Blob(recordedChunksRef.current, { type: "video/webm" });
      if (blob.size > 0) {
        const file = new File(
          [blob],
          `video_e2ee_${new Date().toISOString().slice(11, 19).replace(/:/g, "")}.webm`,
          { type: "video/webm" },
        );
        handleFilePicked(file);
        message.success(
          `Đã ghi clip (${formatBytes(file.size)}) — sẵn sàng mã hóa E2EE và gửi!`,
        );
      }
    };
    recorderRef.current = rec;
    rec.start();
    setRecording(true);
    setRecordSeconds(0);
    recordTimerRef.current = window.setInterval(() => {
      setRecordSeconds((s) => {
        if (s >= 14) {
          stopCameraStream();
          setRecordOpen(false);
          return 15;
        }
        return s + 1;
      });
    }, 1000);
  }

  function finishRecording() {
    stopCameraStream();
    setRecordOpen(false);
  }

  if (keyStatusQuery.isLoading) {
    return (
      <div className="page-loading">
        <Spin size="large" />
      </div>
    );
  }

  const configured = Boolean(keyStatusQuery.data?.configured);

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">HỘP THƯ　 /　 CHAT RIÊNG</span>
          <h1>Nhắn tin bảo mật đầu-cuối</h1>
          <p className="muted">
            Tin nhắn và tệp trong cuộc trò chuyện riêng được mã hóa tại trình
            duyệt. Phiếu hỗ trợ dùng kênh riêng cho phòng Lab.
          </p>
        </div>
        {privateKey && (
          <Space wrap>
            <Tooltip title="Bật để hiển thị trực tiếp bản mã DB đi kèm từng tin nhắn">
              <Space
                style={{
                  background: "#fff",
                  border: "1px solid #e1e7dd",
                  borderRadius: 8,
                  padding: "6px 12px",
                }}
              >
                <CodeOutlined style={{ color: "#2c5142" }} />
                <span style={{ fontSize: 12 }}>Soi bản mã DB</span>
                <Switch
                  size="small"
                  checked={inspectorMode}
                  onChange={setInspectorMode}
                />
              </Space>
            </Tooltip>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => setDirOpen(true)}
            >
              Trò chuyện mới
            </Button>
            <Button danger icon={<LockOutlined />} onClick={handleLockVault}>
              Khóa két E2EE
            </Button>
          </Space>
        )}
      </div>

      {!privateKey ? (
        <Card className="e2ee-vault-card">
          <Space direction="vertical" size="middle" style={{ width: "100%" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <div className="e2ee-vault-icon">
                <KeyOutlined />
              </div>
              <div>
                <Typography.Title level={4} style={{ margin: 0 }}>
                  {configured
                    ? "Mở khóa két bảo mật E2EE"
                    : "Khởi tạo cặp khóa mã hóa đầu-cuối (E2EE)"}
                </Typography.Title>
                <span className="muted">
                  {configured
                    ? "Nhập khẩu lệnh E2EE để giải mã khóa bí mật ECDH P-256 vào RAM trình duyệt."
                    : "Trình duyệt sẽ sinh cặp khóa ECDH P-256 và mã hóa khóa bí mật bằng PBKDF2-SHA256 (310.000 vòng) trước khi sao lưu két lên máy chủ."}
                </span>
              </div>
            </div>

            <Alert
              type="info"
              showIcon
              icon={<SafetyCertificateOutlined />}
              message="Nguyên tắc Zero-Knowledge (Điều 12 Luật 91/2025/QH15)"
              description={
                configured
                  ? "Khẩu lệnh E2EE KHÔNG BAO GIỜ được gửi lên máy chủ. Với các tài khoản giả lập trong môi trường demo, khẩu lệnh mặc định là EpuE2ee@2026."
                  : "Đặt khẩu lệnh E2EE riêng biệt (tối thiểu 6 ký tự). Máy chủ chỉ nhận khóa công khai và bản mã két khóa nên kể cả Admin cũng không thể mở khóa hộ."
              }
            />

            {configured ? (
              <Form
                layout="vertical"
                onFinish={handleUnlockVault}
                requiredMark={false}
              >
                <Form.Item
                  name="passphrase"
                  label="Khẩu lệnh mở két E2EE"
                  rules={[{ required: true, message: "Nhập khẩu lệnh E2EE" }]}
                >
                  <Input.Password
                    size="large"
                    autoComplete="off"
                    placeholder="Nhập khẩu lệnh E2EE (VD demo: EpuE2ee@2026)"
                  />
                </Form.Item>
                <Button
                  type="primary"
                  size="large"
                  htmlType="submit"
                  icon={<UnlockOutlined />}
                  loading={vaultBusy}
                  block
                >
                  Giải mã khóa vào RAM &amp; Mở hộp thư
                </Button>
              </Form>
            ) : (
              <Form
                layout="vertical"
                onFinish={handleSetupVault}
                requiredMark={false}
              >
                <Form.Item
                  name="passphrase"
                  label="Đặt khẩu lệnh E2EE riêng biệt (tối thiểu 6 ký tự)"
                  rules={[
                    { required: true, message: "Nhập khẩu lệnh E2EE" },
                    { min: 6, message: "Khẩu lệnh cần tối thiểu 6 ký tự" },
                  ]}
                >
                  <Input.Password
                    size="large"
                    autoComplete="new-password"
                    placeholder="VD: KhoaRiengCuaToi@2026"
                  />
                </Form.Item>
                <Form.Item
                  name="confirm"
                  label="Xác nhận khẩu lệnh E2EE"
                  dependencies={["passphrase"]}
                  rules={[
                    { required: true, message: "Nhập lại khẩu lệnh" },
                    ({ getFieldValue }) => ({
                      validator(_, value) {
                        if (!value || getFieldValue("passphrase") === value) {
                          return Promise.resolve();
                        }
                        return Promise.reject(
                          new Error("Khẩu lệnh xác nhận không khớp"),
                        );
                      },
                    }),
                  ]}
                >
                  <Input.Password size="large" autoComplete="new-password" />
                </Form.Item>
                <Button
                  type="primary"
                  size="large"
                  htmlType="submit"
                  icon={<SafetyCertificateOutlined />}
                  loading={vaultBusy}
                  block
                >
                  Sinh khóa ECDH P-256 &amp; Kích hoạt E2EE
                </Button>
              </Form>
            )}
          </Space>
        </Card>
      ) : (
        <div className="e2ee-shell">
          {/* Left sidebar: conversation list */}
          <aside className="e2ee-sidebar">
            <div className="e2ee-sidebar-head">
              <div>
                <strong>Hội thoại mã hóa</strong>
                <div className="muted" style={{ fontSize: 11 }}>
                  Key FP:{" "}
                  <span className="mono">{myFingerprint.slice(0, 12)}…</span>
                </div>
              </div>
              <Button
                size="small"
                icon={<PlusOutlined />}
                onClick={() => setDirOpen(true)}
              >
                Mới
              </Button>
            </div>
            <div className="e2ee-conv-list">
              {conversationsQuery.isLoading ? (
                <div style={{ padding: 32, textAlign: "center" }}>
                  <Spin />
                </div>
              ) : (conversationsQuery.data?.items?.length ?? 0) === 0 ? (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="Chưa có hội thoại nào"
                  style={{ padding: "32px 12px" }}
                >
                  <Button
                    type="primary"
                    size="small"
                    onClick={() => setDirOpen(true)}
                  >
                    Tìm trong 360+ tài khoản
                  </Button>
                </Empty>
              ) : (
                conversationsQuery.data!.items.map((conv) => {
                  const selected = activeConversation?.id === conv.id;
                  const peer = conv.peer;
                  return (
                    <button
                      key={conv.id}
                      type="button"
                      className={`e2ee-conv-item ${selected ? "active" : ""}`}
                      onClick={() => setSelectedConvId(conv.id)}
                    >
                      <Avatar
                        style={{
                          background: selected ? "#1b4332" : "#e9eee5",
                          color: selected ? "#fff" : "#2c5142",
                          flexShrink: 0,
                        }}
                      >
                        {peer?.full_name.split(" ").at(-1)?.slice(0, 1) || "?"}
                      </Avatar>
                      <div className="e2ee-conv-meta">
                        <div className="e2ee-conv-top">
                          <strong>{peer?.full_name || "Người dùng"}</strong>
                          <Badge
                            count={conv.message_count}
                            color="#2c5142"
                            overflowCount={99}
                          />
                        </div>
                        <div className="e2ee-conv-sub">
                          <span>
                            {peer?.student_code ||
                              roleLabels[peer?.role || "student"]}
                          </span>
                          <span>
                            <LockOutlined />{" "}
                            {conv.last_message?.media_kind === "video"
                              ? "Video mã hóa"
                              : conv.last_message?.media_kind === "image"
                                ? "Ảnh mã hóa"
                                : "AES-256-GCM"}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Right main panel: messages + media + composer */}
          <section className="e2ee-main">
            {!activeConversation?.peer ? (
              <div className="e2ee-empty-main">
                <Empty description="Chọn một hội thoại bên trái hoặc tìm người dùng để bắt đầu trò chuyện mã hóa đầu-cuối." />
              </div>
            ) : (
              <>
                <header className="e2ee-chat-head">
                  <div
                    style={{ display: "flex", alignItems: "center", gap: 12 }}
                  >
                    <Avatar
                      size={40}
                      style={{ background: "#1b4332", color: "#fff" }}
                    >
                      {activeConversation.peer.full_name
                        .split(" ")
                        .at(-1)
                        ?.slice(0, 1)}
                    </Avatar>
                    <div>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                        }}
                      >
                        <strong>{activeConversation.peer.full_name}</strong>
                        <Tag color={roleColors[activeConversation.peer.role]}>
                          {roleLabels[activeConversation.peer.role]}
                        </Tag>
                        <Tag color="green" icon={<LockOutlined />}>
                          E2EE Active
                        </Tag>
                      </div>
                      <div className="muted" style={{ fontSize: 11 }}>
                        {activeConversation.peer.student_code
                          ? `MSV: ${activeConversation.peer.student_code} · `
                          : ""}
                        {activeConversation.peer.email}
                      </div>
                    </div>
                  </div>
                  <Space>
                    <Button
                      size="small"
                      icon={<SafetyCertificateOutlined />}
                      onClick={() => setSafetyModalOpen(true)}
                    >
                      Mã an toàn (MITM)
                    </Button>
                  </Space>
                </header>

                <div className="e2ee-messages">
                  {messagesQuery.isLoading ? (
                    <div style={{ padding: 48, textAlign: "center" }}>
                      <Spin />
                    </div>
                  ) : (messagesQuery.data?.items?.length ?? 0) === 0 ? (
                    <Empty
                      image={Empty.PRESENTED_IMAGE_SIMPLE}
                      description="Gửi tin nhắn, ảnh hoặc video đầu tiên — toàn bộ được mã hóa AES-256-GCM tại trình duyệt."
                    />
                  ) : (
                    messagesQuery.data!.items.map((msg) => {
                      const isMine = msg.sender_id === user?.id;
                      const dec = decryptedMap[msg.id];
                      const payload = dec?.payload;
                      return (
                        <div
                          key={msg.id}
                          className={`e2ee-row ${isMine ? "mine" : "theirs"}`}
                        >
                          <div
                            className={`e2ee-bubble ${isMine ? "mine" : "theirs"}`}
                          >
                            {!dec || dec.status === "decrypting" ? (
                              <span className="muted">
                                <Spin size="small" /> Đang giải mã AES-256-GCM…
                              </span>
                            ) : dec.status === "error" ? (
                              <Alert
                                type="error"
                                showIcon
                                message={dec.error}
                                style={{ marginBottom: 0 }}
                              />
                            ) : (
                              <>
                                {payload?.text && (
                                  <div className="e2ee-text">
                                    {payload.text}
                                  </div>
                                )}

                                {msg.media_id && payload?.attachment && (
                                  <div className="e2ee-media-box">
                                    {dec.mediaLoading ? (
                                      <div className="e2ee-media-loading">
                                        <Spin size="small" /> Đang tải &amp;
                                        giải mã{" "}
                                        {msg.media_kind === "video"
                                          ? "video"
                                          : "ảnh"}
                                        …
                                      </div>
                                    ) : dec.mediaUrl &&
                                      msg.media_kind === "image" ? (
                                      <Image
                                        src={dec.mediaUrl}
                                        alt={payload.attachment.file_name}
                                        className="e2ee-img-preview"
                                      />
                                    ) : dec.mediaUrl &&
                                      msg.media_kind === "video" ? (
                                      <video
                                        controls
                                        playsInline
                                        src={dec.mediaUrl}
                                        className="e2ee-video-preview"
                                      />
                                    ) : dec.error ? (
                                      <Alert
                                        type="warning"
                                        message={dec.error}
                                      />
                                    ) : null}

                                    <div className="e2ee-media-caption">
                                      <span>
                                        {msg.media_kind === "video" ? (
                                          <VideoCameraOutlined />
                                        ) : (
                                          <FileImageOutlined />
                                        )}{" "}
                                        {payload.attachment.file_name} (
                                        {formatBytes(payload.attachment.size)})
                                      </span>
                                      {dec.mediaUrl && (
                                        <a
                                          href={dec.mediaUrl}
                                          download={
                                            payload.attachment.file_name
                                          }
                                          style={{ color: "inherit" }}
                                        >
                                          <DownloadOutlined /> Tải bản rõ
                                        </a>
                                      )}
                                    </div>
                                  </div>
                                )}

                                {inspectorMode && (
                                  <div className="e2ee-inline-cipher">
                                    <div>
                                      <b>DB ciphertext:</b>{" "}
                                      <code>
                                        {msg.ciphertext_b64.slice(0, 48)}…
                                      </code>
                                    </div>
                                    <div>
                                      <b>IV:</b> <code>{msg.msg_iv}</code>
                                      {msg.media_meta && (
                                        <>
                                          {" "}
                                          · <b>Disk:</b>{" "}
                                          <code>
                                            e2ee/{msg.media_meta.storage_name}
                                          </code>
                                        </>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </>
                            )}

                            <div className="e2ee-bubble-foot">
                              <span>
                                <LockOutlined /> {date(msg.created_at)}
                              </span>
                              <button
                                type="button"
                                className="e2ee-inspect-btn"
                                onClick={() => setInspectedMsg(msg)}
                              >
                                <EyeOutlined /> Soi bản mã DB
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={messageEndRef} />
                </div>

                {/* Composer */}
                <div className="e2ee-composer">
                  {pendingFile && (
                    <div className="e2ee-pending-file">
                      <Tag
                        color="green"
                        closable
                        onClose={() => {
                          setPendingFile(null);
                          if (fileInputRef.current)
                            fileInputRef.current.value = "";
                        }}
                      >
                        {pendingFile.type.startsWith("video/") ? (
                          <VideoCameraOutlined />
                        ) : (
                          <FileImageOutlined />
                        )}{" "}
                        Sẽ mã hóa E2EE: {pendingFile.name} (
                        {formatBytes(pendingFile.size)})
                      </Tag>
                    </div>
                  )}
                  <div className="e2ee-composer-row">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,video/mp4,video/webm"
                      style={{ display: "none" }}
                      onChange={(e) => handleFilePicked(e.target.files?.[0])}
                    />
                    <Tooltip title="Đính kèm ảnh (PNG/JPG/WebP) hoặc video (MP4/WebM ≤ 24 MB)">
                      <Button
                        icon={<PaperClipOutlined />}
                        onClick={() => fileInputRef.current?.click()}
                        disabled={sending}
                      />
                    </Tooltip>
                    <Tooltip title="Quay video ngắn bằng Webcam (mã hóa E2EE trước khi gửi)">
                      <Button
                        icon={<VideoCameraOutlined />}
                        onClick={() => void openWebcamRecorder()}
                        disabled={sending}
                      />
                    </Tooltip>
                    <Input.TextArea
                      autoSize={{ minRows: 1, maxRows: 4 }}
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      placeholder="Nhập tin nhắn bảo mật E2EE… (Enter để gửi, Shift+Enter xuống dòng)"
                      onPressEnter={(e) => {
                        if (!e.shiftKey) {
                          e.preventDefault();
                          void handleSend();
                        }
                      }}
                      disabled={sending}
                    />
                    <Button
                      type="primary"
                      icon={<SendOutlined />}
                      loading={sending}
                      onClick={() => void handleSend()}
                      disabled={!draftText.trim() && !pendingFile}
                    >
                      Gửi mã hóa
                    </Button>
                  </div>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* Directory modal: search across 360+ university users */}
      <Modal
        title="Bắt đầu hội thoại E2EE mới (Danh bạ hệ thống)"
        open={dirOpen}
        onCancel={() => setDirOpen(false)}
        footer={null}
        width={640}
      >
        <Space style={{ width: "100%", marginBottom: 14 }} wrap>
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder="Tìm theo họ tên, MSV hoặc email…"
            style={{ width: 320 }}
            value={dirSearch}
            onChange={(e) => {
              setDirSearch(e.target.value);
              setDirPage(1);
            }}
          />
          <Select
            style={{ width: 160 }}
            value={dirRole}
            onChange={(v) => {
              setDirRole(v);
              setDirPage(1);
            }}
            options={[
              { label: "Mọi vai trò", value: "" },
              { label: "Sinh viên", value: "student" },
              { label: "Cán bộ Lab", value: "staff" },
              { label: "Quản trị", value: "admin" },
            ]}
          />
          <Tag color="green">
            {directoryQuery.data?.total ?? 0} tài khoản sẵn sàng E2EE
          </Tag>
        </Space>

        {directoryQuery.isLoading ? (
          <div style={{ textAlign: "center", padding: 32 }}>
            <Spin />
          </div>
        ) : (
          <div className="e2ee-dir-list">
            {(directoryQuery.data?.items || []).map((person) => (
              <div key={person.id} className="e2ee-dir-row">
                <div>
                  <Space size={6}>
                    <strong>{person.full_name}</strong>
                    <Tag color={roleColors[person.role]}>
                      {roleLabels[person.role]}
                    </Tag>
                  </Space>
                  <div className="muted" style={{ fontSize: 12 }}>
                    {person.student_code
                      ? `MSV: ${person.student_code} · `
                      : ""}
                    {person.email}
                  </div>
                </div>
                <Button
                  type="primary"
                  size="small"
                  icon={<LockOutlined />}
                  onClick={() => void handleStartConversation(person)}
                >
                  Nhắn E2EE
                </Button>
              </div>
            ))}
            {(directoryQuery.data?.total ?? 0) > 12 && (
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  marginTop: 12,
                }}
              >
                <Button
                  size="small"
                  disabled={dirPage <= 1}
                  onClick={() => setDirPage((p) => p - 1)}
                >
                  Trang trước
                </Button>
                <span className="muted">
                  Trang {dirPage} /{" "}
                  {Math.ceil((directoryQuery.data?.total || 1) / 12)}
                </span>
                <Button
                  size="small"
                  disabled={dirPage * 12 >= (directoryQuery.data?.total || 0)}
                  onClick={() => setDirPage((p) => p + 1)}
                >
                  Trang sau
                </Button>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Safety Number MITM verification modal */}
      <Modal
        title="Xác minh Mã an toàn Đầu-Cuối (Chống tấn công MITM)"
        open={safetyModalOpen}
        onCancel={() => setSafetyModalOpen(false)}
        footer={
          <Button type="primary" onClick={() => setSafetyModalOpen(false)}>
            Đã hiểu
          </Button>
        }
      >
        <Alert
          type="success"
          showIcon
          message="Khóa chia sẻ được dẫn xuất cục bộ bằng ECDH P-256 + HKDF-SHA256"
          description="Đối chiếu 60 chữ số dưới đây với người đối thoại qua kênh ngoài. Nếu trùng khớp, kênh trò chuyện đảm bảo không bị nghe lén hay tráo khóa ở máy chủ trung gian."
        />
        <div className="e2ee-safety-grid">{safetyNumber || "Đang tính…"}</div>
        <Descriptions column={1} size="small" bordered>
          <Descriptions.Item label="Dấu vân tay khóa của bạn">
            <Typography.Text code copyable style={{ fontSize: 11 }}>
              {myFingerprint}
            </Typography.Text>
          </Descriptions.Item>
          <Descriptions.Item
            label={`Khóa của ${activeConversation?.peer?.full_name || "đối phương"}`}
          >
            <Typography.Text code copyable style={{ fontSize: 11 }}>
              {activeConversation?.peer?.key_fingerprint || "—"}
            </Typography.Text>
          </Descriptions.Item>
        </Descriptions>
      </Modal>

      {/* Side-by-side DB Ciphertext Inspector Drawer for live defense demos */}
      <Drawer
        title="Kiểm chứng Zero-Knowledge: Đầu-cuối vs Dữ liệu trong PostgreSQL"
        open={Boolean(inspectedMsg)}
        onClose={() => setInspectedMsg(null)}
        width={620}
      >
        {inspectedMsg && (
          <Space direction="vertical" size="middle" style={{ width: "100%" }}>
            <Alert
              type="success"
              showIcon
              icon={<SafetyCertificateOutlined />}
              message="Chứng minh chống Admin đọc lén (Insider Threat)"
              description="Trình duyệt giải mã cục bộ bằng Private Key trên RAM. Bất kỳ ai (kể cả Admin DB chạy SELECT * FROM e2ee_messages hay mở tệp trên ổ đĩa) chỉ thấy bản mã AES-256-GCM dưới đây."
            />

            <Card
              size="small"
              title="1. Nội dung 2 người dùng đầu-cuối xem được (RAM trình duyệt)"
            >
              <Descriptions column={1} size="small">
                <Descriptions.Item label="Văn bản giải mã">
                  {decryptedMap[inspectedMsg.id]?.payload?.text ||
                    "(Không có văn bản)"}
                </Descriptions.Item>
                {decryptedMap[inspectedMsg.id]?.payload?.attachment && (
                  <>
                    <Descriptions.Item label="Tên tệp gốc (được mã hóa kín)">
                      {
                        decryptedMap[inspectedMsg.id]?.payload?.attachment
                          ?.file_name
                      }
                    </Descriptions.Item>
                    <Descriptions.Item label="MIME / Dung lượng gốc">
                      {
                        decryptedMap[inspectedMsg.id]?.payload?.attachment
                          ?.mime_type
                      }{" "}
                      ·{" "}
                      {formatBytes(
                        decryptedMap[inspectedMsg.id]?.payload?.attachment
                          ?.size || 0,
                      )}
                    </Descriptions.Item>
                  </>
                )}
              </Descriptions>
            </Card>

            <Card
              size="small"
              title="2. Dữ liệu thật lưu trong PostgreSQL & Ổ đĩa (Admin SELECT * FROM thấy)"
            >
              <Descriptions column={1} size="small" bordered>
                <Descriptions.Item label="Thuật toán">
                  <Tag color="blue">{inspectedMsg.algorithm}</Tag>
                </Descriptions.Item>
                <Descriptions.Item label="ciphertext_b64 (AES-256-GCM)">
                  <Typography.Paragraph
                    code
                    copyable
                    style={{ margin: 0, fontSize: 11, wordBreak: "break-all" }}
                  >
                    {inspectedMsg.ciphertext_b64}
                  </Typography.Paragraph>
                </Descriptions.Item>
                <Descriptions.Item label="msg_iv (12B Nonce)">
                  <Typography.Text code>{inspectedMsg.msg_iv}</Typography.Text>
                </Descriptions.Item>
                <Descriptions.Item label="wrapped_key_b64 (DEK 256-bit đã bọc)">
                  <Typography.Text
                    code
                    style={{ fontSize: 11, wordBreak: "break-all" }}
                  >
                    {inspectedMsg.wrapped_key_b64}
                  </Typography.Text>
                </Descriptions.Item>
                <Descriptions.Item label="wrap_iv (12B Nonce)">
                  <Typography.Text code>{inspectedMsg.wrap_iv}</Typography.Text>
                </Descriptions.Item>
                {inspectedMsg.media_meta && (
                  <>
                    <Descriptions.Item label="Tệp đĩa mã hóa (không header ảnh/video)">
                      <Typography.Text code>
                        /data/uploads/e2ee/
                        {inspectedMsg.media_meta.storage_name}
                      </Typography.Text>
                    </Descriptions.Item>
                    <Descriptions.Item label="SHA-256 bản mã nhị phân">
                      <Typography.Text code style={{ fontSize: 11 }}>
                        {inspectedMsg.media_meta.cipher_sha256}
                      </Typography.Text>
                    </Descriptions.Item>
                  </>
                )}
              </Descriptions>
            </Card>

            <Card size="small" title="3. Câu lệnh SQL kiểm chứng trực tiếp">
              <Typography.Paragraph
                code
                copyable
                style={{ margin: 0, fontSize: 11 }}
              >
                {`SELECT id, media_kind, left(ciphertext_b64, 60) AS ciphertext_preview, msg_iv FROM e2ee_messages WHERE id = '${inspectedMsg.id}';`}
              </Typography.Paragraph>
            </Card>
          </Space>
        )}
      </Drawer>

      {/* Webcam short video recorder modal */}
      <Modal
        title="Quay video ngắn & Mã hóa E2EE trực tiếp"
        open={recordOpen}
        onCancel={() => {
          stopCameraStream();
          setRecordOpen(false);
        }}
        footer={
          <Space>
            <Button
              onClick={() => {
                stopCameraStream();
                setRecordOpen(false);
              }}
            >
              Hủy
            </Button>
            {!recording ? (
              <Button
                type="primary"
                icon={<VideoCameraOutlined />}
                onClick={startRecording}
              >
                Bắt đầu quay (tối đa 15s)
              </Button>
            ) : (
              <Button
                danger
                type="primary"
                icon={<StopOutlined />}
                onClick={finishRecording}
              >
                Dừng &amp; Đính kèm ({recordSeconds}s)
              </Button>
            )}
          </Space>
        }
      >
        <video
          ref={videoPreviewRef}
          autoPlay
          muted
          playsInline
          style={{
            width: "100%",
            borderRadius: 10,
            background: "#101815",
            maxHeight: 300,
          }}
        />
        <p className="muted" style={{ marginTop: 8 }}>
          Video sau khi dừng quay sẽ được mã hóa AES-256-GCM ngay tại trình
          duyệt trước khi tải lên máy chủ.
        </p>
      </Modal>
    </>
  );
}
