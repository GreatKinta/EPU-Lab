import { useEffect, useState } from "react";
import { Select } from "antd";
import { api } from "../lib/api";
import { useAuth } from "./auth";
export const titles: Record<string, string> = {
  admin: "Quản trị",
  student: "Sinh viên",
  lecturer: "Giảng viên",
  staff: "Cán bộ",
};
export function RoleSwitch() {
  const { user } = useAuth();
  const [roles, set] = useState<string[]>([]);
  useEffect(() => {
    api<string[]>("/lab/roles")
      .then((items) => {
        const current = sessionStorage.getItem("lab-role");
        if (current && !items.includes(current)) {
          sessionStorage.removeItem("lab-role");
          location.reload();
          return;
        }
        set(items);
      })
      .catch(() => {});
  }, [user?.id]);
  return roles.length > 1 ? (
    <Select
      aria-label="Vai trò"
      value={sessionStorage.getItem("lab-role") || user?.role}
      options={roles.map((value) => ({ value, label: titles[value] }))}
      onChange={(v) => {
        sessionStorage.setItem("lab-role", v);
        location.assign("/dashboard");
      }}
    />
  ) : null;
}
