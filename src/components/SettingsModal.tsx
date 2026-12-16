"use client";

import React, { useEffect, useState } from "react";
import {
  KeyRound,
  Cloud,
  Check,
  X,
  ExternalLink,
  FileSpreadsheet,
  Copy,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Share2,
} from "lucide-react";
import {
  buildDeviceSyncUrl,
  getAppSettings,
  saveAppSettings,
  syncSharedSettingsWithSupabase,
} from "@/lib/storage";
import { fetchSheetStructure } from "@/lib/sheetsSync";

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export default function SettingsModal({
  isOpen,
  onClose,
  onSaved,
}: SettingsModalProps) {
  const [geminiApiKey, setGeminiApiKey] = useState("");
  const [supabaseUrl, setSupabaseUrl] = useState("");
  const [supabaseAnonKey, setSupabaseAnonKey] = useState("");
  const [googleSheetWebhookUrl, setGoogleSheetWebhookUrl] = useState("");
  const [googleSheetUrl, setGoogleSheetUrl] = useState("");
  const [autoSyncSheet, setAutoSyncSheet] = useState(true);
  const [savedFlag, setSavedFlag] = useState(false);

  const [testingSheet, setTestingSheet] = useState(false);
  const [sheetTestMsg, setSheetTestMsg] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [copiedScript, setCopiedScript] = useState(false);
  const [copiedSyncLink, setCopiedSyncLink] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const id = requestAnimationFrame(() => {
      const current = getAppSettings();
      setGeminiApiKey(current.geminiApiKey);
      setSupabaseUrl(current.supabaseUrl);
      setSupabaseAnonKey(current.supabaseAnonKey);
      setGoogleSheetWebhookUrl(current.googleSheetWebhookUrl || "");
      setGoogleSheetUrl(current.googleSheetUrl || "");
      setAutoSyncSheet(current.autoSyncSheet ?? true);
      setSheetTestMsg(null);
    });
    return () => cancelAnimationFrame(id);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleTestSheet = async () => {
    const url = googleSheetWebhookUrl.trim();
    if (!url) {
      setSheetTestMsg({
        ok: false,
        text: "Vui lòng dán URL Web App từ Google Apps Script trước.",
      });
      return;
    }
    setTestingSheet(true);
    setSheetTestMsg(null);
    try {
      const res = await fetchSheetStructure(url, googleSheetUrl.trim());
      if (res.ok) {
        const colNames = (res.columns || []).map((c) => c.name).join(", ");
        setSheetTestMsg({
          ok: true,
          text: `Kết nối thành công "${res.spreadsheetTitle || "Sheet"}" (${
            res.students?.length || 0
          } học sinh • Cột: ${colNames || "chưa có"}).`,
        });
      } else {
        setSheetTestMsg({
          ok: false,
          text: res.error || "Không kết nối được tới Google Sheet.",
        });
      }
    } catch {
      setSheetTestMsg({
        ok: false,
        text: "Lỗi mạng khi kiểm tra kết nối Google Sheet.",
      });
    } finally {
      setTestingSheet(false);
    }
  };

  const handleCopyScript = async () => {
    try {
      const res = await fetch("/google-apps-script.gs");
      const code = await res.text();
      await navigator.clipboard.writeText(code);
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 2500);
    } catch {
      setShowGuide(true);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cur = getAppSettings();
    saveAppSettings({
      ...cur,
      geminiApiKey: geminiApiKey.trim(),
      supabaseUrl: supabaseUrl.trim(),
      supabaseAnonKey: supabaseAnonKey.trim(),
      googleSheetWebhookUrl: googleSheetWebhookUrl.trim(),
      googleSheetUrl: googleSheetUrl.trim(),
      autoSyncSheet,
    });
    await syncSharedSettingsWithSupabase(true);
    setSavedFlag(true);
    setTimeout(() => {
      setSavedFlag(false);
      onSaved();
      onClose();
    }, 600);
  };

  const handleCopyDeviceLink = async () => {
    const cur = getAppSettings();
    saveAppSettings({
      ...cur,
      geminiApiKey: geminiApiKey.trim(),
      supabaseUrl: supabaseUrl.trim(),
      supabaseAnonKey: supabaseAnonKey.trim(),
      googleSheetWebhookUrl: googleSheetWebhookUrl.trim(),
      googleSheetUrl: googleSheetUrl.trim(),
      autoSyncSheet,
    });
    const link = buildDeviceSyncUrl(window.location.origin);
    await navigator.clipboard.writeText(link);
    setCopiedSyncLink(true);
    setTimeout(() => setCopiedSyncLink(false), 3000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center">
      <div className="animate-modal-up max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-white/10 bg-zinc-900 p-5 text-zinc-100 shadow-2xl sm:rounded-3xl">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-white">
              Cài đặt checker & Đồng bộ
            </h2>
            <p className="text-xs text-zinc-400">
              Cấu hình một lần, lưu bảo mật ngay trên trình duyệt
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cài đặt"
            className="rounded-full p-2 text-zinc-400 hover:bg-zinc-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Google Sheet Checker Auto-Sync */}
          <div className="space-y-2.5 rounded-2xl border border-orange-500/30 bg-orange-500/10 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-sm font-bold text-white">
                <FileSpreadsheet className="h-4 w-4 text-orange-400" />
                Tự động cập nhật Google Sheet
              </div>
              <a
                href={googleSheetUrl || "https://docs.google.com/spreadsheets/d/1xT0UpVQD4TUA2ZCUsdSNHRY-_KWFffIASxQMoM5Y6bU/edit"}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-bold text-orange-400 hover:underline"
              >
                Mở Sheet
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>

            <p className="text-xs leading-relaxed text-zinc-300">
              Dán link file Google Sheet muốn ghi điểm và URL Web App (Apps Script).
              Các máy sẽ tự nhớ lựa chọn này cho những lần chấm tiếp theo.
            </p>

            <div>
              <label className="mb-1 block text-[11px] font-bold text-zinc-300">
                1. Link Google Sheet muốn cập nhật điểm
              </label>
              <input
                type="url"
                value={googleSheetUrl}
                onChange={(e) => setGoogleSheetUrl(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/.../edit"
                className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-xs font-mono text-white outline-none focus:border-orange-500"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-bold text-zinc-300">
                2. URL Web App (Google Apps Script)
              </label>
              <input
                type="url"
                value={googleSheetWebhookUrl}
                onChange={(e) => setGoogleSheetWebhookUrl(e.target.value)}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-xs font-mono text-white outline-none focus:border-orange-500"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-zinc-200">
              <input
                type="checkbox"
                checked={autoSyncSheet}
                onChange={(e) => setAutoSyncSheet(e.target.checked)}
                className="h-4 w-4 rounded border-white/20 accent-orange-500"
              />
              Tự động đẩy điểm lên Sheet ngay khi lưu / chấm hàng loạt
            </label>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleTestSheet}
                disabled={testingSheet}
                className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-3 py-1.5 text-xs font-extrabold text-zinc-950 shadow-xs disabled:opacity-50"
              >
                {testingSheet ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                Kiểm tra kết nối
              </button>

              <button
                type="button"
                onClick={handleCopyScript}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-zinc-950 px-3 py-1.5 text-xs font-bold text-orange-300"
              >
                <Copy className="h-3.5 w-3.5" />
                {copiedScript ? "Đã copy Script!" : "Copy Apps Script"}
              </button>

              <button
                type="button"
                onClick={() => setShowGuide(!showGuide)}
                className="rounded-xl px-2.5 py-1.5 text-xs font-semibold text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              >
                {showGuide ? "Ẩn hướng dẫn" : "Cách lấy URL?"}
              </button>
            </div>

            {sheetTestMsg && (
              <div
                className={`flex items-start gap-1.5 rounded-xl p-2 text-xs font-medium ${
                  sheetTestMsg.ok
                    ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30"
                    : "bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30"
                }`}
              >
                {sheetTestMsg.ok ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                ) : (
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                )}
                <span>{sheetTestMsg.text}</span>
              </div>
            )}

            {showGuide && (
              <ol className="list-decimal space-y-1 rounded-xl border border-white/10 bg-zinc-950 p-3 pl-6 text-[11px] leading-relaxed text-zinc-300">
                <li>
                  Mở <strong>script.google.com/home</strong> → chọn{" "}
                  <strong>Dự án mới</strong>.
                </li>
                <li>
                  Bấm nút <strong>Copy Apps Script</strong> ở trên rồi dán đè
                  vào trình soạn thảo, bấm Lưu.
                </li>
                <li>
                  Chọn <strong>Triển khai → Triển khai mới → Ứng dụng web</strong>
                  , mục <em>Ai cũng có quyền truy cập</em> chọn{" "}
                  <strong>Bất kỳ ai (Anyone)</strong>.
                </li>
                <li>
                  Copy đường dẫn <code>.../exec</code> dán vào ô phía trên và
                  bấm Lưu cài đặt.
                </li>
              </ol>
            )}
          </div>

          <div className="rounded-2xl border border-white/10 bg-zinc-950/70 p-3.5">
            <label className="mb-1.5 flex items-center gap-1.5 text-sm font-bold text-white">
              <KeyRound className="h-4 w-4 text-orange-400" />
              Gemini API Key (Tùy chọn ghi đè)
            </label>
            <p className="mb-2 text-xs font-medium text-emerald-400">
              Web đã tích hợp sẵn API Key chung trên hệ thống. Bạn chỉ cần điền ô này nếu muốn dùng key riêng khác.
            </p>
            <input
              type="password"
              value={geminiApiKey}
              onChange={(e) => setGeminiApiKey(e.target.value)}
              placeholder="Để trống để dùng Key mặc định của web"
              className="w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-base font-mono text-white outline-none focus:border-orange-500"
            />
            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noreferrer"
              className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-orange-400 hover:underline"
            >
              Lấy key miễn phí tại Google AI Studio
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          <div className="space-y-2.5 rounded-2xl border border-white/10 bg-zinc-950/70 p-3.5">
            <div className="flex items-center gap-1.5 text-sm font-bold text-white">
              <Cloud className="h-4 w-4 text-emerald-400" />
              Supabase Cloud (Đồng bộ nhiều máy)
            </div>
            <p className="text-xs text-zinc-400">
              Để trống nếu chỉ lưu tạm 7 ngày hoặc đồng bộ qua Sheet. Khi điền
              Supabase URL & Anon Key (và chạy file{" "}
              <code className="rounded bg-zinc-800 px-1 text-orange-300">
                supabase-schema.sql
              </code>
              ), cả ảnh và đáp án sẽ đồng bộ qua mọi máy.
            </p>
            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-300">
                Supabase Project URL
              </label>
              <input
                type="url"
                value={supabaseUrl}
                onChange={(e) => setSupabaseUrl(e.target.value)}
                placeholder="https://xyzcompany.supabase.co"
                className="w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-xs font-mono text-white outline-none focus:border-orange-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-300">
                Supabase Anon Key
              </label>
              <input
                type="password"
                value={supabaseAnonKey}
                onChange={(e) => setSupabaseAnonKey(e.target.value)}
                placeholder="eyJhbGciOi..."
                className="w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-xs font-mono text-white outline-none focus:border-orange-500"
              />
            </div>
          </div>

          {/* Đồng bộ cấu hình sang máy khác */}
          <div className="rounded-2xl border border-white/10 bg-zinc-950/70 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-white">
                Đồng bộ nhanh Máy tính ↔ Điện thoại
              </div>
              <button
                type="button"
                onClick={handleCopyDeviceLink}
                className="inline-flex items-center gap-1 rounded-xl bg-zinc-800 px-3 py-1.5 text-xs font-bold text-orange-400 ring-1 ring-orange-500/30 hover:bg-zinc-700"
              >
                <Share2 className="h-3.5 w-3.5" />
                {copiedSyncLink ? "Đã copy Link!" : "Copy Link đồng bộ"}
              </button>
            </div>
            <p className="mt-1 text-[11px] text-zinc-400">
              Gửi link này qua Zalo/Messenger và mở trên điện thoại (hoặc máy
              tính) để tự động nạp cùng cấu hình Sheet & Supabase trong 1 chạm.
            </p>
          </div>

          <button
            type="submit"
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 py-3.5 text-sm font-extrabold text-zinc-950 shadow-lg shadow-orange-500/25 active:scale-[0.98]"
          >
            <Check className="h-4 w-4" />
            {savedFlag ? "Đã lưu cài đặt!" : "Lưu cài đặt"}
          </button>
        </form>
      </div>
    </div>
  );
}
