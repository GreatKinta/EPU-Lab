import { createContext, useContext, useEffect, useState } from "react";
import {
  Alert,
  App,
  Button,
  Form,
  Input,
  Progress,
  Segmented,
  Spin,
  Typography,
} from "antd";
import {
  ArrowLeftOutlined,
  ArrowRightOutlined,
  ExperimentOutlined,
  SafetyCertificateOutlined,
} from "@ant-design/icons";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import {
  api,
  getCsrfToken,
  json,
  refreshAuthSession,
  request,
  setToken,
} from "../lib/api";
import { evaluatePasswordStrength } from "../lib/password";
import type { User } from "../lib/types";

interface LoginResult {
  mfaRequired: boolean;
  mfaToken?: string;
}

const AuthContext = createContext<{
  user: User | null;
  restoring: boolean;
  login: (email: string, password: string) => Promise<LoginResult>;
  verifyLogin2fa: (mfaToken: string, code: string) => Promise<void>;
  register: (
    full_name: string,
    student_code: string,
    phone: string,
    email: string,
    password: string,
  ) => Promise<void>;
  updateUser: (next: User) => void;
  logout: () => Promise<void>;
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
  const [restoring, setRestoring] = useState<boolean>(() =>
    Boolean(getCsrfToken()),
  );
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const clearLocalSession = () => {
    sessionStorage.removeItem("lab-role");
    setUser(null);
    setToken(null);
    queryClient.clear();
  };

  const logout = async () => {
    try {
      await request("/auth/logout", { method: "POST" }, false);
    } catch {
      // ignore network error on logout
    } finally {
      clearLocalSession();
      navigate("/dashboard", { replace: true });
    }
  };

  useEffect(() => {
    let active = true;
    if (getCsrfToken()) {
      refreshAuthSession()
        .then((res) => {
          if (active && res) {
            setUser(res.user);
          }
        })
        .finally(() => {
          if (active) setRestoring(false);
        });
    } else {
      setRestoring(false);
    }
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const expired = () => {
      clearLocalSession();
      navigate("/dashboard", { replace: true });
    };
    const refreshed = (event: Event) => {
      const nextUser = (event as CustomEvent<User>).detail;
      if (nextUser) setUser(nextUser);
    };
    window.addEventListener("session-expired", expired);
    window.addEventListener("auth-refreshed", refreshed);
    return () => {
      window.removeEventListener("session-expired", expired);
      window.removeEventListener("auth-refreshed", refreshed);
    };
  }, []);

  async function login(email: string, password: string): Promise<LoginResult> {
    const response = await api<{
      access_token?: string;
      user?: User;
      mfa_required?: boolean;
      mfa_token?: string;
    }>("/auth/login", json("POST", { email, password }));

    if (response.mfa_required && response.mfa_token) {
      return { mfaRequired: true, mfaToken: response.mfa_token };
    }
    queryClient.clear();
    setToken(response.access_token || null);
    setUser(response.user || null);
    return { mfaRequired: false };
  }

  async function verifyLogin2fa(mfaToken: string, code: string) {
    const response = await api<{ access_token: string; user: User }>(
      "/auth/login/2fa",
      json("POST", { mfa_token: mfaToken, code }),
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
    <AuthContext.Provider
      value={{
        user:
          user && sessionStorage.getItem("lab-role")
            ? {
                ...user,
                role: (sessionStorage.getItem("lab-role") === "lecturer"
                  ? "student"
                  : sessionStorage.getItem("lab-role")) as User["role"],
              }
            : user,
        restoring,
        login,
        verifyLogin2fa,
        register,
        updateUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function LoginPage() {
  const { login, verifyLogin2fa, register, restoring } = useAuth();
  const { message } = App.useApp();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [loading, setLoading] = useState(false);
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [registerPassword, setRegisterPassword] = useState("");
  const [form] = Form.useForm();
  const [mfaForm] = Form.useForm();

  if (restoring) {
    return (
      <div className="page-loading" style={{ minHeight: "100vh" }}>
        <Spin size="large" />
      </div>
    );
  }

  const strength = evaluatePasswordStrength(registerPassword);

  async function submitLogin(values: { email: string; password: string }) {
    setLoading(true);
    try {
      const res = await login(values.email, values.password);
      if (res.mfaRequired && res.mfaToken) {
        setMfaToken(res.mfaToken);
        mfaForm.resetFields();
        message.info("Nhập mã xác thực 2 lớp (2FA) để hoàn tất đăng nhập");
      }
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function submit2fa(values: { code: string }) {
    if (!mfaToken) return;
    setLoading(true);
    try {
      await verifyLogin2fa(mfaToken, values.code.trim());
      setMfaToken(null);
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
    setMfaToken(null);
    setRegisterPassword("");
    form.resetFields();
  }

  return (
    <div className="login">
      <section className="login-story">
        <div className="brand">
          <span className="brand-mark">
            <ExperimentOutlined />
          </span>
          EPU Lab<span className="version">VIRTUAL IOT LAB</span>
        </div>
        <div>
          <span className="eyebrow">PHÒNG THỰC HÀNH IOT</span>
          <h1>
            Lắp mạch.
            <br />
            Lập trình.
            <br />
            <em>Khám phá.</em>
          </h1>
          <p>
            Thử nghiệm với cảm biến ảo, quan sát tín hiệu trực tiếp và mượn linh
            kiện cho buổi thực hành.
          </p>
        </div>
        <span className="login-foot">
          <SafetyCertificateOutlined /> Argon2id · 2FA TOTP · HttpOnly Cookie ·
          SHA-256 Audit Chain
        </span>
      </section>
      <section className="login-form">
        <div>
          <span className="eyebrow">
            {mfaToken
              ? "XÁC THỰC 2 LỚP (2FA)"
              : mode === "login"
                ? "CHÀO MỪNG TRỞ LẠI"
                : "TÀI KHOẢN SINH VIÊN"}
          </span>
          <Typography.Title level={2}>
            {mfaToken
              ? "Nhập mã xác thực 2FA"
              : mode === "login"
                ? "Đăng nhập EPU Lab"
                : "Đăng ký sinh viên"}
          </Typography.Title>
          <p className="muted">
            {mfaToken
              ? "Mở ứng dụng Google Authenticator / Authy để lấy mã 6 số hoặc nhập 1 mã dự phòng."
              : mode === "login"
                ? "Sử dụng tài khoản được cấp hoặc tài khoản sinh viên đã đăng ký."
                : "Tạo tài khoản sinh viên để tra cứu và gửi yêu cầu mượn thiết bị."}
          </p>

          {!mfaToken && (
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
          )}

          {mfaToken ? (
            <Form
              key="mfa"
              form={mfaForm}
              layout="vertical"
              onFinish={submit2fa}
              requiredMark={false}
            >
              <Alert
                type="info"
                showIcon
                style={{ marginBottom: 16 }}
                message="Phiên xác thực 2FA có hiệu lực trong 5 phút."
              />
              <Form.Item
                name="code"
                label="Mã xác thực 6 số hoặc mã dự phòng"
                rules={[
                  { required: true, message: "Nhập mã xác thực 2FA" },
                  { min: 6, message: "Mã xác thực tối thiểu 6 ký tự" },
                ]}
              >
                <Input
                  size="large"
                  autoComplete="one-time-code"
                  placeholder="VD: 123456 hoặc ABCD-EFGH"
                />
              </Form.Item>
              <Button
                block
                type="primary"
                size="large"
                htmlType="submit"
                loading={loading}
              >
                Xác nhận đăng nhập <ArrowRightOutlined />
              </Button>
              <Button
                block
                type="link"
                icon={<ArrowLeftOutlined />}
                style={{ marginTop: 8 }}
                onClick={() => setMfaToken(null)}
              >
                Quay lại bước nhập mật khẩu
              </Button>
            </Form>
          ) : mode === "login" ? (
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
                  {
                    required: true,
                    whitespace: true,
                    message: "Nhập họ và tên",
                  },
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
                  placeholder="VD: EpuLab@2026!Secure"
                  onChange={(e) => setRegisterPassword(e.target.value)}
                />
              </Form.Item>
              {registerPassword && (
                <div style={{ marginTop: -12, marginBottom: 14 }}>
                  <Progress
                    percent={strength.percent}
                    strokeColor={strength.color}
                    showInfo={false}
                    size="small"
                  />
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 12,
                      marginTop: 2,
                    }}
                  >
                    <strong style={{ color: strength.color }}>
                      Độ mạnh: {strength.label}
                    </strong>
                    <span className="muted">{strength.hint}</span>
                  </div>
                </div>
              )}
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
            Dùng tài khoản được cấp để truy cập lớp học của bạn.
            <br />
            Mật khẩu băm Argon2id · Phiên bảo vệ bằng HttpOnly Cookie &amp;
            CSRF.
          </p>
        </div>
        <span className="muted">
          EPU Lab · Không gian thực hành, vận hành an toàn.
        </span>
      </section>
    </div>
  );
}
