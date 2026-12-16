"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Sparkles,
  X,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  FileSpreadsheet,
  Send,
  Link2,
  RefreshCw,
  Copy,
} from "lucide-react";
import { GradedPaper } from "@/types/exam";
import { formatScoreVN } from "@/lib/grading";
import {
  getAppSettings,
  saveAppSettings,
  saveGradedPaper,
  syncSharedSettingsWithSupabase,
} from "@/lib/storage";
import {
  fetchSheetStructure,
  SheetColumnInfo,
  SheetStudentInfo,
} from "@/lib/sheetsSync";

interface SheetSyncModalProps {
  isOpen: boolean;
  papers: GradedPaper[];
  onClose: () => void;
  onCompleted: (summary: string) => Promise<void>;
}

interface MatchRowState {
  paper: GradedPaper;
  matchedRow: number | null;
  matchedName: string | null;
  confidence: "high" | "medium" | "low";
  reason: string;
}

export default function SheetSyncModal({
  isOpen,
  papers,
  onClose,
  onCompleted,
}: SheetSyncModalProps) {
  const [sheetUrlInput, setSheetUrlInput] = useState("");
  const [webhookUrlInput, setWebhookUrlInput] = useState("");
  const [showWebhookField, setShowWebhookField] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);

  const [loading, setLoading] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [spreadsheetTitle, setSpreadsheetTitle] = useState("");
  const [columns, setColumns] = useState<SheetColumnInfo[]>([]);
  const [students, setStudents] = useState<SheetStudentInfo[]>([]);
  const [selectedColumn, setSelectedColumn] = useState("");
  const [columnReason, setColumnReason] = useState("");
  const [usedAi, setUsedAi] = useState(false);
  const [rows, setRows] = useState<MatchRowState[]>([]);
  const [loadedOnce, setLoadedOnce] = useState(false);

  const loadAndMatchSheet = useCallback(
    async (targetSheetUrl: string, targetWebhookUrl: string) => {
      const cleanWebhook = targetWebhookUrl.trim();
      const cleanSheet = targetSheetUrl.trim();

      if (!cleanWebhook) {
        setShowWebhookField(true);
        setErrorMsg("Vui lòng dán URL Web App (Apps Script) bên trên rồi bấm Tải Sheet.");
        return;
      }

      // Lưu ngay lựa chọn để nhớ cho lần dùng tiếp theo & đồng bộ các máy
      const cur = getAppSettings();
      saveAppSettings({
        ...cur,
        googleSheetUrl: cleanSheet,
        googleSheetWebhookUrl: cleanWebhook,
      });
      syncSharedSettingsWithSupabase(true).catch(() => {});

      setLoading(true);
      setErrorMsg(null);
      try {
        const structure = await fetchSheetStructure(cleanWebhook, cleanSheet);
        if (!structure.ok) {
          setErrorMsg(structure.error || "Không đọc được cấu trúc Google Sheet.");
          setLoadedOnce(false);
          return;
        }

        const cols = structure.columns || [];
        const studs = structure.students || [];
        setSpreadsheetTitle(structure.spreadsheetTitle || "Google Sheet");
        setColumns(cols);
        setStudents(studs);
        setLoadedOnce(true);

        const first = papers[0];
        if (!first) return;

        const aiRes = await fetch("/api/ai-sheet-match", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(cur.geminiApiKey ? { "x-gemini-key": cur.geminiApiKey } : {}),
          },
          body: JSON.stringify({
            columns: cols,
            students: studs,
            columnHint: first.sheetColumn || cur.lastSheetColumn || "",
            answerKeyName: first.answerKeyName || "",
            examDate: first.date || "",
            papers: papers.map((p) => ({
              id: p.id,
              studentName: p.studentName,
              className: p.className,
              score: p.grade.totalScore,
            })),
          }),
        });

        const aiData = (await aiRes.json()) as {
          ok?: boolean;
          suggestedColumn?: string;
          columnReason?: string;
          usedAi?: boolean;
          matches?: Array<{
            paperId: string;
            matchedRow: number | null;
            matchedName: string | null;
            confidence: "high" | "medium" | "low";
            reason?: string;
          }>;
        };

        setSelectedColumn(
          aiData.suggestedColumn ||
            first.sheetColumn ||
            cur.lastSheetColumn ||
            cols[cols.length - 1]?.name ||
            first.date
        );
        setColumnReason(aiData.columnReason || "");
        setUsedAi(Boolean(aiData.usedAi));

        const nextRows: MatchRowState[] = papers.map((p) => {
          const m = aiData.matches?.find((x) => x.paperId === p.id);
          return {
            paper: p,
            matchedRow: m?.matchedRow ?? null,
            matchedName: m?.matchedName ?? null,
            confidence: m?.confidence ?? "low",
            reason: m?.reason || "Chưa khớp tên",
          };
        });
        setRows(nextRows);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Lỗi khi phân tích Google Sheet."
        );
      } finally {
        setLoading(false);
      }
    },
    [papers]
  );

  useEffect(() => {
    if (!isOpen || papers.length === 0) return;

    const id = requestAnimationFrame(() => {
      const settings = getAppSettings();
      const savedSheet = settings.googleSheetUrl || "";
      const savedWebhook = settings.googleSheetWebhookUrl || "";
      setSheetUrlInput(savedSheet);
      setWebhookUrlInput(savedWebhook);
      setShowWebhookField(!savedWebhook);
      setLoadedOnce(false);
      setErrorMsg(null);

      if (savedWebhook) {
        loadAndMatchSheet(savedSheet, savedWebhook);
      }
    });
    return () => cancelAnimationFrame(id);
  }, [isOpen, papers, loadAndMatchSheet]);

  if (!isOpen) return null;

  const handleCopyScript = async () => {
    try {
      const res = await fetch("/google-apps-script.gs");
      const code = await res.text();
      await navigator.clipboard.writeText(code);
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 2500);
    } catch {
      // ignore
    }
  };

  const handleConfirmPush = async () => {
    const colName = selectedColumn.trim();
    if (!colName) {
      setErrorMsg("Vui lòng nhập hoặc chọn tên cột điểm trên Sheet.");
      return;
    }

    const cleanWebhook = webhookUrlInput.trim();
    const cleanSheet = sheetUrlInput.trim();
    if (!cleanWebhook) {
      setShowWebhookField(true);
      setErrorMsg("Vui lòng nhập URL Web App (Apps Script).");
      return;
    }

    // Ghi nhớ lựa chọn link Sheet + tên cột cho lần dùng tiếp theo
    const cur = getAppSettings();
    saveAppSettings({
      ...cur,
      googleSheetUrl: cleanSheet,
      googleSheetWebhookUrl: cleanWebhook,
      lastSheetColumn: colName,
    });
    syncSharedSettingsWithSupabase(true).catch(() => {});

    setPushing(true);
    setErrorMsg(null);
    try {
      const updates = rows.map((r) => ({
        id: r.paper.id,
        row: r.matchedRow ?? -1,
        matchedName: r.matchedName || "",
        studentName: r.paper.studentName,
        className: r.paper.className,
        score: r.paper.grade.totalScore,
        part1Score: r.paper.grade.part1Score,
        part2Score: r.paper.grade.part2Score,
        part3Score: r.paper.grade.part3Score,
        examCode: r.paper.examCode,
      }));

      const res = await fetch("/api/sheets-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          webhookUrl: cleanWebhook,
          spreadsheetUrl: cleanSheet || undefined,
          action: "batchUpdate",
          columnName: colName,
          examDate: papers[0]?.date || "",
          updates,
        }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        results?: Array<{ id: string; matched: boolean; matchedName?: string }>;
      };

      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || "Không thể ghi điểm lên Google Sheet.");
        return;
      }

      let matchedCount = 0;
      let logCount = 0;

      for (const r of rows) {
        const resItem = data.results?.find((x) => x.id === r.paper.id);
        const isMatched = Boolean(resItem?.matched && r.matchedRow);
        if (isMatched) matchedCount++;
        else logCount++;

        const updated: GradedPaper = {
          ...r.paper,
          studentName: r.matchedName || r.paper.studentName,
          sheetColumn: colName,
          sheetSyncStatus: isMatched ? "synced" : "unmatched",
          sheetSyncMessage: isMatched
            ? `Đã ghi vào cột "${colName}"`
            : `Đã ghi vào B-Checker Log (chưa khớp tên)`,
        };
        await saveGradedPaper(updated);
      }

      await onCompleted(
        `Đã đẩy ${rows.length} bài vào "${spreadsheetTitle || "Sheet"}" (cột "${colName}"): ${matchedCount} điền thẳng ô điểm, ${logCount} ghi vào B-Checker Log.`
      );
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Lỗi kết nối khi đẩy điểm."
      );
    } finally {
      setPushing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center">
      <div className="animate-modal-up max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-white/10 bg-zinc-900 p-5 text-zinc-100 shadow-2xl sm:rounded-3xl">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-500/15 text-orange-400 ring-1 ring-orange-500/30">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-white">
                AI Quản Lý Đẩy Điểm Lên Sheet
              </h2>
              <p className="text-xs text-zinc-400">
                {spreadsheetTitle
                  ? `Đang kết nối: ${spreadsheetTitle}`
                  : "Chọn file Google Sheet để cập nhật điểm"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-zinc-400 hover:bg-zinc-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Hỏi & nhớ Link Sheet trước khi up điểm */}
        <div className="mb-3 space-y-2 rounded-2xl border border-white/10 bg-zinc-950/70 p-3">
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-xs font-extrabold text-zinc-200">
              <Link2 className="h-3.5 w-3.5 text-orange-400" />
              Link Google Sheet muốn up điểm (tự nhớ cho lần sau)
            </label>
            <button
              type="button"
              onClick={() => setShowWebhookField(!showWebhookField)}
              className="text-[11px] font-semibold text-orange-400 underline"
            >
              {showWebhookField ? "Ẩn Script URL" : "Đổi Script URL"}
            </button>
          </div>

          <div className="flex gap-1.5">
            <input
              type="url"
              value={sheetUrlInput}
              onChange={(e) => setSheetUrlInput(e.target.value)}
              placeholder="Dán link https://docs.google.com/spreadsheets/d/.../edit"
              className="min-w-0 flex-1 rounded-xl border border-white/10 bg-zinc-900 px-2.5 py-2 text-xs font-mono text-white outline-none focus:border-orange-500"
            />
            <button
              type="button"
              disabled={loading}
              onClick={() => loadAndMatchSheet(sheetUrlInput, webhookUrlInput)}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-orange-500 px-3 py-2 text-xs font-extrabold text-zinc-950 shadow-xs disabled:opacity-50"
            >
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Tải Sheet
            </button>
          </div>

          {showWebhookField && (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-zinc-400">
                  URL Web App Apps Script (.../exec):
                </span>
                <button
                  type="button"
                  onClick={handleCopyScript}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-orange-400 hover:underline"
                >
                  <Copy className="h-3 w-3" />
                  {copiedScript ? "Đã copy Script!" : "Copy Apps Script mới"}
                </button>
              </div>
              <input
                type="url"
                value={webhookUrlInput}
                onChange={(e) => setWebhookUrlInput(e.target.value)}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="w-full rounded-xl border border-white/10 bg-zinc-900 px-2.5 py-1.5 text-xs font-mono text-white outline-none focus:border-orange-500"
              />
            </div>
          )}
        </div>

        {loading && (
          <div className="flex flex-col items-center justify-center gap-3 py-8 text-center">
            <Loader2 className="h-7 w-7 animate-spin text-orange-400" />
            <p className="text-xs font-bold text-zinc-300">
              AI đang đọc cột bài kiểm tra & đối chiếu tên học sinh...
            </p>
          </div>
        )}

        {errorMsg && (
          <div className="mb-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
            <p className="font-bold">{errorMsg}</p>
          </div>
        )}

        {!loading && loadedOnce && (
          <div className="space-y-4">
            {/* Hỏi người dùng điền vào cột nào */}
            <div className="rounded-2xl border border-orange-500/30 bg-orange-500/10 p-3.5">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-xs font-extrabold text-white">
                  <FileSpreadsheet className="h-4 w-4 text-orange-400" />
                  Bạn muốn điền điểm vào cột nào trên Sheet?
                </label>
                {usedAi && (
                  <span className="rounded-full bg-orange-500 px-2 py-0.5 text-[10px] font-extrabold text-zinc-950">
                    AI gợi ý
                  </span>
                )}
              </div>

              {columnReason && (
                <p className="mb-2 text-[11px] font-medium text-orange-300">
                  {columnReason}
                </p>
              )}

              <input
                type="text"
                value={selectedColumn}
                onChange={(e) => setSelectedColumn(e.target.value)}
                placeholder="Nhập tên cột có sẵn hoặc tên cột mới..."
                className="w-full rounded-xl border border-orange-500/30 bg-zinc-950 px-3 py-2 text-sm font-bold text-white outline-none focus:border-orange-500"
              />

              {columns.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {columns.map((c) => (
                    <button
                      key={c.colIndex}
                      type="button"
                      onClick={() => setSelectedColumn(c.name)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                        selectedColumn.trim().toLowerCase() ===
                        c.name.trim().toLowerCase()
                          ? "bg-orange-500 text-zinc-950"
                          : "bg-zinc-900 text-orange-300 ring-1 ring-white/10 hover:bg-zinc-800"
                      }`}
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Danh sách học sinh đối chiếu */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-zinc-300">
                <span>Đối chiếu học sinh ({rows.length} bài)</span>
                <span className="text-[11px] font-normal text-zinc-500">
                  Có thể chọn lại tên nếu cần
                </span>
              </div>

              <div className="max-h-[34vh] space-y-2 overflow-y-auto pr-1">
                {rows.map((r, idx) => (
                  <div
                    key={r.paper.id}
                    className={`rounded-xl border p-2.5 text-xs ${
                      r.matchedRow
                        ? "border-white/10 bg-zinc-950/70"
                        : "border-amber-500/35 bg-amber-500/10"
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-bold text-white">
                          {r.paper.studentName}
                        </span>
                        <span className="ml-1.5 text-[11px] text-zinc-400">
                          ({r.paper.className})
                        </span>
                      </div>
                      <span className="shrink-0 rounded-lg bg-orange-500/15 px-2 py-0.5 text-xs font-black text-orange-400 ring-1 ring-orange-500/35">
                        {formatScoreVN(r.paper.grade.totalScore)} đ
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {r.matchedRow ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                      )}
                      <select
                        value={r.matchedRow ?? ""}
                        onChange={(e) => {
                          const val = e.target.value ? Number(e.target.value) : null;
                          const st = students.find((s) => s.row === val);
                          setRows((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? {
                                    ...item,
                                    matchedRow: st ? st.row : null,
                                    matchedName: st ? st.fullName : null,
                                    confidence: st ? "high" : "low",
                                    reason: st ? "Đã chọn thủ công" : "Chưa khớp",
                                  }
                                : item
                            )
                          );
                        }}
                        className="min-w-0 flex-1 rounded-lg border border-white/10 bg-zinc-900 px-2 py-1.5 text-xs font-semibold text-zinc-100 outline-none focus:border-orange-500"
                      >
                        <option value="">
                          -- Không khớp (chỉ ghi vào B-Checker Log) --
                        </option>
                        {students.map((s) => (
                          <option key={s.row} value={s.row}>
                            {s.fullName} ({s.className || "Chung"} • Hàng {s.row})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <button
              type="button"
              disabled={pushing}
              onClick={handleConfirmPush}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 py-3.5 text-sm font-extrabold text-zinc-950 shadow-lg shadow-orange-500/25 active:scale-[0.98] disabled:opacity-50"
            >
              {pushing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              {pushing
                ? "Đang ghi điểm lên Sheet..."
                : `Xác nhận đẩy ${rows.length} điểm vào "${selectedColumn || "..."}"`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
