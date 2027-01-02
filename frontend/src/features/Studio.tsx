import { lazy, useState, useRef, useEffect } from "react";
import {
  App,
  Button,
  Input,
  Modal,
  Select,
  Checkbox,
  Switch,
  Segmented,
} from "antd";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  LineChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api, json } from "../lib/api";
import type { Equipment, Page } from "../lib/types";
import { useAuth } from "./auth";
import { titles } from "./RoleSwitch";
import Circuit, {
  type Project,
  type Lesson,
  template,
  label,
  parts,
} from "./Circuit";
import "./studio.css";
import { isDigital, thumbKey } from "./modules";
const Blocks = lazy(() => import("./Blocks"));
const Editor = lazy(() => import("./LabEditor"));
type Row = {
  id: string;
  owner: string;
  parent: string;
  created: string;
  data: any;
};
type Workspace = {
  members: { class_id: string; id: string; name: string }[];
  project: Row[];
  class: Row[];
  task: Row[];
  submission: Row[];
};
const postChat = (title: string, code: string) =>
  api<{ reply: string }>(
    "/ai/chat",
    json("POST", {
      message:
        "Giải thích ngắn kịch bản mô phỏng IoT " +
        title +
        " và gợi ý một ca kiểm thử. " +
        code.slice(0, 1200),
      history: [],
    }),
  );
const post = (action: string, d: any) =>
  api<any>("/lab/" + action, json("POST", d));
const stamp = (s: string) => new Date(s).toLocaleString("vi-VN");
const colors = [
  "#13aa88",
  "#df9141",
  "#6581e7",
  "#d15b84",
  "#a27cce",
  "#27adc4",
];
function validate(p: Project) {
  if (
    !p ||
    typeof p.title !== "string" ||
    typeof p.code !== "string" ||
    typeof p.python !== "string" ||
    typeof p.generated !== "string" ||
    !Number.isInteger(p.lesson) ||
    p.lesson < 0 ||
    p.lesson >= 18 ||
    !Array.isArray(p.nodes) ||
    p.nodes.length > 33 ||
    !p.nodes.every(
      (n) =>
        /^[a-z][a-z_0-9]{0,20}$/.test(n.id) &&
        typeof n.data?.kind === "string" &&
        Number.isFinite(n.position?.x) &&
        Number.isFinite(n.position?.y),
    ) ||
    !p.inputs ||
    !p.pins ||
    !Array.isArray(p.trace)
  )
    throw Error("Dự án không hợp lệ");
  return {
    ...p,
    nodes: p.nodes.map(({ id, data, position }) => ({
      id,
      data: { kind: data.kind },
      position: { x: position.x, y: position.y },
      type: "component",
    })),
  };
}
type Recipient = {
  id: string;
  email: string;
  until: number | null;
  active: boolean;
};
function ShareDialog({
  project,
  close,
  refresh,
}: {
  project: Row;
  close: () => void;
  refresh: () => void;
}) {
  const { message } = App.useApp();
  const [email, setEmail] = useState("");
  const [hours, setHours] = useState(24);
  const [sending, setSending] = useState(false);
  const list = useQuery<Recipient[]>({
    queryKey: ["lab-shares", project.id],
    queryFn: () => post("recipients", { id: project.id }),
    refetchInterval: 30000,
  });
  async function change(recipient?: string) {
    if (sending) return;
    setSending(true);
    try {
      await post(
        "share",
        recipient
          ? { id: project.id, recipient, grant: false }
          : { id: project.id, grant: true, email: email.trim(), hours },
      );
      setEmail("");
      message.success(
        recipient ? "Đã thu hồi chia sẻ" : "Đã cập nhật quyền truy cập",
      );
      await list.refetch();
      refresh();
    } catch (err) {
      message.error((err as Error).message);
    } finally {
      setSending(false);
    }
  }
  return (
    <Modal
      open
      title="Chia sẻ dự án"
      onCancel={close}
      footer={null}
      width={570}
    >
      <h3>{project.data.content.title}</h3>
      <p>
        Người nhận được xem và nhân bản mạch. Chỉ bạn được sửa bản gốc và điều
        khiển phiên của bạn. Thu hồi sẽ chặn lần mở tiếp theo, các bản sao đã
        tạo vẫn được giữ.
      </p>
      <form
        className="share-form"
        onSubmit={(e) => {
          e.preventDefault();
          void change();
        }}
      >
        <Input
          aria-label="Email người nhận"
          required
          type="email"
          placeholder="Email người nhận"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          maxLength={254}
        />
        <Select
          aria-label="Thời hạn chia sẻ"
          value={hours}
          onChange={setHours}
          options={[
            { value: 1, label: "1 giờ" },
            { value: 24, label: "24 giờ" },
            { value: 168, label: "7 ngày" },
            { value: 0, label: "Vô thời hạn" },
          ]}
        />
        <Button htmlType="submit" type="primary" loading={sending}>
          Chia sẻ
        </Button>
      </form>
      <h4>Người nhận</h4>
      {list.isError ? (
        <p role="alert">Không tải được danh sách người nhận.</p>
      ) : list.isLoading ? (
        "Đang tải…"
      ) : !list.data?.length ? (
        "Chưa chia sẻ với ai."
      ) : (
        list.data.map((r) => (
          <div key={r.id} className="share-recipient">
            <div>
              <b>{r.email}</b>
              <br />
              {!r.active
                ? "Đã hết hạn"
                : r.until
                  ? "Hết hạn " + stamp(new Date(r.until * 1000).toISOString())
                  : "Vô thời hạn"}
            </div>
            <Button danger disabled={sending} onClick={() => void change(r.id)}>
              Thu hồi
            </Button>
          </div>
        ))
      )}
    </Modal>
  );
}

export default function Studio({ page }: { page: string }) {
  const { user } = useAuth(),
    nav = useNavigate(),
    { message, modal } = App.useApp();
  function ask(title: string, value = ""): Promise<string | null> {
    return new Promise((resolve) => {
      let answer = value;
      const type = title.startsWith("Hạn")
        ? "datetime-local"
        : title.startsWith("Email")
          ? "email"
          : title === "Điểm"
            ? "number"
            : "text";
      modal.confirm({
        title,
        icon: null,
        okText: "Xác nhận",
        cancelText: "Hủy",
        content: (
          <Input
            autoFocus
            type={type}
            defaultValue={value}
            maxLength={240}
            onChange={(e) => (answer = e.target.value)}
          />
        ),
        onOk() {
          if (!answer.trim()) {
            message.warning("Hãy nhập thông tin");
            return Promise.reject();
          }
          resolve(answer.trim());
        },
        onCancel() {
          resolve(null);
        },
      });
    });
  }
  const role = sessionStorage.getItem("lab-role") || user!.role;
  const [p, set] = useState<Project>(),
    [row, setRow] = useState<Row>(),
    [task, setTask] = useState(""),
    [dark, theme] = useState(localStorage.iotDark === "true");
  const [shared, sharing] = useState<Row>();
  const [versions, history] = useState<Row[]>([]),
    [email, address] = useState(""),
    [rights, access] = useState<string[]>([]),
    [base, primary] = useState("");
  const [run, start] = useState(""),
    [error, fail] = useState(""),
    [values, show] = useState<Record<string, number>>({}),
    [mute, silence] = useState(false),
    [armed, arm] = useState(true);
  const [advice, hint] = useState(""),
    [wide, expand] = useState(false);
  const [filter, search] = useState(""),
    [dirty, mark] = useState(false),
    [saving, busy] = useState(false),
    [draft, borrow] = useState(false);
  const [selected, choose] = useState<Record<string, Equipment>>({}),
    [stock, options] = useState<Equipment[]>([]);
  const [review, readOnly] = useState(false),
    [seq, reset] = useState(0);
  const undo = useRef<Partial<Project>[]>([]),
    ref = useRef({ p, mute, armed, values });
  ref.current = { p, mute, armed, values };
  const sessions = useQuery({
    queryKey: ["remote", user?.id],
    queryFn: () =>
      api<
        {
          id: string;
          title: string;
          state: Record<string, number>;
          at: string;
        }[]
      >("/lab/sessions"),
    enabled: page === "projects",
    refetchInterval: 2000,
  });
  const ls = useQuery({
    queryKey: ["labLessons"],
    queryFn: () => api<Lesson[]>("/lab/lessons"),
  });
  const ws = useQuery({
    queryKey: ["workspace", user?.id, role],
    refetchInterval: page === "projects" ? 30000 : false,
    queryFn: () => api<Workspace>("/lab/workspace"),
  });
  const lessons = ls.data || [],
    w = ws.data;
  const attempt = async (f: () => any) => {
    try {
      await f();
    } catch (e) {
      message.error((e as Error).message);
    }
  };
  useEffect(() => {
    if (page !== "lab") start("");
  }, [page]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (ev: BeforeUnloadEvent) => {
      ev.preventDefault();
      ev.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function stop() {
    start("");
  }
  function open(project: Project, r?: Row, assignment = "", locked = false) {
    const next = validate(project);
    if (saving) {
      message.info("Đang lưu dự án");
      return;
    }
    if (dirty && p && !confirm("Rời bản sửa chưa lưu?")) return;
    stop();
    set(next);
    setRow(r);
    mark(false);
    readOnly(locked);
    setTask(
      assignment ||
        (r && r.owner === user?.id ? r.data.content.assignment : "") ||
        "",
    );
    hint("");
    show({});
    fail("");
    silence(false);
    arm(true);
    undo.current = [];
    choose({});
    reset((s) => s + 1);
    nav("/lab");
  }
  function change(v: Partial<Project>, remember = false) {
    if (!p || review) return;
    if (error) fail("");
    if (remember) {
      // Restore only the edited fields. Circuit undo must not overwrite Python or the title.
      const before = Object.fromEntries(
        (Object.keys(v) as (keyof Project)[]).map((key) => [key, p[key]]),
      );
      undo.current = [...undo.current.slice(-19), before];
    }
    if (
      run &&
      ("nodes" in v ||
        "pins" in v ||
        "python" in v ||
        "mode" in v ||
        "generated" in v)
    )
      stop();
    set((old) => {
      const next = { ...old!, ...v };
      next.code = next.mode === "Python" ? next.python : next.generated;
      return next;
    });
    mark(true);
  }
  function undoLast() {
    if (!p || run || review) return;
    const before = undo.current.pop();
    if (!before) return;
    if (before.inputs) {
      // Keep current sensor values for inputs that were not removed.
      before.inputs = Object.fromEntries(
        Object.entries(before.inputs).map(([key, value]) => [
          key,
          p.inputs[key] ?? value,
        ]),
      );
    }
    change(before);
  }
  async function save(copy = false) {
    if (!p || saving || review) return;
    busy(true);
    try {
      const result = await post("save", {
        id: copy ? null : row?.id,
        rev: row?.data.rev,
        project: { ...p, assignment: task },
      });
      if (!ref.current.p) return;
      setRow(result);
      mark(ref.current.p !== p);
      fail("");
      void ws.refetch();
      if (copy || !row) message.success("Đã lưu vào Dự án của tôi");
    } catch (e) {
      mark(true);
      fail((e as Error).message);
    } finally {
      busy(false);
    }
  }
  useEffect(() => {
    if (!dirty || saving || run || review || error) return;
    const t = setTimeout(() => void save(), 1600);
    return () => clearTimeout(t);
  }, [p, dirty, saving, row, run, review]);
  useEffect(() => {
    if (!run) return;
    let cancelled = false,
      timer: number,
      count = 0;
    const step = async () => {
      const s = ref.current,
        project = s.p!,
        l = lessons[project.lesson];
      try {
        const data = await post("tick", {
          id: run,
          inputs: {
            ...project.inputs,
            clock: count,
            prev: Number(s.values[l.outputs[0]] || 0),
          },
          command: { mute: +s.mute, armed: +s.armed },
        });
        if (cancelled) return;
        const result: Record<string, number> = {};
        for (const n of project.nodes)
          if (n.id !== "board") result[n.id] = Number(data[n.id] || 0);
        if (ref.current.mute === s.mute) silence(Boolean(data.mute));
        if (ref.current.armed === s.armed) arm(Boolean(data.armed));
        show(result);
        count++;
        set(
          (old) =>
            old && {
              ...old,
              trace: [...old.trace.slice(-59), { t: count, ...result }],
            },
        );
        mark(true);
        timer = window.setTimeout(step, 950);
      } catch (e) {
        if (!cancelled) {
          fail((e as Error).message);
          start("");
        }
      }
    };
    void step();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      void post("stop", { id: run }).catch(() => {});
    };
  }, [run]);
  async function play() {
    if (!p) return;
    const missing = p.nodes.find(
      (n) => n.id !== "board" && p.pins[n.id] == null,
    );
    if (missing || !p.nodes.some((n) => n.id === "board") || p.nodes.length < 2)
      throw Error(
        missing
          ? "Chưa nối " +
              label(String(missing.data.kind)) +
              " (" +
              missing.id +
              "). Gán GPIO hoặc xóa linh kiện thừa trước khi chạy."
          : "Cần bo mạch và linh kiện",
      );
    if (
      Object.keys(p.pins).length !== new Set(Object.values(p.pins)).size ||
      Object.values(p.pins).some(
        (pin) => !Number.isInteger(pin) || pin < 0 || pin > 31,
      )
    )
      throw Error("Kiểm tra các chân GPIO");
    if (!p.code.trim()) throw Error("Hãy nhập kịch bản");
    fail("");
    show({});
    change({ trace: [] });
    start(
      (
        await post("run", {
          code: p.code,
          title: p.title,
          parts: Object.fromEntries(p.nodes.map((n) => [n.id, n.data.kind])),
        })
      ).id,
    );
  }
  const mutate = (action: string, d: any) =>
    attempt(async () => {
      const res = await post(action, d);
      await ws.refetch();
      message.success(
        action === "submit"
          ? "Kết quả " + res.data.result.score + "/100"
          : "Đã cập nhật",
      );
    });
  function roles(write = false) {
    return attempt(async () => {
      const r = await post("roles", {
        email,
        roles: write ? rights : undefined,
      });
      access(r.roles);
      primary(r.base);
      if (write) message.success("Đã cấp quyền");
    });
  }
  const lead = role === "lecturer";
  if (ls.isError || ws.isError)
    return <p role="alert">{(ls.error || ws.error)?.message}</p>;
  if (!lessons.length || !w) return <p>Đang tải không gian thực hành…</p>;
  if (page === "classes")
    return (
      <section className="iot">
        <h1>Lớp học</h1>
        {role === "admin" && (
          <article>
            <h3>Quyền bổ sung</h3>
            <div className="labrow">
              <Input
                style={{ width: 235 }}
                placeholder="Email tài khoản"
                value={email}
                onChange={(e) => {
                  address(e.target.value);
                  primary("");
                }}
              />
              <Button onClick={() => roles()}>Tra cứu</Button>
              {base && (
                <>
                  <Checkbox.Group
                    options={Object.entries(titles).map(([value, label]) => ({
                      value,
                      label,
                      disabled: value === base,
                    }))}
                    value={rights}
                    onChange={access}
                  />
                  <Button onClick={() => roles(true)}>Lưu quyền</Button>
                </>
              )}
            </div>
          </article>
        )}
        {lead && (
          <Button
            type="primary"
            onClick={async () => {
              const title = await ask("Tên lớp");
              if (title) void mutate("class", { title });
            }}
          >
            + Tạo lớp học
          </Button>
        )}
        {!w.class.length && <p>Chưa có lớp cho vai trò này.</p>}
        {w.class.map((c) => (
          <article key={c.id}>
            <h2>{c.data.title}</h2>
            {lead && (
              <details>
                <summary>
                  Tiến độ ·{" "}
                  {w.members.filter((m) => m.class_id === c.id).length} sinh
                  viên
                </summary>
                {w.members
                  .filter((m) => m.class_id === c.id)
                  .map((m) => {
                    const tasks = w.task.filter((t) => t.parent === c.id);
                    return (
                      <p key={m.id}>
                        {m.name} ·{" "}
                        {
                          tasks.filter((t) =>
                            w.submission.some(
                              (s) => s.owner === m.id && s.parent === t.id,
                            ),
                          ).length
                        }
                        /{tasks.length} bài đã nộp
                      </p>
                    );
                  })}
              </details>
            )}
            {lead && (
              <div className="labrow">
                <Button
                  onClick={async () => {
                    const email = await ask("Email sinh viên");
                    if (email) void mutate("member", { id: c.id, email });
                  }}
                >
                  Thêm sinh viên
                </Button>
                <Select<number>
                  value={undefined}
                  placeholder="Giao bài thực hành"
                  style={{ width: 260 }}
                  options={lessons.map((l, value) => ({
                    value,
                    label: l.title,
                  }))}
                  onChange={async (lesson) => {
                    const due = await ask(
                      "Hạn nộp (giờ Việt Nam) • YYYY-MM-DDTHH:mm",
                    );
                    if (due)
                      void attempt(() =>
                        mutate("task", {
                          id: c.id,
                          lesson,
                          title: lessons[lesson].title,
                          due: new Date(due + ":00+07:00").toISOString(),
                        }),
                      );
                  }}
                />
              </div>
            )}
            {w.task
              .filter((t) => t.parent === c.id)
              .map((t) => {
                const subs = w.submission.filter((s) => s.parent === t.id);
                return (
                  <div key={t.id}>
                    <h3>
                      {t.data.title} · {stamp(t.data.due)}
                    </h3>
                    <p>
                      Đạt khi mạch nối đủ và đầu ra khớp 24 tình huống. Điểm
                      tính theo tỷ lệ đạt.
                    </p>
                    {!lead &&
                      w.project
                        .filter(
                          (r) =>
                            r.owner === user?.id &&
                            r.data.content.assignment === t.id,
                        )
                        .map((r) => (
                          <Button
                            key={r.id}
                            type="primary"
                            onClick={() => open(r.data.content, r, t.id)}
                          >
                            Tiếp tục · {r.data.content.title}
                          </Button>
                        ))}
                    <Button
                      onClick={() =>
                        open(
                          template(lessons[t.data.lesson], t.data.lesson),
                          undefined,
                          lead ? "" : t.id,
                        )
                      }
                    >
                      {lead ? "Xem thử" : "Làm bài"}
                    </Button>
                    {subs.map((s, i) => {
                      const last = s.data.history.at(-1);
                      return (
                        <div className="labrow" key={s.id}>
                          {s.data.name} · {s.data.result.passed}/
                          {s.data.result.total} ca đạt · {stamp(s.created)} ·{" "}
                          {last?.score ?? s.data.result.score}/100{" "}
                          {subs.findIndex((x) => x.owner === s.owner) === i
                            ? "· Chính thức"
                            : "· Lịch sử"}{" "}
                          {last?.note}
                          {!!s.data.result.failures?.length && (
                            <details>
                              <summary>Ca chưa đạt</summary>
                              {s.data.result.failures.map(
                                (f: any, i: number) => (
                                  <pre key={i}>
                                    {"Đầu vào " +
                                      JSON.stringify(f.inputs) +
                                      "\nCần đạt " +
                                      JSON.stringify(f.expected) +
                                      "\nThực tế " +
                                      JSON.stringify(f.actual)}
                                  </pre>
                                ),
                              )}
                            </details>
                          )}
                          {!!s.data.history.length && (
                            <details>
                              <summary>Lịch sử điểm</summary>
                              {s.data.history.map((h: any, i: number) => (
                                <p key={i}>
                                  {stamp(h.at)} · {h.score}/100 · {h.note}
                                </p>
                              ))}
                            </details>
                          )}
                          <Button
                            onClick={() =>
                              open(s.data.project, undefined, "", true)
                            }
                          >
                            Xem bài
                          </Button>
                          {lead && (
                            <Button
                              onClick={async () => {
                                const score = await ask(
                                  "Điểm",
                                  String(s.data.result.score),
                                );
                                if (score === null) return;
                                const note = await ask("Nhận xét và lý do");
                                if (note)
                                  void mutate("review", {
                                    id: s.id,
                                    score: Number(score),
                                    note,
                                  });
                              }}
                            >
                              Nhận xét
                            </Button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
          </article>
        ))}
      </section>
    );
  if (page === "projects")
    return (
      <section className="iot">
        <h1>Dự án của tôi</h1>
        {shared && (
          <ShareDialog
            project={shared}
            close={() => sharing(undefined)}
            refresh={() => void ws.refetch()}
          />
        )}
        <Button onClick={() => nav("/lab")}>Phòng Lab IoT</Button>
        {sessions.data
          ?.filter((s) => s.at && Date.now() - Date.parse(s.at) < 6000)
          .map((s) => (
            <article key={s.id}>
              <h3>
                MQTT · {s.title} · {s.id.slice(0, 8)}
              </h3>
              <div className="labrow">
                {Object.entries(s.state).map(([k, v]) => (
                  <span key={k}>
                    {k}: {Number(v)}
                  </span>
                ))}
              </div>
              {["mute", "armed"].map((key) => (
                <Button
                  key={key}
                  onClick={() =>
                    void attempt(async () => {
                      await post("command", {
                        id: s.id,
                        key,
                        value: !s.state[key],
                      });
                      message.info("Đã gửi, chờ thiết bị phản hồi");
                    })
                  }
                >
                  {key === "mute"
                    ? s.state[key]
                      ? "Cho phép còi"
                      : "Tắt còi"
                    : s.state[key]
                      ? "Ngắt điều khiển"
                      : "Bật điều khiển"}
                </Button>
              ))}
            </article>
          ))}
        {!w.project.length && (
          <p>Lưu mạch đầu tiên trong phòng Lab để tiếp tục tại đây.</p>
        )}
        {w.project.map((r) => (
          <article key={r.id}>
            <h2>
              {r.data.content.title} · v{r.data.rev}
            </h2>
            <div className="labrow">
              {r.owner === user?.id && (
                <>
                  <Button
                    type="primary"
                    onClick={() => open(r.data.content, r)}
                  >
                    Mở
                  </Button>
                  <Button
                    onClick={() =>
                      void attempt(async () => {
                        const list = await api<Row[]>("/lab/versions/" + r.id);
                        history(list);
                        if (!list.length) message.info("Chưa có phiên bản cũ");
                      })
                    }
                  >
                    Lịch sử
                  </Button>
                  <Button onClick={() => sharing(r)}>Chia sẻ & thu hồi</Button>
                </>
              )}
              {r.owner !== user?.id && (
                <span>
                  Được chia sẻ ·{" "}
                  {r.data.until
                    ? "Hết hạn " +
                      stamp(new Date(r.data.until * 1000).toISOString())
                    : "Vô thời hạn"}
                </span>
              )}
              <Button
                onClick={() =>
                  void attempt(async () => {
                    const content =
                      r.owner === user?.id
                        ? r.data.content
                        : await post("open_shared", { id: r.id }).catch(
                            (error) => {
                              void ws.refetch();
                              throw error;
                            },
                          );
                    open({ ...content, title: content.title + " · Bản sao" });
                  })
                }
              >
                {r.owner === user?.id ? "Nhân bản" : "Mở bản sao"}
              </Button>
            </div>
            {versions
              .filter((v) => v.parent === r.id)
              .map((v) => (
                <Button
                  key={v.id}
                  onClick={() => {
                    open(v.data.content, r);
                    mark(true);
                  }}
                >
                  Khôi phục v{v.data.rev}
                </Button>
              ))}
          </article>
        ))}
      </section>
    );
  if (!p)
    return (
      <section className="iot">
        <header>
          <small>EPU LAB　 /　 IOT STUDIO</small>
          <h1>Phòng thực hành IoT</h1>
          <p>Chọn mạch mẫu hoặc bắt đầu với một bo mạch trống.</p>
          <div className="labrow">
            <Button
              type="primary"
              onClick={() =>
                open({
                  ...template(lessons[2], 2),
                  title: "Dự án mới",
                  nodes: template(lessons[2], 2).nodes.slice(0, 1),
                  inputs: {},
                  pins: {},
                  python: "",
                  code: "",
                  generated: "",
                })
              }
            >
              + Tự thiết kế
            </Button>
            <Button onClick={() => nav("/projects")}>Dự án của tôi</Button>
            <Button href="/models/catalog" target="_blank" rel="noreferrer">
              Thư viện 3D ↗
            </Button>
            <Button href="/models/lab" target="_blank" rel="noreferrer">
              Bàn mẫu 3D ↗
            </Button>
            <Button href="/models/esp32" target="_blank" rel="noreferrer">
              Xem ESP32 3D ↗
            </Button>
            <label>
              Nhập JSON
              <input
                hidden
                type="file"
                accept=".json"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f)
                    void attempt(async () => {
                      if (f.size > 190000) throw Error("Tệp quá lớn");
                      open({ ...JSON.parse(await f.text()) });
                    });
                }}
              />
            </label>
          </div>
        </header>
        <div className="labrow">
          <h2>18 bài thực hành</h2>
          <Input.Search
            style={{ width: 220 }}
            placeholder="Tìm bài hoặc linh kiện"
            onChange={(e) => search(e.target.value)}
          />
        </div>
        <div className="coursegrid">
          {lessons.map(
            (l, i) =>
              [l.title, ...l.inputs.map(label), ...l.outputs.map(label)]
                .join(" ")
                .toLowerCase()
                .includes(filter.toLowerCase()) && (
                <button key={i} onClick={() => open(template(l, i))}>
                  <small>
                    {String(i + 1).padStart(2, "0")}　/　
                    {["CƠ BẢN", "ỨNG DỤNG", "IOT KẾT NỐI"][Math.floor(i / 6)]}
                  </small>
                  <div className="lesson-models" aria-hidden="true">
                    {Array.from(
                      new Set([...l.inputs, ...l.outputs].map(thumbKey)),
                    ).map((k) => (
                      <img
                        src={"/models/thumbs/" + k + ".png"}
                        key={k}
                        alt=""
                        loading="lazy"
                      />
                    ))}
                  </div>
                  <h3>{l.title}</h3>
                  <span>
                    {l.inputs.map(label).join(", ")} →{" "}
                    {l.outputs.map(label).join(", ")}
                  </span>
                </button>
              ),
          )}
        </div>
      </section>
    );
  const lesson = lessons[p.lesson];
  const items = p.nodes
    .map((n) => selected[n.id])
    .filter(Boolean)
    .reduce(
      (a, e) => {
        a[e.id] = { ...e, needed: (a[e.id]?.needed || 0) + 1 };
        return a;
      },
      {} as Record<string, Equipment & { needed: number }>,
    );
  const signals = p.nodes.filter((n) => n.id !== "board").map((n) => n.id);
  return (
    <section
      className={"iot work " + (wide ? "wide " : "") + (dark ? "night" : "")}
      onKeyDown={(e) => {
        if (
          review ||
          run ||
          e.defaultPrevented ||
          e.repeat ||
          e.nativeEvent.isComposing ||
          !(e.ctrlKey || e.metaKey) ||
          e.shiftKey ||
          e.altKey ||
          e.key.toLowerCase() !== "z"
        )
          return;
        const el = e.target;
        if (
          !(el instanceof HTMLElement || el instanceof SVGElement) ||
          !e.currentTarget.contains(el) ||
          el.closest(
            'input, textarea, select, [contenteditable], [role="textbox"], .monaco-editor, .blocklyDiv, .blocklySvg, .ant-select, .ant-modal',
          )
        )
          return;
        if (!undo.current.length) return;
        e.preventDefault();
        undoLast();
      }}
    >
      <div className="labrow tools">
        <Button
          onClick={() => {
            if (!dirty || confirm("Rời mạch chưa lưu?")) {
              stop();
              set(undefined);
            }
          }}
        >
          ← Thư viện
        </Button>
        <Input
          value={p.title}
          style={{ width: 205 }}
          disabled={review}
          onChange={(e) => change({ title: e.target.value })}
        />
        <Switch
          checked={dark}
          checkedChildren="Tối"
          unCheckedChildren="Sáng"
          onChange={(v) => {
            theme(v);
            localStorage.iotDark = String(v);
          }}
        />
        {!review && (
          <>
            <Button loading={saving} onClick={() => void save()}>
              {row && !dirty ? "Đã lưu" : "Lưu"}
            </Button>
            {row && (
              <Button onClick={() => void save(true)}>Lưu bản sao</Button>
            )}
            {task && (
              <Button
                disabled={!!run}
                onClick={() => void mutate("submit", { id: task, project: p })}
              >
                Nộp bài
              </Button>
            )}
          </>
        )}
        <Button onClick={() => window.print()}>In / PDF</Button>
        <Button
          onClick={() => {
            const a = document.createElement("a");
            a.href = URL.createObjectURL(new Blob([JSON.stringify(p)]));
            a.download = "epu-lab.json";
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 1000);
          }}
        >
          JSON
        </Button>
        <Button
          onClick={() => {
            borrow(true);
            void attempt(async () => {
              const labels = p.nodes.map((n) => label(String(n.data.kind)));
              const matches = await api<Record<string, Equipment>>(
                "/lab/materials",
                json("POST", { labels }),
              );
              const candidates = Object.fromEntries(
                p.nodes.flatMap((n, i) =>
                  matches[labels[i]] ? [[n.id, matches[labels[i]]]] : [],
                ),
              );
              choose((old) => ({ ...candidates, ...old }));
              options((await api<Page<Equipment>>("/equipment")).items);
            });
          }}
        >
          Mượn linh kiện
        </Button>
      </div>
      <div className="runbar">
        <h2 title={p.title}>{p.title}</h2>
        <Button className="focusbtn" onClick={() => expand(!wide)}>
          {wide ? "Thu gọn" : "Mở rộng bàn thực hành"}
        </Button>
        {!review && (
          <>
            <Button
              disabled={!undo.current.length || !!run}
              onClick={undoLast}
              title="Hoàn tác (Ctrl+Z)"
              aria-keyshortcuts="Control+z Meta+z"
            >
              Hoàn tác
            </Button>
            <Button
              type="primary"
              danger={!!run}
              onClick={() => (run ? stop() : void attempt(play))}
            >
              {run ? "■ Dừng" : "▶ Chạy " + p.mode}
            </Button>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
      <div className={"bench " + (p.mode === "Blockly" ? "visual" : "")}>
        <article>
          <Circuit
            key={seq}
            running={!!run}
            setInput={(id, value) =>
              change({ inputs: { ...p.inputs, [id]: value } })
            }
            p={p}
            review={review}
            dark={dark}
            values={
              Object.keys(values).length ? values : p.trace.at(-1) || p.inputs
            }
            change={(v) => change(v, true)}
          />
        </article>
        <article>
          <div className="labrow">
            <Segmented
              options={["Python", "Blockly"]}
              value={p.mode}
              onChange={(v) => change({ mode: String(v) })}
            />
            <small>{run ? "ĐANG CHẠY" : "KỊCH BẢN"}</small>
          </div>
          {review ? (
            <pre>{p.code}</pre>
          ) : p.mode === "Python" ? (
            <Editor code={p.python} change={(python) => change({ python })} />
          ) : (
            <>
              <Blocks
                key={seq}
                initial={p.blocks}
                source={p.generated}
                change={(blocks, generated) => change({ blocks, generated })}
              />
              <pre>{p.generated}</pre>
              <Button
                onClick={() => {
                  if (
                    !p.python ||
                    confirm("Thay mã Python đang sửa bằng bản sinh từ khối?")
                  )
                    change({ python: p.generated, mode: "Python" }, true);
                }}
              >
                Chuyển sang Python
              </Button>
            </>
          )}
          <details>
            <summary>Trợ giảng IoT</summary>
            <p>
              Kiểm tra từng dây, tên biến và trạng thái đầu ra. Đổi một đầu vào
              mỗi lần để tìm nguyên nhân.
            </p>
            <Button
              onClick={() =>
                void attempt(async () => {
                  hint("Đang phân tích…");
                  try {
                    hint((await postChat(lesson.title, p.code)).reply);
                  } catch {
                    hint(
                      "Chưa kết nối được trợ giảng. Xem mẫu trong Hướng dẫn thực hành.",
                    );
                  }
                })
              }
            >
              Gửi mã cho trợ giảng AI
            </Button>
            <p>{advice}</p>
          </details>
          <details>
            <summary>Hướng dẫn thực hành</summary>
            <p>
              1. Nối tín hiệu vào GPIO riêng. 2. Gán đầu ra bằng biểu thức hoặc
              if/else. 3. Chạy mạch, thay đổi đầu vào và đối chiếu biểu đồ. Mỗi
              nhịp chạy một lần, prev là đầu ra thứ nhất ở nhịp trước.
            </p>
            <pre>{lesson.code}</pre>
          </details>
        </article>
      </div>
      <pre className="printonly">{p.code}</pre>
      <article>
        <div className="labrow">
          <h3>Giám sát MQTT</h3>
          <small>{run ? "● Phiên " + run.slice(0, 8) : "Đã dừng"}</small>
          <Switch
            checked={armed}
            onChange={arm}
            checkedChildren="Bật điều khiển"
            unCheckedChildren="Tắt điều khiển"
          />
          <Switch
            checked={mute}
            onChange={silence}
            checkedChildren="Tắt còi"
            unCheckedChildren="Cho phép còi"
          />
        </div>
        <div className="labrow">
          {Object.entries(p.inputs)
            .filter(([k]) => k !== "clock")
            .map(([k, v]) => (
              <label key={k}>
                {k} · {v}{" "}
                {k === "distance" || k === "rear"
                  ? "cm"
                  : k === "temp"
                    ? "°C"
                    : k === "humidity" || k === "soil"
                      ? "%"
                      : ""}
                <input
                  type="range"
                  min={0}
                  max={
                    isDigital(
                      String(p.nodes.find((n) => n.id === k)?.data.kind ?? k),
                    )
                      ? 1
                      : 100
                  }
                  value={v}
                  onChange={(e) =>
                    change({
                      inputs: { ...p.inputs, [k]: Number(e.target.value) },
                    })
                  }
                />
              </label>
            ))}
        </div>
        <ResponsiveContainer width="100%" height={165}>
          <LineChart data={p.trace}>
            <XAxis dataKey="t" />
            <YAxis width={35} />
            <Tooltip />
            {signals.map((k, i) => (
              <Line
                key={k}
                dataKey={k}
                dot={false}
                strokeWidth={2}
                isAnimationActive={false}
                stroke={colors[i % 6]}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
        <details>
          <summary>Nhật ký tín hiệu · {p.trace.length} mẫu</summary>
          <pre>
            {p.trace
              .slice(-10)
              .map((r) =>
                Object.entries(r)
                  .map(([k, v]) => k + "=" + v)
                  .join("   "),
              )
              .join("\n")}
          </pre>
        </details>
        <div className="labrow">
          {signals.map((k, i) => (
            <b key={k} style={{ color: colors[i % 6] }}>
              {k} · {p.trace.at(-1)?.[k] ?? "—"}
            </b>
          ))}
        </div>
      </article>
      <Modal
        title="Đối chiếu thiết bị thật"
        open={draft}
        onCancel={() => borrow(false)}
        okText="Mở phiếu nháp"
        okButtonProps={{ disabled: !Object.keys(items).length }}
        onOk={() =>
          nav("/loans/new", { state: { labDraft: Object.values(items) } })
        }
      >
        <p>
          Kiểm tra mã gợi ý từ tên khớp duy nhất. Có thể bỏ qua thiết bị chưa có
          trong kho.
        </p>
        {p.nodes.map((n) => (
          <div key={n.id}>
            {label(String(n.data.kind))} · {n.id}
            <Select
              style={{ width: "100%" }}
              allowClear
              placeholder="Tìm theo mã hoặc tên"
              showSearch={{
                filterOption: false,
                onSearch: (q) =>
                  void attempt(async () =>
                    options(
                      (
                        await api<Page<Equipment>>(
                          "/equipment?search=" + encodeURIComponent(q),
                        )
                      ).items,
                    ),
                  ),
              }}
              options={Array.from(
                new Map(
                  [...stock, ...Object.values(selected)].map((e) => [e.id, e]),
                ).values(),
              ).map((e) => ({
                value: e.id,
                label: e.name + " · " + e.code,
              }))}
              value={selected[n.id]?.id}
              onChange={(id) => {
                const next = { ...selected };
                if (id)
                  next[n.id] = [...stock, ...Object.values(selected)].find(
                    (e) => e.id === id,
                  )!;
                else delete next[n.id];
                choose(next);
              }}
            />
          </div>
        ))}
        {Object.values(items).map((e) => (
          <p key={e.id}>
            {e.name} · cần {e.needed} · còn {e.quantity_available} · thiếu{" "}
            {Math.max(0, e.needed - e.quantity_available)}
          </p>
        ))}
      </Modal>
    </section>
  );
}
