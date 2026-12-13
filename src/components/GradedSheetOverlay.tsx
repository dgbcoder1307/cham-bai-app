"use client";

import React from "react";
import { BoundingBox, GradeResult } from "@/types/exam";
import { formatScoreVN } from "@/lib/grading";

interface GradedSheetOverlayProps {
  imageSrc: string;
  grade: GradeResult;
  studentName: string;
  classNameLabel?: string;
  onSelectQuestion?: (part: 1 | 2 | 3, question: number) => void;
}

interface WrongHighlight {
  key: string;
  part: 1 | 2 | 3;
  question: number;
  label: string;
  box: BoundingBox;
}

export function extractWrongHighlights(grade: GradeResult): WrongHighlight[] {
  const list: WrongHighlight[] = [];

  for (const q of grade.part1) {
    if (!q.isCorrect && q.box) {
      list.push({
        key: `p1-${q.question}`,
        part: 1,
        question: q.question,
        label: `C${q.question}: ${q.correct || "?"}`,
        box: q.box,
      });
    }
  }

  for (const q of grade.part2) {
    let addedSub = false;
    for (const sub of q.items) {
      if (!sub.isCorrect && sub.box) {
        addedSub = true;
        list.push({
          key: `p2-${q.question}-${sub.sub}`,
          part: 2,
          question: q.question,
          label: `${q.question}${sub.sub}: ${sub.correct === "D" ? "Đ" : sub.correct === "S" ? "S" : "?"}`,
          box: sub.box,
        });
      }
    }
    if (!addedSub && q.correctCount < 4 && q.box) {
      list.push({
        key: `p2-${q.question}`,
        part: 2,
        question: q.question,
        label: `II.${q.question} (${q.correctCount}/4)`,
        box: q.box,
      });
    }
  }

  for (const q of grade.part3) {
    if (!q.isCorrect && q.box) {
      list.push({
        key: `p3-${q.question}`,
        part: 3,
        question: q.question,
        label: `III.${q.question}: ${q.correct || "?"}`,
        box: q.box,
      });
    }
  }

  return list;
}

export default function GradedSheetOverlay({
  imageSrc,
  grade,
  studentName,
  classNameLabel,
  onSelectQuestion,
}: GradedSheetOverlayProps) {
  const highlights = extractWrongHighlights(grade);

  return (
    <div className="relative w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 shadow-lg">
      {/* Ảnh bài thi */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={imageSrc}
        alt={`Bài làm của ${studentName}`}
        className="block h-auto w-full select-none"
      />

      {/* Tem điểm số nổi bật góc trên trái */}
      <div className="pointer-events-none absolute left-2.5 top-2.5 flex flex-col gap-1 rounded-xl border-2 border-red-600 bg-white/95 px-3 py-1.5 shadow-md backdrop-blur-sm">
        <div className="flex items-baseline gap-1">
          <span className="text-2xl font-black tracking-tight text-red-600">
            {formatScoreVN(grade.totalScore)}
          </span>
          <span className="text-xs font-bold text-red-500">/ 10</span>
        </div>
        <div className="text-[10px] font-semibold text-slate-600">
          I: {formatScoreVN(grade.part1Score)} • II: {formatScoreVN(grade.part2Score)} • III:{" "}
          {formatScoreVN(grade.part3Score)}
        </div>
        {classNameLabel && (
          <div className="text-[10px] font-medium text-slate-500 truncate max-w-[160px]">
            {studentName} • {classNameLabel}
          </div>
        )}
      </div>

      {/* Bôi đỏ trực tiếp các câu sai */}
      {highlights.map((h) => {
        const top = `${Math.max(0, h.box.ymin / 10)}%`;
        const left = `${Math.max(0, h.box.xmin / 10)}%`;
        const width = `${Math.max(2, (h.box.xmax - h.box.xmin) / 10)}%`;
        const height = `${Math.max(1.5, (h.box.ymax - h.box.ymin) / 10)}%`;

        return (
          <button
            key={h.key}
            type="button"
            onClick={() => onSelectQuestion?.(h.part, h.question)}
            style={{ top, left, width, height }}
            title={`Sai - Đáp án đúng: ${h.label}`}
            className="group absolute rounded border-2 border-red-600 bg-red-500/25 transition-colors hover:bg-red-500/40"
          >
            <span className="absolute -right-1 -top-4 whitespace-nowrap rounded bg-red-600 px-1 py-0.5 text-[9px] font-bold leading-none text-white shadow">
              {h.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Vẽ ảnh có sẵn khung đỏ + tem điểm để lưu lên Cloud / tải về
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

      const highlights = extractWrongHighlights(grade);
      const lineW = Math.max(3, Math.round(img.width * 0.004));
      const fontSize = Math.max(14, Math.round(img.width * 0.018));

      for (const h of highlights) {
        const x = (h.box.xmin / 1000) * img.width;
        const y = (h.box.ymin / 1000) * img.height;
        const w = ((h.box.xmax - h.box.xmin) / 1000) * img.width;
        const hPx = ((h.box.ymax - h.box.ymin) / 1000) * img.height;

        ctx.fillStyle = "rgba(239, 68, 68, 0.24)";
        ctx.fillRect(x, y, w, hPx);

        ctx.strokeStyle = "#dc2626";
        ctx.lineWidth = lineW;
        ctx.strokeRect(x, y, w, hPx);

        // Nhãn đáp án đúng
        ctx.font = `bold ${fontSize}px sans-serif`;
        const textW = ctx.measureText(h.label).width + 10;
        const labelY = Math.max(fontSize + 4, y - 4);
        ctx.fillStyle = "#dc2626";
        ctx.fillRect(x, labelY - fontSize, textW, fontSize + 4);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(h.label, x + 5, labelY - 2);
      }

      // Tem điểm ở góc trên trái
      const stampW = Math.round(img.width * 0.28);
      const stampH = Math.round(img.width * 0.11);
      const pad = Math.round(img.width * 0.02);

      ctx.fillStyle = "rgba(255,255,255,0.94)";
      ctx.fillRect(pad, pad, stampW, stampH);
      ctx.strokeStyle = "#dc2626";
      ctx.lineWidth = lineW + 1;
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
      ctx.fillText(
        `${studentName}`,
        pad + 14,
        pad + scoreFont + subFont + 12
      );

      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => resolve(imageSrc);
    img.src = imageSrc;
  });
}
