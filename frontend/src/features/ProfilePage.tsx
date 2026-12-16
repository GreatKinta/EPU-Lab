import { useEffect, useRef, useState } from "react";
import {
  App,
  Avatar,
  Button,
  Card,
  Col,
  Descriptions,
  Form,
  Input,
  Row,
  Space,
  Tag,
  Typography,
} from "antd";
import {
  CameraOutlined,
  DeleteOutlined,
  KeyOutlined,
  SaveOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { useMutation } from "@tanstack/react-query";
import { api, date, json } from "../lib/api";
import type { Role, User } from "../lib/types";
import { useAuth, useAvatarUrl } from "./auth";

const roleLabels: Record<Role, string> = {
  admin: "Quản trị viên",
  staff: "Cán bộ phòng Lab",
  student: "Sinh viên",
};

export default function ProfilePage() {
  const { user, updateUser } = useAuth();
  const { message } = App.useApp();
  const avatarUrl = useAvatarUrl(user?.avatar_path);
  const fileRef = useRef<HTMLInputElement>(null);
  const [profileForm] = Form.useForm();
  const [passwordForm] = Form.useForm();
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!user) return;
    profileForm.setFieldsValue({
      full_name: user.full_name,
      student_code: user.student_code || "",
      phone: user.phone || "",
      email: user.email,
    });
  }, [user, profileForm]);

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
      api("/auth/me/password", json("POST", values)),
    onSuccess: () => {
      passwordForm.resetFields();
      message.success("Đã đổi mật khẩu thành công");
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

  if (!user) return null;

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">TÀI KHOẢN CỦA TÔI</span>
          <h1>Thông tin cá nhân</h1>
          <p className="muted">
            Cập nhật hồ sơ, ảnh đại diện và quản lý bảo mật mật khẩu của bạn.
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
              <Tag color="green">{roleLabels[user.role]}</Tag>

              <input
                ref={fileRef}
                type="file"
                hidden
                aria-label="Tải ảnh đại diện"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => handleAvatarChange(e.target.files?.[0] || null)}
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
                    <Input.Password autoComplete="new-password" />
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
          </Space>
        </Col>
      </Row>
    </>
  );
}
