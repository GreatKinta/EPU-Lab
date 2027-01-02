import { it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { DefensePanel } from "../src/features/DefensePanel";
import {
  canDo,
  csrfDecision,
  sampleQuota,
  readTraffic,
} from "../src/features/defenseModel";
import type { SecurityOverview } from "../src/lib/types";
it("keeps text literal and the query template stable", () => {
  render(
    <MemoryRouter>
      <DefensePanel overview={{} as SecurityOverview} traffic={null} />
    </MemoryRouter>,
  );
  fireEvent.change(screen.getByLabelText("Từ khóa minh họa"), {
    target: { value: "D'An_%" },
  });
  expect(screen.getByText(/SELECT name/).textContent).not.toContain("D'An");
  fireEvent.click(screen.getByRole("button", { name: /XSS/ }));
  expect(screen.getByText("<b>Cảm biến</b> & đèn LED").childElementCount).toBe(
    0,
  );
});
it("checks CSRF factors separately", () => {
  expect(csrfDecision(true, true)).not.toContain("403");
  for (const [match, origin] of [
    [true, false],
    [false, true],
    [false, false],
  ])
    expect(csrfDecision(match, origin)).toContain("403");
});
it("uses selected roles and ownership rules", () => {
  expect([0, 1, 2, 3].map((i) => canDo(2, i))).toEqual([
    false,
    false,
    true,
    true,
  ]);
  expect([0, 1, 2, 3].map((i) => canDo(1, i))).toEqual([
    false,
    true,
    false,
    false,
  ]);
  expect(canDo(3, 3)).toBe(true);
  expect(canDo(3, 2)).toBe(false);
});
it("separates sample quota from live data and hides invalid counters", () => {
  expect(sampleQuota(5).limited).toBe(0);
  expect(sampleQuota(8)).toEqual({ allowed: 5, limited: 3 });
  expect(readTraffic(null)).toBeNull();
  expect(readTraffic("{}")).toBeNull();
  expect(readTraffic("bad")).toBeNull();
});
