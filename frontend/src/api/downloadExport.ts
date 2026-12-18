import type { ArchiveExport } from "./types";

export function downloadExport(data: ArchiveExport) {
  const blob = new Blob([JSON.stringify(data, null, 2) + "\n"], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  try {
    anchor.href = url;
    anchor.download = `archive-export-${new Date(data.exportedAt).toISOString().slice(0, 10)}.json`;
    document.body.append(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    URL.revokeObjectURL(url);
  }
}
