import { createContext, useContext, useEffect, useState } from "react";
import { App, Button, Form, Input, Segmented, Typography } from "antd";
import {
  ArrowRightOutlined,
  SafetyCertificateOutlined,
  ExperimentOutlined,
} from "@ant-design/icons";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { api, json, request, setToken } from "../lib/api";
import type { User } from "../lib/types";

const AuthContext = createContext<{
  user: User | null;
  login: (email: string, password: string) => Promise<void>;
  register: (
    full_name: string,
    student_code: string,
    phone: string,
    email: string,
    password: string,
  ) => Promise<void>;
  updateUser: (next: User) => void;
  logout: () => void;
}>(null!);
export const useAuth = () => useContext(AuthContext);

export function useAvatarUrl(avatarPath?: string | null) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let current = "";
    let mounted = true;
    if (!avatarPath) {
      setUrl("");
      return;
    }
    request("/auth/me/avatar")
      .then((r) => r.blob())
      .then((blob) => {
        current = URL.createObjectURL(blob);
        if (mounted) setUrl(current);
        else URL.revokeObjectURL(current);
      })
      .catch(() => {
        if (mounted) setUrl("");
      });
    return () => {
      mounted = false;
      if (current) URL.revokeObjectURL(current);
    };
  }, [avatarPath]);
  return url;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const logout = () => {
    setUser(null);
    setToken(null);
    queryClient.clear();
    navigate("/dashboard", { replace: true });
  };
  useEffect(() => {
    const expired = () => logout();
    window.addEventListener("session-expired", expired);
    return () => window.removeEventListener("session-expired", expired);
  }, []);
  async function login(email: string, password: string) {
    const response = await api<{ access_token: string; user: User }>(
      "/auth/login",
      json("POST", { email, password }),
    );
    queryClient.clear();
    setToken(response.access_token);
    setUser(response.user);
  }
  async function register(
    full_name: string,
    student_code: string,
    phone: string,
    email: string,
    password: string,
  ) {
    const response = await api<{ access_token: string; user: User }>(
      "/auth/register",
      json("POST", { full_name, student_code, phone, email, password }),
    );
    queryClient.clear();
    setToken(response.access_token);
    setUser(response.user);
    navigate("/dashboard", { replace: true });
  }
  const updateUser = (next: User) => setUser(next);
  return (
    <AuthContext.Provider value={{ user, login, register, updateUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
}
export function LoginPage() {
  const { login, register } = useAuth();
  const { message } = App.useApp();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [loading, setLoading] = useState(false);
  const [form] = Form.useForm();
  async function submitLogin(values: { email: string; password: string }) {
    setLoading(true);
    try {
      await login(values.email, values.password);
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setLoading(false);
    }
  }
  async function submitRegister(values: {
    full_name: string;
    student_code: string;
    phone: string;
    email: string;
    password: string;
  }) {
    setLoading(true);
    try {
      await register(
        values.full_name,
        values.student_code,
        values.phone,
        values.email,
        values.password,
      );
      message.success("Đăng ký tài khoản sinh viên thành công");
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setLoading(false);
    }
  }
  function switchMode(next: "login" | "register") {
    setMode(next);
    form.resetFields();
  }
  return (
    <div className="login">
      <section className="login-story">
        <div className="brand">
          <span className="brand-mark">
            <ExperimentOutlined />
          </span>
          EPU Lab<span className="version">LAB MANAGEMENT</span>
        </div>
        <div>
          <span className="eyebrow">KẾT NỐI TRI THỨC · CHIA SẺ THIẾT BỊ</span>
          <h1>
            Mỗi thiết bị.
            <br />
            Một cơ hội
            <br />
            <em>khám phá.</em>
          </h1>
          <p>
            Quản lý thiết bị, theo dõi mượn trả và hỗ trợ nhập liệu OCR trong
            một không gian làm việc.
          </p>
        </div>
        <span className="login-foot">
          <SafetyCertificateOutlined /> Quản lý tập trung · Theo dõi mượn trả
          minh bạch
        </span>
      </section>
      <section className="login-form">
        <div>
          <span className="eyebrow">
            {mode === "login" ? "CHÀO MỪNG TRỞ LẠI" : "TÀI KHOẢN SINH VIÊN"}
          </span>
          <Typography.Title level={2}>
            {mode === "login" ? "Đăng nhập EPU Lab" : "Đăng ký sinh viên"}
          </Typography.Title>
          <p className="muted">
            {mode === "login"
              ? "Sử dụng tài khoản được cấp hoặc tài khoản sinh viên đã đăng ký."
              : "Tạo tài khoản sinh viên để tra cứu và gửi yêu cầu mượn thiết bị."}
          </p>
          <Segmented
            block
            style={{ marginBottom: 20 }}
            value={mode}
            onChange={(v) => switchMode(v as "login" | "register")}
            options={[
              { label: "Đăng nhập", value: "login" },
              { label: "Đăng ký sinh viên", value: "register" },
            ]}
          />
          {mode === "login" ? (
            <Form
              key="login"
              form={form}
              layout="vertical"
              onFinish={submitLogin}
              requiredMark={false}
            >
              <Form.Item
                name="email"
                label="Email"
                rules={[
                  {
                    required: true,
                    type: "email",
                    message: "Nhập địa chỉ email hợp lệ",
                  },
                ]}
              >
                <Input
                  size="large"
                  autoComplete="username"
                  placeholder="admin@epu.vn hoặc user@epu.vn"
                />
              </Form.Item>
              <Form.Item
                name="password"
                label="Mật khẩu"
                rules={[{ required: true, message: "Nhập mật khẩu" }]}
              >
                <Input.Password size="large" autoComplete="current-password" />
              </Form.Item>
              <Button
                block
                type="primary"
                size="large"
                htmlType="submit"
                loading={loading}
              >
                Đăng nhập <ArrowRightOutlined />
              </Button>
            </Form>
          ) : (
            <Form
              key="register"
              form={form}
              layout="vertical"
              onFinish={submitRegister}
              requiredMark={false}
            >
              <Form.Item
                name="full_name"
                label="Họ và tên"
                rules={[
                  { required: true, whitespace: true, message: "Nhập họ và tên" },
                  { max: 200 },
                ]}
              >
                <Input
                  size="large"
                  autoComplete="name"
                  placeholder="Nguyễn Văn A"
                />
              </Form.Item>
              <div className="form-pair">
                <Form.Item
                  name="student_code"
                  label="Mã sinh viên (MSV)"
                  rules={[
                    {
                      required: true,
                      whitespace: true,
                      message: "Nhập mã sinh viên",
                    },
                    {
                      pattern: /^[A-Za-z0-9][A-Za-z0-9._-]*$/,
                      message: "MSV chỉ gồm chữ, số và . _ -",
                    },
                    { min: 2, max: 40, message: "MSV từ 2 đến 40 ký tự" },
                  ]}
                >
                  <Input size="large" placeholder="VD: 22810310001" />
                </Form.Item>
                <Form.Item
                  name="phone"
                  label="Số điện thoại"
                  rules={[
                    {
                      required: true,
                      whitespace: true,
                      message: "Nhập số điện thoại",
                    },
                    {
                      validator: (_, value) => {
                        if (!value) return Promise.resolve();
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
                  <Input
                    size="large"
                    autoComplete="tel"
                    placeholder="VD: 0912345678"
                  />
                </Form.Item>
              </div>
              <Form.Item
                name="email"
                label="Email"
                rules={[
                  {
                    required: true,
                    type: "email",
                    message: "Nhập địa chỉ email hợp lệ",
                  },
                ]}
              >
                <Input
                  size="large"
                  autoComplete="email"
                  placeholder="sinhvien@epu.vn"
                />
              </Form.Item>
              <Form.Item
                name="password"
                label="Mật khẩu (tối thiểu 12 ký tự)"
                rules={[
                  { required: true, message: "Nhập mật khẩu" },
                  { min: 12, message: "Mật khẩu phải có ít nhất 12 ký tự" },
                  { max: 128 },
                ]}
              >
                <Input.Password
                  size="large"
                  autoComplete="new-password"
                  placeholder="Tối thiểu 12 ký tự"
                />
              </Form.Item>
              <Form.Item
                name="confirm_password"
                label="Xác nhận mật khẩu"
                dependencies={["password"]}
                rules={[
                  { required: true, message: "Nhập lại mật khẩu" },
                  ({ getFieldValue }) => ({
                    validator(_, value) {
                      if (!value || getFieldValue("password") === value)
                        return Promise.resolve();
                      return Promise.reject(
                        new Error("Mật khẩu xác nhận không khớp"),
                      );
                    },
                  }),
                ]}
              >
                <Input.Password size="large" autoComplete="new-password" />
              </Form.Item>
              <Button
                block
                type="primary"
                size="large"
                htmlType="submit"
                loading={loading}
              >
                Tạo tài khoản sinh viên <ArrowRightOutlined />
              </Button>
            </Form>
          )}
          <p className="login-note">
            Tài khoản mẫu: admin@epu.vn (Quản trị) · user@epu.vn (Sinh viên).
            <br />
            Mật khẩu được mã hóa Argon2id và lưu an toàn trong PostgreSQL.
          </p>
        </div>
        <span className="muted">
          EPU Lab · Không gian thực hành, vận hành thông minh.
        </span>
      </section>
    </div>
  );
}
