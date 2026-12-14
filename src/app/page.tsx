"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Camera, FileSpreadsheet, Archive, Settings, Cloud } from "lucide-react";
import { AnswerKey, GradedPaper, GradingSession } from "@/types/exam";
import { SAMPLE_ANSWER_KEY } from "@/lib/grading";
import {
  applyDeviceSyncFromHash,
  deleteAnswerKey,
  deleteGradedPaper,
  getSyncMode,
  loadAnswerKeys,
  loadGradedPapers,
  saveAnswerKey,
  saveGradedPaper,
  saveRecentSession,
  syncSharedSettingsWithSupabase,
} from "@/lib/storage";
import SessionModal from "@/components/SessionModal";
import CameraScanner from "@/components/CameraScanner";
import AnswerKeyManager from "@/components/AnswerKeyManager";
import ArchiveView from "@/components/ArchiveView";
import SettingsModal from "@/components/SettingsModal";

type TabType = "scan" | "keys" | "archive";

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<TabType>("scan");
  const [answerKeys, setAnswerKeys] = useState<AnswerKey[]>([
    SAMPLE_ANSWER_KEY,
  ]);
  const [activeKeyId, setActiveKeyId] = useState<string>(SAMPLE_ANSWER_KEY.id);
  const [papers, setPapers] = useState<GradedPaper[]>([]);
  const [loadingPapers, setLoadingPapers] = useState(false);

  const [session, setSession] = useState<GradingSession | null>(null);
  const [showSessionModal, setShowSessionModal] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [syncMode, setSyncMode] = useState<"supabase" | "sheet" | "local">("local");

  const refreshAll = useCallback(async () => {
    await syncSharedSettingsWithSupabase(false);
    setSyncMode(getSyncMode());
    setLoadingPapers(true);
    try {
      const [loadedKeys, loadedPapers] = await Promise.all([
        loadAnswerKeys(),
        loadGradedPapers(),
      ]);
      setAnswerKeys(loadedKeys);
      if (loadedKeys.length > 0) {
        setActiveKeyId((prev) =>
          loadedKeys.some((k) => k.id === prev) ? prev : loadedKeys[0].id
        );
      }
      setPapers(loadedPapers);
    } finally {
      setLoadingPapers(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    applyDeviceSyncFromHash();
    syncSharedSettingsWithSupabase(false).then(() =>
      Promise.all([loadAnswerKeys(), loadGradedPapers()]).then(
        ([loadedKeys, loadedPapers]) => {
          if (cancelled) return;
          setSyncMode(getSyncMode());
          setAnswerKeys(loadedKeys);
          if (loadedKeys.length > 0) {
            setActiveKeyId((prev) =>
              loadedKeys.some((k) => k.id === prev) ? prev : loadedKeys[0].id
            );
          }
          setPapers(loadedPapers);
        }
      )
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const activeKey =
    answerKeys.find((k) => k.id === activeKeyId) ||
    answerKeys[0] ||
    SAMPLE_ANSWER_KEY;

  const handleConfirmSession = (nextSession: GradingSession) => {
    setSession(nextSession);
    if (nextSession.answerKeyId) {
      setActiveKeyId(nextSession.answerKeyId);
    }
    saveRecentSession(nextSession);
    setShowSessionModal(false);
    setActiveTab("scan");
  };

  const handleSaveKey = async (key: AnswerKey) => {
    await saveAnswerKey(key);
    const updated = await loadAnswerKeys();
    setAnswerKeys(updated);
  };

  const handleDeleteKey = async (id: string) => {
    await deleteAnswerKey(id);
    const updated = await loadAnswerKeys();
    setAnswerKeys(updated);
    if (activeKeyId === id && updated[0]) {
      setActiveKeyId(updated[0].id);
    }
  };

  const handlePaperSaved = async (paper: GradedPaper) => {
    await saveGradedPaper(paper);
    const updated = await loadGradedPapers();
    setPapers(updated);
  };

  const handleDeletePaper = async (id: string) => {
    await deleteGradedPaper(id);
    setPapers((prev) => prev.filter((p) => p.id !== id));
  };

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      {/* Header gọn gàng cho điện thoại */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo.jpg"
              alt="checker Logo"
              className="h-9 w-9 rounded-xl border border-slate-200 object-cover shadow-xs"
            />
            <div>
              <h1 className="text-sm font-extrabold tracking-tight text-slate-900">
                checker
              </h1>
              <p className="flex items-center gap-1 text-[10px] font-medium text-slate-500">
                {syncMode === "supabase" ? (
                  <>
                    <Cloud className="h-3 w-3 text-emerald-600" />
                    Đã đồng bộ Supabase 7 ngày
                  </>
                ) : syncMode === "sheet" ? (
                  <>
                    <Cloud className="h-3 w-3 text-blue-600" />
                    Đồng bộ PC ↔ ĐT qua Sheet
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowSettings(true)}
                    className="text-amber-600 underline"
                  >
                    Chưa đồng bộ PC ↔ ĐT (Cài đặt)
                  </button>
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowSettings(true)}
            className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            <Settings className="h-4 w-4" />
            Cài đặt
          </button>
        </div>
      </header>

      {/* Nội dung chính */}
      <main className="mx-auto max-w-xl px-4 pt-3">
        {activeTab === "scan" && (
          <>
            {session ? (
              <CameraScanner
                session={session}
                answerKey={activeKey}
                onChangeSession={() => setShowSessionModal(true)}
                onPaperSaved={handlePaperSaved}
                onOpenSettings={() => setShowSettings(true)}
              />
            ) : (
              <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center">
                <Camera className="mb-3 h-10 w-10 text-blue-600" />
                <h2 className="text-base font-bold text-slate-900">
                  Bắt đầu buổi chấm mới
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Nhập tên lớp và ngày kiểm tra để phân loại bài chấm
                </p>
                <button
                  type="button"
                  onClick={() => setShowSessionModal(true)}
                  className="mt-4 rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white shadow-md"
                >
                  Nhập lớp & ngày
                </button>
              </div>
            )}
          </>
        )}

        {activeTab === "keys" && (
          <AnswerKeyManager
            answerKeys={answerKeys}
            activeKeyId={activeKey.id}
            onSaveKey={handleSaveKey}
            onDeleteKey={handleDeleteKey}
            onSelectActiveKey={(id) => {
              setActiveKeyId(id);
              if (session) {
                setSession({ ...session, answerKeyId: id });
              }
            }}
          />
        )}

        {activeTab === "archive" && (
          <ArchiveView
            papers={papers}
            loading={loadingPapers}
            onDeletePaper={handleDeletePaper}
            onRefresh={refreshAll}
          />
        )}
      </main>

      {/* Thanh điều hướng dưới cùng (Thumb-friendly) */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 pb-safe backdrop-blur-md">
        <div className="mx-auto grid max-w-xl grid-cols-3">
          <button
            type="button"
            onClick={() => setActiveTab("scan")}
            className={`flex flex-col items-center justify-center py-2.5 text-[11px] font-bold transition ${
              activeTab === "scan" ? "text-blue-600" : "text-slate-500"
            }`}
          >
            <Camera className="mb-0.5 h-5 w-5" />
            Chấm bài
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("keys")}
            className={`flex flex-col items-center justify-center py-2.5 text-[11px] font-bold transition ${
              activeTab === "keys" ? "text-blue-600" : "text-slate-500"
            }`}
          >
            <FileSpreadsheet className="mb-0.5 h-5 w-5" />
            Đáp án
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("archive")}
            className={`relative flex flex-col items-center justify-center py-2.5 text-[11px] font-bold transition ${
              activeTab === "archive" ? "text-blue-600" : "text-slate-500"
            }`}
          >
            <Archive className="mb-0.5 h-5 w-5" />
            <span>Kho 7 ngày</span>
            {papers.length > 0 && (
              <span className="absolute right-[26%] top-1.5 rounded-full bg-red-600 px-1.5 text-[9px] font-bold text-white">
                {papers.length}
              </span>
            )}
          </button>
        </div>
      </nav>

      {/* Modal hỏi tên lớp và ngày */}
      <SessionModal
        isOpen={showSessionModal}
        answerKeys={answerKeys}
        initialSession={session}
        onConfirm={handleConfirmSession}
        onClose={() => setShowSessionModal(false)}
        canClose={Boolean(session)}
      />

      {/* Modal cài đặt API Key & Supabase */}
      <SettingsModal
        isOpen={showSettings}
        onClose={() => setShowSettings(false)}
        onSaved={refreshAll}
      />
    </div>
  );
}
