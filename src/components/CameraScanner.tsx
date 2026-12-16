"use client";

import React, { useEffect, useId, useRef, useState, useCallback } from "react";
import {
  Camera,
  Upload,
  RotateCcw,
  Save,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Loader2,
  Edit2,
  Settings,
  RefreshCw,
  Video,
  Smartphone,
  Zap,
  Layers,
  ChevronRight,
  Clock,
} from "lucide-react";
import {
  AnswerKey,
  GradedPaper,
  GradeResult,
  GradingSession,
  Part1Choice,
  Part2Choice,
  Part2SubKey,
  StudentExtraction,
} from "@/types/exam";
import { formatScoreVN, gradeStudentExam, safeId } from "@/lib/grading";
import {
  compressImageDataUrl,
  compressImageFile,
  getAppSettings,
  SEVEN_DAYS_MS,
} from "@/lib/storage";
import { syncPaperToSheet } from "@/lib/sheetsSync";
import GradedSheetOverlay, {
  renderAnnotatedImageDataUrl,
} from "./GradedSheetOverlay";

interface CameraScannerProps {
  session: GradingSession;
  answerKey: AnswerKey;
  onChangeSession: () => void;
  onPaperSaved: (paper: GradedPaper) => Promise<void>;
  onOpenSettings: () => void;
}

type ScanMode = "single" | "batch";

interface BatchQueueItem {
  id: string;
  imageDataUrl: string;
  status: "queued" | "processing" | "done" | "error";
  errorMsg?: string;
  paper?: GradedPaper;
  elapsedMs?: number;
}

const MAX_CONCURRENT_BATCH = 3;

export default function CameraScanner({
  session,
  answerKey,
  onChangeSession,
  onPaperSaved,
  onOpenSettings,
}: CameraScannerProps) {
  const nativeCamInputId = useId();
  const galleryInputId = useId();
  const batchGalleryInputId = useId();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [scanMode, setScanMode] = useState<ScanMode>("batch");
  const [cameraMode, setCameraMode] = useState<
    "checking" | "live" | "native-fallback"
  >("checking");
  const [cameraStatusText, setCameraStatusText] = useState<string | null>(null);
  const [videoReady, setVideoReady] = useState(false);

  // Single-mode states
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [missingKeyError, setMissingKeyError] = useState(false);
  const [extraction, setExtraction] = useState<StudentExtraction | null>(null);
  const [grade, setGrade] = useState<GradeResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState<string | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [editingSection, setEditingSection] = useState<1 | 2 | 3 | null>(null);
  const [lastElapsedMs, setLastElapsedMs] = useState<number | null>(null);
  const [editingPaperId, setEditingPaperId] = useState<string | null>(null);

  // Batch-mode queue states
  const [batchQueue, setBatchQueue] = useState<BatchQueueItem[]>([]);
  const activeWorkersRef = useRef(0);
  const queueRef = useRef<BatchQueueItem[]>([]);

  // Ref giữ answerKey/session mới nhất cho worker chạy ngầm
  const latestRef = useRef({ session, answerKey, onPaperSaved });
  useEffect(() => {
    latestRef.current = { session, answerKey, onPaperSaved };
  }, [session, answerKey, onPaperSaved]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setVideoReady(false);
  }, []);

  const startLiveCamera = useCallback(async () => {
    if (typeof window === "undefined") return;

    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCameraMode("native-fallback");
      setCameraStatusText(
        !window.isSecureContext
          ? "Đang mở qua HTTP nên trình duyệt chặn xem trước trực tiếp. Bấm nút chụp bên dưới để mở máy ảnh điện thoại!"
          : "Trình duyệt không hỗ trợ xem trước trực tiếp. Hãy bấm nút chụp bên dưới để mở máy ảnh."
      );
      return;
    }

    setCameraMode("live");
    setCameraStatusText(null);
    setVideoReady(false);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1440 },
        },
        audio: false,
      });

      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.setAttribute("playsinline", "true");
        video.muted = true;
        video.srcObject = stream;

        const markReadyIfHasFrame = () => {
          if (video.videoWidth > 0 && video.videoHeight > 0) {
            setVideoReady(true);
          }
        };

        video.onloadedmetadata = () => {
          video
            .play()
            .then(markReadyIfHasFrame)
            .catch(() => {
              setCameraMode("native-fallback");
              setCameraStatusText(
                "Trình duyệt chưa phát được camera trực tiếp. Hãy dùng nút Mở Camera Điện Thoại bên dưới."
              );
            });
        };
        video.onplaying = markReadyIfHasFrame;
      }
    } catch {
      stopCamera();
      setCameraMode("native-fallback");
      setCameraStatusText(
        "Chưa có quyền Camera trực tiếp hoặc thiết bị không hỗ trợ. Bấm nút bên dưới để chụp bằng máy ảnh gốc của điện thoại."
      );
    }
  }, [stopCamera]);

  useEffect(() => {
    if (capturedImage) return;

    const timer = requestAnimationFrame(() => {
      startLiveCamera();
    });

    const handleVisibility = () => {
      if (document.visibilityState === "hidden") {
        stopCamera();
      } else if (!capturedImage) {
        startLiveCamera();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      cancelAnimationFrame(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
      stopCamera();
    };
  }, [capturedImage, startLiveCamera, stopCamera]);

  // --- Gọi API chấm 1 ảnh ---
  const callGradeEndpoint = async (compressedDataUrl: string) => {
    const settings = getAppSettings();
    const res = await fetch("/api/grade", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(settings.geminiApiKey
          ? { "x-gemini-key": settings.geminiApiKey }
          : {}),
      },
      body: JSON.stringify({
        imageBase64: compressedDataUrl,
        mimeType: "image/jpeg",
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      const err = new Error(data.message || data.error || "Không thể chấm bài.") as Error & {
        code?: string;
      };
      err.code = data.error;
      throw err;
    }
    return data.extraction as StudentExtraction;
  };

  // --- Hàng đợi chấm ngầm đa luồng (MAX_CONCURRENT_BATCH = 3) ---
  const updateQueueItem = useCallback(
    (id: string, patch: Partial<BatchQueueItem>) => {
      queueRef.current = queueRef.current.map((item) =>
        item.id === id ? { ...item, ...patch } : item
      );
      setBatchQueue([...queueRef.current]);
    },
    []
  );

  const pumpBatchQueue = useCallback(() => {
    while (activeWorkersRef.current < MAX_CONCURRENT_BATCH) {
      const next = queueRef.current.find((item) => item.status === "queued");
      if (!next) break;

      activeWorkersRef.current += 1;
      updateQueueItem(next.id, { status: "processing", errorMsg: undefined });

      (async () => {
        const t0 = Date.now();
        try {
          const ext = await callGradeEndpoint(next.imageDataUrl);
          const {
            session: curSession,
            answerKey: curKey,
            onPaperSaved: saveFn,
          } = latestRef.current;

          const curGrade = gradeStudentExam(ext, curKey);
          const annotatedUrl = await renderAnnotatedImageDataUrl(
            next.imageDataUrl,
            curGrade,
            ext.studentName
          );
          const now = new Date();
          const expires = new Date(now.getTime() + SEVEN_DAYS_MS);
          const paper: GradedPaper = {
            id: safeId("paper"),
            sessionId: curSession.id,
            className: curSession.className,
            date: curSession.date,
            answerKeyId: curKey.id,
            answerKeyName: curKey.name,
            studentName: ext.studentName || "Chưa rõ tên",
            examCode: ext.examCode || curKey.examCode || "",
            imageDataUrl: annotatedUrl,
            originalImageDataUrl: next.imageDataUrl,
            extraction: ext,
            grade: curGrade,
            sheetColumn: curSession.sheetColumn,
            createdAt: now.toISOString(),
            expiresAt: expires.toISOString(),
          };

          const settings = getAppSettings();
          if (settings.googleSheetWebhookUrl && settings.autoSyncSheet !== false) {
            const syncRes = await syncPaperToSheet(paper);
            paper.sheetSyncStatus = syncRes.status;
            paper.sheetSyncMessage = syncRes.message;
            if (syncRes.matchedName) {
              paper.studentName = syncRes.matchedName;
            }
          }

          await saveFn(paper);
          updateQueueItem(next.id, {
            status: "done",
            paper,
            elapsedMs: Date.now() - t0,
          });
        } catch (err) {
          const message =
            err instanceof Error ? err.message : "Lỗi khi chấm bài";
          updateQueueItem(next.id, {
            status: "error",
            errorMsg: message,
          });
        } finally {
          activeWorkersRef.current -= 1;
          pumpBatchQueue();
        }
      })();
    }
  }, [updateQueueItem]);

  const enqueueBatchImage = useCallback(
    (compressedDataUrl: string) => {
      const item: BatchQueueItem = {
        id: safeId("q"),
        imageDataUrl: compressedDataUrl,
        status: "queued",
      };
      queueRef.current = [item, ...queueRef.current].slice(0, 50);
      setBatchQueue([...queueRef.current]);
      pumpBatchQueue();
    },
    [pumpBatchQueue]
  );

  // --- Luồng chấm từng tờ ---
  const analyzeImageDataUrl = async (compressedDataUrl: string) => {
    setErrorMsg(null);
    setMissingKeyError(false);
    setAnalyzing(true);
    setLastElapsedMs(null);
    stopCamera();
    setCapturedImage(compressedDataUrl);

    const t0 = Date.now();
    try {
      const ext = await callGradeEndpoint(compressedDataUrl);
      setExtraction(ext);
      setGrade(gradeStudentExam(ext, answerKey));
      setLastElapsedMs(Date.now() - t0);
    } catch (err) {
      const e = err as Error & { code?: string };
      if (e.code === "MISSING_API_KEY") {
        setMissingKeyError(true);
      }
      setErrorMsg(e.message || "Lỗi kết nối khi phân tích ảnh.");
    } finally {
      setAnalyzing(false);
    }
  };

  const handleCaptureFromVideo = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setCameraStatusText(
        "Camera trực tiếp chưa sẵn sàng khung hình. Hãy dùng nút 'Cam gốc' bên cạnh."
      );
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    const raw = canvas.toDataURL("image/jpeg", 0.85);
    const compressed = await compressImageDataUrl(raw, 1200, 0.82);

    if (scanMode === "batch") {
      // Phản hồi rung nhẹ trên điện thoại khi chụp liên tiếp
      if (typeof navigator !== "undefined" && navigator.vibrate) {
        navigator.vibrate(35);
      }
      enqueueBatchImage(compressed);
    } else {
      analyzeImageDataUrl(compressed);
    }
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length === 0) return;

    if (scanMode === "batch" || files.length > 1) {
      if (files.length > 1 && scanMode !== "batch") {
        setScanMode("batch");
      }
      for (const file of files) {
        try {
          const compressed = await compressImageFile(file, 1200, 0.82);
          enqueueBatchImage(compressed);
        } catch {
          // Bỏ qua file lỗi
        }
      }
      return;
    }

    try {
      setErrorMsg(null);
      setAnalyzing(true);
      const compressed = await compressImageFile(files[0], 1200, 0.82);
      await analyzeImageDataUrl(compressed);
    } catch {
      setAnalyzing(false);
      setErrorMsg(
        "Không đọc được ảnh vừa chọn (trên iPhone hãy chọn định dạng JPEG hoặc chụp lại)."
      );
    }
  };

  const handleReset = () => {
    setCapturedImage(null);
    setExtraction(null);
    setGrade(null);
    setErrorMsg(null);
    setMissingKeyError(false);
    setShowDetails(false);
    setEditingSection(null);
    setLastElapsedMs(null);
    setEditingPaperId(null);
  };

  const updateExtraction = (nextExt: StudentExtraction) => {
    setExtraction(nextExt);
    setGrade(gradeStudentExam(nextExt, answerKey));
  };

  const handleSaveAndNext = async () => {
    if (!capturedImage || !extraction || !grade) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const annotatedUrl = await renderAnnotatedImageDataUrl(
        capturedImage,
        grade,
        extraction.studentName
      );
      const now = new Date();
      const expires = new Date(now.getTime() + SEVEN_DAYS_MS);
      const paper: GradedPaper = {
        id: editingPaperId || safeId("paper"),
        sessionId: session.id,
        className: session.className,
        date: session.date,
        answerKeyId: answerKey.id,
        answerKeyName: answerKey.name,
        studentName: extraction.studentName || "Chưa rõ tên",
        examCode: extraction.examCode || answerKey.examCode || "",
        imageDataUrl: annotatedUrl,
        originalImageDataUrl: capturedImage,
        extraction,
        grade,
        sheetColumn: session.sheetColumn,
        createdAt: now.toISOString(),
        expiresAt: expires.toISOString(),
      };

      const settings = getAppSettings();
      let sheetSuffix = "";
      if (settings.googleSheetWebhookUrl && settings.autoSyncSheet !== false) {
        const syncRes = await syncPaperToSheet(paper);
        paper.sheetSyncStatus = syncRes.status;
        paper.sheetSyncMessage = syncRes.message;
        if (syncRes.matchedName) {
          paper.studentName = syncRes.matchedName;
        }
        sheetSuffix =
          syncRes.status === "synced"
            ? " • Đã cập nhật Sheet"
            : " • Đã ghi vào B-Checker Log";
      }

      await onPaperSaved(paper);
      setSavedToast(
        `Đã lưu bài ${paper.studentName} (${formatScoreVN(grade.totalScore)} đ)${sheetSuffix}`
      );
      setTimeout(() => setSavedToast(null), 3000);
      handleReset();
    } catch {
      setErrorMsg("Không lưu được bài vào kho. Vui lòng thử lại.");
    } finally {
      setSaving(false);
    }
  };

  const pendingCount = batchQueue.filter(
    (q) => q.status === "queued" || q.status === "processing"
  ).length;
  const doneCount = batchQueue.filter((q) => q.status === "done").length;

  // --- Màn hình xem / sửa chi tiết 1 bài (Single mode hoặc mở từ Batch queue) ---
  if (capturedImage) {
    return (
      <div className="animate-tab-enter space-y-3 pb-28">
        {grade && extraction && (
          <div className="rounded-2xl border border-white/10 bg-zinc-900/90 p-3.5 shadow-lg">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={extraction.studentName}
                    onChange={(e) =>
                      updateExtraction({
                        ...extraction,
                        studentName: e.target.value,
                      })
                    }
                    className="w-full truncate rounded-lg border border-transparent bg-zinc-800/80 px-2.5 py-1 text-base font-bold text-white focus:border-orange-500 focus:bg-zinc-800 focus:outline-none"
                    aria-label="Tên học sinh"
                  />
                  <Edit2 className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                </div>
                <p className="mt-1 px-2 text-xs text-zinc-400">
                  Lớp {session.className} • Mã đề{" "}
                  {extraction.examCode || answerKey.examCode || "--"}
                  {lastElapsedMs
                    ? ` • ${(lastElapsedMs / 1000).toFixed(1)}s`
                    : ""}
                </p>
              </div>
              <div className="shrink-0 rounded-2xl bg-orange-500/15 px-3.5 py-2 text-center ring-1 ring-orange-500/40">
                <div className="text-2xl font-black leading-none text-orange-400">
                  {formatScoreVN(grade.totalScore)}
                </div>
                <div className="mt-0.5 text-[10px] font-bold text-orange-300/80">
                  ĐIỂM / 10
                </div>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded-xl border border-white/5 bg-zinc-950/60 p-2">
                <div className="text-[11px] text-zinc-400">Phần I (4,5)</div>
                <div className="font-bold text-zinc-100">
                  {formatScoreVN(grade.part1Score)} đ
                </div>
              </div>
              <div className="rounded-xl border border-white/5 bg-zinc-950/60 p-2">
                <div className="text-[11px] text-zinc-400">Phần II (4,0)</div>
                <div className="font-bold text-zinc-100">
                  {formatScoreVN(grade.part2Score)} đ
                </div>
              </div>
              <div className="rounded-xl border border-white/5 bg-zinc-950/60 p-2">
                <div className="text-[11px] text-zinc-400">Phần III (1,5)</div>
                <div className="font-bold text-zinc-100">
                  {formatScoreVN(grade.part3Score)} đ
                </div>
              </div>
            </div>
          </div>
        )}

        {analyzing && (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-orange-500/30 bg-orange-500/10 p-8 text-center">
            <Loader2 className="h-8 w-8 animate-spin text-orange-400" />
            <div>
              <p className="text-sm font-bold text-white">
                Đang đọc phiếu & chấm điểm...
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                Thường mất ~1 giây. Mẹo: Bật chế độ &ldquo;Liên tiếp&rdquo; để chụp không cần chờ!
              </p>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
              <div className="space-y-2">
                <p className="font-semibold">{errorMsg}</p>
                <div className="flex flex-wrap gap-2">
                  {missingKeyError && (
                    <button
                      type="button"
                      onClick={onOpenSettings}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-800 px-3 py-1.5 text-xs font-bold text-white ring-1 ring-white/15"
                    >
                      <Settings className="h-3.5 w-3.5 text-orange-400" />
                      Mở Cài đặt nhập API Key
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => analyzeImageDataUrl(capturedImage)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-bold text-white"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Chấm lại ảnh này
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {grade && extraction ? (
          <GradedSheetOverlay
            imageSrc={capturedImage}
            originalImageSrc={capturedImage}
            grade={grade}
            studentName={extraction.studentName}
            classNameLabel={`Lớp ${session.className}`}
            onSelectQuestion={(part) => {
              setShowDetails(true);
              setEditingSection(part);
            }}
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={capturedImage}
            alt="Ảnh bài thi vừa chụp"
            className="w-full rounded-2xl border border-slate-200"
          />
        )}

        {grade && extraction && (
          <div className="rounded-2xl border border-white/10 bg-zinc-900/90 p-3.5 shadow-lg">
            <button
              type="button"
              onClick={() => setShowDetails(!showDetails)}
              className="flex w-full items-center justify-between text-sm font-bold text-zinc-100"
            >
              <span>
                Chi tiết & Sửa nhanh câu đọc nhầm (
                {grade.part1.filter((q) => !q.isCorrect).length} câu sai P.I)
              </span>
              <span className="text-xs font-semibold text-orange-400">
                {showDetails ? "Thu gọn" : "Mở xem / Sửa"}
              </span>
            </button>

            {showDetails && (
              <div className="mt-3 space-y-4">
                <div className="flex gap-1.5">
                  {([1, 2, 3] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() =>
                        setEditingSection(editingSection === p ? null : p)
                      }
                      className={`flex-1 rounded-xl py-1.5 text-xs font-bold transition ${
                        editingSection === p || editingSection === null
                          ? "bg-orange-500 text-zinc-950"
                          : "bg-zinc-800 text-zinc-400"
                      }`}
                    >
                      Phần {p === 1 ? "I" : p === 2 ? "II" : "III"}
                    </button>
                  ))}
                </div>

                {(editingSection === null || editingSection === 1) && (
                  <div>
                    <h4 className="mb-2 text-xs font-bold uppercase text-zinc-400">
                      Phần I (Chạm vào A/B/C/D để sửa bài làm)
                    </h4>
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                      {grade.part1.map((item, idx) => (
                        <div
                          key={item.question}
                          className={`rounded-xl border p-2 text-xs ${
                            item.isCorrect
                              ? "border-emerald-500/25 bg-emerald-500/10"
                              : "border-red-500/35 bg-red-500/10"
                          }`}
                        >
                          <div className="mb-1 flex items-center justify-between">
                            <span className="font-bold text-zinc-100">
                              C{item.question}
                            </span>
                            {item.isCorrect ? (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <span className="font-bold text-red-400">
                                {item.student &&
                                (item.student === "MULTI" ||
                                  item.student.includes(","))
                                  ? `Tô ≥2 ô • ĐA: ${item.correct || "?"}`
                                  : !item.student
                                  ? `Trống • ĐA: ${item.correct || "?"}`
                                  : `ĐA: ${item.correct || "?"}`}
                              </span>
                            )}
                          </div>
                          <div className="flex gap-1">
                            {(["A", "B", "C", "D"] as Part1Choice[]).map(
                              (opt) => (
                                <button
                                  key={opt}
                                  type="button"
                                  onClick={() => {
                                    const nextP1 = [...extraction.part1];
                                    nextP1[idx] = {
                                      ...nextP1[idx],
                                      answer:
                                        item.student === opt ? null : opt,
                                    };
                                    updateExtraction({
                                      ...extraction,
                                      part1: nextP1,
                                    });
                                  }}
                                  className={`h-7 flex-1 rounded font-bold transition ${
                                    item.student === opt
                                      ? item.isCorrect
                                        ? "bg-emerald-500 text-zinc-950"
                                        : "bg-red-500 text-white"
                                      : "bg-zinc-800 text-zinc-300 ring-1 ring-white/10"
                                  }`}
                                >
                                  {opt}
                                </button>
                              )
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {(editingSection === null || editingSection === 2) && (
                  <div>
                    <h4 className="mb-2 text-xs font-bold uppercase text-zinc-400">
                      Phần II - Đúng / Sai
                    </h4>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {grade.part2.map((q, qIdx) => (
                        <div
                          key={q.question}
                          className={`rounded-xl border p-2.5 text-xs ${
                            q.correctCount === 4
                              ? "border-emerald-500/25 bg-emerald-500/10"
                              : "border-red-500/35 bg-red-500/10"
                          }`}
                        >
                          <div className="mb-1.5 flex items-center justify-between font-bold text-zinc-100">
                            <span>Câu {q.question}</span>
                            <span className="text-orange-400">
                              +{formatScoreVN(q.score)} đ ({q.correctCount}/4 ý)
                            </span>
                          </div>
                          <div className="space-y-1">
                            {q.items.map((sub) => (
                              <div
                                key={sub.sub}
                                className="flex items-center justify-between rounded-lg bg-zinc-950/60 px-2 py-1"
                              >
                                <span
                                  className={`font-semibold ${
                                    sub.isCorrect
                                      ? "text-emerald-400"
                                      : "text-red-400"
                                  }`}
                                >
                                  {sub.sub}){" "}
                                  {!sub.isCorrect &&
                                    (sub.student === "MULTI"
                                      ? `(Tô 2 ô • ĐA: ${sub.correct === "D" ? "Đ" : "S"})`
                                      : `(ĐA: ${sub.correct === "D" ? "Đ" : "S"})`)}
                                </span>
                                <div className="flex gap-1">
                                  {(["D", "S"] as Part2Choice[]).map((opt) => (
                                    <button
                                      key={opt}
                                      type="button"
                                      onClick={() => {
                                        const nextP2 = [...extraction.part2];
                                        nextP2[qIdx] = {
                                          ...nextP2[qIdx],
                                          [sub.sub as Part2SubKey]:
                                            sub.student === opt ? null : opt,
                                        };
                                        updateExtraction({
                                          ...extraction,
                                          part2: nextP2,
                                        });
                                      }}
                                      className={`rounded px-2.5 py-1 font-bold ${
                                        sub.student === opt
                                          ? sub.isCorrect
                                            ? "bg-emerald-500 text-zinc-950"
                                            : "bg-red-500 text-white"
                                          : "bg-zinc-800 text-zinc-300"
                                      }`}
                                    >
                                      {opt === "D" ? "Đ" : "S"}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {(editingSection === null || editingSection === 3) && (
                  <div>
                    <h4 className="mb-2 text-xs font-bold uppercase text-zinc-400">
                      Phần III - Trả lời ngắn
                    </h4>
                    <div className="grid grid-cols-2 gap-2">
                      {grade.part3.map((q, qIdx) => (
                        <div
                          key={q.question}
                          className={`rounded-xl border p-2 text-xs ${
                            q.isCorrect
                              ? "border-emerald-500/25 bg-emerald-500/10"
                              : "border-red-500/35 bg-red-500/10"
                          }`}
                        >
                          <div className="mb-1 flex items-center justify-between text-zinc-100">
                            <span className="font-bold">Câu {q.question}</span>
                            {q.isCorrect ? (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <span className="flex items-center gap-0.5 font-bold text-red-400">
                                <XCircle className="h-3 w-3" /> {q.correct}
                              </span>
                            )}
                          </div>
                          <input
                            type="text"
                            value={q.student}
                            onChange={(e) => {
                              const nextP3 = [...extraction.part3];
                              nextP3[qIdx] = {
                                ...nextP3[qIdx],
                                answer: e.target.value,
                              };
                              updateExtraction({
                                ...extraction,
                                part3: nextP3,
                              });
                            }}
                            placeholder="Trống"
                            className="w-full rounded-lg border border-white/10 bg-zinc-950 px-2 py-1 text-base font-mono font-bold text-white outline-none focus:border-orange-500"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="fixed bottom-16 left-0 right-0 z-30 mx-auto flex max-w-xl gap-2.5 px-4 pb-2">
          <button
            type="button"
            onClick={handleReset}
            className="flex items-center justify-center gap-1.5 rounded-2xl border border-white/15 bg-zinc-900 px-4 py-3.5 text-sm font-bold text-zinc-200 shadow-lg active:scale-[0.98]"
          >
            <RotateCcw className="h-4 w-4" />
            Chụp lại
          </button>

          <button
            type="button"
            disabled={!grade || saving}
            onClick={handleSaveAndNext}
            className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 py-3.5 text-sm font-extrabold text-zinc-950 shadow-lg shadow-orange-500/25 active:scale-[0.98] disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            {saving ? "Đang lưu..." : "Lưu kho 7 ngày & Chấm tiếp"}
          </button>
        </div>
      </div>
    );
  }

  // --- Màn hình Camera chụp bài ---
  return (
    <div className="space-y-3 pb-24">
      {savedToast && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-600 px-3.5 py-2.5 text-xs font-bold text-white shadow-md">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{savedToast}</span>
        </div>
      )}

      {/* Inputs dùng sr-only + label để 100% tương thích iOS Safari & Android Chrome */}
      <input
        id={nativeCamInputId}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFilePicked}
        className="sr-only"
      />
      <input
        id={galleryInputId}
        type="file"
        accept="image/*"
        onChange={handleFilePicked}
        className="sr-only"
      />
      <input
        id={batchGalleryInputId}
        type="file"
        accept="image/*"
        multiple
        onChange={handleFilePicked}
        className="sr-only"
      />

      {/* Thông tin buổi chấm hiện tại - tối giản 1 dòng */}
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-zinc-900/80 px-3.5 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="rounded-lg bg-orange-500/15 px-2 py-0.5 text-xs font-extrabold text-orange-400 ring-1 ring-orange-500/30">
              Lớp {session.className}
            </span>
            <span className="text-[11px] font-medium text-zinc-400">
              {session.date}
            </span>
          </div>
          <p className="mt-1 truncate text-[11px] font-medium text-zinc-400">
            Đáp án: <span className="text-zinc-200">{answerKey.name}</span>
            {answerKey.examCode ? ` • Mã ${answerKey.examCode}` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={onChangeSession}
          className="shrink-0 rounded-xl border border-white/10 bg-zinc-800 px-3 py-1.5 text-xs font-bold text-zinc-200 transition hover:border-orange-500/40 hover:text-orange-300 active:scale-95"
        >
          Đổi
        </button>
      </div>

      {/* Bộ chuyển chế độ trượt mượt mà */}
      <div className="relative grid grid-cols-2 rounded-2xl border border-white/10 bg-zinc-900/90 p-1">
        <div
          aria-hidden="true"
          style={{
            transform: `translateX(${scanMode === "batch" ? "0%" : "100%"})`,
            transition: "transform 260ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
          className="pointer-events-none absolute left-1 top-1 h-[calc(100%-8px)] w-[calc(50%-4px)] rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 shadow-md shadow-orange-500/20"
        />
        <button
          type="button"
          onClick={() => setScanMode("batch")}
          className={`relative z-10 flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition-colors ${
            scanMode === "batch" ? "text-zinc-950" : "text-zinc-400"
          }`}
        >
          <Zap className="h-3.5 w-3.5" />
          Liên tiếp
        </button>
        <button
          type="button"
          onClick={() => setScanMode("single")}
          className={`relative z-10 flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition-colors ${
            scanMode === "single" ? "text-zinc-950" : "text-zinc-400"
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          Từng tờ
        </button>
      </div>

      {/* Khung Camera tối giản hiện đại */}
      {cameraMode === "live" ? (
        <div className="relative aspect-[3/4] w-full overflow-hidden rounded-3xl border border-white/10 bg-black shadow-2xl shadow-black/70">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className="h-full w-full object-cover"
          />

          {/* Huy hiệu trạng thái chấm ngầm */}
          {scanMode === "batch" && (pendingCount > 0 || doneCount > 0) && (
            <div className="pointer-events-none absolute left-3 right-3 top-3 flex items-center justify-between rounded-full border border-white/10 bg-zinc-950/75 px-3.5 py-1.5 text-xs font-bold text-white backdrop-blur-md">
              <span className="flex items-center gap-1.5">
                {pendingCount > 0 ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-400" />
                    Đang chấm: {pendingCount}
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    Sẵn sàng
                  </>
                )}
              </span>
              <span className="text-orange-400">Đã lưu: {doneCount}</span>
            </div>
          )}

          {!videoReady && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-950/90 text-white">
              <Loader2 className="h-7 w-7 animate-spin text-orange-500" />
              <span className="text-xs font-medium text-zinc-400">
                Đang khởi động camera...
              </span>
            </div>
          )}

          {videoReady && (
            <div className="pointer-events-none absolute inset-4 rounded-2xl border border-white/20">
              <div className="absolute -left-0.5 -top-0.5 h-6 w-6 rounded-tl-xl border-l-[3px] border-t-[3px] border-orange-500" />
              <div className="absolute -right-0.5 -top-0.5 h-6 w-6 rounded-tr-xl border-r-[3px] border-t-[3px] border-orange-500" />
              <div className="absolute -bottom-0.5 -left-0.5 h-6 w-6 rounded-bl-xl border-b-[3px] border-l-[3px] border-orange-500" />
              <div className="absolute -bottom-0.5 -right-0.5 h-6 w-6 rounded-br-xl border-b-[3px] border-r-[3px] border-orange-500" />
              <div className="absolute bottom-3 left-0 right-0 text-center">
                <span className="rounded-full border border-white/10 bg-zinc-950/70 px-3 py-1 text-[11px] font-medium text-zinc-200 backdrop-blur-md">
                  {scanMode === "batch"
                    ? "Chạm nút cam để chụp liên tiếp"
                    : "Căn 4 góc đen vào khung"}
                </span>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center rounded-3xl border border-white/10 bg-zinc-900/90 px-5 py-8 text-center shadow-xl">
          <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-orange-500/15 text-orange-400 ring-1 ring-orange-500/30">
            <Smartphone className="h-8 w-8" />
          </div>
          <h3 className="text-base font-extrabold text-white">
            Chụp bằng Camera Điện Thoại
          </h3>
          <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-zinc-400">
            {cameraStatusText ||
              "Mở thẳng camera gốc của điện thoại để chụp ảnh rõ nét nhất và tự động lấy nét phiếu trả lời."}
          </p>

          <label
            htmlFor={nativeCamInputId}
            className="mt-5 flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 py-4 text-base font-extrabold text-zinc-950 shadow-lg shadow-orange-500/25 transition active:scale-[0.98]"
          >
            <Camera className="h-6 w-6" />
            MỞ CAMERA CHỤP BÀI
          </label>

          <label
            htmlFor={scanMode === "batch" ? batchGalleryInputId : galleryInputId}
            className="mt-2.5 flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border border-white/10 bg-zinc-800/80 py-3 text-sm font-bold text-zinc-200 transition active:scale-[0.98]"
          >
            <Upload className="h-4 w-4 text-orange-400" />
            {scanMode === "batch"
              ? "Chọn nhiều ảnh từ Thư viện"
              : "Chọn ảnh từ Thư viện"}
          </label>

          <button
            type="button"
            onClick={startLiveCamera}
            className="mt-3 inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          >
            <Video className="h-3.5 w-3.5" />
            Thử bật khung ngắm trực tiếp
          </button>
        </div>
      )}

      {/* Thanh chụp tối giản kiểu Pro Scanner */}
      {cameraMode === "live" && (
        <div className="flex items-center justify-between gap-3 rounded-3xl border border-white/10 bg-zinc-900/90 px-4 py-3 shadow-lg">
          <label
            htmlFor={scanMode === "batch" ? batchGalleryInputId : galleryInputId}
            className="flex min-w-[72px] cursor-pointer flex-col items-center justify-center rounded-2xl border border-white/10 bg-zinc-800/80 px-3 py-2.5 text-zinc-200 transition hover:border-orange-500/40 active:scale-95"
          >
            <Upload className="h-5 w-5 text-orange-400" />
            <span className="mt-1 text-[10px] font-bold">
              {scanMode === "batch" ? "Nhiều ảnh" : "Thư viện"}
            </span>
          </label>

          <button
            type="button"
            disabled={!videoReady}
            onClick={handleCaptureFromVideo}
            className="flex flex-1 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-orange-500 to-amber-500 py-4 text-sm font-black tracking-wide text-zinc-950 shadow-lg shadow-orange-500/30 ring-2 ring-orange-500/40 ring-offset-2 ring-offset-zinc-900 transition active:scale-[0.96] disabled:opacity-40"
          >
            <Camera className="h-5 w-5" />
            {scanMode === "batch" ? "CHỤP TIẾP" : "CHỤP CHẤM"}
          </button>

          <label
            htmlFor={nativeCamInputId}
            className="flex min-w-[72px] cursor-pointer flex-col items-center justify-center rounded-2xl border border-white/10 bg-zinc-800/80 px-3 py-2.5 text-zinc-200 transition hover:border-orange-500/40 active:scale-95"
            title="Mở ứng dụng Camera gốc (chụp nét hơn)"
          >
            <Smartphone className="h-5 w-5 text-zinc-300" />
            <span className="mt-1 text-[10px] font-bold">Cam gốc</span>
          </label>
        </div>
      )}

      {/* Danh sách hàng đợi các bài vừa chụp liên tiếp */}
      {batchQueue.length > 0 && (
        <div className="rounded-2xl border border-white/10 bg-zinc-900/90 p-3.5 shadow-lg">
          <div className="mb-2.5 flex items-center justify-between">
            <h3 className="text-xs font-extrabold uppercase tracking-wide text-zinc-300">
              Hàng đợi chấm nhanh ({doneCount}/{batchQueue.length} xong)
            </h3>
            {pendingCount === 0 && (
              <button
                type="button"
                onClick={() => {
                  queueRef.current = [];
                  setBatchQueue([]);
                }}
                className="text-xs font-semibold text-zinc-400 hover:text-zinc-200"
              >
                Xóa danh sách
              </button>
            )}
          </div>

          <div className="space-y-2">
            {batchQueue.map((item, idx) => (
              <div
                key={item.id}
                onClick={() => {
                  if (item.status === "done" && item.paper) {
                    setCapturedImage(item.imageDataUrl);
                    setExtraction(item.paper.extraction);
                    setGrade(item.paper.grade);
                    setLastElapsedMs(item.elapsedMs ?? null);
                    setEditingPaperId(item.paper.id);
                  }
                }}
                className={`flex items-center justify-between gap-2.5 rounded-xl border p-2.5 text-xs transition ${
                  item.status === "done"
                    ? "cursor-pointer border-emerald-500/25 bg-emerald-500/10 hover:bg-emerald-500/15"
                    : item.status === "error"
                    ? "border-rose-500/30 bg-rose-500/10"
                    : "border-white/10 bg-zinc-950/60"
                }`}
              >
                <div className="min-w-0 flex-1">
                  {item.status === "done" && item.paper ? (
                    <>
                      <div className="truncate font-bold text-white">
                        {item.paper.studentName}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-emerald-400">
                        <CheckCircle2 className="h-3 w-3" />
                        Đã lưu kho 7 ngày
                        {item.paper.sheetSyncStatus === "synced" && (
                          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                            Đã lên Sheet
                          </span>
                        )}
                        {item.paper.sheetSyncStatus === "unmatched" && (
                          <span className="rounded bg-orange-500/20 px-1.5 py-0.5 text-[10px] font-bold text-orange-300">
                            Ghi Log Sheet
                          </span>
                        )}
                        {item.elapsedMs
                          ? ` • ${(item.elapsedMs / 1000).toFixed(1)}s`
                          : ""}
                      </div>
                    </>
                  ) : item.status === "error" ? (
                    <>
                      <div className="font-bold text-rose-300">
                        Bài #{batchQueue.length - idx} lỗi
                      </div>
                      <div className="truncate text-[11px] text-rose-400">
                        {item.errorMsg}
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center gap-2 font-semibold text-zinc-300">
                      {item.status === "processing" ? (
                        <Loader2 className="h-4 w-4 animate-spin text-orange-400" />
                      ) : (
                        <Clock className="h-4 w-4 text-zinc-500" />
                      )}
                      <span>
                        {item.status === "processing"
                          ? `Đang chấm bài #${batchQueue.length - idx}...`
                          : `Đang chờ lượt #${batchQueue.length - idx}`}
                      </span>
                    </div>
                  )}
                </div>

                {item.status === "done" && item.paper && (
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-lg bg-orange-500/15 px-2.5 py-1 text-sm font-black text-orange-400 ring-1 ring-orange-500/35">
                      {formatScoreVN(item.paper.grade.totalScore)}
                    </span>
                    <ChevronRight className="h-4 w-4 text-zinc-500" />
                  </div>
                )}

                {item.status === "error" && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      updateQueueItem(item.id, { status: "queued" });
                      pumpBatchQueue();
                    }}
                    className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white"
                  >
                    Thử lại
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
