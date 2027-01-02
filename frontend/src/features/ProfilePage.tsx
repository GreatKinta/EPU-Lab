import { useEffect, useRef, useState } from "react";
import {
  Alert,
  App,
  Avatar,
  Button,
  Card,
  Col,
  Descriptions,
  Form,
  Input,
  List,
  Modal,
  Progress,
  QRCode,
  Row,
  Space,
  Tag,
  Typography,
} from "antd";
import {
  CameraOutlined,
  CopyOutlined,
  DeleteOutlined,
  KeyOutlined,
  LaptopOutlined,
  LogoutOutlined,
  SafetyCertificateOutlined,
  SaveOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, date, json, setToken } from "../lib/api";
import { evaluatePasswordStrength } from "../lib/password";
import type { Role, User, UserSession } from "../lib/types";
import { useAuth, useAvatarUrl } from "./auth";

function describeDevice(agent: string | null) {
  const ua = agent ?? "";
  const browser = /Edg(iOS|A)?\//.test(ua)
    ? "Edge"
    : /Firefox|FxiOS/.test(ua)
      ? "Firefox"
      : /Chrome|CriOS/.test(ua)
        ? "Chrome"
        : /Safari/.test(ua)
          ? "Safari"
          : "Trình duyệt";
  const os = /iPhone|iPad/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Windows/.test(ua)
        ? "Windows"
        : /Macintosh/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "";
  return [browser, os].filter(Boolean).join(" · ");
}

const roleLabels: Record<Role, string> = {
  admin: "Quản trị viên",
  staff: "Cán bộ phòng Lab",
  student: "Sinh viên",
};

export default function ProfilePage() {
  const { user, updateUser, logout } = useAuth();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const avatarUrl = useAvatarUrl(user?.avatar_path);
  const fileRef = useRef<HTMLInputElement>(null);
  const [profileForm] = Form.useForm();
  const [passwordForm] = Form.useForm();
  const [enable2faForm] = Form.useForm();
  const [disable2faForm] = Form.useForm();
  const [uploading, setUploading] = useState(false);
  const [newPasswordValue, setNewPasswordValue] = useState("");
  const [setup2fa, setSetup2fa] = useState<{
    secret: string;
    otpauth_uri: string;
  } | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [disableModalOpen, setDisableModalOpen] = useState(false);

  useEffect(() => {
    if (!user) return;
    profileForm.setFieldsValue({
      full_name: user.full_name,
      student_code: user.student_code || "",
      phone: user.phone || "",
      email: user.email,
    });
  }, [user, profileForm]);

  const sessionsQuery = useQuery({
    queryKey: ["auth-sessions"],
    queryFn: () => api<UserSession[]>("/auth/sessions"),
    refetchInterval: 30_000,
    enabled: Boolean(user),
  });

  const saveProfile = useMutation({
    mutationFn: (values: {
      full_name: string;
      student_code?: string;
      phone?: string;
    }) =>
      api<User>(
        "/auth/me",
        json("PATCH", {
          full_name: values.full_name,
          student_code: values.student_code?.trim() || null,
          phone: values.phone?.trim() || null,
        }),
      ),
    onSuccess: (updated) => {
      updateUser(updated);
      message.success("Đã cập nhật thông tin cá nhân");
    },
    onError: (e) => message.error((e as Error).message),
  });

  const changePassword = useMutation({
    mutationFn: (values: { current_password: string; new_password: string }) =>
      api<{ status: string; access_token?: string }>(
        "/auth/me/password",
        json("POST", values),
      ),
    onSuccess: (res) => {
      if (res.access_token) {
        setToken(res.access_token);
      }
      passwordForm.resetFields();
      setNewPasswordValue("");
      queryClient.invalidateQueries({ queryKey: ["auth-sessions"] });
      message.success(
        "Đã đổi mật khẩu thành công và thu hồi mọi phiên đăng nhập cũ",
      );
    },
    onError: (e) => message.error((e as Error).message),
  });

  const start2faSetup = useMutation({
    mutationFn: () =>
      api<{ secret: string; otpauth_uri: string }>(
        "/auth/me/2fa/setup",
        json("POST"),
      ),
    onSuccess: (data) => {
      setSetup2fa(data);
      enable2faForm.resetFields();
    },
    onError: (e) => message.error((e as Error).message),
  });

  const confirm2faEnable = useMutation({
    mutationFn: (code: string) =>
      api<{ status: string; totp_enabled: boolean; backup_codes: string[] }>(
        "/auth/me/2fa/enable",
        json("POST", { code }),
      ),
    onSuccess: (data) => {
      if (user) updateUser({ ...user, totp_enabled: true });
      setSetup2fa(null);
      setBackupCodes(data.backup_codes);
      message.success("Đã bật xác thực 2 lớp (2FA) thành công");
    },
    onError: (e) => message.error((e as Error).message),
  });

  const confirm2faDisable = useMutation({
    mutationFn: (current_password: string) =>
      api<{ status: string; totp_enabled: boolean; access_token?: string }>(
        "/auth/me/2fa/disable",
        json("POST", { current_password }),
      ),
    onSuccess: (res) => {
      if (res.access_token) setToken(res.access_token);
      if (user) updateUser({ ...user, totp_enabled: false });
      setDisableModalOpen(false);
      disable2faForm.resetFields();
      queryClient.invalidateQueries({ queryKey: ["auth-sessions"] });
      message.success("Đã tắt xác thực 2 lớp (2FA)");
    },
    onError: (e) => message.error((e as Error).message),
  });

  const revokeSession = useMutation({
    mutationFn: (sessionId: string) =>
      api(`/auth/sessions/${sessionId}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["auth-sessions"] });
      message.success("Đã thu hồi phiên đăng nhập");
    },
    onError: (e) => message.error((e as Error).message),
  });

  const logoutAll = useMutation({
    mutationFn: () => api("/auth/logout-all", { method: "POST" }),
    onSuccess: async () => {
      message.success("Đã đăng xuất khỏi toàn bộ thiết bị");
      await logout();
    },
    onError: (e) => message.error((e as Error).message),
  });

  async function handleAvatarChange(file: File | null) {
    if (!file) return;
    if (file.size > 5242880) {
      message.error("Ảnh đại diện vượt quá giới hạn 5 MB");
      return;
    }
    setUploading(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const updated = await api<User>("/auth/me/avatar", {
        method: "POST",
        body,
      });
      updateUser(updated);
      message.success("Đã cập nhật ảnh đại diện");
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function handleAvatarRemove() {
    setUploading(true);
    try {
      const updated = await api<User>("/auth/me/avatar", { method: "DELETE" });
      updateUser(updated);
      message.success("Đã xóa ảnh đại diện");
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setUploading(false);
    }
  }

  async function copyText(text: string, okMsg: string) {
    try {
      await navigator.clipboard.writeText(text);
      message.success(okMsg);
    } catch {
      message.info("Hãy bôi đen và sao chép thủ công");
    }
  }

  if (!user) return null;
  const strength = evaluatePasswordStrength(newPasswordValue);

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">TÀI KHOẢN CỦA TÔI</span>
          <h1>Thông tin cá nhân &amp; Bảo mật</h1>
          <p className="muted">
            Cập nhật hồ sơ, đổi mật khẩu, thiết lập xác thực 2 lớp (2FA) và quản
            lý các phiên đăng nhập đang hoạt động.
          </p>
        </div>
      </div>

      <Row gutter={[20, 20]}>
        <Col xs={24} lg={8}>
          <Card className="profile-summary-card">
            <div className="profile-avatar-box">
              <Avatar
                size={108}
                src={avatarUrl || undefined}
                style={{
                  background: "#e9eee5",
                  color: "#2c5142",
                  fontSize: 38,
                  fontWeight: 600,
                }}
              >
                {user.full_name.split(" ").at(-1)?.slice(0, 1)}
              </Avatar>
              <Typography.Title level={4} style={{ margin: "14px 0 4px" }}>
                {user.full_name}
              </Typography.Title>
              <Space>
                <Tag color="green">
                  {sessionStorage.getItem("lab-role") === "lecturer"
                    ? "Giảng viên"
                    : roleLabels[user.role]}
                </Tag>
                <Tag color={user.totp_enabled ? "blue" : "default"}>
                  {user.totp_enabled ? "2FA: Đã bật" : "2FA: Chưa bật"}
                </Tag>
              </Space>

              <input
                ref={fileRef}
                type="file"
                hidden
                aria-label="Tải ảnh đại diện"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) =>
                  handleAvatarChange(e.target.files?.[0] || null)
                }
              />
              <Space style={{ marginTop: 18 }} wrap>
                <Button
                  icon={<CameraOutlined />}
                  loading={uploading}
                  onClick={() => fileRef.current?.click()}
                >
                  Đổi ảnh đại diện
                </Button>
                {user.avatar_path && (
                  <Button
                    danger
                    icon={<DeleteOutlined />}
                    disabled={uploading}
                    onClick={handleAvatarRemove}
                  >
                    Xóa ảnh
                  </Button>
                )}
              </Space>
              <p className="muted" style={{ marginTop: 10, fontSize: 12 }}>
                Hỗ trợ PNG, JPEG, WebP · Tối đa 5 MB.
              </p>
            </div>

            <Descriptions
              column={1}
              size="small"
              bordered
              style={{ marginTop: 18 }}
              items={[
                { key: "email", label: "Email", children: user.email },
                {
                  key: "msv",
                  label: "MSV",
                  children: user.student_code ? (
                    <span className="mono">{user.student_code}</span>
                  ) : (
                    "—"
                  ),
                },
                {
                  key: "phone",
                  label: "Số điện thoại",
                  children: user.phone || "—",
                },
                {
                  key: "created",
                  label: "Ngày tham gia",
                  children: date(user.created_at),
                },
              ]}
            />
          </Card>
        </Col>

        <Col xs={24} lg={16}>
          <Space direction="vertical" size={20} style={{ width: "100%" }}>
            <Card
              title={
                <Space>
                  <UserOutlined />
                  <span>Cập nhật thông tin cá nhân</span>
                </Space>
              }
            >
              <Form
                form={profileForm}
                layout="vertical"
                requiredMark={false}
                onFinish={(values) => saveProfile.mutate(values)}
              >
                <Form.Item name="email" label="Email đăng nhập (chỉ đọc)">
                  <Input disabled />
                </Form.Item>
                <Form.Item
                  name="full_name"
                  label="Họ và tên"
                  rules={[
                    {
                      required: true,
                      whitespace: true,
                      message: "Nhập họ và tên",
                    },
                    { max: 200 },
                  ]}
                >
                  <Input placeholder="Nguyễn Văn A" />
                </Form.Item>
                <div className="form-pair">
                  <Form.Item
                    name="student_code"
                    label="Mã sinh viên (MSV)"
                    rules={[
                      {
                        pattern: /^[A-Za-z0-9][A-Za-z0-9._-]*$/,
                        message: "MSV chỉ gồm chữ, số và . _ -",
                      },
                      { min: 2, max: 40, message: "MSV từ 2 đến 40 ký tự" },
                    ]}
                  >
                    <Input placeholder="VD: 22810310001" />
                  </Form.Item>
                  <Form.Item
                    name="phone"
                    label="Số điện thoại"
                    rules={[
                      {
                        validator: (_, value) => {
                          if (!value || !String(value).trim())
                            return Promise.resolve();
                          const cleaned = String(value).replace(/[\s.-]+/g, "");
                          if (/^(?:\+84|0)[0-9]{8,10}$/.test(cleaned))
                            return Promise.resolve();
                          return Promise.reject(
                            new Error("Nhập SĐT hợp lệ (VD: 0912345678)"),
                          );
                        },
                      },
                    ]}
                  >
                    <Input placeholder="VD: 0912345678" />
                  </Form.Item>
                </div>
                <Button
                  type="primary"
                  htmlType="submit"
                  icon={<SaveOutlined />}
                  loading={saveProfile.isPending}
                >
                  Lưu thay đổi
                </Button>
              </Form>
            </Card>

            <Card
              title={
                <Space>
                  <SafetyCertificateOutlined />
                  <span>
                    Xác thực 2 lớp (2FA · Google Authenticator / Authy)
                  </span>
                </Space>
              }
              extra={
                <Tag color={user.totp_enabled ? "green" : "orange"}>
                  {user.totp_enabled ? "Đang bảo vệ" : "Khuyến nghị bật"}
                </Tag>
              }
            >
              {user.totp_enabled ? (
                <Space direction="vertical" style={{ width: "100%" }} size={12}>
                  <Alert
                    type="success"
                    showIcon
                    message="Tài khoản đang được bảo vệ bằng xác thực 2 lớp TOTP (RFC 6238)."
                    description="Mỗi lần đăng nhập cần nhập thêm mã 6 số từ ứng dụng xác thực hoặc mã dự phòng 1 lần."
                  />
                  <Button danger onClick={() => setDisableModalOpen(true)}>
                    Tắt xác thực 2 lớp (2FA)
                  </Button>
                </Space>
              ) : setup2fa ? (
                <Row gutter={[20, 20]} align="middle">
                  <Col xs={24} sm={10} style={{ textAlign: "center" }}>
                    <QRCode value={setup2fa.otpauth_uri} size={184} />
                    <div style={{ marginTop: 8 }}>
                      <Typography.Text
                        type="secondary"
                        style={{ fontSize: 12 }}
                      >
                        Quét bằng Google Authenticator hoặc Authy
                      </Typography.Text>
                    </div>
                  </Col>
                  <Col xs={24} sm={14}>
                    <Space
                      direction="vertical"
                      style={{ width: "100%" }}
                      size={12}
                    >
                      <div>
                        <Typography.Text strong>
                          Hoặc nhập mã bí mật thủ công:
                        </Typography.Text>
                        <Space style={{ marginTop: 6 }}>
                          <Typography.Text code>
                            {setup2fa.secret}
                          </Typography.Text>
                          <Button
                            size="small"
                            icon={<CopyOutlined />}
                            onClick={() =>
                              copyText(
                                setup2fa.secret,
                                "Đã sao chép mã bí mật 2FA",
                              )
                            }
                          >
                            Chép
                          </Button>
                        </Space>
                      </div>
                      <Form
                        form={enable2faForm}
                        layout="vertical"
                        requiredMark={false}
                        onFinish={(v) => confirm2faEnable.mutate(v.code)}
                      >
                        <Form.Item
                          name="code"
                          label="Nhập mã 6 số hiển thị trên ứng dụng để kích hoạt"
                          rules={[
                            { required: true, message: "Nhập mã 6 số" },
                            {
                              pattern: /^\d{6}$/,
                              message: "Mã TOTP gồm đúng 6 chữ số",
                            },
                          ]}
                        >
                          <Input
                            maxLength={6}
                            placeholder="123456"
                            autoComplete="one-time-code"
                          />
                        </Form.Item>
                        <Space>
                          <Button
                            type="primary"
                            htmlType="submit"
                            loading={confirm2faEnable.isPending}
                          >
                            Xác nhận &amp; Bật 2FA
                          </Button>
                          <Button onClick={() => setSetup2fa(null)}>Hủy</Button>
                        </Space>
                      </Form>
                    </Space>
                  </Col>
                </Row>
              ) : (
                <Space direction="vertical" style={{ width: "100%" }} size={12}>
                  <p className="muted" style={{ margin: 0 }}>
                    Bật 2FA giúp ngăn chặn đăng nhập trái phép ngay cả khi mật
                    khẩu bị lộ. Bí mật TOTP được mã hóa an toàn trước khi lưu
                    trong PostgreSQL.
                  </p>
                  <Button
                    type="primary"
                    icon={<SafetyCertificateOutlined />}
                    loading={start2faSetup.isPending}
                    onClick={() => start2faSetup.mutate()}
                  >
                    Thiết lập 2FA ngay
                  </Button>
                </Space>
              )}
            </Card>

            <Card
              title={
                <Space>
                  <KeyOutlined />
                  <span>Đổi mật khẩu</span>
                </Space>
              }
            >
              <Form
                form={passwordForm}
                layout="vertical"
                requiredMark={false}
                onFinish={(values) =>
                  changePassword.mutate({
                    current_password: values.current_password,
                    new_password: values.new_password,
                  })
                }
              >
                <Form.Item
                  name="current_password"
                  label="Mật khẩu hiện tại"
                  rules={[
                    { required: true, message: "Nhập mật khẩu hiện tại" },
                  ]}
                >
                  <Input.Password autoComplete="current-password" />
                </Form.Item>
                <div className="form-pair">
                  <Form.Item
                    name="new_password"
                    label="Mật khẩu mới (tối thiểu 12 ký tự)"
                    rules={[
                      { required: true, message: "Nhập mật khẩu mới" },
                      {
                        min: 12,
                        message: "Mật khẩu mới phải có ít nhất 12 ký tự",
                      },
                      { max: 128 },
                    ]}
                  >
                    <Input.Password
                      autoComplete="new-password"
                      onChange={(e) => setNewPasswordValue(e.target.value)}
                    />
                  </Form.Item>
                  <Form.Item
                    name="confirm_password"
                    label="Xác nhận mật khẩu mới"
                    dependencies={["new_password"]}
                    rules={[
                      { required: true, message: "Nhập lại mật khẩu mới" },
                      ({ getFieldValue }) => ({
                        validator(_, value) {
                          if (!value || getFieldValue("new_password") === value)
                            return Promise.resolve();
                          return Promise.reject(
                            new Error("Mật khẩu xác nhận không khớp"),
                          );
                        },
                      }),
                    ]}
                  >
                    <Input.Password autoComplete="new-password" />
                  </Form.Item>
                </div>
                {newPasswordValue && (
                  <div style={{ marginTop: -8, marginBottom: 14 }}>
                    <Progress
                      percent={strength.percent}
                      strokeColor={strength.color}
                      showInfo={false}
                      size="small"
                    />
                    <div style={{ fontSize: 12 }}>
                      <strong style={{ color: strength.color }}>
                        Độ mạnh: {strength.label}
                      </strong>{" "}
                      <span className="muted">· {strength.hint}</span>
                    </div>
                  </div>
                )}
                <Button
                  type="primary"
                  htmlType="submit"
                  icon={<KeyOutlined />}
                  loading={changePassword.isPending}
                >
                  Cập nhật mật khẩu
                </Button>
              </Form>
            </Card>

            <Card
              title={
                <Space>
                  <LaptopOutlined />
                  <span>Phiên đăng nhập đang hoạt động</span>
                </Space>
              }
              extra={
                <Button
                  danger
                  size="small"
                  icon={<LogoutOutlined />}
                  loading={logoutAll.isPending}
                  onClick={() => logoutAll.mutate()}
                >
                  Đăng xuất tất cả thiết bị
                </Button>
              }
            >
              <List
                loading={sessionsQuery.isLoading}
                dataSource={sessionsQuery.data || []}
                locale={{
                  emptyText: "Không có phiên nào khác đang hoạt động.",
                }}
                renderItem={(item) => (
                  <List.Item
                    actions={[
                      !item.is_current ? (
                        <Button
                          key="revoke"
                          size="small"
                          danger
                          loading={revokeSession.isPending}
                          onClick={() => revokeSession.mutate(item.id)}
                        >
                          Thu hồi
                        </Button>
                      ) : (
                        <Tag key="cur" color="green">
                          Thiết bị hiện tại
                        </Tag>
                      ),
                    ]}
                  >
                    <List.Item.Meta
                      title={
                        <Space wrap>
                          <span title={item.user_agent || undefined}>
                            {describeDevice(item.user_agent)}
                          </span>
                          <Typography.Text
                            type="secondary"
                            style={{ fontSize: 12 }}
                          >
                            Cấp phiên lúc {date(item.created_at)}
                          </Typography.Text>
                        </Space>
                      }
                      description={
                        <span style={{ fontSize: 12 }}>
                          {item.ip_address || "Không rõ IP"} · Hết hạn lúc{" "}
                          {date(item.expires_at)}
                        </span>
                      }
                    />
                  </List.Item>
                )}
              />
            </Card>
          </Space>
        </Col>
      </Row>

      <Modal
        open={Boolean(backupCodes)}
        title="Lưu lại 8 mã dự phòng 2FA (chỉ hiển thị 1 lần)"
        onOk={() => setBackupCodes(null)}
        onCancel={() => setBackupCodes(null)}
        okText="Tôi đã lưu an toàn"
        cancelButtonProps={{ style: { display: "none" } }}
      >
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 14 }}
          message="Mỗi mã dự phòng chỉ dùng được 1 lần duy nhất khi bạn mất điện thoại."
        />
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(2, 1fr)",
            gap: 8,
            marginBottom: 14,
          }}
        >
          {(backupCodes || []).map((code) => (
            <Typography.Text
              key={code}
              code
              style={{ textAlign: "center", fontSize: 14, padding: 6 }}
            >
              {code}
            </Typography.Text>
          ))}
        </div>
        <Button
          block
          icon={<CopyOutlined />}
          onClick={() =>
            copyText(
              (backupCodes || []).join("\n"),
              "Đã sao chép toàn bộ 8 mã dự phòng",
            )
          }
        >
          Sao chép tất cả mã dự phòng
        </Button>
      </Modal>

      <Modal
        open={disableModalOpen}
        title="Xác nhận tắt xác thực 2 lớp (2FA)"
        onCancel={() => setDisableModalOpen(false)}
        footer={null}
      >
        <Form
          form={disable2faForm}
          layout="vertical"
          requiredMark={false}
          onFinish={(v) => confirm2faDisable.mutate(v.current_password)}
        >
          <Form.Item
            name="current_password"
            label="Nhập mật khẩu hiện tại để xác nhận"
            rules={[{ required: true, message: "Nhập mật khẩu hiện tại" }]}
          >
            <Input.Password autoComplete="current-password" />
          </Form.Item>
          <Space>
            <Button
              danger
              type="primary"
              htmlType="submit"
              loading={confirm2faDisable.isPending}
            >
              Tắt 2FA
            </Button>
            <Button onClick={() => setDisableModalOpen(false)}>Hủy</Button>
          </Space>
        </Form>
      </Modal>
    </>
  );
}
