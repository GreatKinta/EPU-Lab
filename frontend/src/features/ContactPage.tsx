import { useEffect, useState, useRef } from "react";
import {
  Alert,
  App,
  Button,
  Pagination,
  Descriptions,
  Empty,
  Form,
  Input,
  Modal,
  Spin,
  Select,
  Space,
  Tag,
  Typography,
} from "antd";
import {
  ClockCircleOutlined,
  EnvironmentOutlined,
  MailOutlined,
  PhoneOutlined,
  SendOutlined,
} from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import "./inbox.css";
import { useLocation, useNavigate } from "react-router-dom";
import { api, date, json } from "../lib/api";
import type {
  ContactCategory,
  ContactMessage,
  ContactStatus,
  Page,
} from "../lib/types";
import { useAuth } from "./auth";

const categoryLabels: Record<ContactCategory, string> = {
  GENERAL: "Hỗ trợ chung",
  EQUIPMENT_ISSUE: "Báo hỏng / sự cố thiết bị",
  LOAN_SUPPORT: "Hỗ trợ phiếu mượn",
  OTHER: "Khác",
};

const statusLabels: Record<ContactStatus, string> = {
  OPEN: "Mới tiếp nhận",
  IN_PROGRESS: "Đang xử lý",
  RESOLVED: "Đã xử lý",
};

const statusColors: Record<ContactStatus, string> = {
  OPEN: "gold",
  IN_PROGRESS: "processing",
  RESOLVED: "green",
};

export default function ContactPage() {
  const { user } = useAuth();
  const isStaff = user?.role === "admin" || user?.role === "staff";
  const { message } = App.useApp();
  const client = useQueryClient();
  const location = useLocation();
  const [form] = Form.useForm();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const id = params.get("ticket");
  const [creating, compose] = useState(false);
  const open = (ticket: string) => navigate("/contact?ticket=" + ticket);

  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<string | undefined>();
  const [categoryFilter, setCategoryFilter] = useState<string | undefined>();

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const cat = params.get("category") as ContactCategory | null;
    const eqCode = params.get("equipment_code");
    const next: Record<string, string> = {};
    if (cat && cat in categoryLabels) next.category = cat;
    if (eqCode) next.equipment_code = eqCode;
    if (Object.keys(next).length > 0) {
      compose(true);
      form.setFieldsValue(next);
    }
  }, [location.search, form]);

  const listQuery = useQuery({
    refetchInterval: 5000,
    queryKey: [
      "contact",
      user?.id,
      user?.role,
      page,
      statusFilter,
      categoryFilter,
    ],
    queryFn: () =>
      api<Page<ContactMessage>>(
        `/contact?${new URLSearchParams({
          page: String(page),
          page_size: "10",
          ...(statusFilter ? { status: statusFilter } : {}),
          ...(categoryFilter ? { category: categoryFilter } : {}),
        })}`,
      ),
  });

  const submitMutation = useMutation({
    mutationFn: (values: {
      category: ContactCategory;
      equipment_code?: string;
      subject: string;
      message: string;
    }) =>
      api<ContactMessage>(
        "/contact",
        json("POST", {
          category: values.category,
          subject: values.subject,
          message: values.message,
          equipment_code: values.equipment_code?.trim() || null,
        }),
      ),
    onSuccess: (item) => {
      compose(false);
      setPage(1);
      setStatusFilter(undefined);
      setCategoryFilter(undefined);
      open(item.id);
      form.resetFields();
      form.setFieldsValue({ category: "GENERAL" });
      client.invalidateQueries({ queryKey: ["contact"] });
      message.success("Đã gửi yêu cầu liên hệ tới phòng Lab");
    },
    onError: (e) => message.error((e as Error).message),
  });

  return (
    <>
      <div className={"tc-top" + (id ? " has-chat" : "")}>
        <div>
          <h1>Hộp thư hỗ trợ</h1>
          <p>
            {isStaff
              ? "Tiếp nhận, trao đổi và xử lý yêu cầu của phòng Lab."
              : "Mỗi phiếu là một cuộc trò chuyện với phòng Lab."}
          </p>
        </div>
        <Button type="primary" onClick={() => compose(true)}>
          Tạo phiếu hỗ trợ
        </Button>
      </div>
      <div className={"tc-layout " + (id ? "tc-selected" : "")}>
        <aside className="tc-list">
          <div className="tc-filters">
            <Select
              aria-label="Trạng thái"
              placeholder="Trạng thái"
              allowClear
              value={statusFilter}
              onChange={(v) => {
                setStatusFilter(v);
                setPage(1);
              }}
              options={Object.entries(statusLabels).map(([value, label]) => ({
                value,
                label,
              }))}
            />
            <Select
              aria-label="Loại phiếu"
              placeholder="Loại phiếu"
              allowClear
              value={categoryFilter}
              onChange={(v) => {
                setCategoryFilter(v);
                setPage(1);
              }}
              options={Object.entries(categoryLabels).map(([value, label]) => ({
                value,
                label,
              }))}
            />
          </div>
          <div className="tc-scroll">
            {listQuery.isPending ? (
              <Spin />
            ) : listQuery.isError ? (
              <Alert type="error" title={listQuery.error.message} />
            ) : !listQuery.data.items.length ? (
              <Empty description="Chưa có phiếu phù hợp" />
            ) : (
              listQuery.data.items.map((t) => (
                <button
                  className="tc-ticket"
                  key={t.id}
                  aria-pressed={t.id === id}
                  onClick={() => open(t.id)}
                >
                  <small>
                    <Tag color={statusColors[t.status]}>
                      {statusLabels[t.status]}
                    </Tag>{" "}
                    {date(t.updated_at)}
                  </small>
                  <b>{t.subject}</b>
                  <span>
                    {isStaff ? t.sender_name : categoryLabels[t.category]} · #
                    {t.id.slice(0, 8)}
                  </span>
                </button>
              ))
            )}
          </div>
          <Pagination
            simple
            hideOnSinglePage
            pageSize={10}
            total={listQuery.data?.total}
            current={page}
            onChange={(v) => setPage(v)}
          />
        </aside>
        {id ? (
          <Chat key={id} id={id} back={() => navigate("/contact")} />
        ) : (
          <div className="tc-empty">
            <MailOutlined style={{ fontSize: 40 }} />
            <b>Chọn một cuộc trò chuyện</b>
            <p>Gửi phiếu hỗ trợ mới hoặc mở lại lịch sử bên trái.</p>
            <Button onClick={() => compose(true)}>Bắt đầu trao đổi</Button>
          </div>
        )}
      </div>
      <details className="tc-info">
        <summary>Thông tin liên hệ và giờ trực phòng Lab</summary>{" "}
        <Descriptions
          column={1}
          size="small"
          items={[
            {
              key: "addr",
              label: (
                <Space size={6}>
                  <EnvironmentOutlined /> Địa điểm
                </Space>
              ),
              children:
                "Phòng Thực hành CNTT · Trường ĐH Điện lực, 235 Hoàng Quốc Việt, Hà Nội",
            },
            {
              key: "hours",
              label: (
                <Space size={6}>
                  <ClockCircleOutlined /> Giờ trực Lab
                </Space>
              ),
              children: "Thứ 2 – Thứ 6 · 07:30 – 17:00 (trừ ngày lễ)",
            },
            {
              key: "phone",
              label: (
                <Space size={6}>
                  <PhoneOutlined /> Hotline trực Lab
                </Space>
              ),
              children: "024 2245 2662 (máy lẻ 204)",
            },
            {
              key: "email",
              label: (
                <Space size={6}>
                  <MailOutlined /> Email hỗ trợ
                </Space>
              ),
              children: "epulab.support@epu.vn",
            },
          ]}
        />
        <Alert
          style={{ marginTop: 16, marginBottom: 0 }}
          type="info"
          showIcon
          title="Hướng dẫn báo hỏng thiết bị"
          description="Vui lòng ghi rõ mã thiết bị (VD: EQ-0001) và mô tả tình trạng thực tế để cán bộ phòng Lab kiểm tra, thay thế kịp thời."
        />
      </details>
      <Modal
        forceRender
        title="Gửi phiếu hỗ trợ"
        open={creating}
        footer={null}
        onCancel={() => {
          compose(false);
          if (!id) navigate("/contact", { replace: true });
        }}
      >
        <p>
          Nội dung gửi đến nhóm hỗ trợ, không mã hóa đầu cuối. Không gửi mật
          khẩu hay mã xác thực.
        </p>
        <Form
          form={form}
          layout="vertical"
          requiredMark={false}
          initialValues={{ category: "GENERAL" }}
          onFinish={(values) => submitMutation.mutate(values)}
        >
          <div className="form-pair">
            <Form.Item
              name="category"
              label="Loại yêu cầu"
              rules={[{ required: true, message: "Chọn loại yêu cầu" }]}
            >
              <Select
                options={Object.entries(categoryLabels).map(
                  ([value, label]) => ({ value, label }),
                )}
              />
            </Form.Item>
            <Form.Item
              name="equipment_code"
              label="Mã thiết bị liên quan (tùy chọn)"
              rules={[{ max: 80 }]}
            >
              <Input placeholder="VD: EQ-0001" />
            </Form.Item>
          </div>
          <Form.Item
            name="subject"
            label="Tiêu đề"
            rules={[
              {
                required: true,
                whitespace: true,
                message: "Nhập tiêu đề yêu cầu",
              },
              { min: 3, message: "Tiêu đề tối thiểu 3 ký tự" },
              { max: 200 },
            ]}
          >
            <Input placeholder="VD: Cảm biến siêu âm HC-SR04 không trả tín hiệu" />
          </Form.Item>
          <Form.Item
            name="message"
            label="Nội dung chi tiết"
            rules={[
              {
                required: true,
                whitespace: true,
                message: "Nhập nội dung chi tiết",
              },
              { min: 5, message: "Nội dung tối thiểu 5 ký tự" },
              { max: 3000 },
            ]}
          >
            <Input.TextArea
              rows={4}
              placeholder="Mô tả chi tiết tình trạng thiết bị, thời gian phát sinh hoặc câu hỏi cần hỗ trợ..."
            />
          </Form.Item>
          <Space
            style={{ width: "100%", justifyContent: "space-between" }}
            wrap
          >
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Người gửi: <b>{user?.full_name}</b>
              {user?.student_code ? ` (${user.student_code})` : ""} ·{" "}
              {user?.email}
            </Typography.Text>
            <Button
              type="primary"
              htmlType="submit"
              icon={<SendOutlined />}
              loading={submitMutation.isPending}
            >
              Gửi yêu cầu
            </Button>
          </Space>
        </Form>
      </Modal>
    </>
  );
}
type Reply = {
  id: number;
  name: string;
  support: boolean;
  mine: boolean;
  body: string;
  created_at: string;
};
type Thread = { ticket: ContactMessage; replies: Reply[]; older: boolean };
function Chat({ id, back }: { id: string; back: () => void }) {
  const { user } = useAuth();
  const staff = user?.role === "staff" || user?.role === "admin";
  const client = useQueryClient();
  const { message } = App.useApp();
  const [text, write] = useState("");
  const [before, seek] = useState<number>();
  const box = useRef<HTMLDivElement>(null);
  const bottom = useRef(true);
  const path = "/contact/" + encodeURIComponent(id);
  const key = ["support-thread", user?.id, user?.role, id];
  const query = useQuery({
    queryKey: [...key, before],
    queryFn: () =>
      api<Thread>(path + "/thread" + (before ? "?before=" + before : "")),
    retry: false,
    refetchInterval: before ? false : 3000,
  });
  const data = query.data;
  const ticket = data?.ticket;
  const latest = data?.replies.at(-1)?.id;
  useEffect(() => {
    const container = box.current;
    if (!container) return;
    const align = () => {
      if (bottom.current) container.scrollTop = container.scrollHeight;
    };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(container);
    return () => observer.disconnect();
  }, [latest, ticket?.id, before]);
  const update = useMutation({
    mutationFn: (change: { status: ContactStatus } | { body: string }) =>
      "status" in change
        ? api(path, json("PATCH", change))
        : api(path + "/thread", json("POST", change)),
    onSuccess: (_, v) => {
      if ("body" in v) {
        write("");
        bottom.current = true;
      }
    },
    onError: (e) => message.error(e.message),
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: key }),
        client.invalidateQueries({ queryKey: ["contact"] }),
      ]);
    },
  });
  const send = () => {
    if (
      text.trim() &&
      !update.isPending &&
      !before &&
      ticket?.status !== "RESOLVED"
    )
      update.mutate({ body: text.trim() });
  };
  if (query.isError)
    return (
      <div className="tc-empty">
        <Alert type="warning" title={query.error.message} />
        <Button onClick={back}>Về danh sách</Button>
        <Button onClick={() => void query.refetch()}>Thử lại</Button>
      </div>
    );
  if (!data || !ticket)
    return (
      <div className="tc-empty">
        <Spin />
      </div>
    );
  const closed = ticket.status === "RESOLVED";
  const mine = user?.id === ticket.user_id;
  const messages: Reply[] = [
    ...(!data.older
      ? [
          {
            id: 0,
            body: ticket.message,
            name: ticket.sender_name,
            mine,
            support: false,
            created_at: ticket.created_at,
          },
        ]
      : []),
    ...data.replies,
  ];
  return (
    <div className="tc-chat">
      <div className="tc-head">
        <div className="tc-title">
          <Button aria-label="Về danh sách" onClick={back}>
            ←
          </Button>
          <div>
            <b>{ticket.subject}</b>
            <small>
              #{ticket.id.slice(0, 8)} · {categoryLabels[ticket.category]}{" "}
              {ticket.equipment_code && " · " + ticket.equipment_code}
            </small>
          </div>
        </div>
        <div className="tc-tags">
          <Tag color={statusColors[ticket.status]}>
            {statusLabels[ticket.status]}
          </Tag>
          {ticket.handled_by_name && (
            <small>Phụ trách · {ticket.handled_by_name}</small>
          )}
          {staff && (
            <Space wrap>
              {ticket.status === "OPEN" && (
                <Button
                  size="small"
                  disabled={update.isPending}
                  onClick={() => update.mutate({ status: "IN_PROGRESS" })}
                >
                  Tiếp nhận
                </Button>
              )}
              <Button
                size="small"
                disabled={update.isPending}
                onClick={() =>
                  update.mutate({ status: closed ? "IN_PROGRESS" : "RESOLVED" })
                }
              >
                {closed ? "Mở lại phiếu" : "Đóng phiếu"}
              </Button>
            </Space>
          )}
        </div>
        {staff && (
          <details>
            <summary>Thông tin người gửi</summary>
            {ticket.sender_name} · {ticket.sender_email}{" "}
            {ticket.sender_student_code} {ticket.sender_phone}
          </details>
        )}
      </div>
      <div className="tc-notice">
        Người gửi, cán bộ và quản trị viên có thể đọc phiếu này. Kênh hỗ trợ
        không dùng mã hóa đầu cuối.
      </div>
      <div
        ref={box}
        className="tc-stream"
        role="log"
        aria-label="Lịch sử trao đổi"
        onScroll={(e) => {
          const el = e.currentTarget;
          bottom.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
      >
        {data.older && (
          <Button
            onClick={() => {
              bottom.current = true;
              seek(data.replies[0].id);
            }}
          >
            Tin cũ hơn
          </Button>
        )}
        {messages.map((r) => (
          <div key={r.id} className={"tc-message " + (r.mine ? "mine" : "")}>
            <small>
              {r.mine ? "Bạn" : r.name}
              {r.support ? " · Hỗ trợ" : ""}
            </small>
            <div>{r.body}</div>
            <time>{date(r.created_at)}</time>
          </div>
        ))}
      </div>
      {before ? (
        <Button
          onClick={() => {
            bottom.current = true;
            seek(undefined);
          }}
        >
          Về tin mới nhất
        </Button>
      ) : closed ? (
        <div className="tc-notice">
          Phiếu đã đóng. Lịch sử vẫn được lưu để tra cứu.
        </div>
      ) : (
        <div className="tc-compose">
          <Input.TextArea
            aria-label="Tin nhắn hỗ trợ"
            value={text}
            readOnly={update.isPending}
            maxLength={2000}
            autoSize={{ minRows: 1, maxRows: 4 }}
            placeholder={
              staff && !mine ? "Trả lời người gửi…" : "Nhắn cho phòng Lab…"
            }
            onChange={(e) => write(e.target.value)}
            onPressEnter={(e) => {
              if (!e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
          />
          <Button
            type="primary"
            aria-label="Gửi tin nhắn"
            disabled={!text.trim()}
            loading={update.isPending}
            icon={<SendOutlined />}
            onClick={send}
          >
            Gửi
          </Button>
        </div>
      )}
    </div>
  );
}
