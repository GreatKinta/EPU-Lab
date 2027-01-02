import { RoleSwitch } from "../features/RoleSwitch";
import { lazy, Suspense } from "react";
import { Avatar, Button, Layout, Menu, Spin, Tag } from "antd";
import {
  AppstoreOutlined,
  CustomerServiceOutlined,
  ExperimentOutlined,
  MessageOutlined,
  LogoutOutlined,
  SafetyCertificateOutlined,
  SecurityScanOutlined,
  SwapOutlined,
  TeamOutlined,
  UserOutlined,
} from "@ant-design/icons";
import {
  BrowserRouter,
  Navigate,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  AuthProvider,
  LoginPage,
  useAuth,
  useAvatarUrl,
} from "../features/auth";
const EquipmentPage = lazy(() => import("../features/EquipmentPage"));
const Dashboard = lazy(() => import("../features/Dashboard"));
const UsersPage = lazy(() => import("../features/UsersPage"));
const SecurityLab = lazy(() => import("../features/SecurityLab"));
const SecurityPage = lazy(() => import("../features/SecurityPage"));
const LoansPage = lazy(() => import("../features/LoansPage"));
const ProfilePage = lazy(() => import("../features/ProfilePage"));
const ContactPage = lazy(() => import("../features/ContactPage"));
const SecureChatPage = lazy(() => import("../features/SecureChatPage"));
const ChatAssistant = lazy(() => import("../features/ChatAssistant"));
const Studio = lazy(() => import("../features/Studio"));
const labels: Record<string, string> = {
  lab: "Phòng Lab IoT",
  projects: "Dự án của tôi",
  classes: "Lớp học",
  dashboard: "Tổng quan",
  equipment: "Thiết bị",
  loans: "Mượn & trả",
  messages: "Hộp thư",
  contact: "Hộp thư",
  profile: "Thông tin cá nhân",
  users: "Tài khoản",
  security: "An ninh & Nhật ký",
  "security-lab": "Security Lab",
};
const roles = {
  admin: "Quản trị viên",
  staff: "Cán bộ phòng Lab",
  student: "Sinh viên",
};
function Shell() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  if (!user) return <LoginPage />;
  const key = location.pathname.split("/")[1] || "dashboard";
  const items = [
    { key: "dashboard", icon: <AppstoreOutlined />, label: "Tổng quan" },
    { key: "lab", icon: <ExperimentOutlined />, label: labels.lab },
    { key: "projects", icon: <AppstoreOutlined />, label: labels.projects },
    { key: "classes", icon: <TeamOutlined />, label: labels.classes },
    { key: "equipment", icon: <ExperimentOutlined />, label: "Thiết bị" },
    { key: "loans", icon: <SwapOutlined />, label: "Mượn & trả" },
    { key: "contact", icon: <MessageOutlined />, label: "Hộp thư" },
    { key: "profile", icon: <UserOutlined />, label: "Thông tin cá nhân" },
    ...(user.role === "admin"
      ? [
          { key: "users", icon: <TeamOutlined />, label: "Tài khoản" },
          {
            key: "security",
            icon: <SafetyCertificateOutlined />,
            label: "An ninh & Nhật ký",
          },
          {
            key: "security-lab",
            icon: <SecurityScanOutlined />,
            label: labels["security-lab"],
          },
        ]
      : []),
  ];
  return (
    <Layout className="app-shell">
      <Layout.Sider
        width={246}
        breakpoint="lg"
        collapsedWidth={72}
        className="sidebar"
      >
        <div className="brand" onClick={() => navigate("/dashboard")}>
          <span className="brand-mark">
            <ExperimentOutlined />
          </span>
          <span className="brand-name">
            EPU Lab<small>VIRTUAL IOT LAB</small>
          </span>
        </div>
        <div className="sidebar-caption">KHÔNG GIAN LÀM VIỆC</div>
        <Menu
          mode="inline"
          theme="dark"
          selectedKeys={[key === "messages" ? "contact" : key]}
          items={items}
          onClick={(e) => navigate(`/${e.key}`)}
        />
        <div className="sidebar-bottom">
          <ExperimentOutlined />
          <strong>IoT Studio</strong>
          <p>
            Lắp ráp và lập trình.
            <br />
            Thử nghiệm và kiểm chứng.
          </p>
          <Tag color="green">EPU • Virtual Lab</Tag>
        </div>
      </Layout.Sider>
      <Layout>
        <Layout.Header className="topbar">
          <span>
            Không gian phòng Lab <span className="breadcrumb-slash">/</span>{" "}
            <b>{labels[key]}</b>
          </span>
          <RoleSwitch />
          <SpaceUser />
          <Button
            type="text"
            aria-label="Đăng xuất"
            icon={<LogoutOutlined />}
            onClick={() => void logout()}
          />
        </Layout.Header>
        <Layout.Content className="main-content">
          {(key === "messages" || key === "contact") && (
            <nav className="inbox-tabs" aria-label="Hộp thư">
              <NavLink to="/contact">
                <CustomerServiceOutlined /> Hỗ trợ phòng Lab
              </NavLink>
              <NavLink to="/messages">
                <MessageOutlined /> Tin nhắn riêng · E2EE
              </NavLink>
            </nav>
          )}
          <Suspense
            fallback={
              <div className="page-loading">
                <Spin size="large" />
              </div>
            }
          >
            <Routes>
              {["lab", "projects", "classes"].map((page) => (
                <Route
                  key={page}
                  path={"/" + page}
                  element={<Studio page={page} />}
                />
              ))}
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/equipment/*" element={<EquipmentPage />} />
              <Route path="/loans/*" element={<LoansPage />} />
              <Route path="/messages" element={<SecureChatPage />} />
              <Route path="/contact" element={<ContactPage />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route
                path="/users"
                element={
                  user.role === "admin" ? (
                    <UsersPage />
                  ) : (
                    <Navigate to="/dashboard" />
                  )
                }
              />
              <Route
                path="/security"
                element={
                  user.role === "admin" ? (
                    <SecurityPage />
                  ) : (
                    <Navigate to="/dashboard" />
                  )
                }
              />
              <Route
                path="/security-lab"
                element={
                  user.role === "admin" ? (
                    <SecurityLab />
                  ) : (
                    <Navigate to="/dashboard" replace />
                  )
                }
              />
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
          </Suspense>
          <footer className="app-footer">
            <span>EPU Lab · Phòng thực hành IoT</span>
            <span>Thiết kế cho học tập &amp; thực hành web an toàn</span>
          </footer>
        </Layout.Content>
      </Layout>
      <Suspense fallback={null}>
        {!["lab", "security-lab", "contact", "messages"].includes(key) && (
          <ChatAssistant />
        )}
      </Suspense>
    </Layout>
  );
}
function SpaceUser() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const avatarUrl = useAvatarUrl(user?.avatar_path);
  return (
    <button
      type="button"
      className="user-block user-block-btn"
      aria-label="Mở thông tin cá nhân"
      onClick={() => navigate("/profile")}
    >
      <Avatar
        src={avatarUrl || undefined}
        style={{ background: "#e9eee5", color: "#2c5142" }}
      >
        {user?.full_name.split(" ").at(-1)?.slice(0, 1)}
      </Avatar>
      <span>
        <b>{user?.full_name}</b>
        <small>
          {user &&
            (sessionStorage.getItem("lab-role") === "lecturer"
              ? "Giảng viên"
              : roles[user.role])}
          {user?.student_code ? ` · ${user.student_code}` : ""}
        </small>
      </span>
    </button>
  );
}
export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Shell />
      </AuthProvider>
    </BrowserRouter>
  );
}
