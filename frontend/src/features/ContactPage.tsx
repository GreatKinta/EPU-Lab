import { useEffect, useState } from "react";
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Descriptions,
  Empty,
  Form,
  Input,
  Modal,
  Row,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from "antd";
import {
  ClockCircleOutlined,
  CustomerServiceOutlined,
  EnvironmentOutlined,
  MailOutlined,
  MessageOutlined,
  PhoneOutlined,
  SendOutlined,
} from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "react-router-dom";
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

const categoryColors: Record<ContactCategory, string> = {
  GENERAL: "blue",
  EQUIPMENT_ISSUE: "volcano",
  LOAN_SUPPORT: "cyan",
  OTHER: "default",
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
  const isStaff = user?.role !== "student";
  const { message } = App.useApp();
  const client = useQueryClient();
  const location = useLocation();
  const [form] = Form.useForm();
  const [replyForm] = Form.useForm();
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<string | undefined>();
  const [categoryFilter, setCategoryFilter] = useState<string | undefined>();
  const [activeItem, setActiveItem] = useState<ContactMessage | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const cat = params.get("category") as ContactCategory | null;
    const eqCode = params.get("equipment_code");
    const next: Record<string, string> = {};
    if (cat && cat in categoryLabels) next.category = cat;
    if (eqCode) next.equipment_code = eqCode;
    if (Object.keys(next).length > 0) {
      form.setFieldsValue(next);
    }
  }, [location.search, form]);

  const listQuery = useQuery({
    queryKey: ["contact", page, statusFilter, categoryFilter],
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
    onSuccess: () => {
      form.resetFields();
      form.setFieldsValue({ category: "GENERAL" });
      client.invalidateQueries({ queryKey: ["contact"] });
      message.success("Đã gửi yêu cầu liên hệ tới phòng Lab");
    },
    onError: (e) => message.error((e as Error).message),
  });

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      status,
      staff_reply,
    }: {
      id: string;
      status: ContactStatus;
      staff_reply?: string;
    }) =>
      api<ContactMessage>(
        `/contact/${id}`,
        json("PATCH", {
          status,
          staff_reply: staff_reply?.trim() || null,
        }),
      ),
    onSuccess: () => {
      setActiveItem(null);
      client.invalidateQueries({ queryKey: ["contact"] });
      message.success("Đã cập nhật phản hồi yêu cầu");
    },
    onError: (e) => message.error((e as Error).message),
  });

  function openHandleModal(item: ContactMessage) {
    setActiveItem(item);
    replyForm.setFieldsValue({
      status: item.status === "OPEN" ? "RESOLVED" : item.status,
      staff_reply: item.staff_reply || "",
    });
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">HỖ TRỢ PHÒNG LAB</span>
          <h1>Liên hệ &amp; Báo hỏng thiết bị</h1>
          <p className="muted">
            {isStaff
              ? "Tiếp nhận phản hồi, yêu cầu hỗ trợ và báo hỏng thiết bị từ sinh viên."
              : "Gửi câu hỏi hỗ trợ mượn trả hoặc báo sự cố thiết bị trực tiếp cho cán bộ phòng Lab."}
          </p>
        </div>
      </div>

      <Row gutter={[20, 20]} style={{ marginBottom: 24 }}>
        <Col xs={24} lg={9}>
          <Card
            title={
              <Space>
                <CustomerServiceOutlined />
                <span>Thông tin phòng Lab · EPU IoT Lab</span>
              </Space>
            }
          >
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
                    "Phòng Thí nghiệm IoT & Hệ thống nhúng · Trường ĐH Điện lực, 235 Hoàng Quốc Việt, Hà Nội",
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
          </Card>
        </Col>

        <Col xs={24} lg={15}>
          <Card
            title={
              <Space>
                <MessageOutlined />
                <span>Gửi yêu cầu hỗ trợ / báo hỏng</span>
              </Space>
            }
          >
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
          </Card>
        </Col>
      </Row>

      <section className="table-panel">
        <div className="table-toolbar">
          <div>
            <Typography.Title level={5} style={{ margin: 0 }}>
              {isStaff
                ? "Danh sách yêu cầu liên hệ & báo hỏng"
                : "Lịch sử yêu cầu của bạn"}
            </Typography.Title>
          </div>
          <Space wrap>
            <Select
              allowClear
              placeholder="Tất cả phân loại"
              style={{ width: 200 }}
              value={categoryFilter}
              onChange={(v) => {
                setCategoryFilter(v || undefined);
                setPage(1);
              }}
              options={Object.entries(categoryLabels).map(([value, label]) => ({
                value,
                label,
              }))}
            />
            <Select
              allowClear
              placeholder="Tất cả trạng thái"
              style={{ width: 170 }}
              value={statusFilter}
              onChange={(v) => {
                setStatusFilter(v || undefined);
                setPage(1);
              }}
              options={Object.entries(statusLabels).map(([value, label]) => ({
                value,
                label,
              }))}
            />
          </Space>
        </div>

        {listQuery.error && (
          <Alert
            type="error"
            showIcon
            title={(listQuery.error as Error).message}
          />
        )}

        <Table
          rowKey="id"
          loading={listQuery.isFetching}
          dataSource={listQuery.data?.items}
          scroll={{ x: 960 }}
          pagination={{
            current: page,
            pageSize: 10,
            total: listQuery.data?.total,
            onChange: setPage,
          }}
          locale={{
            emptyText: (
              <Empty description="Chưa có yêu cầu liên hệ hoặc báo hỏng nào" />
            ),
          }}
          columns={[
            ...(isStaff
              ? [
                  {
                    title: "NGƯỜI GỬI",
                    key: "sender",
                    width: 200,
                    render: (_: unknown, item: ContactMessage) => (
                      <div>
                        <b>{item.sender_name}</b>
                        <div className="muted" style={{ fontSize: 11 }}>
                          {item.sender_student_code
                            ? `MSV: ${item.sender_student_code}`
                            : item.sender_email}
                          {item.sender_phone ? ` · ${item.sender_phone}` : ""}
                        </div>
                      </div>
                    ),
                  },
                ]
              : []),
            {
              title: "LOẠI YÊU CẦU",
              dataIndex: "category",
              width: 170,
              render: (v: ContactCategory) => (
                <Tag color={categoryColors[v]}>{categoryLabels[v]}</Tag>
              ),
            },
            {
              title: "TIÊU ĐỀ & NỘI DUNG",
              key: "subject",
              render: (_: unknown, item: ContactMessage) => (
                <div>
                  <b>{item.subject}</b>{" "}
                  {item.equipment_code && (
                    <Tag className="mono">{item.equipment_code}</Tag>
                  )}
                  <div
                    className="muted"
                    style={{ fontSize: 12, whiteSpace: "pre-wrap" }}
                  >
                    {item.message}
                  </div>
                  {item.staff_reply && (
                    <div className="contact-reply-box">
                      <b>
                        Phản hồi phòng Lab
                        {item.handled_by_name
                          ? ` (${item.handled_by_name})`
                          : ""}
                        :
                      </b>{" "}
                      {item.staff_reply}
                    </div>
                  )}
                </div>
              ),
            },
            {
              title: "TRẠNG THÁI",
              dataIndex: "status",
              width: 130,
              render: (v: ContactStatus) => (
                <Tag color={statusColors[v]}>{statusLabels[v]}</Tag>
              ),
            },
            {
              title: "THỜI GIAN",
              dataIndex: "created_at",
              width: 150,
              render: date,
            },
            ...(isStaff
              ? [
                  {
                    title: "THAO TÁC",
                    key: "actions",
                    width: 120,
                    render: (_: unknown, item: ContactMessage) => (
                      <Button
                        size="small"
                        onClick={() => openHandleModal(item)}
                      >
                        Phản hồi
                      </Button>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </section>

      <Modal
        title="Xử lý & Phản hồi yêu cầu"
        open={!!activeItem}
        onCancel={() => setActiveItem(null)}
        onOk={() => replyForm.submit()}
        okText="Lưu phản hồi"
        cancelText="Đóng"
        confirmLoading={updateMutation.isPending}
      >
        {activeItem && (
          <>
            <Descriptions
              column={1}
              size="small"
              bordered
              style={{ marginBottom: 16 }}
              items={[
                {
                  key: "sender",
                  label: "Người gửi",
                  children: `${activeItem.sender_name}${
                    activeItem.sender_student_code
                      ? ` (${activeItem.sender_student_code})`
                      : ""
                  }`,
                },
                {
                  key: "subject",
                  label: "Tiêu đề",
                  children: activeItem.subject,
                },
                ...(activeItem.equipment_code
                  ? [
                      {
                        key: "eq",
                        label: "Mã thiết bị",
                        children: (
                          <span className="mono">
                            {activeItem.equipment_code}
                          </span>
                        ),
                      },
                    ]
                  : []),
                {
                  key: "msg",
                  label: "Nội dung",
                  children: activeItem.message,
                },
              ]}
            />
            <Form
              form={replyForm}
              layout="vertical"
              requiredMark={false}
              onFinish={(values) =>
                updateMutation.mutate({
                  id: activeItem.id,
                  status: values.status,
                  staff_reply: values.staff_reply,
                })
              }
            >
              <Form.Item
                name="status"
                label="Trạng thái xử lý"
                rules={[{ required: true }]}
              >
                <Select
                  options={Object.entries(statusLabels).map(
                    ([value, label]) => ({ value, label }),
                  )}
                />
              </Form.Item>
              <Form.Item
                name="staff_reply"
                label="Nội dung phản hồi tới người gửi"
                rules={[{ max: 2000 }]}
              >
                <Input.TextArea
                  rows={4}
                  placeholder="VD: Đã tiếp nhận và thay cảm biến mới tại tủ thực hành số 2..."
                />
              </Form.Item>
            </Form>
          </>
        )}
      </Modal>
    </>
  );
}
