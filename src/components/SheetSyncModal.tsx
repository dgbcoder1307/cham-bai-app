"use client";

import React, { useEffect, useState } from "react";
import {
  Sparkles,
  X,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  FileSpreadsheet,
  Send,
} from "lucide-react";
import { GradedPaper } from "@/types/exam";
import { formatScoreVN } from "@/lib/grading";
import { getAppSettings, saveGradedPaper } from "@/lib/storage";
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

  useEffect(() => {
    if (!isOpen || papers.length === 0) return;

    let cancelled = false;
    const run = async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const settings = getAppSettings();
        const webhookUrl = settings.googleSheetWebhookUrl?.trim() || "";
        if (!webhookUrl) {
          setErrorMsg(
            "Chưa cấu hình URL Web App Google Sheet trong mục Cài đặt."
          );
          return;
        }

        const structure = await fetchSheetStructure(webhookUrl);
        if (cancelled) return;
        if (!structure.ok) {
          setErrorMsg(structure.error || "Không đọc được cấu trúc Google Sheet.");
          return;
        }

        const cols = structure.columns || [];
        const studs = structure.students || [];
        setSpreadsheetTitle(structure.spreadsheetTitle || "Google Sheet");
        setColumns(cols);
        setStudents(studs);

        const first = papers[0];
        const aiRes = await fetch("/api/ai-sheet-match", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(settings.geminiApiKey
              ? { "x-gemini-key": settings.geminiApiKey }
              : {}),
          },
          body: JSON.stringify({
            columns: cols,
            students: studs,
            columnHint: first.sheetColumn || "",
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

        if (cancelled) return;

        setSelectedColumn(
          aiData.suggestedColumn ||
            first.sheetColumn ||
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
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error ? err.message : "Lỗi khi phân tích Google Sheet."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    run();
    return () => {
      cancelled = true;
    };
  }, [isOpen, papers]);

  if (!isOpen) return null;

  const handleConfirmPush = async () => {
    const colName = selectedColumn.trim();
    if (!colName) {
      setErrorMsg("Vui lòng nhập hoặc chọn tên cột điểm trên Sheet.");
      return;
    }

    const webhookUrl = getAppSettings().googleSheetWebhookUrl?.trim() || "";
    if (!webhookUrl) return;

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
          webhookUrl,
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
        `Đã đẩy ${rows.length} bài vào cột "${colName}": ${matchedCount} điền thẳng ô điểm, ${logCount} ghi vào B-Checker Log.`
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
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 backdrop-blur-xs sm:items-center">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                AI Quản Lý Đẩy Điểm Lên Sheet
              </h2>
              <p className="text-xs text-slate-500">
                {spreadsheetTitle
                  ? `File: ${spreadsheetTitle}`
                  : "Đang đọc cấu trúc cột và danh sách học sinh..."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {loading ? (
          <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
            <Loader2 className="h-8 w-8 animate-spin text-emerald-600" />
            <p className="text-sm font-bold text-slate-700">
              AI đang tìm cột bài kiểm tra & đối chiếu tên học sinh...
            </p>
          </div>
        ) : errorMsg ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">
            <p className="font-bold">{errorMsg}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Hỏi người dùng điền vào cột nào */}
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3.5">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800">
                  <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                  Bạn muốn điền điểm vào cột nào trên Sheet?
                </label>
                {usedAi && (
                  <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                    AI gợi ý
                  </span>
                )}
              </div>

              {columnReason && (
                <p className="mb-2 text-[11px] font-medium text-emerald-800">
                  {columnReason}
                </p>
              )}

              <input
                type="text"
                value={selectedColumn}
                onChange={(e) => setSelectedColumn(e.target.value)}
                placeholder="Nhập tên cột có sẵn hoặc tên cột mới..."
                className="w-full rounded-xl border border-emerald-300 bg-white px-3 py-2 text-sm font-bold text-slate-900 outline-none focus:border-emerald-600"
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
                          ? "bg-emerald-600 text-white"
                          : "bg-white text-emerald-800 ring-1 ring-emerald-200 hover:bg-emerald-100"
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
              <div className="flex items-center justify-between text-xs font-bold text-slate-600">
                <span>Đối chiếu học sinh ({rows.length} bài)</span>
                <span className="text-[11px] font-normal text-slate-400">
                  Có thể chọn lại tên nếu cần
                </span>
              </div>

              <div className="max-h-[42vh] space-y-2 overflow-y-auto pr-1">
                {rows.map((r, idx) => (
                  <div
                    key={r.paper.id}
                    className={`rounded-xl border p-2.5 text-xs ${
                      r.matchedRow
                        ? "border-slate-200 bg-slate-50"
                        : "border-amber-300 bg-amber-50/70"
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-bold text-slate-900">
                          {r.paper.studentName}
                        </span>
                        <span className="ml-1.5 text-[11px] text-slate-500">
                          ({r.paper.className})
                        </span>
                      </div>
                      <span className="shrink-0 rounded-lg bg-red-50 px-2 py-0.5 text-xs font-black text-red-600 ring-1 ring-red-200">
                        {formatScoreVN(r.paper.grade.totalScore)} đ
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {r.matchedRow ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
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
                        className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-800 outline-none focus:border-blue-500"
                      >
                        <option value="">
                          -- Không khớp (chỉ ghi vào B-Checker Log) --
                        </option>
                        {students.map((s) => (
                          <option key={s.row} value={s.row}>
                            {s.fullName} ({s.className} • Hàng {s.row})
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
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 py-3.5 text-sm font-extrabold text-white shadow-lg shadow-emerald-600/25 active:scale-[0.98] disabled:opacity-50"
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
