import { useEffect } from "react";
export function useShortcuts(actions: {
  create?: () => void;
  save?: () => void;
  search?: () => void;
  duplicate?: () => void;
  remove?: () => void;
  help?: () => void;
}) {
  useEffect(() => {
    function handler(event: KeyboardEvent) {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.repeat)
        return;
      const key = event.key.toLowerCase();
      const action =
        key === "n"
          ? actions.create
          : key === "s"
            ? actions.save
            : key === "f"
              ? actions.search
              : key === "c"
                ? actions.duplicate
                : key === "d"
                  ? actions.remove
                  : key === "h"
                    ? actions.help
                    : undefined;
      if (action) {
        event.preventDefault();
        action();
      }
    }
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [
    actions.create,
    actions.save,
    actions.search,
    actions.duplicate,
    actions.remove,
    actions.help,
  ]);
}
const DEFAULT_COLUMNS = [
  "code",
  "product_type",
  "stock",
  "price",
  "created_at",
  "updated_at",
];
export function readColumns(): string[] {
  try {
    const value = JSON.parse(
      localStorage.getItem("labchain-columns") || "null",
    );
    return Array.isArray(value) && value.every((x) => typeof x === "string")
      ? value
      : DEFAULT_COLUMNS;
  } catch {
    return DEFAULT_COLUMNS;
  }
}
