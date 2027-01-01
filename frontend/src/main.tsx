import React from "react";
import ReactDOM from "react-dom/client";
import { ConfigProvider, App as AntApp } from "antd";
import viVN from "antd/locale/vi_VN";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import App from "./app/App";
import "./style.css";
const client = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});
const catalogPreview = window.location.pathname === "/models/catalog";
const Catalog = React.lazy(() => import("./features/Catalog"));
if (catalogPreview) document.title = "Thư viện linh kiện 3D · EPU Lab";
const boardPreview = window.location.pathname === "/models/esp32";
const kitPreview = window.location.pathname === "/models/lab";
const BenchDemo = React.lazy(() => import("./features/BenchDemo"));
if (kitPreview) document.title = "Bàn thực hành 3D · EPU Lab";
const Esp32Viewer = React.lazy(() => import("./features/Esp32Viewer"));
if (boardPreview) document.title = "ESP32-DevKitC V4 · EPU Lab";
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ConfigProvider
      locale={viVN}
      theme={{
        token: {
          colorPrimary: "#2d6553",
          colorInfo: "#2d6553",
          fontFamily:
            'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
          borderRadius: 8,
          colorBgLayout: "#f6f7f3",
          controlHeight: 38,
        },
        components: {
          Table: {
            headerBg: "#f6f7f3",
            headerColor: "#728078",
            headerSplitColor: "transparent",
            cellPaddingBlock: 18,
          },
          Menu: {
            darkItemBg: "#122f2a",
            darkItemSelectedBg: "#2d5145",
            darkItemSelectedColor: "#fff",
          },
          Layout: { siderBg: "#122f2a" },
        },
      }}
    >
      <AntApp>
        <QueryClientProvider client={client}>
          {catalogPreview ? (
            <React.Suspense fallback="Đang tải thư viện…">
              <Catalog />
            </React.Suspense>
          ) : kitPreview ? (
            <React.Suspense fallback="Đang tải bàn thực hành…">
              <BenchDemo />
            </React.Suspense>
          ) : boardPreview ? (
            <React.Suspense fallback="Đang tải ESP32…">
              <Esp32Viewer />
            </React.Suspense>
          ) : (
            <App />
          )}
        </QueryClientProvider>
      </AntApp>
    </ConfigProvider>
  </React.StrictMode>,
);
