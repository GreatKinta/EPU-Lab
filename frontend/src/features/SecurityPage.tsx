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
  Statistic,
  Table,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import {
  CheckCircleOutlined,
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
  AuditChainStatus,
  LockedAccountItem,
  Page,
  SecurityAuditEntry,
  SecurityOverview,
} from "../lib/types";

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
  const [manualVerify, setManualVerify] = useState<AuditChainStatus | null>(
    null,
  );

  const overviewQuery = useQuery({
    queryKey: ["security-overview"],
    queryFn: () => api<SecurityOverview>("/security/overview"),
    refetchInterval: 30_000,
  });

  const auditQuery = useQuery({
    queryKey: ["security-audit", page, pageSize, severity, search],
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        page_size: String(pageSize),
      });
      if (severity) params.set("severity", severity);
      if (search.trim()) params.set("q", search.trim());
      return api<Page<SecurityAuditEntry>>(
        `/security/audit?${params.toString()}`,
      );
    },
  });

  const verifyChain = useMutation({
    mutationFn: () => api<AuditChainStatus>("/security/audit/verify"),
    onSuccess: (res) => {
      setManualVerify(res);
      queryClient.invalidateQueries({ queryKey: ["security-overview"] });
      if (res.valid) {
        message.success(
          `Chuỗi băm SHA-256 toàn vẹn (${res.checked_count} bản ghi hợp lệ)`,
        );
      } else {
        message.error(
          `Cảnh báo: Phát hiện bản ghi bị sửa đổi tại seq #${res.first_broken_seq}`,
        );
      }
    },
    onError: (e) => message.error((e as Error).message),
  });

  const unlockAccount = useMutation({
    mutationFn: (userId: string) => api(`/users/${userId}/unlock`, json("POST")),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["security-overview"] });
      queryClient.invalidateQueries({ queryKey: ["security-audit"] });
      message.success("Đã mở khóa tài khoản thành công");
    },
    onError: (e) => message.error((e as Error).message),
  });

  const overview = overviewQuery.data;
  const chain = manualVerify || overview?.audit_chain;
  const mfaPercent =
    overview && overview.total_users > 0
      ? Math.round((overview.totp_enabled_users / overview.total_users) * 100)
      : 0;

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">AN NINH HỆ THỐNG · OWASP MONITORING</span>
          <h1>An ninh &amp; Nhật ký bảo mật</h1>
          <p className="muted">
            Giám sát đăng nhập bất thường, mở khóa tài khoản brute-force và kiểm
            chứng tính toàn vẹn nhật ký bằng chuỗi băm SHA-256.
          </p>
        </div>
        <Space wrap>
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

      {chain && (
        <Alert
          type={chain.valid ? "success" : "error"}
          showIcon
          icon={
            chain.valid ? (
              <CheckCircleOutlined />
            ) : (
              <ExclamationCircleOutlined />
            )
          }
          style={{ marginBottom: 20 }}
          message={
            chain.valid
              ? `Chuỗi nhật ký SHA-256 toàn vẹn 100% (${chain.checked_count} bản ghi liên kết hợp lệ)`
              : `CẢNH BÁO TOÀN VẸN: Phát hiện sai lệch dữ liệu nhật ký tại #${chain.first_broken_seq} (${chain.first_broken_id})`
          }
          description={
            chain.latest_hash ? (
              <span className="mono" style={{ fontSize: 12 }}>
                Latest SHA-256: {chain.latest_hash}
                {chain.legacy_unhashed_count > 0
                  ? ` · (${chain.legacy_unhashed_count} bản ghi cũ trước khi nâng cấp v2-secure-web)`
                  : ""}
              </span>
            ) : (
              "Chưa có bản ghi chuỗi băm nào."
            )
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
              prefix={<SafetyCertificateOutlined style={{ color: "#1b4332" }} />}
            />
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card loading={overviewQuery.isLoading}>
            <Statistic
              title="Phiên đang hoạt động"
              value={overview?.active_sessions ?? 0}
              suffix={
                (overview?.access_denied_24h ?? 0) > 0 ? (
                  <Tag color="orange">
                    {overview?.access_denied_24h} lỗi 403
                  </Tag>
                ) : null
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

      <Card
        title="Nhật ký bảo mật & Kiểm toán (Tamper-Evident Audit Log)"
        extra={
          <Space wrap>
            <Input
              allowClear
              placeholder="Tìm hành động, IP, email..."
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
        }
      >
        <Table<SecurityAuditEntry>
          rowKey="id"
          loading={auditQuery.isLoading}
          dataSource={auditQuery.data?.items || []}
          scroll={{ x: 960 }}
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
                  <Typography.Text strong>{v}</Typography.Text>
                  <div className="muted" style={{ fontSize: 12 }}>
                    {row.entity_type}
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
