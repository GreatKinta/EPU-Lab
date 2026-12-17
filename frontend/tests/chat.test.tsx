import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App, ConfigProvider } from "antd";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import ChatAssistant from "../src/features/ChatAssistant";

vi.mock("../src/features/auth", () => ({
  useAuth: () => ({
    user: { id: "u1", full_name: "Nguyễn Văn A", role: "student" },
  }),
}));

function LocationEcho() {
  const loc = useLocation();
  return <div data-testid="loc">{`${loc.pathname}${loc.search}`}</div>;
}

function mountChat() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <MemoryRouter initialEntries={["/dashboard"]}>
      <QueryClientProvider client={client}>
        <ConfigProvider>
          <App>
            <Routes>
              <Route path="*" element={<LocationEcho />} />
            </Routes>
            <ChatAssistant />
          </App>
        </ConfigProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL) => {
      const s = String(url);
      if (s.includes("/ai/chat/status")) {
        return new Response(
          JSON.stringify({
            enabled: true,
            provider: "gemini",
            model: "gemini-flash-lite-latest",
            llm_configured: true,
            quick_prompts: ["Còn cảm biến siêu âm không?"],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          reply: "Tìm thấy **Cảm biến siêu âm HC-SR04** (`CB-SR04`) còn 5 cái.",
          engine: "Gemini AI (gemini-flash-lite-latest)",
          mode: "llm",
          fallback_reason: null,
          cards: [
            {
              type: "equipment",
              title: "Cảm biến siêu âm HC-SR04",
              subtitle: "CB-SR04 · Cảm biến · 45.000 đ",
              badge: "Còn 5/6 cái",
              badge_color: "green",
              actions: [
                {
                  label: "Mượn ngay",
                  route: "/loans/new?equipment_id=eq-123",
                  kind: "primary",
                },
              ],
            },
          ],
          suggestions: ["Kiểm tra phiếu mượn của tôi"],
          requires_confirmation: true,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ChatAssistant widget", () => {
  it("opens widget, sends prompt, renders grounded card, navigates on Mượn ngay, and resets chat", async () => {
    mountChat();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Mở Trợ lý AI" }));
    const quick = await screen.findByRole("button", {
      name: /Còn cảm biến siêu âm không\?/i,
    });
    await user.click(quick);

    expect(
      await screen.findByText("Cảm biến siêu âm HC-SR04", {
        selector: ".chat-card-top strong",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("Còn 5/6 cái")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Mượn ngay" }));
    expect(screen.getByTestId("loc")).toHaveTextContent(
      "/loans/new?equipment_id=eq-123",
    );

    // Re-open panel -> history preserved, then reset clears conversation
    await user.click(screen.getByRole("button", { name: "Mở Trợ lý AI" }));
    expect(screen.getByText("Còn 5/6 cái")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Làm mới hội thoại" }));
    expect(
      await screen.findByRole("button", {
        name: /Còn cảm biến siêu âm không\?/i,
      }),
    ).toBeInTheDocument();
  });
});
