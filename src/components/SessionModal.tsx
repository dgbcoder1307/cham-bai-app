"use client";

import React, { useEffect, useState } from "react";
import { Calendar, Users, FileCheck2, FileSpreadsheet, X } from "lucide-react";
import { AnswerKey, GradingSession } from "@/types/exam";
import { getAppSettings, getRecentSessions } from "@/lib/storage";
import { fetchSheetStructure } from "@/lib/sheetsSync";

interface SessionModalProps {
  isOpen: boolean;
  answerKeys: AnswerKey[];
  initialSession: GradingSession | null;
  onConfirm: (session: GradingSession) => void;
  onClose?: () => void;
  canClose?: boolean;
}

export default function SessionModal({
  isOpen,
  answerKeys,
  initialSession,
  onConfirm,
  onClose,
  canClose = true,
}: SessionModalProps) {
  const [className, setClassName] = useState(
    initialSession?.className || ""
  );
  const [date, setDate] = useState(initialSession?.date || "");
  const [answerKeyId, setAnswerKeyId] = useState(
    initialSession?.answerKeyId || answerKeys[0]?.id || ""
  );
  const [sheetColumn, setSheetColumn] = useState(
    initialSession?.sheetColumn || ""
  );
  const [sheetColumns, setSheetColumns] = useState<string[]>([]);

  const [recentSessions, setRecentSessions] = useState<GradingSession[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    const id = requestAnimationFrame(() => {
      setRecentSessions(getRecentSessions());
      if (!date) {
        setDate(new Date().toISOString().slice(0, 10));
      }
      const settings = getAppSettings();
      if (settings.googleSheetWebhookUrl) {
        fetchSheetStructure(settings.googleSheetWebhookUrl)
          .then((res) => {
            if (res.ok && res.columns) {
              setSheetColumns(res.columns.map((c) => c.name));
            }
          })
          .catch(() => {});
      }
    });
    return () => cancelAnimationFrame(id);
  }, [date, isOpen]);

  const uniqueRecentClasses = Array.from(
    new Set(recentSessions.map((s) => s.className))
  ).slice(0, 5);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = className.trim();
    if (!trimmed) return;

    const selectedKeyId =
      answerKeyId || answerKeys[0]?.id || "";

    onConfirm({
      id: `${trimmed}_${date}_${Date.now()}`,
      className: trimmed,
      date,
      answerKeyId: selectedKeyId,
      sheetColumn: sheetColumn.trim() || undefined,
      createdAt: new Date().toISOString(),
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 backdrop-blur-xs sm:items-center">
      <div className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Thông tin buổi chấm bài
            </h2>
            <p className="text-xs text-slate-500">
              Nhập tên lớp và ngày để phân loại bài khi lưu kho 7 ngày
            </p>
          </div>
          {canClose && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Tên lớp */}
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-slate-700">
              <Users className="h-4 w-4 text-blue-600" />
              Tên lớp
            </label>
            <input
              type="text"
              required
              value={className}
              onChange={(e) => setClassName(e.target.value)}
              placeholder="Ví dụ: 12A1, 11B3..."
              className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-base font-medium text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            />
            {uniqueRecentClasses.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {uniqueRecentClasses.map((cls) => (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => setClassName(cls)}
                    className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                      className === cls
                        ? "bg-blue-600 text-white"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    {cls}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Ngày chấm */}
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-slate-700">
              <Calendar className="h-4 w-4 text-blue-600" />
              Ngày kiểm tra
            </label>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-base font-medium text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          {/* Bộ đáp án */}
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-slate-700">
              <FileCheck2 className="h-4 w-4 text-blue-600" />
              Bộ đáp án áp dụng
            </label>
            <select
              value={answerKeyId || answerKeys[0]?.id || ""}
              onChange={(e) => setAnswerKeyId(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base font-medium text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            >
              {answerKeys.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name} {k.examCode ? `(Mã ${k.examCode})` : ""}
                </option>
              ))}
            </select>
          </div>

          {/* Cột điểm trên Google Sheet (tùy chọn) */}
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-slate-700">
              <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
              Cột điểm trên Sheet (Tùy chọn)
            </label>
            <input
              type="text"
              value={sheetColumn}
              onChange={(e) => setSheetColumn(e.target.value)}
              placeholder="VD: CKI - S2, TEST 3-7 (trống = tên bộ đáp án)"
              className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
            />
            {sheetColumns.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {sheetColumns.map((col) => (
                  <button
                    key={col}
                    type="button"
                    onClick={() => setSheetColumn(col)}
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold transition ${
                      sheetColumn === col
                        ? "bg-emerald-600 text-white"
                        : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                    }`}
                  >
                    {col}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="submit"
            className="w-full rounded-xl bg-blue-600 py-3.5 text-base font-bold text-white shadow-lg shadow-blue-600/25 transition active:scale-[0.98] hover:bg-blue-700"
          >
            Bắt đầu chụp & chấm bài
          </button>
        </form>
      </div>
    </div>
  );
}
