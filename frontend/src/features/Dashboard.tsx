import {
  Space,
  Alert,
  Button,
  Card,
  Col,
  Row,
  Statistic,
  Table,
  Tag,
} from "antd";
import {
  ArrowRightOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  ExperimentOutlined,
  SwapOutlined,
} from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api, date } from "../lib/api";
import type { LoanStatus } from "../lib/types";
import { useAuth } from "./auth";
import { loanColors, loanLabels } from "./LoansPage";
interface Summary {
  equipment_count: number;
  available_units: number;
  active_loans: number;
  pending_loans: number;
  overdue_loans: number;
  returned_loans: number;
  recent_loans: { id: string; code: string; status: string; due_at: string }[];
  popular_equipment: { name: string; quantity: number }[];
}
export default function Dashboard() {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ["summary"],
    queryFn: () => api<Summary>("/dashboard/summary"),
    refetchInterval: 15000,
  });
  const data = query.data;
  const role = sessionStorage.getItem("lab-role") || user?.role;
  const learning = role === "lecturer" || role === "student";
  const lab = useQuery({
    queryKey: ["workspace", user?.id, role],
    queryFn: () =>
      api<{
        class: unknown[];
        task: { data: { due: string; title: string } }[];
        submission: unknown[];
        project: unknown[];
      }>("/lab/workspace"),
    enabled: learning,
  });
  const next = lab.data?.task
    .filter((t) => Date.parse(t.data.due) > Date.now())
    .sort((a, b) => Date.parse(a.data.due) - Date.parse(b.data.due))[0];
  if (learning && lab.data)
    return (
      <section className="learning">
        <div className="page-heading">
          <div>
            <span className="eyebrow">
              {role === "lecturer" ? "GIẢNG DẠY" : "THỰC HÀNH"}　 /　 EPU LAB
            </span>
            <h1>Chào {user?.full_name.split(" ").at(-1)}</h1>
          </div>
          <Link to="/classes">
            <Button>Lớp học của tôi</Button>
          </Link>
        </div>
        <div className="dashboard-banner">
          <div>
            <Tag color="green">IoT STUDIO</Tag>
            <h2>
              {role === "lecturer"
                ? "Tổ chức buổi thực hành"
                : "Bắt đầu từ một mạch điện"}
            </h2>
            <p>18 bài mẫu · Python và Blockly · Dữ liệu MQTT trực tiếp</p>
            <Link to={role === "lecturer" ? "/classes" : "/lab"}>
              {role === "lecturer"
                ? "Giao bài và nhận xét"
                : "Mở phòng Lab IoT"}{" "}
              <ArrowRightOutlined />
            </Link>
          </div>
          <svg viewBox="0 0 320 180" width="34%" aria-hidden="true">
            <g fill="none" stroke="#448673" strokeWidth="3">
              {[0, 1, 2, 3].map((i) => (
                <path
                  key={i}
                  d={`M20 ${26 + i * 34} h45 l28 24 h105 l30 -20 h70`}
                />
              ))}
            </g>
            <rect
              x="103"
              y="14"
              width="94"
              height="150"
              rx="10"
              fill="#134438"
            />
            <rect x="118" y="39" width="64" height="75" rx="3" fill="#c6d6c9" />
            <text
              x="150"
              y="81"
              fontSize="13"
              textAnchor="middle"
              fill="#224437"
            >
              ESP32
            </text>
            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (
              <g key={i} fill="#dcb269">
                <circle cx="108" cy={27 + i * 14} r="3" />
                <circle cx="192" cy={27 + i * 14} r="3" />
              </g>
            ))}
            <circle cx="150" cy="137" r="5" fill="#adf9b1" />
          </svg>
        </div>
        <div className="stock-grid">
          {[
            ["Dự án", lab.data.project.length, "projects"],
            ["Lớp học", lab.data.class.length, "classes"],
            ["Bài được giao", lab.data.task.length, "classes"],
            ["Lượt nộp", lab.data.submission.length, "classes"],
          ].map(([title, n, to]) => (
            <Link key={title} to={"/" + to}>
              <small>{title}</small>
              <h2>{n}</h2>
            </Link>
          ))}
        </div>
        <Card title="Tiếp tục học tập" style={{ marginTop: 18 }}>
          <Space wrap>
            <Link to="/projects">
              <Button>Dự án đã lưu</Button>
            </Link>
            <Link to="/lab">
              <Button type="primary">Thư viện mạch</Button>
            </Link>
            <Link to="/loans/new">
              <Button>Mượn linh kiện</Button>
            </Link>
          </Space>
          {next && (
            <p>
              Hạn gần nhất · {next.data.title} · {date(next.data.due)}
            </p>
          )}
        </Card>
      </section>
    );
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">PHÒNG LAB · TỔNG QUAN</span>
          <h1>
            Chào {user?.full_name.split(" ").at(-1)},<br />
            một ngày khám phá mới.
          </h1>
          <p className="muted">
            Mọi tài nguyên trong tầm tay. Mọi lượt mượn đều có dấu vết.
          </p>
        </div>
        <Link to="/loans/new">
          <Button type="primary" size="large">
            Tạo phiếu mượn <ArrowRightOutlined />
          </Button>
        </Link>
      </div>
      <div className="dashboard-banner">
        <div>
          <Tag color="green">EPU LAB / WORKSPACE</Tag>
          <h2>
            Thực hành hôm nay.
            <br />
            Kiến tạo ngày mai.
          </h2>
          <p>Lắp mạch, viết Python và xem tín hiệu cảm biến trực tiếp.</p>
          <Link to="/lab">
            Mở phòng Lab IoT <ArrowRightOutlined />
          </Link>
        </div>
        <div className="banner-art">
          <ExperimentOutlined />
          <div className="orbit orbit-one" />
          <div className="orbit orbit-two" />
          <span className="art-dot" />
        </div>
      </div>
      {query.error && (
        <Alert
          type="error"
          showIcon
          title={query.error.message}
          action={<Button onClick={() => query.refetch()}>Thử lại</Button>}
        />
      )}
      <Row gutter={[20, 20]} className="stats-row">
        {[
          {
            title: "Loại thiết bị",
            value: data?.equipment_count,
            icon: <ExperimentOutlined />,
            note: `${data?.available_units ?? "—"} đơn vị khả dụng`,
          },
          {
            title: "Phiếu đang mượn / giữ chỗ",
            value: data?.active_loans,
            icon: <SwapOutlined />,
            note: `${data?.pending_loans ?? "—"} phiếu chờ duyệt`,
          },
          {
            title: "Phiếu quá hạn",
            value: data?.overdue_loans,
            icon: <ClockCircleOutlined />,
            note: "Cần theo dõi và nhận trả",
          },
          {
            title: "Phiếu đã hoàn trả",
            value: data?.returned_loans,
            icon: <CheckCircleOutlined />,
            note: "Đã kiểm tra & hoàn tất nhập kho",
          },
        ].map((x) => (
          <Col xs={24} sm={12} xl={6} key={x.title}>
            <Card loading={query.isLoading}>
              <div className="stat-label">
                {x.title}
                {x.icon}
              </div>
              <Statistic value={x.value ?? "—"} />
              <small className="muted">{x.note}</small>
            </Card>
          </Col>
        ))}
      </Row>
      <Row gutter={[20, 20]}>
        <Col xs={24} xl={16}>
          <Card
            title="Phiếu mượn gần đây"
            extra={
              <Link to="/loans">
                Xem tất cả <ArrowRightOutlined />
              </Link>
            }
          >
            <Table
              rowKey="id"
              dataSource={data?.recent_loans || []}
              pagination={false}
              columns={[
                {
                  title: "Phiếu mượn",
                  dataIndex: "code",
                  render: (v: string, item: { id: string }) => (
                    <Link to={`/loans/${item.id}`}>{v}</Link>
                  ),
                },
                {
                  title: "Trạng thái",
                  dataIndex: "status",
                  render: (v: LoanStatus) => (
                    <Tag color={loanColors[v]}>{loanLabels[v] || v}</Tag>
                  ),
                },
                { title: "Hạn trả", dataIndex: "due_at", render: date },
              ]}
            />
          </Card>
        </Col>
        <Col xs={24} xl={8}>
          <Card title="Thiết bị được mượn nhiều">
            <div className="popular-list">
              {data?.popular_equipment.length ? (
                data.popular_equipment.map((item, i) => (
                  <div key={i}>
                    <span className="rank">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <strong>{item.name}</strong>
                    <Tag>{item.quantity} lượt đơn vị</Tag>
                  </div>
                ))
              ) : (
                <p className="muted">
                  Thống kê xuất hiện khi có phiếu được duyệt.
                </p>
              )}
            </div>
          </Card>
        </Col>
      </Row>
    </>
  );
}
