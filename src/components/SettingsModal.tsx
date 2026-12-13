"use client";

import React, { useEffect, useState } from "react";
import { KeyRound, Cloud, Check, X, ExternalLink } from "lucide-react";
import { getAppSettings, saveAppSettings } from "@/lib/storage";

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
  const [savedFlag, setSavedFlag] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const id = requestAnimationFrame(() => {
      const current = getAppSettings();
      setGeminiApiKey(current.geminiApiKey);
      setSupabaseUrl(current.supabaseUrl);
      setSupabaseAnonKey(current.supabaseAnonKey);
    });
    return () => cancelAnimationFrame(id);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    saveAppSettings({
      geminiApiKey: geminiApiKey.trim(),
      supabaseUrl: supabaseUrl.trim(),
      supabaseAnonKey: supabaseAnonKey.trim(),
    });
    setSavedFlag(true);
    setTimeout(() => {
      setSavedFlag(false);
      onSaved();
      onClose();
    }, 600);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 backdrop-blur-xs sm:items-center">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Cài đặt AI & Đồng bộ Cloud
            </h2>
            <p className="text-xs text-slate-500">
              Cấu hình một lần, lưu bảo mật ngay trên trình duyệt
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cài đặt"
            className="rounded-full p-2 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
            <label className="mb-1.5 flex items-center gap-1.5 text-sm font-bold text-slate-800">
              <KeyRound className="h-4 w-4 text-blue-600" />
              Gemini API Key (Tùy chọn ghi đè)
            </label>
            <p className="mb-2 text-xs text-emerald-700 font-medium">
              Web đã tích hợp sẵn API Key chung trên hệ thống. Bạn chỉ cần điền ô này nếu muốn dùng key riêng khác.
            </p>
            <input
              type="password"
              value={geminiApiKey}
              onChange={(e) => setGeminiApiKey(e.target.value)}
              placeholder="Để trống để dùng Key mặc định của web"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base font-mono outline-none focus:border-blue-500"
            />
            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noreferrer"
              className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
            >
              Lấy key miễn phí tại Google AI Studio
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
              <Cloud className="h-4 w-4 text-emerald-600" />
              Supabase Cloud (Đồng bộ nhiều máy)
            </div>
            <p className="text-xs text-slate-500">
              Để trống nếu chỉ lưu tạm 7 ngày trên điện thoại này. Khi điền
              Supabase URL & Anon Key (và chạy file{" "}
              <code className="rounded bg-slate-200 px-1">
                supabase-schema.sql
              </code>
              ), bài và đáp án sẽ đồng bộ qua mọi máy.
            </p>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Supabase Project URL
              </label>
              <input
                type="url"
                value={supabaseUrl}
                onChange={(e) => setSupabaseUrl(e.target.value)}
                placeholder="https://xyzcompany.supabase.co"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Supabase Anon Key
              </label>
              <input
                type="password"
                value={supabaseAnonKey}
                onChange={(e) => setSupabaseAnonKey(e.target.value)}
                placeholder="eyJhbGciOi..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <button
            type="submit"
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3.5 text-sm font-bold text-white shadow-lg shadow-blue-600/25 active:scale-[0.98]"
          >
            <Check className="h-4 w-4" />
            {savedFlag ? "Đã lưu cài đặt!" : "Lưu cài đặt"}
          </button>
        </form>
      </div>
    </div>
  );
}
