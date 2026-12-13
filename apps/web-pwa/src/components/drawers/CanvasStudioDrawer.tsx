"use client";

import { useEffect, useState } from "react";
import { Download, Printer, X } from "lucide-react";

export function CanvasStudioDrawer({
  open,
  initialContent,
  onClose,
}: {
  open: boolean;
  initialContent: string;
  onClose: () => void;
}) {
  const [markdown, setMarkdown] = useState(initialContent);

  useEffect(() => {
    setMarkdown(initialContent);
  }, [initialContent]);

  if (!open) return null;

  const handleDownloadMd = () => {
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `acervo-vivo-canvas-${Date.now()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePrintPdf = () => {
    window.print();
  };

  return (
    <aside className="fixed inset-y-0 right-0 z-40 flex w-full max-w-xl flex-col border-l border-white/10 bg-bg-secondary shadow-2xl">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <span className="text-sm font-semibold text-white">Canvas Studio (Markdown)</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadMd}
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-bg-surface px-2.5 py-1 text-xs text-gray-200 hover:bg-white/10"
          >
            <Download className="h-3.5 w-3.5" />
            .md
          </button>
          <button
            type="button"
            onClick={handlePrintPdf}
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-bg-surface px-2.5 py-1 text-xs text-gray-200 hover:bg-white/10"
          >
            <Printer className="h-3.5 w-3.5" />
            .pdf
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-gray-400 hover:bg-white/5 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 p-4">
        <textarea
          value={markdown}
          onChange={(e) => setMarkdown(e.target.value)}
          className="h-full w-full resize-none rounded-xl border border-white/10 bg-bg-primary p-4 font-mono text-xs leading-relaxed text-gray-200 focus:border-accent-blue focus:outline-none"
        />
      </div>
    </aside>
  );
}
