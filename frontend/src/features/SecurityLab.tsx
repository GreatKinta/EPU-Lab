import { useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Alert, Button, Spin } from "antd";
import {
  ApiOutlined,
  ArrowRightOutlined,
  CheckCircleFilled,
  CloudServerOutlined,
  DatabaseOutlined,
  DesktopOutlined,
  FilePdfOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import { DefensePanel, DefenseReport } from "./DefensePanel";
import { readTraffic, type Traffic } from "./defenseModel";
import { api, request } from "../lib/api";
import type { Page, SecurityAuditEntry, SecurityOverview } from "../lib/types";
import { readHeaders, risks, type HeaderCheck } from "./securityChecks";
import evidence from "./securityEvidence.json";
import "./securityLab.css";

const stamp = (at: string) =>
  new Date(at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
const tabs = [
  "Tổng quan",
  "HTTP Headers",
  "Phiên & nhật ký",
  "OWASP Top 10",
  "Kiểm thử",
  "Phòng thủ Web",
];
const layers = [
  {
    icon: DesktopOutlined,
    name: "Trình duyệt",
    tech: "React",
    title: "Bảo vệ phiên đăng nhập",
    detail:
      "Access token nằm trong bộ nhớ của trang. Trình duyệt gửi refresh cookie HttpOnly khi cần cấp lại phiên. Giao diện chỉ hiện các chức năng tương ứng với vai trò đã chọn.",
    tab: 2,
    cta: "Xem vòng đời JWT",
  },
  {
    icon: CloudServerOutlined,
    name: "Cổng web",
    tech: "Node.js · Express",
    title: "Giới hạn yêu cầu và áp dụng chính sách web",
    detail:
      "Express phục vụ trang HTML, đặt các header bảo mật và giới hạn tần suất yêu cầu trước khi chuyển tiếp API. HSTS chỉ được kiểm tra khi trang đang dùng HTTPS.",
    tab: 1,
    cta: "Đọc HTTP header",
  },
  {
    icon: ApiOutlined,
    name: "Máy chủ API",
    tech: "FastAPI",
    title: "Kiểm tra quyền trên từng tài nguyên",
    detail:
      "Khi sinh viên mở lại một mạch chia sẻ, máy chủ đối chiếu người nhận và hạn cấp quyền. Nếu chủ dự án đã thu hồi, API trả 403 và ghi lại sự kiện từ chối.",
    tab: 4,
    cta: "Xem kịch bản kiểm thử",
  },
  {
    icon: DatabaseOutlined,
    name: "Dữ liệu",
    tech: "PostgreSQL",
    title: "Đối chiếu chuỗi sự kiện",
    detail:
      "Mỗi bản ghi mới chứa mã băm trước đó. Máy chủ kiểm tra lại thứ tự, mã băm và liên kết của các bản ghi trong chuỗi. Bản ghi lịch sử chưa tham gia chuỗi được đếm riêng.",
    tab: 2,
    cta: "Xem chuỗi SHA-256",
  },
];
const lifecycle = [
  [
    "Đăng nhập",
    "Máy chủ kiểm tra thông tin đăng nhập và yêu cầu TOTP nếu đã bật. Đăng nhập thành công tạo nhóm phiên riêng cho thiết bị.",
  ],
  [
    "Dùng JWT",
    "Ứng dụng gửi access token trong bộ nhớ. API xác minh token, trạng thái tài khoản, phiên và quyền được cấp cho thao tác.",
  ],
  [
    "Làm mới",
    "Khi cần, trình duyệt dùng refresh cookie HttpOnly và mã CSRF. Máy chủ thay refresh token, giữ nguyên nhóm phiên và trả access token mới.",
  ],
  [
    "Thu hồi",
    "Chủ tài khoản thu hồi nhóm phiên của thiết bị đã chọn. Yêu cầu xác thực tiếp theo bị từ chối với HTTP 401. Các phiên độc lập còn hiệu lực vẫn hoạt động.",
  ],
];
const suites = [
  ["Backend · pytest", evidence.backend],
  ["Giao diện · Vitest", evidence.frontend],
  ["Bộ mô phỏng IoT", evidence.simulator],
] as const;
const sum = suites.reduce((total, [, n]) => total + n, 0);
const verdict = { ok: "Đạt", review: "Cần xem lại", skip: "Cần HTTPS" };
type Snapshot = {
  traffic: Traffic | null;
  overview: SecurityOverview;
  checks: HeaderCheck[] | null;
  rows:
    | Pick<
        SecurityAuditEntry,
        "action" | "chain_seq" | "entry_hash" | "prev_hash"
      >[]
    | null;
};
async function loadSnapshot(signal: AbortSignal): Promise<Snapshot> {
  const [response, checks, log] = await Promise.all([
    request("/security/overview", { signal }),
    readHeaders(signal).catch(() => null),
    api<Page<SecurityAuditEntry>>("/security/audit?page_size=5", {
      signal,
    }).catch(() => null),
  ]);
  const rows = log
    ? log.items
        .filter((r) => r.chain_seq !== null && r.entry_hash)
        .sort((a, b) => Number(a.chain_seq) - Number(b.chain_seq))
        .slice(-3)
        .map(({ action, chain_seq, entry_hash, prev_hash }) => ({
          action,
          chain_seq,
          entry_hash,
          prev_hash,
        }))
    : null;
  const overview: SecurityOverview = await response.json();
  return {
    overview,
    checks,
    rows,
    traffic: readTraffic(response.headers.get("x-epu-traffic")),
  };
}
function chainText({ audit_chain: c }: SecurityOverview) {
  return !c.valid
    ? "Sai lệch ở bản ghi #" + c.first_broken_seq
    : c.checked_count
      ? "Không phát hiện sai lệch trong " + c.checked_count + " bản ghi"
      : "Chưa có bản ghi trong chuỗi";
}
function HeaderPanel({ checks }: { checks: HeaderCheck[] | null }) {
  return (
    <section className="sl-panel">
      <h2>Chính sách trình duyệt</h2>
      <p>
        Đọc trực tiếp phản hồi HEAD của /security-lab. Mở từng dòng để xem giá
        trị và điều kiện đối chiếu.
      </p>
      {!checks ? (
        <Alert
          type="warning"
          message="Chưa đọc được header. Hãy kiểm tra lại."
        />
      ) : (
        checks.map((c) => (
          <details key={c.name} className="sl-row">
            <summary>
              <b>{c.name}</b>
              <span className={"sl-pill " + c.status}>{verdict[c.status]}</span>
            </summary>
            <p>{c.expected}</p>
            <code>{c.value || "Không có trong phản hồi"}</code>
          </details>
        ))
      )}
      <p>
        Các tiêu chí kiểm tra một số giá trị cấu hình của EPU Lab.{" "}
        <a
          href="https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html"
          target="_blank"
          rel="noreferrer"
        >
          Hướng dẫn của OWASP ↗
        </a>
      </p>
    </section>
  );
}
function SessionPanel({ data }: { data: Snapshot }) {
  const [step, setStep] = useState(0);
  const { overview: o, rows } = data;
  return (
    <>
      <section className="sl-panel">
        <h2>Vòng đời JWT</h2>
        <p>
          Chọn một bước để xem minh họa. Thao tác trên sơ đồ không thay đổi
          phiên thực.
        </p>
        <div className="sl-steps">
          {lifecycle.map(([title], i) => (
            <button
              key={title}
              aria-pressed={i === step}
              onClick={() => setStep(i)}
            >
              {i + 1}. {title}
            </button>
          ))}
        </div>
        <div className="sl-note" aria-live="polite">
          {lifecycle[step][1]}
        </div>
        <Link to="/profile">Quản lý thiết bị của tôi →</Link>
      </section>
      <section className="sl-panel">
        <h2>Chuỗi băm SHA-256</h2>
        <p>
          {chainText(o)} · {o.audit_chain.legacy_unhashed_count} bản ghi cũ
          ngoài phạm vi.
        </p>
        {rows?.length ? (
          <>
            <p>
              Mở bản ghi để đối chiếu mã trước với mã của bản ghi liền trước.
              Chỉ hiển thị tối đa ba sự kiện gần đây.
            </p>
            {rows.map((r, i) => {
              const prior = rows[i - 1];
              const adjacent =
                prior && Number(prior.chain_seq) + 1 === r.chain_seq;
              return (
                <details className="sl-row" key={r.chain_seq}>
                  <summary>
                    <b>
                      #{r.chain_seq} · {r.action}
                    </b>
                    {adjacent ? (
                      <span
                        className={
                          "sl-pill " +
                          (prior.entry_hash === r.prev_hash ? "ok" : "review")
                        }
                      >
                        {prior.entry_hash === r.prev_hash
                          ? "Khớp mã trước"
                          : "Cần xem lại"}
                      </span>
                    ) : (
                      <span>SHA-256</span>
                    )}
                  </summary>
                  <p>Mã trước</p>
                  <code>{r.prev_hash || "—"}</code>
                  <p>Mã bản ghi</p>
                  <code>{r.entry_hash}</code>
                </details>
              );
            })}
          </>
        ) : (
          <p>
            {rows ? "Chưa có mẫu liên kết." : "Không lấy được mẫu nhật ký."}
          </p>
        )}
        <Link to="/security">Xem nhật ký và xử lý cảnh báo →</Link>
      </section>
    </>
  );
}
function Owasp() {
  return (
    <section className="sl-panel">
      <h2>OWASP Top 10 · 2021</h2>
      <p>
        Đối chiếu theo{" "}
        <a
          href="https://owasp.org/Top10/2021/"
          target="_blank"
          rel="noreferrer"
        >
          phiên bản 2021 ↗
        </a>{" "}
        được dùng trong báo cáo của dự án. Đây là bảng tham chiếu, chưa có chứng
        nhận tuân thủ.
      </p>
      {risks.map(([id, name, design, check]) => (
        <details key={id} className="sl-row">
          <summary>
            <b>
              {id}　{name}
            </b>
          </summary>
          <p>{design}</p>
          <div className="sl-note">{check}</div>
        </details>
      ))}
    </section>
  );
}
function TestPanel() {
  return (
    <section className="sl-panel">
      <h2>Kết quả kiểm thử tự động</h2>
      <p>
        Bộ kiểm thử cục bộ hoàn tất lúc {stamp(evidence.at)} (giờ Việt Nam). Nút
        Kiểm tra lại chỉ cập nhật dữ liệu từ web.
      </p>
      {suites.map(([suite, n]) => (
        <div className="sl-suite" key={suite}>
          <b>{suite}</b>
          <span className="sl-pill ok">{n} đạt</span>
        </div>
      ))}
      <p>
        {evidence.warnings} cảnh báo trong bộ backend. Các con số bao gồm cả
        kiểm thử chức năng và hồi quy.
      </p>
      <h3>Kịch bản trình diễn trên hai tài khoản</h3>
      <ol>
        <li>
          A chia sẻ mạch có thời hạn trong{" "}
          <Link to="/projects">Dự án của tôi</Link>. B mở bản sao rồi quay lại
          danh sách.
        </li>
        <li>
          A thu hồi chia sẻ. Nếu danh sách của B vẫn hiện dự án, mở lại để thấy
          HTTP 403. Danh sách tự cập nhật sau 30 giây.
        </li>
        <li>
          Quản trị viên mở <Link to="/security">An ninh & Nhật ký</Link>, chọn
          Phòng Lab và xử lý sự kiện từ chối.
        </li>
      </ol>
      <details className="sl-row">
        <summary>
          <b>Cách chạy lại các bộ kiểm thử</b>
        </summary>
        <p>
          Tại thư mục dự án trên Windows có Docker Desktop và các image thử,
          chạy lệnh dưới rồi build lại frontend để cập nhật số liệu.
        </p>
        <code>python -B tools/collect_security_results.py</code>
        <p>
          Kiểm thử trình duyệt độc lập cần bản demo ở cổng 5184. Kết quả này
          được xem riêng.
        </p>
        <code>
          uv run --no-project --with playwright python
          tools/check_security_web.py
        </code>
      </details>
    </section>
  );
}
function Report({ data }: { data: Snapshot }) {
  const { overview: o, checks } = data;
  const head = (n: number) => (
    <div className="sl-print-head">
      <strong>EPU LAB　 /　 SECURITY LAB</strong>
      <span>Phát triển phần mềm web an toàn　·　0{n} / 03</span>
    </div>
  );
  return createPortal(
    <div className="sl-print">
      <article>
        {head(1)}
        <h1>Báo cáo kiểm thử bảo mật</h1>
        <p>
          {location.origin}　·　{stamp(o.checked_at)} (giờ Việt Nam)
        </p>
        <h2>01　Trạng thái ứng dụng</h2>
        <p>
          {o.active_sessions} phiên đăng nhập còn hạn　·　{o.totp_enabled_users}
          /{o.total_users} tài khoản bật 2FA
          <br />
          {o.access_denied_24h} lượt bị từ chối trong 24 giờ, gồm{" "}
          {o.lab_denials} lượt tại phòng Lab.
        </p>
        <p>
          <b>Nhật ký SHA-256</b>　{chainText(o)}. Có{" "}
          {o.audit_chain.legacy_unhashed_count} bản ghi lịch sử ngoài chuỗi.
          Chưa có mốc kiểm chứng độc lập ngoài cơ sở dữ liệu.
        </p>
        <h2>02　Phản hồi HTML của /security-lab</h2>
        {checks ? (
          <table>
            <tbody>
              {checks.map((c) => (
                <tr key={c.name}>
                  <th>{c.name}</th>
                  <td>{c.expected}</td>
                  <td>{verdict[c.status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>Không đọc được header trong lần kiểm tra này.</p>
        )}
        <h2>03　Kiểm thử tự động trên môi trường tách biệt</h2>
        <p>Hoàn tất lúc {stamp(evidence.at)} (giờ Việt Nam).</p>
        <table>
          <tbody>
            {suites.map(([suite, n]) => (
              <tr key={suite}>
                <th>{suite}</th>
                <td>{n} kiểm thử đạt</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          Tổng cộng {sum} kiểm thử đạt. Bộ backend có {evidence.warnings} cảnh
          báo. Kết quả bao gồm kiểm thử chức năng và hồi quy. Chưa đánh giá xâm
          nhập độc lập hoặc tải lớn.
        </p>
      </article>
      <article>
        {head(2)}
        <h1>Đối chiếu OWASP Top 10</h1>
        <p>
          Phiên bản 2021　·　Các cơ chế đã triển khai và phạm vi cần kiểm tra
          thêm.
        </p>
        <table>
          <thead>
            <tr>
              <th>Nhóm rủi ro</th>
              <th>Thiết kế trong EPU Lab</th>
              <th>Minh chứng hoặc giới hạn</th>
            </tr>
          </thead>
          <tbody>
            {risks.map(([id, name, design, check]) => (
              <tr key={id}>
                <th>
                  {id} · {name}
                </th>
                <td>{design}</td>
                <td>{check}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          Bảng tham chiếu phục vụ nghiệm thu môn học. Chưa chứng nhận tuân thủ
          toàn bộ OWASP.
        </p>
        <p>
          Tham khảo　owasp.org/Top10/2021/　·　OWASP HTTP Headers Cheat Sheet
        </p>
      </article>
      <article>
        {head(3)}
        <DefenseReport overview={o} traffic={data.traffic} />
      </article>
    </div>,
    document.body,
  );
}
export default function SecurityLab() {
  const [tab, focus] = useState(0);
  const [layer, choose] = useState(0);
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ["security-lab-snapshot"],
    queryFn: ({ signal }) => loadSnapshot(signal),
    retry: false,
    gcTime: 0,
  });
  const current = layers[layer];
  const o = data?.overview;
  const checked = data?.checks?.filter((h) => h.status !== "skip");
  const pass = checked?.filter((h) => h.status === "ok").length;
  return (
    <div className="sl">
      <div className="page-heading">
        <div>
          <span className="eyebrow">EPU LAB　 /　 QUẢN TRỊ</span>
          <h1>Security Lab</h1>
          <p>Trung tâm kiểm thử bảo mật web</p>
        </div>
        <div className="sl-actions">
          <Button onClick={() => focus(5)}>Demo phòng thủ</Button>
          <Button
            aria-label="Kiểm tra lại"
            icon={<ReloadOutlined />}
            loading={isFetching}
            onClick={() => void refetch()}
          >
            Kiểm tra lại
          </Button>
          <Button
            aria-label="Xuất PDF"
            icon={<FilePdfOutlined />}
            type="primary"
            disabled={isError || isFetching || !data}
            title="Chọn Lưu dưới dạng PDF trong hộp thoại in"
            onClick={() => window.print()}
          >
            Xuất PDF
          </Button>
        </div>
      </div>
      {isError ? (
        <Alert
          type="error"
          showIcon
          message="Không tải được dữ liệu quản trị. Hãy kiểm tra phiên đăng nhập và thử lại."
        />
      ) : !data || !o ? (
        <Spin />
      ) : (
        <>
          <div className="sl-status">
            <span>Kiểm tra lúc {stamp(o.checked_at)} · Giờ Việt Nam</span>
            <Link to="/security">An ninh & Nhật ký →</Link>
          </div>
          <div className="sl-metrics">
            <button onClick={() => focus(1)}>
              <span>HTTP header đạt</span>
              <strong>{checked ? pass + "/" + checked.length : "—"}</strong>
              <small>
                {!checked
                  ? "Không có dữ liệu"
                  : checked.length < 6
                    ? "HSTS cần HTTPS"
                    : "Cấu hình trên HTTPS"}
              </small>
            </button>
            <button onClick={() => focus(2)}>
              <span>Phiên còn hạn</span>
              <strong>{o.active_sessions}</strong>
              <small>
                {o.totp_enabled_users}/{o.total_users} tài khoản bật 2FA
              </small>
            </button>
            <button onClick={() => focus(2)}>
              <span>Nhật ký SHA-256</span>
              <strong>
                {o.audit_chain.valid ? o.audit_chain.checked_count : "Sai lệch"}
              </strong>
              <small>
                {o.audit_chain.valid
                  ? "Bản ghi trong chuỗi"
                  : "Cần kiểm tra ngay"}
              </small>
            </button>
            <button onClick={() => focus(4)}>
              <span>Kiểm thử đã đạt</span>
              <strong>{sum}</strong>
              <small>
                Lần chạy{" "}
                {new Date(evidence.at).toLocaleDateString("vi-VN", {
                  timeZone: "Asia/Ho_Chi_Minh",
                })}
              </small>
            </button>
          </div>
          <nav className="sl-tabs" aria-label="Nội dung Security Lab">
            {tabs.map((name, i) => (
              <button
                key={name}
                aria-pressed={i === tab}
                onClick={() => focus(i)}
              >
                {name}
              </button>
            ))}
          </nav>
          {tab === 0 && (
            <>
              <section className="sl-map">
                <div className="sl-map-top">
                  <div>
                    <h2>Đường đi của một yêu cầu</h2>
                    <p>Chọn từng tầng để xem cách EPU Lab bảo vệ dữ liệu.</p>
                  </div>
                  <SafetyCertificateOutlined />
                </div>
                <div className="sl-nodes">
                  {layers.map(({ icon: Icon, name, tech }, i) => (
                    <button
                      key={name}
                      aria-pressed={layer === i}
                      onClick={() => choose(i)}
                    >
                      <Icon />
                      <b>{name}</b>
                      <small>{tech}</small>
                      {i !== 3 && <ArrowRightOutlined />}
                    </button>
                  ))}
                </div>
                <div className="sl-explain" aria-live="polite">
                  <div>
                    <b>{current.title}</b>
                    <p>{current.detail}</p>
                  </div>
                  <Button onClick={() => focus(current.tab)}>
                    {current.cta} →
                  </Button>
                </div>
              </section>
              <section className="sl-panel">
                <h2>Điểm cần lưu ý</h2>
                <div className="sl-line">
                  {o.audit_chain.valid && o.audit_chain.checked_count ? (
                    <CheckCircleFilled />
                  ) : (
                    <WarningOutlined />
                  )}
                  <div>
                    <b>{chainText(o)}</b>
                    <p>
                      {o.audit_chain.legacy_unhashed_count} bản ghi cũ nằm ngoài
                      chuỗi.
                    </p>
                  </div>
                </div>
                <div className="sl-line">
                  <SafetyCertificateOutlined />
                  <div>
                    <b>{o.access_denied_24h} lượt bị từ chối trong 24 giờ</b>
                    <p>
                      {o.lab_denials} lượt tại phòng Lab. Mở{" "}
                      <Link to="/security">nhật ký</Link> để xem và xử lý từng
                      sự kiện.
                    </p>
                  </div>
                </div>
              </section>
            </>
          )}
          {tab === 1 && <HeaderPanel checks={data.checks} />}
          {tab === 2 && <SessionPanel data={data} />}
          {tab === 3 && <Owasp />}
          {tab === 4 && <TestPanel />}
          {tab === 5 && <DefensePanel overview={o} traffic={data.traffic} />}
          <Report data={data} />
        </>
      )}
    </div>
  );
}
