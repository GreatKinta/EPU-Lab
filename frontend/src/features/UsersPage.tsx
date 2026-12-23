import { useState } from "react";
import {
  App,
  Button,
  Form,
  Input,
  Modal,
  Progress,
  Select,
  Space,
  Switch,
  Table,
  Tag,
} from "antd";
import {
  PlusOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  UnlockOutlined,
} from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, date, json } from "../lib/api";
import { evaluatePasswordStrength } from "../lib/password";
import type { Page, User } from "../lib/types";
import { useAuth } from "./auth";

function isTemporarilyLocked(item: User): boolean {
  return Boolean(item.locked_until && new Date(item.locked_until) > new Date());
}

export default function UsersPage() {
  const { user } = useAuth();
  const { message } = App.useApp();
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();
  const [editing, setEditing] = useState<User | null>(null);
  const [passwordDraft, setPasswordDraft] = useState("");

  const query = useQuery({
    queryKey: ["users", page, pageSize, search, roleFilter],
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        page_size: String(pageSize),
      });
      if (search.trim()) params.set("q", search.trim());
      if (roleFilter) params.set("role", roleFilter);
      return api<Page<User>>(`/users?${params.toString()}`);
    },
  });

  const save = useMutation({
    mutationFn: (values: Record<string, unknown>) => {
      const payload: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(values)) {
        if (v === undefined) continue;
        if (k === "student_code" || k === "phone") {
          payload[k] = v === "" ? null : v;
        } else if (v !== "") {
          payload[k] = v;
        }
      }
      return api(
        editing ? `/users/${editing.id}` : "/users",
        json(editing ? "PATCH" : "POST", payload),
      );
    },
    onSuccess: () => {
      setOpen(false);
      setPasswordDraft("");
      client.invalidateQueries({ queryKey: ["users"] });
      message.success("Đã lưu tài khoản");
    },
    onError: (e) => message.error(e.message),
  });

  const unlock = useMutation({
    mutationFn: (userId: string) => api(`/users/${userId}/unlock`, json("POST")),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["users"] });
      client.invalidateQueries({ queryKey: ["security-overview"] });
      message.success("Đã mở khóa tài khoản thành công");
    },
    onError: (e) => message.error((e as Error).message),
  });

  function show(item: User | null) {
    setEditing(item);
    setPasswordDraft("");
    form.resetFields();
    form.setFieldsValue(item || { role: "student" });
    setOpen(true);
  }

  const pwStrength = evaluatePasswordStrength(passwordDraft);

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">QUẢN TRỊ HỆ THỐNG</span>
          <h1>
            Tài khoản{" "}
            <span className="count-pill">{query.data?.total ?? 0}</span>
          </h1>
          <p className="muted">
            Cấp tài khoản, quản lý quyền truy cập, trạng thái 2FA và mở khóa tài
            khoản bị tạm khóa bảo mật.
          </p>
        </div>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={() => show(null)}
        >
          Thêm tài khoản
        </Button>
      </div>
      <div
        className="table-toolbar"
        style={{
          background: "#fff",
          border: "1px solid #e1e7dd",
          borderRadius: 12,
          marginBottom: 14,
          padding: "14px 18px",
        }}
      >
        <Space wrap>
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder="Tìm theo họ tên, MSV, email hoặc SĐT…"
            style={{ width: 310 }}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <Select
            style={{ width: 165 }}
            value={roleFilter}
            onChange={(v) => {
              setRoleFilter(v);
              setPage(1);
            }}
            options={[
              { label: "Mọi vai trò", value: "" },
              { label: "Sinh viên", value: "student" },
              { label: "Cán bộ Lab", value: "staff" },
              { label: "Quản trị viên", value: "admin" },
            ]}
          />
        </Space>
        <span className="muted">
          Hiển thị {query.data?.items?.length ?? 0} / {query.data?.total ?? 0}{" "}
          tài khoản
        </span>
      </div>
      <Table
        rowKey="id"
        loading={query.isFetching}
        dataSource={query.data?.items}
        scroll={{ x: 920 }}
        columns={[
          { title: "Họ tên", dataIndex: "full_name" },
          {
            title: "MSV",
            dataIndex: "student_code",
            render: (v?: string | null) =>
              v ? <span className="mono">{v}</span> : "—",
          },
          {
            title: "SĐT",
            dataIndex: "phone",
            render: (v?: string | null) => v || "—",
          },
          { title: "Email", dataIndex: "email" },
          {
            title: "Vai trò",
            dataIndex: "role",
            render: (v: string) => <Tag>{v}</Tag>,
          },
          {
            title: "Bảo mật & Trạng thái",
            render: (_: unknown, item: User) => (
              <Space wrap size={4}>
                {!item.is_active ? (
                  <Tag color="default">Đã vô hiệu hóa</Tag>
                ) : isTemporarilyLocked(item) ? (
                  <Tag color="red">
                    Tạm khóa ({item.failed_login_attempts || 5} lần sai)
                  </Tag>
                ) : (
                  <Tag color="green">Hoạt động</Tag>
                )}
                {item.totp_enabled && (
                  <Tag color="blue" icon={<SafetyCertificateOutlined />}>
                    2FA
                  </Tag>
                )}
              </Space>
            ),
          },
          { title: "Ngày tạo", dataIndex: "created_at", render: date },
          {
            title: "Thao tác",
            render: (_: unknown, item: User) => (
              <Space>
                <Button size="small" onClick={() => show(item)}>
                  Chỉnh sửa
                </Button>
                {isTemporarilyLocked(item) && (
                  <Button
                    size="small"
                    type="primary"
                    icon={<UnlockOutlined />}
                    loading={unlock.isPending}
                    onClick={() => unlock.mutate(item.id)}
                  >
                    Mở khóa
                  </Button>
                )}
              </Space>
            ),
          },
        ]}
        pagination={{
          current: page,
          pageSize,
          total: query.data?.total,
          showSizeChanger: true,
          pageSizeOptions: ["15", "30", "50", "100"],
          onChange: (p, ps) => {
            setPage(p);
            setPageSize(ps);
          },
        }}
      />
      {query.error && <p className="error-text">{query.error.message}</p>}
      <Modal
        title={editing ? "Chỉnh sửa tài khoản" : "Thêm tài khoản"}
        open={open}
        onCancel={() => {
          setOpen(false);
          setPasswordDraft("");
        }}
        onOk={() => form.submit()}
        confirmLoading={save.isPending}
      >
        <Form form={form} layout="vertical" onFinish={(v) => save.mutate(v)}>
          {!editing && (
            <Form.Item
              name="email"
              label="Email"
              rules={[{ required: true, type: "email" }]}
            >
              <Input />
            </Form.Item>
          )}
          <Form.Item
            name="full_name"
            label="Họ tên"
            rules={[
              { required: true, whitespace: true, message: "Nhập họ tên" },
              { max: 200 },
            ]}
          >
            <Input />
          </Form.Item>
          <Form.Item
            name="student_code"
            label="Mã sinh viên (MSV · tùy chọn)"
            rules={[
              {
                pattern: /^[A-Za-z0-9][A-Za-z0-9._-]*$/,
                message: "MSV chỉ gồm chữ, số và dấu . _ -",
              },
              { min: 2, max: 40 },
            ]}
          >
            <Input placeholder="VD: 22810310001" />
          </Form.Item>
          <Form.Item
            name="phone"
            label="Số điện thoại (tùy chọn)"
            rules={[
              {
                validator: (_, value) => {
                  if (!value || !String(value).trim()) return Promise.resolve();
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
          <Form.Item
            name="password"
            label={
              editing
                ? "Mật khẩu mới (để trống để giữ nguyên · sẽ thu hồi phiên cũ)"
                : "Mật khẩu (tối thiểu 12 ký tự)"
            }
            rules={[{ required: !editing, min: 12, max: 128 }]}
          >
            <Input.Password
              autoComplete="new-password"
              onChange={(e) => setPasswordDraft(e.target.value)}
            />
          </Form.Item>
          {passwordDraft && (
            <div style={{ marginTop: -12, marginBottom: 14 }}>
              <Progress
                percent={pwStrength.percent}
                strokeColor={pwStrength.color}
                showInfo={false}
                size="small"
              />
              <div style={{ fontSize: 12 }}>
                <strong style={{ color: pwStrength.color }}>
                  Độ mạnh: {pwStrength.label}
                </strong>{" "}
                <span className="muted">· {pwStrength.hint}</span>
              </div>
            </div>
          )}
          <Form.Item name="role" label="Vai trò">
            <Select
              disabled={editing?.id === user?.id}
              options={["student", "staff", "admin"].map((v) => ({
                value: v,
                label: v,
              }))}
            />
          </Form.Item>
          {editing && (
            <Form.Item
              name="is_active"
              label="Đang hoạt động"
              valuePropName="checked"
            >
              <Switch disabled={editing.id === user?.id} />
            </Form.Item>
          )}
        </Form>
      </Modal>
    </>
  );
}
