import { useState } from "react";
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Input,
  Row,
  Select,
  Space,
  Segmented,
  Statistic,
  Table,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import {
  ExclamationCircleOutlined,
  LockOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  UnlockOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, date, json } from "../lib/api";
import type {
  LockedAccountItem,
  Page,
  SecurityAuditEntry,
  SecurityOverview,
} from "../lib/types";

import { Link } from "react-router-dom";
import "./security.css";

const eventNames: Record<string, string> = {
  RoleGranted: "Cấp vai trò",
  RoleRevoked: "Thu hồi vai trò",
  ProjectShared: "Chia sẻ dự án",
  ProjectShareRevoked: "Thu hồi chia sẻ",
  SharedProjectOpened: "Mở bản sao",
  LabAccessDenied: "Từ chối truy cập Lab",
  IoTCommandQueued: "Gửi lệnh IoT",
  SimulationStarted: "Bắt đầu mô phỏng",
  SimulationStopped: "Dừng mô phỏng",
  SubmissionCreated: "Nộp bài",
  GradeChanged: "Cập nhật điểm",
  ClassCreated: "Tạo lớp",
  AssignmentCreated: "Giao bài",
  AlertResolved: "Đã xử lý cảnh báo",
  AlertAssigned: "Tiếp nhận cảnh báo",
  SessionRevoked: "Thu hồi phiên",
  LoginSuccess: "Đăng nhập",
  LoginFailed: "Đăng nhập thất bại",
  AccessDenied: "Từ chối truy cập",
};
const clock = (at: string) =>
  new Date(at).toLocaleTimeString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
  });

function Activity({ data }: { data: SecurityOverview }) {
  const max = Math.max(1, ...data.timeline.map((b) => b.total));
  return (
    <section
      className="sec-activity"
      aria-label="Hoạt động bảo mật trong 24 giờ"
    >
      <div className="sec-metrics">
        <div>
          <span>Phiên đăng nhập còn hạn</span>
          <b>{data.active_sessions}</b>
        </div>
        <div>
          <span>Đang mô phỏng IoT</span>
          <b>{data.live_runs}</b>
        </div>
        <div>
          <span>Từ chối truy cập · 24h</span>
          <b>{data.access_denied_24h}</b>
        </div>
        <div>
          <span>Trong đó tại Lab</span>
          <b>{data.lab_denials}</b>
        </div>
      </div>
      <div className="sec-chart">
        <div>
          <strong>Hoạt động trong 24 giờ</strong>
          <span>Mỗi cột 2 giờ · giờ Việt Nam</span>
        </div>
        <div className="sec-bars">
          {data.timeline.map((b, i) => (
            <Tooltip
              key={b.at}
              title={
                clock(b.at) +
                " · " +
                b.total +
                " sự kiện · " +
                b.lab +
                " Lab · " +
                b.alert +
                " cảnh báo"
              }
            >
              <div
                tabIndex={0}
                aria-label={
                  clock(b.at) +
                  ", " +
                  b.total +
                  " sự kiện, " +
                  b.alert +
                  " cảnh báo"
                }
              >
                <div
                  className="sec-stack"
                  style={{ height: (b.total / max) * 100 + "%" }}
                >
                  <i
                    style={{
                      height: (b.total ? (100 * b.alert) / b.total : 0) + "%",
                    }}
                  />
                </div>
                <small>{i % 2 === 0 ? clock(b.at) : ""}</small>
              </div>
            </Tooltip>
          ))}
        </div>
        <div className="sec-legend">
          <span>Thông tin</span>
          <span>Cảnh báo và nghiêm trọng</span>
        </div>
      </div>
    </section>
  );
}

const severityColors: Record<string, string> = {
  INFO: "blue",
  WARNING: "orange",
  CRITICAL: "red",
};

export default function SecurityPage() {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [severity, setSeverity] = useState<string>("");
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState("all");
  const [operation, setOperation] = useState("");
  const overviewQuery = useQuery({
    queryKey: ["security-overview"],
    queryFn: () => api<SecurityOverview>("/security/overview"),
    refetchInterval: 30_000,
  });

  const auditQuery = useQuery({
    queryKey: [
      "security-audit",
      page,
      pageSize,
      severity,
      search,
      scope,
      operation,
    ],
    refetchInterval: 30000,
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        page_size: String(pageSize),
      });
      params.set("scope", scope);
      if (operation) params.set("action", operation);
      if (severity) params.set("severity", severity);
      if (search.trim()) params.set("q", search.trim());
      return api<Page<SecurityAuditEntry>>(
        `/security/audit?${params.toString()}`,
      );
    },
  });

  const handle = useMutation({
    mutationFn: (row: SecurityAuditEntry) =>
      api(
        "/security/alerts/" + row.id,
        json("POST", { status: row.incident ? "resolved" : "investigating" }),
      ),
    onSuccess: () => message.success("Đã cập nhật cảnh báo"),
    onError: (e) => message.error(e.message),
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["security-audit"] }),
        queryClient.invalidateQueries({ queryKey: ["security-overview"] }),
      ]);
    },
  });
  const verifyChain = useMutation({
    mutationFn: async () => {
      const current = await overviewQuery.refetch({ throwOnError: true });
      return current.data!.audit_chain;
    },
    onSuccess: (res) =>
      res.valid
        ? message.success("Đã kiểm tra " + res.checked_count + " bản ghi")
        : message.error("Sai lệch tại bản ghi #" + res.first_broken_seq),
    onError: (e) => message.error(e.message),
  });

  const unlockAccount = useMutation({
    mutationFn: (userId: string) =>
      api(`/users/${userId}/unlock`, json("POST")),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["security-overview"] });
      queryClient.invalidateQueries({ queryKey: ["security-audit"] });
      message.success("Đã mở khóa tài khoản thành công");
    },
    onError: (e) => message.error((e as Error).message),
  });

  const overview = overviewQuery.data;
  const chain = overview?.audit_chain;
  const mfaPercent =
    overview && overview.total_users > 0
      ? Math.round((overview.totp_enabled_users / overview.total_users) * 100)
      : 0;

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">EPU LAB　 /　 TRUNG TÂM AN NINH</span>
          <h1>An ninh &amp; Nhật ký bảo mật</h1>
          <p className="muted">
            Theo dõi đăng nhập, phân quyền và hoạt động phòng Lab. Số liệu tự
            cập nhật mỗi 30 giây.
          </p>
        </div>
        <Space wrap>
          <Link to="/security-lab">Security Lab ↗</Link>
          <Button
            icon={<ReloadOutlined />}
            onClick={() => {
              overviewQuery.refetch();
              auditQuery.refetch();
            }}
          >
            Làm mới
          </Button>
          <Button
            type="primary"
            icon={<SafetyCertificateOutlined />}
            loading={verifyChain.isPending}
            onClick={() => verifyChain.mutate()}
          >
            Kiểm chứng chuỗi băm SHA-256
          </Button>
        </Space>
      </div>

      {overviewQuery.isError && (
        <Alert
          type="error"
          showIcon
          title="Không thể cập nhật tổng quan. Dữ liệu hiển thị có thể đã cũ."
        />
      )}
      {overview && <Activity data={overview} />}
      {chain && (
        <Alert
          type={
            !chain.valid ? "error" : chain.checked_count ? "success" : "info"
          }
          showIcon
          style={{ marginBottom: 16 }}
          title={
            !chain.valid
              ? "Phát hiện sai lệch tại bản ghi #" + chain.first_broken_seq
              : chain.checked_count
                ? "Không phát hiện sai lệch trong " +
                  chain.checked_count +
                  " bản ghi đã kiểm tra"
                : "Chưa có bản ghi để kiểm tra"
          }
          description={
            <div className="sec-proof">
              <span>
                Kiểm chứng lúc{" "}
                {new Date(overview!.checked_at).toLocaleString("vi-VN", {
                  timeZone: "Asia/Ho_Chi_Minh",
                })}{" "}
                · {chain.legacy_unhashed_count} bản ghi cũ ngoài phạm vi
              </span>
              {chain.latest_hash && (
                <details>
                  <summary>Xem mã SHA-256 cuối chuỗi</summary>
                  <code>{chain.latest_hash}</code>
                </details>
              )}
            </div>
          }
        />
      )}

      <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
        <Col xs={24} sm={12} lg={6}>
          <Card loading={overviewQuery.isLoading}>
            <Statistic
              title="Đăng nhập thất bại (24h)"
              value={overview?.failed_logins_24h ?? 0}
              prefix={<WarningOutlined style={{ color: "#d46b08" }} />}
            />
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card loading={overviewQuery.isLoading}>
            <Statistic
              title="Cảnh báo CRITICAL (24h)"
              value={overview?.critical_alerts_24h ?? 0}
              valueStyle={{
                color:
                  (overview?.critical_alerts_24h ?? 0) > 0
                    ? "#cf1322"
                    : "#1b4332",
              }}
              prefix={<ExclamationCircleOutlined />}
            />
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card loading={overviewQuery.isLoading}>
            <Statistic
              title="Tài khoản bật 2FA"
              value={`${overview?.totp_enabled_users ?? 0}/${overview?.total_users ?? 0}`}
              suffix={<Tag color="blue">{mfaPercent}%</Tag>}
              prefix={
                <SafetyCertificateOutlined style={{ color: "#1b4332" }} />
              }
            />
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card loading={overviewQuery.isLoading}>
            <Statistic
              title="Phủ sóng E2EE · Tin nhắn mã hóa"
              value={`${overview?.e2ee_enabled_users ?? 0}/${overview?.total_users ?? 0}`}
              suffix={
                <Tag color="green">
                  {overview?.e2ee_messages_total ?? 0} tin E2EE
                </Tag>
              }
              prefix={<LockOutlined style={{ color: "#2c5142" }} />}
            />
          </Card>
        </Col>
      </Row>

      {(overview?.locked_accounts?.length ?? 0) > 0 && (
        <Card
          style={{ marginBottom: 20 }}
          title={
            <Space>
              <LockOutlined style={{ color: "#cf1322" }} />
              <span>
                Tài khoản đang bị tạm khóa ({overview?.locked_accounts.length})
              </span>
            </Space>
          }
        >
          <Table<LockedAccountItem>
            rowKey="id"
            size="small"
            pagination={false}
            dataSource={overview?.locked_accounts || []}
            columns={[
              { title: "Họ tên", dataIndex: "full_name" },
              {
                title: "Email",
                dataIndex: "email",
                render: (v: string) => <span className="mono">{v}</span>,
              },
              {
                title: "Số lần sai",
                dataIndex: "failed_login_attempts",
                render: (v: number) => <Tag color="red">{v} lần</Tag>,
              },
              {
                title: "Khóa đến",
                dataIndex: "locked_until",
                render: (v: string) => date(v),
              },
              {
                title: "Thao tác",
                render: (_, record) => (
                  <Button
                    size="small"
                    type="primary"
                    icon={<UnlockOutlined />}
                    loading={unlockAccount.isPending}
                    onClick={() => unlockAccount.mutate(record.id)}
                  >
                    Mở khóa
                  </Button>
                ),
              },
            ]}
          />
        </Card>
      )}

      <Card className="sec-log">
        <div className="sec-head">
          <h2>Nhật ký bảo mật</h2>
          <Segmented
            aria-label="Phạm vi nhật ký"
            value={scope}
            onChange={(v) => {
              setScope(String(v));
              setOperation("");
              setSeverity("");
              setSearch("");
              setPage(1);
            }}
            options={[
              { label: "Tất cả", value: "all" },
              { label: "Phòng Lab", value: "lab" },
              { label: "Cảnh báo", value: "alerts" },
            ]}
          />
        </div>
        <Space wrap style={{ marginBottom: 16 }}>
          {scope === "lab" && (
            <Select
              aria-label="Sự kiện Lab"
              style={{ width: 215 }}
              value={operation}
              onChange={(v) => {
                setOperation(v);
                setPage(1);
              }}
              options={[
                { label: "Mọi sự kiện Lab", value: "" },
                ...[
                  "LabAccessDenied",
                  "RoleGranted",
                  "RoleRevoked",
                  "ProjectShared",
                  "SharedProjectOpened",
                  "ProjectShareRevoked",
                  "SimulationStarted",
                  "IoTCommandQueued",
                  "SimulationStopped",
                  "SubmissionCreated",
                  "GradeChanged",
                  "ClassCreated",
                  "AssignmentCreated",
                ].map((value) => ({ value, label: eventNames[value] })),
              ]}
            />
          )}
          <Input
            allowClear
            placeholder="Mã đối tượng, IP, email…"
            prefix={<SearchOutlined />}
            style={{ width: 230 }}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <Select
            style={{ width: 150 }}
            value={severity}
            onChange={(v) => {
              setSeverity(v);
              setPage(1);
            }}
            options={[
              { label: "Mọi mức độ", value: "" },
              { label: "INFO", value: "INFO" },
              { label: "WARNING", value: "WARNING" },
              { label: "CRITICAL", value: "CRITICAL" },
            ]}
          />
        </Space>
        {auditQuery.isError && (
          <Alert type="error" title="Không tải được nhật ký" />
        )}
        <Table<SecurityAuditEntry>
          size="small"
          expandable={{
            expandedRowRender: (row) => (
              <div className="sec-detail">
                <strong>{row.action}</strong>
                <span>Mã đối tượng · {row.entity_id}</span>
                {row.entity_type === "lab" && (
                  <span>
                    Vai trò · {String(row.after?.role)}　Thao tác ·{" "}
                    {String(row.after?.operation)}
                  </span>
                )}
                {row.entity_type === "lab" && row.after?.recipient != null && (
                  <span>Người nhận · {String(row.after.recipient)}</span>
                )}
                {row.entity_type === "lab" &&
                  row.after?.assigned_role != null && (
                    <span>
                      Vai trò liên quan · {String(row.after.assigned_role)}
                    </span>
                  )}
                {row.incident && (
                  <span>
                    {row.incident.by} · {date(row.incident.at)}
                  </span>
                )}
              </div>
            ),
          }}
          rowKey="id"
          loading={auditQuery.isLoading}
          dataSource={auditQuery.data?.items || []}
          scroll={{ x: 1120 }}
          pagination={{
            current: page,
            pageSize,
            total: auditQuery.data?.total || 0,
            showSizeChanger: true,
            pageSizeOptions: ["10", "15", "30"],
            onChange: (p, ps) => {
              setPage(p);
              setPageSize(ps);
            },
          }}
          columns={[
            {
              title: "Seq",
              dataIndex: "chain_seq",
              width: 72,
              render: (v: number | null) =>
                v ? <span className="mono">#{v}</span> : "—",
            },
            {
              title: "Mức độ",
              dataIndex: "severity",
              width: 105,
              render: (v: string) => (
                <Tag color={severityColors[v] || "default"}>{v}</Tag>
              ),
            },
            {
              title: "Hành động",
              dataIndex: "action",
              width: 210,
              render: (v: string, row) => (
                <div>
                  <Typography.Text strong>{eventNames[v] || v}</Typography.Text>
                  <div className="muted" style={{ fontSize: 12 }}>
                    {row.entity_type === "lab"
                      ? "Lab · " + String(row.after?.operation ?? v)
                      : row.entity_type}
                  </div>
                </div>
              ),
            },
            {
              title: "Người thực hiện",
              render: (_, row) =>
                row.actor_email ? (
                  <div>
                    <div>{row.actor_name}</div>
                    <span className="mono muted" style={{ fontSize: 12 }}>
                      {row.actor_email}
                    </span>
                  </div>
                ) : (
                  <span className="muted">Hệ thống</span>
                ),
            },
            {
              title: "Xử lý",
              width: 154,
              render: (_, row) =>
                row.severity === "INFO" ? (
                  "—"
                ) : row.incident?.status === "resolved" ? (
                  <Tag color="green">Đã xử lý</Tag>
                ) : (
                  <div>
                    {row.incident && (
                      <small>
                        Đang xử lý · {row.incident.by}
                        <br />
                      </small>
                    )}
                    <Button
                      size="small"
                      disabled={handle.isPending}
                      onClick={() => handle.mutate(row)}
                    >
                      {row.incident ? "Hoàn tất" : "Tiếp nhận"}
                    </Button>
                  </div>
                ),
            },
            {
              title: "IP nguồn",
              dataIndex: "ip_address",
              width: 130,
              render: (v: string | null) =>
                v ? <span className="mono">{v}</span> : "—",
            },
            {
              title: "Mã băm SHA-256",
              dataIndex: "entry_hash",
              width: 155,
              render: (v: string | null) =>
                v ? (
                  <Tooltip title={v}>
                    <Typography.Text code style={{ fontSize: 11 }}>
                      {v.slice(0, 14)}…
                    </Typography.Text>
                  </Tooltip>
                ) : (
                  "—"
                ),
            },
            {
              title: "Thời gian",
              dataIndex: "created_at",
              width: 160,
              render: (v: string) => date(v),
            },
          ]}
        />
      </Card>
    </>
  );
}
