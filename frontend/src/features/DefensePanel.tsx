import { useState } from "react";
import { Button, Checkbox, Input, Slider } from "antd";
import { Link } from "react-router-dom";
import {
  canDo,
  csrfDecision,
  roles,
  rules,
  sampleQuota,
  scenarios,
  totals,
  type Traffic,
} from "./defenseModel";
import type { SecurityOverview } from "../lib/types";
import "./defense.css";

type Props = { overview: SecurityOverview; traffic: Traffic | null };
const time = (n: number) =>
  new Date(n).toLocaleTimeString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
function Meter({ traffic: t }: { traffic: Traffic | null }) {
  if (!t)
    return <p>Chưa có số liệu từ cổng web. Chọn Kiểm tra lại để đọc lại.</p>;
  const total = totals(t);
  const peak = Math.max(...t.minutes.map(([, n]) => n), 1);
  return (
    <>
      <b>
        Số liệu thật · {total.requests} yêu cầu API · {total.limited} lượt 429
        tại cổng web
      </b>
      <div className="df-chart" aria-label="12 khoảng một phút">
        {t.minutes.map(([m, n, r], i) => {
          const before = (m + 1) * 60000 <= t.startedAt;
          return (
            <div
              key={m}
              title={
                time(m * 60000) +
                " · " +
                (before ? "Chưa chạy" : n + " yêu cầu, " + r + " bị giới hạn")
              }
            >
              <small>{before ? "–" : n}</small>
              <div>
                <i style={{ height: (n / peak) * 100 + "%" }}>
                  <em style={{ height: (n ? (r / n) * 100 : 0) + "%" }} />
                </i>
              </div>
              <small>{i % 3 === 0 ? time(m * 60000).slice(0, 5) : ""}</small>
            </div>
          );
        })}
      </div>
      <p>
        12 phút gần nhất · xanh là yêu cầu qua bộ giới hạn, cam là 429 tại cổng.
        Dấu gạch chỉ thời gian trước khi tiến trình khởi động. Bộ đếm đặt lại
        khi khởi động lại.
      </p>
      <p>
        {t.enabled
          ? "Theo IP trong " +
            t.windowMs / 1000 +
            " giây, nhóm đăng nhập, đăng ký và 2FA có hạn mức " +
            t.auth +
            " lượt, API khác " +
            t.api +
            " lượt."
          : "Bộ giới hạn tại cổng đang tắt."}{" "}
        Các giới hạn riêng của backend có thể áp dụng sớm hơn. Chưa đánh giá khả
        năng chống DDoS quy mô lớn.
      </p>
    </>
  );
}
function Demo({ overview: o, traffic, which }: { which: number } & Props) {
  const [text, write] = useState(
    which === 0 ? "O'Brien" : "<b>Cảm biến</b> & đèn LED",
  );
  const [code, setCode] = useState(true);
  const [origin, setOrigin] = useState(true);
  const [count, setCount] = useState(0);
  const [role, pick] = useState(0);
  const [revoke, setRevoke] = useState(false);
  const [newToken, rotate] = useState(false);
  const quota = sampleQuota(count);
  const policy = o.login_policy;
  const locked = policy && count >= policy.attempts;
  switch (which) {
    case 0:
      return (
        <>
          <p>
            Thử đổi từ khóa có dấu nháy. Khuôn truy vấn giữ nguyên, chỉ giá trị
            tham số thay đổi.
          </p>
          <Input
            aria-label="Từ khóa minh họa"
            value={text}
            maxLength={60}
            onChange={(e) => write(e.target.value)}
          />
          <div className="df-console">
            <small>SQL MINH HỌA · CỐ ĐỊNH</small>
            <code>SELECT name FROM equipment WHERE name ILIKE :term</code>
            <small>THAM SỐ TRUYỀN RIÊNG</small>
            <code>
              :term ={" "}
              {JSON.stringify(
                "%" + text.replace(/[\\_%]/g, (c) => "\\" + c) + "%",
              )}
            </code>
          </div>
          <p>
            SQLAlchemy truyền giá trị qua tham số. Minh họa rút gọn từ
            inventory/repository.py. Bộ kiểm thử backend kiểm tra cả đăng nhập
            và tìm thiết bị.
          </p>
        </>
      );
    case 1:
      return (
        <>
          <p>
            So sánh chuỗi nhập với cách React hiển thị trong vùng văn bản của
            cuộc trò chuyện.
          </p>
          <Input
            aria-label="Văn bản minh họa"
            maxLength={140}
            value={text}
            onChange={(e) => write(e.target.value)}
          />
          <div className="df-console">
            <small>VĂN BẢN HIỂN THỊ</small>
            <div className="df-text">{text || "Chưa nhập nội dung"}</div>
          </div>
          <p>
            Thẻ được hiển thị nguyên văn. Minh họa này chỉ áp dụng cho ngữ cảnh
            văn bản. Xem thêm chính sách trình duyệt trong HTTP Headers.
          </p>
        </>
      );
    case 2:
      return (
        <>
          <p>
            Minh họa bước xác minh khi làm mới phiên bằng cookie. Thay đổi từng
            điều kiện để xem kết quả.
          </p>
          <div className="df-choices">
            <Checkbox
              checked={code}
              onChange={(e) => setCode(e.target.checked)}
            >
              Mã CSRF trong cookie và header có mặt, trùng khớp
            </Checkbox>
            <Checkbox
              checked={origin}
              onChange={(e) => setOrigin(e.target.checked)}
            >
              Origin gửi kèm được phép
            </Checkbox>
          </div>
          <div className="sl-note" role="status">
            {csrfDecision(code, origin)}
          </div>
          <p>
            Qua bước này, máy chủ vẫn phải xác thực phiên. Không đọc cookie hoặc
            token của bạn.
          </p>
        </>
      );
    case 3:
      return (
        <>
          <p>
            Hạn mức minh họa là 5 lượt trong một cửa sổ. Kéo thanh trượt để quan
            sát số lượt bị từ chối.
          </p>
          <Slider
            aria-label="Số lượt minh họa"
            min={0}
            max={10}
            value={count}
            onChange={setCount}
          />
          <div className="df-dots">
            {Array.from({ length: 10 }, (_, i) => (
              <i
                key={i}
                className={i < count ? (i < 5 ? "pass" : "fail") : ""}
              />
            ))}
          </div>
          <div className="sl-note" role="status">
            {quota.allowed} lượt qua · {quota.limited} lượt bị giới hạn{" "}
            {quota.limited > 0 && "· HTTP 429 · Retry-After"}
          </div>
          <Button onClick={() => setCount(8)}>Minh họa vượt hạn mức</Button>
          <hr />
          <Meter traffic={traffic} />
        </>
      );
    case 4:
      return (
        <>
          {policy ? (
            <>
              <p>
                Sau {policy.attempts} lần xác thực sai, tài khoản bị khóa trong{" "}
                {policy.minutes} phút.
              </p>
              <div className="df-dots">
                {Array.from({ length: policy.attempts }, (_, i) => (
                  <i key={i} className={i < count ? "fail" : ""} />
                ))}
              </div>
              <div role="status" className="sl-note">
                {locked
                  ? "Đã khóa mô phỏng · Yêu cầu tiếp theo nhận 423 · Hết thời hạn sau " +
                    policy.minutes +
                    " phút"
                  : count + " / " + policy.attempts + " lần sai mô phỏng"}
              </div>
              <Button disabled={locked} onClick={() => setCount((n) => n + 1)}>
                Thêm một lần sai
              </Button>
            </>
          ) : (
            <p>Chưa có chính sách khóa từ backend.</p>
          )}
          <hr />
          <b>Thực tế · {o.locked_accounts.length} tài khoản đang khóa</b>
          {o.locked_accounts.map((u, i) => (
            <p key={u.id}>
              Tài khoản {i + 1} · Hết khóa lúc{" "}
              {new Date(u.locked_until).toLocaleString("vi-VN", {
                timeZone: "Asia/Ho_Chi_Minh",
              })}
            </p>
          ))}
        </>
      );
    case 5:
      return (
        <>
          <p>
            Chọn vai trò đang sử dụng. Điều kiện sở hữu, thành viên và thời hạn
            vẫn được kiểm tra tại API.
          </p>
          <div className="df-roles">
            {roles.map((name, i) => (
              <button
                aria-pressed={role === i}
                key={name}
                onClick={() => pick(i)}
              >
                {name}
              </button>
            ))}
          </div>
          {rules.map(([name], i) => (
            <div className="sl-suite" key={name}>
              <span>{name}</span>
              <span className={"sl-pill " + (canDo(i, role) ? "ok" : "skip")}>
                {canDo(i, role) ? "Cho phép" : "Từ chối"}
              </span>
            </div>
          ))}
        </>
      );
    case 6:
      return (
        <>
          <p>
            Hai thiết bị dùng cùng tài khoản. Thử làm mới phiên B rồi thu hồi
            riêng phiên đó.
          </p>
          <div className="sl-suite">
            <b>Thiết bị A</b>
            <span className="sl-pill ok">Phiên còn hiệu lực</span>
          </div>
          <div className="sl-suite">
            <b>Thiết bị B · {newToken ? "Đã làm mới" : "Phiên ban đầu"}</b>
            <span className={"sl-pill " + (revoke ? "review" : "ok")}>
              {revoke ? "401 · Đăng nhập lại" : "Phiên còn hiệu lực"}
            </span>
          </div>
          <div className="df-roles">
            <Button disabled={revoke || newToken} onClick={() => rotate(true)}>
              Làm mới B
            </Button>
            <Button disabled={revoke} onClick={() => setRevoke(true)}>
              Thu hồi B
            </Button>
          </div>
          <p>
            Nhóm phiên của B giữ nguyên khi xoay token. Thu hồi chặn yêu cầu xác
            thực tiếp theo, kể cả sau khi làm mới.
          </p>
          <Link to="/profile">Quản lý phiên thật →</Link>
        </>
      );
    default:
      return (
        <>
          <div className="df-stats">
            {[
              [o.access_denied_24h, "Lượt từ chối quyền"],
              [o.lab_denials, "Trong đó tại Lab"],
              [o.failed_logins_24h, "Xác thực lỗi hoặc bị khóa"],
              [o.critical_alerts_24h, "Cảnh báo nghiêm trọng"],
            ].map(([n, l]) => (
              <div key={l}>
                <strong>{n}</strong>
                {l}
              </div>
            ))}
          </div>
          <p>
            Các chỉ số lấy từ nhật ký 24 giờ, có thể trùng nhau. Không cộng các
            nhóm để suy ra số cuộc tấn công.
          </p>
          <Link to="/security">Mở nhật ký xử lý cảnh báo →</Link>
          <hr />
          <Meter traffic={traffic} />
        </>
      );
  }
}
export function DefensePanel(props: Props) {
  const [which, choose] = useState(0);
  const [reset, bump] = useState(0);
  return (
    <section className="sl-panel df">
      <div className="df-top">
        <div>
          <h2>Kiểm chứng phòng thủ Web</h2>
          <p>
            Chọn tình huống để trình diễn. Mọi thao tác minh họa chỉ thay đổi dữ
            liệu trên màn hình.
          </p>
        </div>
        <Button onClick={() => bump((n) => n + 1)}>Đặt lại ví dụ</Button>
      </div>
      <div className="df-grid">
        <nav aria-label="Tình huống">
          {scenarios.map((label, i) => (
            <button
              key={label}
              aria-pressed={i === which}
              onClick={() => choose(i)}
            >
              <span>0{i + 1}</span>
              {label}
            </button>
          ))}
        </nav>
        <div className="df-main">
          <span className="sl-pill ok">
            {which === 7 ? "Dữ liệu thực tế · 24 giờ" : "Minh họa cục bộ"}
          </span>
          <h3>{scenarios[which]}</h3>
          <Demo key={which + "-" + reset} {...props} which={which} />
        </div>
      </div>
    </section>
  );
}

export function DefenseReport({ overview: o, traffic: t }: Props) {
  const p = o.login_policy;
  const rows = [
    [
      "SQL Injection",
      "Tham số SQLAlchemy cho đăng nhập và tìm thiết bị. Kiểm thử backend dùng cơ sở dữ liệu tạm.",
    ],
    [
      "XSS",
      "Kiểm tra chuỗi có dấu ngoặc nhọn hiển thị nguyên văn trong React. Chỉ đánh giá ngữ cảnh văn bản.",
    ],
    ["CSRF", "Đối chiếu mã cookie, header và nguồn gửi khi làm mới phiên."],
    [
      "Giới hạn tần suất",
      t
        ? t.enabled
          ? t.auth +
            " lượt cho nhóm xác thực, " +
            t.api +
            " lượt cho API khác trên mỗi IP trong " +
            t.windowMs / 1000 +
            " giây."
          : "Đang tắt tại cổng."
        : "Thiếu số liệu cổng web.",
    ],
    [
      "Khóa tài khoản",
      p
        ? "Ngưỡng " +
          p.attempts +
          " lần sai, thời hạn khóa " +
          p.minutes +
          " phút. Hiện có " +
          o.locked_accounts.length +
          " tài khoản bị khóa."
        : "Chưa đọc được chính sách.",
    ],
    [
      "Phân quyền",
      "Sinh viên nộp bài, giảng viên chấm lớp của mình, cán bộ tiếp nhận hỗ trợ, quản trị xem an ninh.",
    ],
    [
      "Phiên đăng nhập",
      "Kiểm tra thu hồi từng nhóm phiên sau khi xoay token. Thiết bị còn lại giữ quyền truy cập.",
    ],
    [
      "Giám sát",
      "Trong 24 giờ có " +
        o.failed_logins_24h +
        " sự kiện xác thực lỗi hoặc bị khóa và " +
        o.critical_alerts_24h +
        " cảnh báo nghiêm trọng.",
    ],
  ];
  return (
    <>
      <h1>Kiểm chứng phòng thủ Web</h1>
      <p>
        Phạm vi trình diễn và số liệu tại thời điểm đọc. Ví dụ cục bộ không tạo
        yêu cầu thử trên hệ thống.
      </p>
      <table>
        <tbody>
          {rows.map(([a, b]) => (
            <tr key={a}>
              <th>{a}</th>
              <td>{b}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>Lưu lượng cổng web</h2>
      {t ? (
        <p>
          {totals(t).requests} yêu cầu API, trong đó {totals(t).limited} lượt bị
          giới hạn tại cổng trong 12 khoảng một phút gần nhất. Bộ đếm của tiến
          trình bắt đầu lúc {time(t.startedAt)}. Không bao gồm 429 do backend
          trả về.
        </p>
      ) : (
        <p>Không có số liệu.</p>
      )}
      <p>
        Giới hạn tần suất tại ứng dụng chưa chứng minh khả năng chống DDoS trên
        hạ tầng. Không có thông tin định danh, token hoặc nội dung hỗ trợ trong
        báo cáo.
      </p>
    </>
  );
}
