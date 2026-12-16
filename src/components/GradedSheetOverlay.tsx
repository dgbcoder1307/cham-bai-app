"use client";

import React, { useState } from "react";
import { Columns2, CheckCircle2, Image as ImageIcon } from "lucide-react";
import {
  BoundingBox,
  GradeResult,
  Part2Choice,
} from "@/types/exam";
import { formatScoreVN } from "@/lib/grading";

interface GradedSheetOverlayProps {
  imageSrc: string;
  originalImageSrc?: string;
  showAnnotationsOnGraded?: boolean;
  grade: GradeResult;
  studentName: string;
  classNameLabel?: string;
  onSelectQuestion?: (part: 1 | 2 | 3, question: number) => void;
}

type ViewMode = "side-by-side" | "graded" | "original";

interface RedBoxMark {
  key: string;
  part: 1 | 2;
  question: number;
  box: BoundingBox;
  label: string;
  labelSide: "top" | "right";
}

interface RedDotMark {
  key: string;
  part: 2;
  question: number;
  cx: number; // 0..1000
  cy: number; // 0..1000
  r: number; // 0..1000
  title: string;
}

interface Part3Badge {
  key: string;
  question: number;
  x: number; // 0..1000
  y: number; // 0..1000
  correctLabel: string;
}

const PART2_INDEX: Record<Part2Choice, number> = { D: 0, S: 1 };

export function extractSheetMarks(grade: GradeResult): {
  redBoxes: RedBoxMark[];
  redDots: RedDotMark[];
  part3Badges: Part3Badge[];
} {
  const redBoxes: RedBoxMark[] = [];
  const redDots: RedDotMark[] = [];
  const part3Badges: Part3Badge[] = [];

  // Phần 1: Dùng lại khung đỏ cho câu sai + nhãn đáp án đúng
  for (const q of grade.part1) {
    if (q.isCorrect || !q.box) continue;
    const isMulti =
      q.student &&
      (q.student === "MULTI" || q.student.includes(","));
    const prefix = isMulti
      ? `C${q.question} (≥2 ô)`
      : !q.student
      ? `C${q.question} (Trống)`
      : `C${q.question}`;

    redBoxes.push({
      key: `p1-${q.question}`,
      part: 1,
      question: q.question,
      box: q.box,
      label: `${prefix}: ${q.correct || "?"}`,
      labelSide: "top",
    });
  }

  // Phần 2: Chỉ chấm đỏ câu/ý sai; nếu chọn 2 đáp án hoặc bỏ trống thì khoanh ô đỏ + chú thích sang bên cạnh
  for (const q of grade.part2) {
    const qBox = q.box;
    const w = qBox ? qBox.xmax - qBox.xmin : 0;
    const h = qBox ? qBox.ymax - qBox.ymin : 0;
    const rowH = h > 0 ? h / 4 : 0;
    const fallbackR =
      w > 0 && rowH > 0
        ? Math.max(3.2, Math.min(4.6, rowH * 0.27, (w / 2) * 0.13))
        : 4.2;

    q.items.forEach((sub, rowIdx) => {
      if (sub.isCorrect) return;

      const subRowBox: BoundingBox | undefined =
        sub.box ||
        (qBox && rowH > 0
          ? {
              ymin: qBox.ymin + rowIdx * rowH,
              xmin: qBox.xmin,
              ymax: qBox.ymin + (rowIdx + 1) * rowH,
              xmax: qBox.xmax,
            }
          : undefined);

      const correctText =
        sub.correct === "D" ? "Đ" : sub.correct === "S" ? "S" : "?";

      if (sub.student === "MULTI" || !sub.student) {
        if (!subRowBox) return;
        // Chọn 2 đáp án hoặc không chọn -> khoanh ô đỏ quanh hàng ý đó + chú thích sang bên cạnh
        redBoxes.push({
          key: `p2-${q.question}-${sub.sub}-box`,
          part: 2,
          question: q.question,
          box: subRowBox,
          label:
            sub.student === "MULTI"
              ? `2 ô: ${correctText}`
              : `Trống: ${correctText}`,
          labelSide: "right",
        });
      } else if (sub.student in PART2_INDEX) {
        // Chọn 1 đáp án sai -> chỉ chấm đỏ trực tiếp đúng tâm ô sai với kích thước vừa khít ô tròn
        if (sub.dot) {
          redDots.push({
            key: `p2-${q.question}-${sub.sub}-dot`,
            part: 2,
            question: q.question,
            cx: sub.dot.cx,
            cy: sub.dot.cy,
            r: sub.dot.r,
            title: `II.${q.question}${sub.sub}: Chọn sai (ĐA: ${correctText})`,
          });
        } else if (subRowBox) {
          const colIdx = PART2_INDEX[sub.student as Part2Choice];
          const sw = subRowBox.xmax - subRowBox.xmin;
          redDots.push({
            key: `p2-${q.question}-${sub.sub}-dot`,
            part: 2,
            question: q.question,
            cx: subRowBox.xmin + ((colIdx + 0.5) / 2) * sw,
            cy: (subRowBox.ymin + subRowBox.ymax) / 2,
            r: fallbackR,
            title: `II.${q.question}${sub.sub}: Chọn sai (ĐA: ${correctText})`,
          });
        }
      }
    });
  }

  // Phần 3: Giữ nguyên nhãn gọn ở đầu cột câu sai
  for (const q of grade.part3) {
    if (q.isCorrect || !q.box) continue;
    part3Badges.push({
      key: `p3-${q.question}`,
      question: q.question,
      x: (q.box.xmin + q.box.xmax) / 2,
      y: Math.max(20, q.box.ymin),
      correctLabel: q.correct || "?",
    });
  }

  return { redBoxes, redDots, part3Badges };
}

export default function GradedSheetOverlay({
  imageSrc,
  originalImageSrc,
  showAnnotationsOnGraded = true,
  grade,
  studentName,
  classNameLabel,
  onSelectQuestion,
}: GradedSheetOverlayProps) {
  const hasOriginal = Boolean(originalImageSrc);
  const [viewMode, setViewMode] = useState<ViewMode>(
    hasOriginal ? "side-by-side" : "graded"
  );
  const { redBoxes, redDots, part3Badges } = extractSheetMarks(grade);

  const renderAnnotatedLayer = (compact: boolean) => (
    <>
      {!compact && (
        <div className="pointer-events-none absolute left-2.5 top-2.5 flex flex-col gap-1 rounded-xl border-2 border-red-600 bg-white/95 px-3 py-1.5 shadow-md backdrop-blur-sm">
          <div className="flex items-baseline gap-1">
            <span className="text-2xl font-black tracking-tight text-red-600">
              {formatScoreVN(grade.totalScore)}
            </span>
            <span className="text-xs font-bold text-red-500">/ 10</span>
          </div>
          <div className="text-[10px] font-semibold text-slate-600">
            I: {formatScoreVN(grade.part1Score)} • II:{" "}
            {formatScoreVN(grade.part2Score)} • III:{" "}
            {formatScoreVN(grade.part3Score)}
          </div>
          {classNameLabel && (
            <div className="max-w-[160px] truncate text-[10px] font-medium text-slate-500">
              {studentName} • {classNameLabel}
            </div>
          )}
        </div>
      )}

      {showAnnotationsOnGraded && (
        <>
          {/* Khung đỏ (Phần 1 sai, và Phần 2 khi tô 2 ô / không chọn) */}
          {redBoxes.map((rb) => {
            const top = `${Math.max(0, rb.box.ymin / 10)}%`;
            const left = `${Math.max(0, rb.box.xmin / 10)}%`;
            const width = `${Math.max(2, (rb.box.xmax - rb.box.xmin) / 10)}%`;
            const height = `${Math.max(1.5, (rb.box.ymax - rb.box.ymin) / 10)}%`;

            return (
              <button
                key={rb.key}
                type="button"
                onClick={() => onSelectQuestion?.(rb.part, rb.question)}
                style={{ top, left, width, height }}
                title={rb.label}
                className="absolute rounded border-[1.5px] border-red-600 bg-red-500/15 transition-colors hover:bg-red-500/30"
              >
                {rb.labelSide === "right" ? (
                  <span
                    className={`absolute left-full top-1/2 z-10 ml-0.5 -translate-y-1/2 whitespace-nowrap rounded bg-red-600/95 font-bold leading-none text-white shadow ${
                      compact ? "px-0.5 py-[1px] text-[5px]" : "px-1 py-[1px] text-[7px]"
                    }`}
                  >
                    {rb.label}
                  </span>
                ) : (
                  <span
                    className={`absolute -right-1 z-10 whitespace-nowrap rounded bg-red-600 font-bold leading-none text-white shadow ${
                      compact ? "-top-2 px-0.5 py-[1px] text-[5px]" : "-top-3 px-1 py-0.5 text-[8px]"
                    }`}
                  >
                    {rb.label}
                  </span>
                )}
              </button>
            );
          })}

          {/* Chấm đỏ (Phần 2 khi chọn 1 đáp án sai) */}
          {redDots.map((d) => (
            <button
              key={d.key}
              type="button"
              title={d.title}
              onClick={() => onSelectQuestion?.(d.part, d.question)}
              style={{
                left: `${d.cx / 10}%`,
                top: `${d.cy / 10}%`,
                width: `${(d.r * 2) / 10}%`,
                aspectRatio: "1 / 1",
                transform: "translate(-50%, -50%)",
              }}
              className="absolute box-border rounded-full border border-red-700 bg-red-600/80 shadow-xs transition-transform active:scale-125"
            />
          ))}

          {/* Phần 3 giữ nguyên */}
          {part3Badges.map((badge) => (
            <button
              key={badge.key}
              type="button"
              onClick={() => onSelectQuestion?.(3, badge.question)}
              style={{
                left: `${badge.x / 10}%`,
                top: `${badge.y / 10}%`,
                transform: "translate(-50%, -50%)",
              }}
              className={`absolute flex items-center gap-0.5 whitespace-nowrap rounded-full bg-emerald-600/95 font-extrabold text-white shadow ring-1 ring-white/80 ${
                compact ? "px-1 py-[1px] text-[5px]" : "px-1.5 py-0.5 text-[8px]"
              }`}
            >
              <span
                className={`inline-block rounded-full bg-red-400 ${
                  compact ? "h-1 w-1" : "h-2 w-2"
                }`}
              />
              ĐA: {badge.correctLabel}
            </button>
          ))}
        </>
      )}
    </>
  );

  return (
    <div className="space-y-2">
      {hasOriginal && (
        <div className="grid grid-cols-3 gap-1 rounded-2xl border border-white/10 bg-zinc-900 p-1">
          <button
            type="button"
            onClick={() => setViewMode("side-by-side")}
            className={`flex items-center justify-center gap-1 rounded-xl py-1.5 text-xs font-bold transition ${
              viewMode === "side-by-side"
                ? "bg-orange-500 text-zinc-950 shadow-xs"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Columns2 className="h-3.5 w-3.5" />
            Song song
          </button>
          <button
            type="button"
            onClick={() => setViewMode("graded")}
            className={`flex items-center justify-center gap-1 rounded-xl py-1.5 text-xs font-bold transition ${
              viewMode === "graded"
                ? "bg-orange-500 text-zinc-950 shadow-xs"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Đã chấm
          </button>
          <button
            type="button"
            onClick={() => setViewMode("original")}
            className={`flex items-center justify-center gap-1 rounded-xl py-1.5 text-xs font-bold transition ${
              viewMode === "original"
                ? "bg-orange-500 text-zinc-950 shadow-xs"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <ImageIcon className="h-3.5 w-3.5" />
            Bản gốc
          </button>
        </div>
      )}

      {hasOriginal && viewMode === "side-by-side" ? (
        <div className="grid grid-cols-2 gap-2">
          {/* Cột trái: Bản gốc */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 shadow-sm">
            <div className="flex items-center justify-between bg-slate-800 px-2.5 py-1.5 text-[11px] font-bold text-slate-100">
              <span>Bản gốc</span>
              <button
                type="button"
                onClick={() => setViewMode("original")}
                className="text-[10px] font-semibold text-blue-300 underline"
              >
                Phóng to
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={originalImageSrc}
              alt={`Ảnh gốc của ${studentName}`}
              onClick={() => setViewMode("original")}
              className="block h-auto w-full cursor-pointer select-none"
            />
          </div>

          {/* Cột phải: Bài đã chấm */}
          <div className="overflow-hidden rounded-2xl border border-red-200 bg-slate-900 shadow-sm">
            <div className="flex items-center justify-between bg-red-600 px-2.5 py-1.5 text-[11px] font-bold text-white">
              <span>Đã chấm • {formatScoreVN(grade.totalScore)}đ</span>
              <button
                type="button"
                onClick={() => setViewMode("graded")}
                className="text-[10px] font-semibold text-red-100 underline"
              >
                Phóng to
              </button>
            </div>
            <div className="relative w-full">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imageSrc}
                alt={`Bài đã chấm của ${studentName}`}
                className="block h-auto w-full select-none"
              />
              {renderAnnotatedLayer(true)}
            </div>
          </div>
        </div>
      ) : viewMode === "original" && originalImageSrc ? (
        <div className="relative w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 shadow-lg">
          <div className="pointer-events-none absolute left-2.5 top-2.5 rounded-lg bg-slate-900/80 px-2.5 py-1 text-xs font-bold text-white backdrop-blur-xs">
            Ảnh gốc chưa chấm
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={originalImageSrc}
            alt={`Ảnh gốc của ${studentName}`}
            className="block h-auto w-full select-none"
          />
        </div>
      ) : (
        <div className="relative w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 shadow-lg">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={imageSrc}
            alt={`Bài làm của ${studentName}`}
            className="block h-auto w-full select-none"
          />
          {renderAnnotatedLayer(false)}
        </div>
      )}
    </div>
  );
}

/**
 * Vẽ ảnh đã chấm lên Canvas để lưu Cloud / tải về
 */
export async function renderAnnotatedImageDataUrl(
  imageSrc: string,
  grade: GradeResult,
  studentName: string
): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    if (imageSrc.startsWith("http://") || imageSrc.startsWith("https://")) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(imageSrc);
        return;
      }

      ctx.drawImage(img, 0, 0);

      const { redBoxes, redDots, part3Badges } = extractSheetMarks(grade);
      const lineW = Math.max(1.5, Math.round(img.width * 0.0024));
      const boxFontSize = Math.max(10, Math.round(img.width * 0.013));

      // Vẽ khung đỏ + chú thích (Phần 1 sai, Phần 2 tô 2 ô/trống)
      for (const rb of redBoxes) {
        const x = (rb.box.xmin / 1000) * img.width;
        const y = (rb.box.ymin / 1000) * img.height;
        const w = ((rb.box.xmax - rb.box.xmin) / 1000) * img.width;
        const hPx = ((rb.box.ymax - rb.box.ymin) / 1000) * img.height;

        ctx.fillStyle = "rgba(239, 68, 68, 0.20)";
        ctx.fillRect(x, y, w, hPx);
        ctx.strokeStyle = "#dc2626";
        ctx.lineWidth = lineW;
        ctx.strokeRect(x, y, w, hPx);

        ctx.font = `bold ${boxFontSize}px sans-serif`;
        const textW = ctx.measureText(rb.label).width + 8;
        const boxH = boxFontSize + 5;
        if (rb.labelSide === "right") {
          const lx = x + w + 5;
          const ly = y + hPx / 2 - boxH / 2;
          ctx.fillStyle = "#dc2626";
          ctx.fillRect(lx, ly, textW, boxH);
          ctx.fillStyle = "#ffffff";
          ctx.fillText(rb.label, lx + 4, ly + boxFontSize);
        } else {
          const ly = Math.max(boxH, y - 2);
          ctx.fillStyle = "#dc2626";
          ctx.fillRect(x, ly - boxH, textW, boxH);
          ctx.fillStyle = "#ffffff";
          ctx.fillText(rb.label, x + 4, ly - 4);
        }
      }

      // Vẽ chấm đỏ (Phần 2 chọn 1 ô sai)
      const dotStroke = Math.max(1.2, Math.round(img.width * 0.0016));
      for (const d of redDots) {
        const cx = (d.cx / 1000) * img.width;
        const cy = (d.cy / 1000) * img.height;
        const r = (d.r / 1000) * img.width;

        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(220, 38, 38, 0.76)";
        ctx.fill();
        ctx.lineWidth = dotStroke;
        ctx.strokeStyle = "#b91c1c";
        ctx.stroke();
      }

      // Phần 3 giữ nguyên
      const p3Font = Math.max(13, Math.round(img.width * 0.017));
      ctx.font = `bold ${p3Font}px sans-serif`;
      for (const badge of part3Badges) {
        const x = (badge.x / 1000) * img.width;
        const y = (badge.y / 1000) * img.height;
        const text = `ĐA: ${badge.correctLabel}`;
        const textW = ctx.measureText(text).width + 14;
        const boxH = p3Font + 8;

        ctx.fillStyle = "rgba(5, 150, 105, 0.92)";
        ctx.fillRect(x - textW / 2, y - boxH / 2, textW, boxH);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(text, x - textW / 2 + 7, y + p3Font / 3);
      }

      // Tem điểm ở góc trên trái
      const stampW = Math.round(img.width * 0.28);
      const stampH = Math.round(img.width * 0.11);
      const pad = Math.round(img.width * 0.02);

      ctx.fillStyle = "rgba(255,255,255,0.94)";
      ctx.fillRect(pad, pad, stampW, stampH);
      ctx.strokeStyle = "#dc2626";
      ctx.lineWidth = lineW + 2;
      ctx.strokeRect(pad, pad, stampW, stampH);

      const scoreFont = Math.max(24, Math.round(img.width * 0.045));
      ctx.fillStyle = "#dc2626";
      ctx.font = `900 ${scoreFont}px sans-serif`;
      ctx.fillText(
        `${formatScoreVN(grade.totalScore)} / 10`,
        pad + 14,
        pad + scoreFont + 4
      );

      const subFont = Math.max(12, Math.round(img.width * 0.016));
      ctx.fillStyle = "#334155";
      ctx.font = `600 ${subFont}px sans-serif`;
      ctx.fillText(studentName, pad + 14, pad + scoreFont + subFont + 12);

      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => resolve(imageSrc);
    img.src = imageSrc;
  });
}
