"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Clock,
  Download,
  Trash2,
  FolderOpen,
  ChevronLeft,
  Cloud,
  HardDrive,
  FileSpreadsheet,
  Loader2,
} from "lucide-react";
import { GradedPaper } from "@/types/exam";
import { formatScoreVN } from "@/lib/grading";
import { getAppSettings, getRemainingDays, isCloudEnabled, saveGradedPaper } from "@/lib/storage";
import { syncPaperToSheet } from "@/lib/sheetsSync";
import GradedSheetOverlay from "./GradedSheetOverlay";

interface ArchiveViewProps {
  papers: GradedPaper[];
  loading: boolean;
  onDeletePaper: (id: string) => Promise<void>;
  onRefresh: () => Promise<void>;
}

export default function ArchiveView({
  papers,
  loading,
  onDeletePaper,
  onRefresh,
}: ArchiveViewProps) {
  const [selectedClass, setSelectedClass] = useState<string>("ALL");
  const [selectedDate, setSelectedDate] = useState<string>("ALL");
  const [viewingPaper, setViewingPaper] = useState<GradedPaper | null>(null);
  const [cloudOn, setCloudOn] = useState(false);
  const [sheetOn, setSheetOn] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [batchSyncing, setBatchSyncing] = useState(false);
  const [syncToast, setSyncToast] = useState<string | null>(null);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setCloudOn(isCloudEnabled());
      setSheetOn(Boolean(getAppSettings().googleSheetWebhookUrl));
    });
    return () => cancelAnimationFrame(id);
  }, []);

  const classes = useMemo(
    () => Array.from(new Set(papers.map((p) => p.className))).sort(),
    [papers]
  );

  const dates = useMemo(
    () => Array.from(new Set(papers.map((p) => p.date))).sort().reverse(),
    [papers]
  );

  const filtered = useMemo(() => {
    return papers.filter((p) => {
      if (selectedClass !== "ALL" && p.className !== selectedClass)
        return false;
      if (selectedDate !== "ALL" && p.date !== selectedDate) return false;
      return true;
    });
  }, [papers, selectedClass, selectedDate]);

  const handleSyncOne = async (paper: GradedPaper) => {
    setSyncingId(paper.id);
    try {
      const res = await syncPaperToSheet(paper);
      const updated: GradedPaper = {
        ...paper,
        studentName: res.matchedName || paper.studentName,
        sheetSyncStatus: res.status,
        sheetSyncMessage: res.message,
      };
      await saveGradedPaper(updated);
      setViewingPaper(updated);
      setSyncToast(res.message);
      await onRefresh();
    } finally {
      setSyncingId(null);
      setTimeout(() => setSyncToast(null), 4000);
    }
  };

  const handleSyncFiltered = async () => {
    if (filtered.length === 0) return;
    setBatchSyncing(true);
    let synced = 0;
    let unmatched = 0;
    let failed = 0;
    try {
      for (const p of filtered) {
        const res = await syncPaperToSheet(p);
        const updated: GradedPaper = {
          ...p,
          studentName: res.matchedName || p.studentName,
          sheetSyncStatus: res.status,
          sheetSyncMessage: res.message,
        };
        await saveGradedPaper(updated);
        if (res.status === "synced") synced++;
        else if (res.status === "unmatched") unmatched++;
        else failed++;
      }
      setSyncToast(
        `Đã đẩy ${filtered.length} bài lên Sheet: ${synced} khớp tên, ${unmatched} ghi Log${
          failed > 0 ? `, ${failed} lỗi` : ""
        }.`
      );
      await onRefresh();
    } finally {
      setBatchSyncing(false);
      setTimeout(() => setSyncToast(null), 5000);
    }
  };

  const exportCsv = () => {
    const header = [
      "Họ và tên",
      "Lớp",
      "Ngày",
      "Mã đề",
      "Phần I (4.5)",
      "Phần II (4.0)",
      "Phần III (1.5)",
      "Tổng điểm",
    ];
    const rows = filtered.map((p) => [
      `"${p.studentName.replace(/"/g, '""')}"`,
      `"${p.className}"`,
      p.date,
      p.examCode,
      p.grade.part1Score,
      p.grade.part2Score,
      p.grade.part3Score,
      p.grade.totalScore,
    ]);
    const csvContent =
      "\uFEFF" +
      [header.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `bang-diem-${selectedClass}-${selectedDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (viewingPaper) {
    const daysLeft = getRemainingDays(viewingPaper.expiresAt);
    return (
      <div className="space-y-3 pb-24">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setViewingPaper(null)}
            className="flex items-center gap-1 rounded-xl bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700"
          >
            <ChevronLeft className="h-4 w-4" />
            Quay lại kho
          </button>
          <span className="flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">
            <Clock className="h-3.5 w-3.5" />
            Tự xóa sau {daysLeft} ngày
          </span>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {viewingPaper.studentName}
              </h3>
              <p className="text-xs text-slate-500">
                Lớp {viewingPaper.className} • {viewingPaper.date} •{" "}
                {viewingPaper.answerKeyName}
              </p>
            </div>
            <div className="text-right">
              <div className="text-2xl font-black text-red-600">
                {formatScoreVN(viewingPaper.grade.totalScore)}
              </div>
              <div className="text-[10px] font-bold text-slate-400">
                P.I: {formatScoreVN(viewingPaper.grade.part1Score)} | P.II:{" "}
                {formatScoreVN(viewingPaper.grade.part2Score)} | P.III:{" "}
                {formatScoreVN(viewingPaper.grade.part3Score)}
              </div>
            </div>
          </div>
        </div>

        <GradedSheetOverlay
          imageSrc={viewingPaper.imageDataUrl}
          originalImageSrc={viewingPaper.originalImageDataUrl}
          showAnnotationsOnGraded={false}
          grade={viewingPaper.grade}
          studentName={viewingPaper.studentName}
          classNameLabel={`Lớp ${viewingPaper.className}`}
        />

        {syncToast && (
          <div className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white shadow">
            {syncToast}
          </div>
        )}

        {sheetOn && (
          <button
            type="button"
            disabled={syncingId === viewingPaper.id}
            onClick={() => handleSyncOne(viewingPaper)}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 py-3 text-sm font-bold text-emerald-700 disabled:opacity-50"
          >
            {syncingId === viewingPaper.id ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileSpreadsheet className="h-4 w-4" />
            )}
            {viewingPaper.sheetSyncStatus === "synced"
              ? "Cập nhật lại điểm lên Sheet"
              : "Đẩy điểm lên Google Sheet"}
          </button>
        )}

        <button
          type="button"
          onClick={async () => {
            await onDeletePaper(viewingPaper.id);
            setViewingPaper(null);
          }}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 py-3 text-sm font-bold text-rose-600"
        >
          <Trash2 className="h-4 w-4" />
          Xóa bài này ngay
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3 pb-24">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Kho Lưu Tạm 7 Ngày</h2>
          <p className="flex items-center gap-1 text-xs text-slate-500">
            {cloudOn ? (
              <>
                <Cloud className="h-3.5 w-3.5 text-emerald-600" />
                Đang đồng bộ Cloud • Tự động xóa sau 7 ngày
              </>
            ) : (
              <>
                <HardDrive className="h-3.5 w-3.5 text-amber-600" />
                Lưu trên máy này • Tự động xóa sau 7 ngày
              </>
            )}
          </p>
        </div>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={onRefresh}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700"
          >
            Làm mới
          </button>
          {filtered.length > 0 && sheetOn && (
            <button
              type="button"
              disabled={batchSyncing}
              onClick={handleSyncFiltered}
              className="flex items-center gap-1 rounded-xl bg-blue-600 px-3 py-2 text-xs font-bold text-white shadow-xs disabled:opacity-50"
            >
              {batchSyncing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-3.5 w-3.5" />
              )}
              Đẩy Sheet
            </button>
          )}
          {filtered.length > 0 && (
            <button
              type="button"
              onClick={exportCsv}
              className="flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white shadow-xs"
            >
              <Download className="h-3.5 w-3.5" />
              Xuất Excel
            </button>
          )}
        </div>
      </div>

      {/* Bộ lọc Lớp & Ngày */}
      {syncToast && (
        <div className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white shadow">
          {syncToast}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <select
          value={selectedClass}
          onChange={(e) => setSelectedClass(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 outline-none"
        >
          <option value="ALL">Tất cả lớp ({papers.length})</option>
          {classes.map((c) => (
            <option key={c} value={c}>
              Lớp {c}
            </option>
          ))}
        </select>

        <select
          value={selectedDate}
          onChange={(e) => setSelectedDate(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 outline-none"
        >
          <option value="ALL">Tất cả ngày</option>
          {dates.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Đang tải dữ liệu...
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <FolderOpen className="mb-2 h-9 w-9 text-slate-300" />
          <p className="text-sm font-bold text-slate-700">
            Chưa có bài kiểm tra nào
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Bài sau khi chụp và lưu sẽ xuất hiện tại đây trong 7 ngày.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((p) => {
            const daysLeft = getRemainingDays(p.expiresAt);
            return (
              <div
                key={p.id}
                onClick={() => setViewingPaper(p)}
                className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-xs transition active:scale-[0.99]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-bold text-slate-900">
                      {p.studentName}
                    </span>
                    <span className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
                      {p.className}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500">
                    <span>{p.date}</span>
                    <span>•</span>
                    <span className="flex items-center gap-0.5 text-amber-600 font-medium">
                      <Clock className="h-3 w-3" />
                      Còn {daysLeft} ngày
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  <div className="rounded-xl bg-red-50 px-3 py-1.5 text-center ring-1 ring-red-200">
                    <span className="text-base font-black text-red-600">
                      {formatScoreVN(p.grade.totalScore)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
