import { useEffect, useRef, useState } from "react";
import {
  Alert,
  App,
  Button,
  Card,
  Checkbox,
  Input,
  Modal,
  Segmented,
  Select,
  Space,
  Tag,
  Typography,
} from "antd";
import {
  CameraOutlined,
  QrcodeOutlined,
  ScanOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import { api } from "../lib/api";
import type {
  EquipmentScanResult,
  ExistingEquipmentMatch,
} from "../lib/types";

export interface ScanApplyValues {
  name?: string;
  code?: string;
  product_type?: string;
  unit?: string;
  description?: string;
}

type ScanMode = "auto" | "barcode" | "ocr";

interface BrowserBarcodeDetector {
  detect: (
    source: HTMLVideoElement,
  ) => Promise<{ rawValue?: string; format?: string }[]>;
}

function friendlyEngineLabel(result: EquipmentScanResult): string {
  if (result.mode_used === "vision") {
    return result.detected_codes.length > 0
      ? "AI Vision + Mã vạch/QR"
      : "AI Vision nhận diện thiết bị";
  }
  if (result.mode_used === "barcode") return "Quét Mã vạch / QR";
  if (result.mode_used === "ocr") {
    return result.detected_codes.length > 0
      ? "OCR cục bộ + Mã vạch/QR"
      : "OCR cục bộ (EasyOCR)";
  }
  return "Quét dự phòng (Mã vạch/QR)";
}

export default function OcrAssistant({
  apply,
  onUseImage,
  onOpenExisting,
  triggerMode = "card",
  canCreate = true,
}: {
  apply?: (values: ScanApplyValues, file?: File | null) => void;
  onUseImage?: (file: File) => void;
  onOpenExisting?: (match: ExistingEquipmentMatch) => void;
  triggerMode?: "card" | "button";
  canCreate?: boolean;
}) {
  const { message } = App.useApp();
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<"upload" | "camera">("upload");
  const [scanMode, setScanMode] = useState<ScanMode>("auto");
  const [file, setFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState("");
  const [useAsPhoto, setUseAsPhoto] = useState(true);
  const [result, setResult] = useState<EquipmentScanResult | null>(null);
  const [loading, setLoading] = useState(false);

  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [productType, setProductType] = useState("");
  const [unit, setUnit] = useState("");
  const [description, setDescription] = useState("");

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState("");
  const [cameraReady, setCameraReady] = useState(false);
  const [liveCode, setLiveCode] = useState("");

  useEffect(() => {
    if (!file) {
      setImagePreview("");
      return;
    }
    const url = URL.createObjectURL(file);
    setImagePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function stopCamera() {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
    setLiveCode("");
  }

  useEffect(() => {
    if (!open || source !== "camera") {
      stopCamera();
      return;
    }
    let cancelled = false;
    let timer: number | undefined;

    async function startCamera() {
      setCameraError("");
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          "Trình duyệt không hỗ trợ truy cập Camera trực tiếp. Hãy chuyển sang tab Tải ảnh lên.",
        );
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
          audio: false,
        });
        if (cancelled) {
          for (const t of stream.getTracks()) t.stop();
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
          setCameraReady(true);
        }
        const DetectorCtor = (
          window as unknown as {
            BarcodeDetector?: new (opts?: {
              formats?: string[];
            }) => BrowserBarcodeDetector;
          }
        ).BarcodeDetector;
        if (DetectorCtor && videoRef.current) {
          const detector = new DetectorCtor();
          timer = window.setInterval(async () => {
            if (!videoRef.current || videoRef.current.readyState < 2) return;
            try {
              const found = await detector.detect(videoRef.current);
              if (!cancelled && found[0]?.rawValue) {
                setLiveCode(found[0].rawValue);
              }
            } catch {
              // Ignore transient frame decode errors
            }
          }, 650);
        }
      } catch {
        if (!cancelled) {
          setCameraError(
            "Không thể mở Camera (chưa cấp quyền hoặc máy không có webcam). Bạn có thể chuyển sang tab Tải ảnh lên.",
          );
        }
      }
    }

    startCamera();
    return () => {
      cancelled = true;
      if (timer) window.clearInterval(timer);
      stopCamera();
    };
  }, [open, source]);

  function resetAndOpen() {
    setOpen(true);
    setSource("upload");
    setScanMode("auto");
    setResult(null);
    setFile(null);
    setUseAsPhoto(true);
    setCameraError("");
    setName("");
    setCode("");
    setProductType("");
    setUnit("");
    setDescription("");
  }

  async function scan(targetFile?: File | null) {
    const activeFile = targetFile ?? file;
    if (!activeFile) return;
    setLoading(true);
    setResult(null);
    try {
      const body = new FormData();
      body.append("file", activeFile);
      const data = await api<EquipmentScanResult>(
        `/ai/scan/equipment?mode=${scanMode}`,
        { method: "POST", body },
      );
      setResult(data);
      setName(data.suggestions.name || "");
      setCode(data.suggestions.code_candidate || "");
      setProductType(data.suggestions.product_type || "");
      setUnit(data.suggestions.unit || "");
      setDescription(data.suggestions.description || "");
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function captureFromCamera() {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.9),
    );
    if (!blob) return;
    const captured = new File([blob], "camera-scan.jpg", {
      type: "image/jpeg",
    });
    setFile(captured);
    setSource("upload");
    await scan(captured);
  }

  function handleApply() {
    if (!apply) return;
    apply(
      {
        ...(name.trim() ? { name: name.trim() } : {}),
        ...(code.trim() ? { code: code.trim() } : {}),
        ...(productType.trim() ? { product_type: productType.trim() } : {}),
        ...(unit.trim() ? { unit: unit.trim() } : {}),
        ...(description.trim() ? { description: description.trim() } : {}),
      },
      useAsPhoto ? file : null,
    );
    if (useAsPhoto && file && onUseImage) {
      onUseImage(file);
    }
    setOpen(false);
    message.success(
      "Đã điền gợi ý vào biểu mẫu. Kiểm tra các trường rồi bấm Lưu thiết bị.",
    );
  }

  return (
    <>
      {triggerMode === "card" ? (
        <Card size="small" style={{ marginBottom: 24, background: "#f2f5ec" }}>
          <Space>
            <ScanOutlined />
            <div>
              <b>Quét ảnh sản phẩm AI &amp; Mã vạch / QR</b>
              <p className="muted" style={{ margin: 0 }}>
                Chụp thiết bị thật, tem nhãn hoặc mã vạch để AI gợi ý tên, mã,
                phân loại và thông số kỹ thuật.
              </p>
            </div>
          </Space>
          <Button
            style={{ marginTop: 12 }}
            block
            icon={<QrcodeOutlined />}
            onClick={resetAndOpen}
          >
            Quét ảnh thiết bị / Mã vạch
          </Button>
        </Card>
      ) : (
        <Button icon={<QrcodeOutlined />} onClick={resetAndOpen}>
          Quét mã / Ảnh
        </Button>
      )}

      <Modal
        title="Trợ lý Quét Ảnh Thiết Bị AI & Mã Vạch / QR"
        open={open}
        width={680}
        onCancel={() => {
          stopCamera();
          setOpen(false);
        }}
        footer={
          <Space wrap>
            <Button
              onClick={() => {
                stopCamera();
                setOpen(false);
              }}
            >
              Đóng
            </Button>
            {source === "upload" && (
              <Button loading={loading} disabled={!file} onClick={() => scan()}>
                Phân tích ảnh
              </Button>
            )}
            {apply && canCreate && (
              <Button
                type="primary"
                disabled={!result || loading}
                onClick={handleApply}
              >
                {triggerMode === "button"
                  ? "Tạo thiết bị từ gợi ý"
                  : "Áp dụng gợi ý vào biểu mẫu"}
              </Button>
            )}
          </Space>
        }
      >
        <Alert
          showIcon
          type="info"
          title="Hỗ trợ ảnh thiết bị thật (AI Vision nhận diện thông số), ảnh mã vạch/QR (tra trùng kho) và ảnh tem nhãn chữ (OCR). Hệ thống không tự lưu nếu bạn chưa xác nhận."
        />

        <div className="scan-controls">
          <Segmented
            value={source}
            onChange={(v) => {
              setSource(v as "upload" | "camera");
              setResult(null);
            }}
            options={[
              {
                label: (
                  <Space size={6}>
                    <UploadOutlined /> Tải ảnh lên
                  </Space>
                ),
                value: "upload",
              },
              {
                label: (
                  <Space size={6}>
                    <CameraOutlined /> Chụp từ Camera
                  </Space>
                ),
                value: "camera",
              },
            ]}
          />
          <Select
            value={scanMode}
            aria-label="Chế độ quét"
            style={{ minWidth: 230 }}
            onChange={(v) => setScanMode(v as ScanMode)}
            options={[
              { value: "auto", label: "Tự động (AI Vision + Mã vạch/QR)" },
              { value: "barcode", label: "Chỉ quét Mã vạch / QR (nhanh)" },
              { value: "ocr", label: "Chỉ đọc chữ tem nhãn (OCR)" },
            ]}
          />
        </div>

        {source === "upload" ? (
          <div>
            <input
              type="file"
              aria-label="Ảnh thiết bị hoặc mã vạch cần quét"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const f = e.target.files?.[0] || null;
                if (f && f.size > 5242880) {
                  message.error("Ảnh vượt quá 5 MB");
                  setFile(null);
                  setResult(null);
                  return;
                }
                setFile(f);
                setResult(null);
              }}
            />
            {imagePreview && (
              <img
                className="detail-image"
                src={imagePreview}
                alt="Ảnh thiết bị cần quét"
              />
            )}
          </div>
        ) : (
          <div className="camera-box">
            {cameraError ? (
              <Alert type="warning" showIcon title={cameraError} />
            ) : (
              <>
                <video
                  ref={videoRef}
                  className="camera-video"
                  autoPlay
                  playsInline
                  muted
                />
                {liveCode && (
                  <div className="camera-live-code">
                    <Tag color="green">Phát hiện mã trực tiếp: {liveCode}</Tag>
                  </div>
                )}
                <Button
                  type="primary"
                  icon={<CameraOutlined />}
                  disabled={!cameraReady || loading}
                  loading={loading}
                  onClick={captureFromCamera}
                  style={{ marginTop: 10 }}
                >
                  Chụp ảnh &amp; Phân tích ngay
                </Button>
              </>
            )}
          </div>
        )}

        {loading && (
          <p className="muted" style={{ marginTop: 10 }}>
            Đang phân tích hình ảnh, giải mã mã vạch/QR và trích xuất thông số…
          </p>
        )}

        {result && (
          <div style={{ marginTop: 14 }}>
            <Space wrap style={{ marginBottom: 10 }}>
              <Tag color="geekblue">{friendlyEngineLabel(result)}</Tag>
              {result.confidence !== null && (
                <Tag>Độ tin cậy {Math.round(result.confidence * 100)}%</Tag>
              )}
              {result.detected_codes.map((c, idx) => (
                <Tag key={idx} color="green" className="mono">
                  {c.format}: {c.value}
                </Tag>
              ))}
            </Space>

            {result.existing_match && (
              <Alert
                type="success"
                showIcon
                style={{ marginBottom: 12 }}
                title={`Đã tìm thấy trong kho: ${result.existing_match.name} (${result.existing_match.code})`}
                description={`Phân loại: ${result.existing_match.product_type} · Khả dụng: ${result.existing_match.quantity_available}/${result.existing_match.quantity_total} ${result.existing_match.unit}`}
                action={
                  onOpenExisting && (
                    <Button
                      size="small"
                      type="primary"
                      onClick={() => {
                        const m = result.existing_match!;
                        stopCamera();
                        setOpen(false);
                        onOpenExisting(m);
                      }}
                    >
                      Xem chi tiết
                    </Button>
                  )
                }
              />
            )}

            <Alert type="warning" showIcon title={result.warning} />

            {canCreate && apply && (
              <div className="scan-form-fields">
                <label>
                  Tên thiết bị
                  <Input
                    value={name}
                    maxLength={200}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                <div className="form-pair">
                  <label>
                    Mã gợi ý
                    <Input
                      value={code}
                      maxLength={80}
                      onChange={(e) => setCode(e.target.value)}
                    />
                  </label>
                  <label>
                    Phân loại
                    <Input
                      value={productType}
                      maxLength={100}
                      placeholder="VD: Vi điều khiển, Cảm biến..."
                      onChange={(e) => setProductType(e.target.value)}
                    />
                  </label>
                </div>
                <label>
                  Đơn vị
                  <Input
                    value={unit}
                    maxLength={30}
                    placeholder="cái, bộ, chiếc..."
                    onChange={(e) => setUnit(e.target.value)}
                  />
                </label>
                <label>
                  Mô tả / Thông số kỹ thuật
                  <Input.TextArea
                    value={description}
                    rows={4}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </label>
                {file && (
                  <Checkbox
                    checked={useAsPhoto}
                    onChange={(e) => setUseAsPhoto(e.target.checked)}
                    style={{ marginTop: 8 }}
                  >
                    Đồng thời dùng ảnh này làm ảnh thiết bị
                  </Checkbox>
                )}
              </div>
            )}

            {result.raw_text && (
              <Typography.Paragraph
                style={{ marginTop: 12, whiteSpace: "pre-wrap", fontSize: 12 }}
              >
                Văn bản / mã trích xuất: {result.raw_text}
              </Typography.Paragraph>
            )}
          </div>
        )}
      </Modal>
    </>
  );
}
