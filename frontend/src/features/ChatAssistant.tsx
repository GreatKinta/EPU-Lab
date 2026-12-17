import { Fragment, useEffect, useRef, useState } from "react";
import { Alert, Button, Input, Space, Spin, Tag, Tooltip } from "antd";
import {
  CloseOutlined,
  DeleteOutlined,
  RobotOutlined,
  SendOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { api, json } from "../lib/api";
import type { ChatCard, ChatResponse, ChatStatus, ChatTurn } from "../lib/types";
import { useAuth } from "./auth";

interface MessageItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  engine?: string;
  mode?: "llm" | "fallback";
  fallback_reason?: string | null;
  cards?: ChatCard[];
  suggestions?: string[];
}

function renderFormattedText(text: string) {
  return text.split("\n").map((line, lineIdx) => {
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return (
      <Fragment key={lineIdx}>
        {lineIdx > 0 && <br />}
        {parts.map((part, partIdx) => {
          if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
            return <strong key={partIdx}>{part.slice(2, -2)}</strong>;
          }
          if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
            return (
              <code key={partIdx} className="chat-inline-code">
                {part.slice(1, -1)}
              </code>
            );
          }
          return <Fragment key={partIdx}>{part}</Fragment>;
        })}
      </Fragment>
    );
  });
}

export default function ChatAssistant() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [errorText, setErrorText] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

  const statusQuery = useQuery({
    queryKey: ["ai-chat-status", user?.id],
    queryFn: () => api<ChatStatus>("/ai/chat/status"),
    enabled: !!user,
    staleTime: 60000,
  });

  useEffect(() => {
    setMessages([]);
    setInput("");
    setErrorText("");
  }, [user?.id]);

  const sendMutation = useMutation({
    mutationFn: (payload: { message: string; history: ChatTurn[] }) =>
      api<ChatResponse>("/ai/chat", json("POST", payload)),
    onSuccess: (res) => {
      setErrorText("");
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: res.reply,
          engine: res.engine,
          mode: res.mode,
          fallback_reason: res.fallback_reason,
          cards: res.cards,
          suggestions: res.suggestions,
        },
      ]);
    },
    onError: (err) => {
      setErrorText((err as Error).message || "Không thể gửi câu hỏi lúc này");
    },
  });

  useEffect(() => {
    if (!open || !listRef.current) return;
    const container = listRef.current;
    const last = messages[messages.length - 1];
    if (last?.role === "assistant" && !sendMutation.isPending) {
      const rows = container.querySelectorAll<HTMLElement>(".chat-row.assistant");
      const lastRow = rows[rows.length - 1];
      if (lastRow) {
        container.scrollTop = Math.max(0, lastRow.offsetTop - 12);
        return;
      }
    }
    container.scrollTop = container.scrollHeight;
  }, [messages, open, sendMutation.isPending]);

  if (!user || statusQuery.data?.enabled === false) return null;

  function submitQuestion(rawText?: string) {
    const text = (rawText ?? input).trim();
    if (!text || sendMutation.isPending) return;
    const history: ChatTurn[] = messages.slice(-6).map((m) => ({
      role: m.role,
      content: m.content,
    }));
    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: "user", content: text },
    ]);
    if (rawText === undefined) setInput("");
    setErrorText("");
    sendMutation.mutate({ message: text, history });
  }

  function handleAction(route: string) {
    navigate(route);
    setOpen(false);
  }

  const quickPrompts = statusQuery.data?.quick_prompts || [
    "Còn thiết bị nào khả dụng trong kho?",
    "Kiểm tra tình trạng phiếu mượn",
    "Giờ mở cửa phòng Lab?",
  ];
  const latestEngine =
    [...messages].reverse().find((m) => m.engine)?.engine ||
    (statusQuery.data?.llm_configured
      ? `Gemini AI (${statusQuery.data.model})`
      : "Trợ lý DB nội bộ");

  return (
    <div className="chat-widget-root no-print">
      {open && (
        <section
          className="chat-panel"
          role="dialog"
          aria-label="Trợ lý AI EPU Lab"
        >
          <header className="chat-header">
            <div className="chat-header-title">
              <span className="chat-header-icon">
                <RobotOutlined />
              </span>
              <div>
                <strong>Trợ lý AI · EPU Lab</strong>
                <small>{latestEngine}</small>
              </div>
            </div>
            <Space size={4}>
              {messages.length > 0 && (
                <Tooltip title="Làm mới hội thoại">
                  <Button
                    type="text"
                    size="small"
                    aria-label="Làm mới hội thoại"
                    icon={<DeleteOutlined />}
                    onClick={() => {
                      setMessages([]);
                      setErrorText("");
                    }}
                  />
                </Tooltip>
              )}
              <Tooltip title="Thu gọn">
                <Button
                  type="text"
                  size="small"
                  aria-label="Đóng trợ lý AI"
                  icon={<CloseOutlined />}
                  onClick={() => setOpen(false)}
                />
              </Tooltip>
            </Space>
          </header>

          <div className="chat-messages" ref={listRef}>
            {messages.length === 0 ? (
              <div className="chat-welcome">
                <p>
                  Chào <b>{user.full_name}</b>! Mình kết nối trực tiếp dữ liệu{" "}
                  <b>EPU Lab</b> để tra cứu tồn kho, phiếu mượn, báo hỏng và
                  quy định phòng Lab.
                </p>
                <div className="chat-quick-list">
                  {quickPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      className="chat-chip"
                      onClick={() => submitQuestion(prompt)}
                    >
                      <ThunderboltOutlined /> {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg, idx) => (
                <div key={msg.id} className={`chat-row ${msg.role}`}>
                  <div className={`chat-bubble ${msg.role}`}>
                    {renderFormattedText(msg.content)}
                    {msg.fallback_reason && (
                      <div className="chat-fallback-note">
                        {msg.fallback_reason}
                      </div>
                    )}
                  </div>
                  {msg.cards && msg.cards.length > 0 && (
                    <div className="chat-cards">
                      {msg.cards.map((card, cIdx) => (
                        <div key={cIdx} className="chat-card">
                          <div className="chat-card-top">
                            <strong>{card.title}</strong>
                            {card.badge && (
                              <Tag color={card.badge_color || "default"}>
                                {card.badge}
                              </Tag>
                            )}
                          </div>
                          <div className="chat-card-sub">{card.subtitle}</div>
                          {card.actions.length > 0 && (
                            <div className="chat-card-actions">
                              {card.actions.map((act, aIdx) => (
                                <Button
                                  key={aIdx}
                                  size="small"
                                  type={
                                    act.kind === "primary"
                                      ? "primary"
                                      : "default"
                                  }
                                  onClick={() => handleAction(act.route)}
                                >
                                  {act.label}
                                </Button>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {idx === messages.length - 1 &&
                    msg.role === "assistant" &&
                    msg.suggestions &&
                    msg.suggestions.length > 0 &&
                    !sendMutation.isPending && (
                      <div className="chat-suggestions">
                        {msg.suggestions.map((s) => (
                          <button
                            key={s}
                            type="button"
                            className="chat-chip small"
                            onClick={() => submitQuestion(s)}
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    )}
                </div>
              ))
            )}
            {sendMutation.isPending && (
              <div className="chat-row assistant">
                <div className="chat-bubble assistant chat-typing">
                  <Spin size="small" /> <span>Đang tra cứu dữ liệu phòng Lab…</span>
                </div>
              </div>
            )}
            {errorText && (
              <Alert
                type="error"
                showIcon
                title={errorText}
                style={{ marginTop: 8 }}
              />
            )}
          </div>

          <footer className="chat-footer">
            <div className="chat-input-row">
              <Input.TextArea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                autoSize={{ minRows: 1, maxRows: 3 }}
                maxLength={1500}
                placeholder="Hỏi về tồn kho, phiếu mượn, báo hỏng..."
                aria-label="Nhập câu hỏi cho trợ lý AI"
                onPressEnter={(e) => {
                  if (!e.shiftKey) {
                    e.preventDefault();
                    submitQuestion();
                  }
                }}
              />
              <Button
                type="primary"
                icon={<SendOutlined />}
                aria-label="Gửi câu hỏi"
                loading={sendMutation.isPending}
                disabled={!input.trim()}
                onClick={() => submitQuestion()}
              />
            </div>
            <small className="chat-disclaimer">
              Trợ lý chỉ gợi ý từ dữ liệu thật; thao tác mượn/báo hỏng luôn cần
              bạn xác nhận.
            </small>
          </footer>
        </section>
      )}

      <button
        type="button"
        className={`chat-fab ${open ? "is-open" : ""}`}
        aria-label={open ? "Đóng Trợ lý AI" : "Mở Trợ lý AI"}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <CloseOutlined /> : <RobotOutlined />}
        <span>{open ? "Đóng" : "Trợ lý AI"}</span>
      </button>
    </div>
  );
}
