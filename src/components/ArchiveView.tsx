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
  Sparkles,
} from "lucide-react";
import { GradedPaper } from "@/types/exam";
import { formatScoreVN } from "@/lib/grading";
import { getRemainingDays, getSyncMode } from "@/lib/storage";
import GradedSheetOverlay from "./GradedSheetOverlay";
import SheetSyncModal from "./SheetSyncModal";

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
  const [syncMode, setSyncMode] = useState<"supabase" | "sheet" | "local">("local");
  const [syncToast, setSyncToast] = useState<string | null>(null);
  const [sheetModalPapers, setSheetModalPapers] = useState<GradedPaper[] | null>(null);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setSyncMode(getSyncMode());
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

  const handleSheetModalCompleted = async (summary: string) => {
    setSyncToast(summary);
    await onRefresh();
    setTimeout(() => setSyncToast(null), 5000);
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
      <div className="animate-tab-enter space-y-3 pb-24">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setViewingPaper(null)}
            className="flex items-center gap-1 rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-xs font-bold text-zinc-200 hover:border-orange-500/40"
          >
            <ChevronLeft className="h-4 w-4 text-orange-400" />
            Quay lại kho
          </button>
          <span className="flex items-center gap-1 rounded-full border border-orange-500/25 bg-orange-500/10 px-2.5 py-1 text-xs font-semibold text-orange-300">
            <Clock className="h-3.5 w-3.5" />
            Tự xóa sau {daysLeft} ngày
          </span>
        </div>

        <div className="rounded-2xl border border-white/10 bg-zinc-900/90 p-3.5 shadow-lg">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-white">
                {viewingPaper.studentName}
              </h3>
              <p className="text-xs text-zinc-400">
                Lớp {viewingPaper.className} • {viewingPaper.date} •{" "}
                {viewingPaper.answerKeyName}
              </p>
            </div>
            <div className="text-right">
              <div className="text-2xl font-black text-orange-400">
                {formatScoreVN(viewingPaper.grade.totalScore)}
              </div>
              <div className="text-[10px] font-bold text-zinc-400">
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

        <button
          type="button"
          onClick={() => setSheetModalPapers([viewingPaper])}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 py-3 text-sm font-extrabold text-zinc-950 shadow-lg shadow-orange-500/20"
        >
          <Sparkles className="h-4 w-4" />
          {viewingPaper.sheetSyncStatus === "synced"
            ? "AI cập nhật lại điểm lên Sheet"
            : "AI đẩy điểm lên Google Sheet"}
        </button>

        <SheetSyncModal
          isOpen={Boolean(sheetModalPapers)}
          papers={sheetModalPapers || []}
          onClose={() => setSheetModalPapers(null)}
          onCompleted={handleSheetModalCompleted}
        />

        <button
          type="button"
          onClick={async () => {
            await onDeletePaper(viewingPaper.id);
            setViewingPaper(null);
          }}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 py-3 text-sm font-bold text-rose-300"
        >
          <Trash2 className="h-4 w-4" />
          Xóa bài này ngay
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3 pb-24">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-white">Kho Lưu Tạm 7 Ngày</h2>
          <p className="flex items-center gap-1 text-xs text-zinc-400">
            {syncMode === "supabase" ? (
              <>
                <Cloud className="h-3.5 w-3.5 text-emerald-400" />
                Đang đồng bộ Cloud Supabase • Tự xóa sau 7 ngày
              </>
            ) : syncMode === "sheet" ? (
              <>
                <Cloud className="h-3.5 w-3.5 text-orange-400" />
                Đang đồng bộ PC ↔ ĐT qua Google Sheet
              </>
            ) : (
              <>
                <HardDrive className="h-3.5 w-3.5 text-amber-400" />
                Chỉ lưu trên máy này • Bật Sheet/Supabase để đồng bộ
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-1.5">
          <button
            type="button"
            onClick={onRefresh}
            className="rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-xs font-bold text-zinc-200 hover:border-orange-500/40"
          >
            Làm mới
          </button>
          {filtered.length > 0 && (
            <button
              type="button"
              onClick={() => setSheetModalPapers(filtered)}
              className="flex items-center gap-1 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-3 py-2 text-xs font-extrabold text-zinc-950 shadow-sm shadow-orange-500/20"
            >
              <Sparkles className="h-3.5 w-3.5" />
              AI Đẩy Sheet
            </button>
          )}
          {filtered.length > 0 && (
            <button
              type="button"
              onClick={exportCsv}
              className="flex items-center gap-1 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-300"
            >
              <Download className="h-3.5 w-3.5" />
              Xuất Excel
            </button>
          )}
        </div>
      </div>

      {/* Bộ lọc Lớp & Ngày */}
      {syncToast && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-300 shadow">
          {syncToast}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <select
          value={selectedClass}
          onChange={(e) => setSelectedClass(e.target.value)}
          className="rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-xs font-bold text-zinc-200 outline-none focus:border-orange-500"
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
          className="rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-xs font-bold text-zinc-200 outline-none focus:border-orange-500"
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
        <div className="rounded-2xl border border-white/10 bg-zinc-900 p-8 text-center text-sm text-zinc-400">
          Đang tải dữ liệu...
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 bg-zinc-900/60 p-10 text-center">
          <FolderOpen className="mb-2 h-9 w-9 text-zinc-600" />
          <p className="text-sm font-bold text-zinc-200">
            Chưa có bài kiểm tra nào
          </p>
          <p className="mt-1 text-xs text-zinc-400">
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
                className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-white/10 bg-zinc-900/90 p-3 shadow-sm transition hover:border-orange-500/35 active:scale-[0.99]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-bold text-white">
                      {p.studentName}
                    </span>
                    <span className="rounded-md bg-orange-500/15 px-1.5 py-0.5 text-[10px] font-bold text-orange-300 ring-1 ring-orange-500/30">
                      {p.className}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-[11px] text-zinc-400">
                    <span>{p.date}</span>
                    <span>•</span>
                    <span className="flex items-center gap-0.5 font-medium text-amber-400">
                      <Clock className="h-3 w-3" />
                      Còn {daysLeft} ngày
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  <div className="rounded-xl bg-orange-500/15 px-3 py-1.5 text-center ring-1 ring-orange-500/35">
                    <span className="text-base font-black text-orange-400">
                      {formatScoreVN(p.grade.totalScore)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <SheetSyncModal
        isOpen={Boolean(sheetModalPapers)}
        papers={sheetModalPapers || []}
        onClose={() => setSheetModalPapers(null)}
        onCompleted={handleSheetModalCompleted}
      />
    </div>
  );
}
