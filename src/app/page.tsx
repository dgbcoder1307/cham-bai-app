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

  const tabIndex = activeTab === "scan" ? 0 : activeTab === "keys" ? 1 : 2;

  return (
    <div className="min-h-dvh bg-zinc-950 text-zinc-50">
      {/* Header tối giản tone đen-cam */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-zinc-950/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-xl items-center justify-between px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo.jpg"
              alt="checker Logo"
              className="h-9 w-9 rounded-xl border border-orange-500/40 object-cover shadow-md shadow-orange-500/10"
            />
            <div>
              <div className="flex items-center gap-1.5">
                <h1 className="text-sm font-extrabold tracking-tight text-white">
                  checker
                </h1>
                <span className="h-1.5 w-1.5 rounded-full bg-orange-500" />
              </div>
              <p className="flex items-center gap-1 text-[10px] font-medium text-zinc-400">
                {syncMode === "supabase" ? (
                  <>
                    <Cloud className="h-3 w-3 text-emerald-400" />
                    Đã đồng bộ Supabase 7 ngày
                  </>
                ) : syncMode === "sheet" ? (
                  <>
                    <Cloud className="h-3 w-3 text-orange-400" />
                    Đồng bộ PC ↔ ĐT qua Sheet
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowSettings(true)}
                    className="text-orange-400 hover:text-orange-300 underline"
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
            className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/10 bg-zinc-900 px-3 py-1.5 text-xs font-bold text-zinc-200 transition hover:border-orange-500/40 hover:bg-zinc-800 active:scale-95"
          >
            <Settings className="h-3.5 w-3.5 text-orange-400" />
            Cài đặt
          </button>
        </div>
      </header>

      {/* Nội dung chính với hiệu ứng chuyển tab mượt mà */}
      <main className="mx-auto max-w-xl px-4 pt-3">
        <div key={activeTab} className="animate-tab-enter">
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
                <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-white/15 bg-zinc-900/70 p-10 text-center">
                  <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-orange-500/15 text-orange-400 ring-1 ring-orange-500/30">
                    <Camera className="h-7 w-7" />
                  </div>
                  <h2 className="text-base font-bold text-white">
                    Bắt đầu buổi chấm mới
                  </h2>
                  <p className="mt-1 text-xs text-zinc-400">
                    Nhập tên lớp và ngày kiểm tra để phân loại bài chấm
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowSessionModal(true)}
                    className="mt-5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-5 py-3 text-sm font-bold text-zinc-950 shadow-lg shadow-orange-500/25 transition active:scale-95"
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
        </div>
      </main>

      {/* Thanh điều hướng dưới cùng với thanh trượt chuyển tab mượt mà */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 border-t border-white/10 bg-zinc-950/90 pb-safe backdrop-blur-xl">
        <div className="relative mx-auto grid max-w-xl grid-cols-3">
          {/* Thanh indicator trượt mượt theo tab đang chọn */}
          <div
            aria-hidden="true"
            style={{
              transform: `translateX(${tabIndex * 100}%)`,
              transition: "transform 300ms cubic-bezier(0.22, 1, 0.36, 1)",
            }}
            className="pointer-events-none absolute left-0 top-0 h-full w-1/3 px-3 py-1.5"
          >
            <div className="h-full w-full rounded-2xl bg-orange-500/12 ring-1 ring-orange-500/30" />
            <div className="mx-auto -mt-[2px] h-[2.5px] w-8 rounded-full bg-orange-500 shadow-[0_0_10px_rgba(249,115,22,0.8)]" />
          </div>

          <button
            type="button"
            onClick={() => setActiveTab("scan")}
            className={`relative z-10 flex flex-col items-center justify-center py-2.5 text-[11px] font-bold transition-colors duration-200 ${
              activeTab === "scan"
                ? "text-orange-400"
                : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            <Camera
              className={`mb-0.5 h-5 w-5 transition-transform duration-200 ${
                activeTab === "scan" ? "scale-110" : "scale-100"
              }`}
            />
            Chấm bài
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("keys")}
            className={`relative z-10 flex flex-col items-center justify-center py-2.5 text-[11px] font-bold transition-colors duration-200 ${
              activeTab === "keys"
                ? "text-orange-400"
                : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            <FileSpreadsheet
              className={`mb-0.5 h-5 w-5 transition-transform duration-200 ${
                activeTab === "keys" ? "scale-110" : "scale-100"
              }`}
            />
            Đáp án
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("archive")}
            className={`relative z-10 flex flex-col items-center justify-center py-2.5 text-[11px] font-bold transition-colors duration-200 ${
              activeTab === "archive"
                ? "text-orange-400"
                : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            <Archive
              className={`mb-0.5 h-5 w-5 transition-transform duration-200 ${
                activeTab === "archive" ? "scale-110" : "scale-100"
              }`}
            />
            <span>Kho 7 ngày</span>
            {papers.length > 0 && (
              <span className="absolute right-[24%] top-1.5 rounded-full bg-orange-500 px-1.5 text-[9px] font-extrabold text-zinc-950 shadow">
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
