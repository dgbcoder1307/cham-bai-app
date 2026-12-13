"use client";

import React from "react";
import {
  BoundingBox,
  GradeResult,
  Part2Choice,
} from "@/types/exam";
import { formatScoreVN } from "@/lib/grading";

interface GradedSheetOverlayProps {
  imageSrc: string;
  grade: GradeResult;
  studentName: string;
  classNameLabel?: string;
  onSelectQuestion?: (part: 1 | 2 | 3, question: number) => void;
}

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
    if (!q.box) continue;
    const w = q.box.xmax - q.box.xmin;
    const h = q.box.ymax - q.box.ymin;
    if (w <= 0 || h <= 0) continue;

    const rowH = h / 4;
    const r = Math.max(5, Math.min(rowH * 0.36, (w / 2) * 0.19));

    q.items.forEach((sub, rowIdx) => {
      if (sub.isCorrect) return;

      const rowYmin = q.box!.ymin + rowIdx * rowH;
      const rowYmax = rowYmin + rowH;
      const cy = (rowYmin + rowYmax) / 2;
      const correctText =
        sub.correct === "D" ? "Đ" : sub.correct === "S" ? "S" : "?";

      if (sub.student === "MULTI" || !sub.student) {
        // Chọn 2 đáp án hoặc không chọn -> khoanh ô đỏ quanh hàng ý đó + chú thích sang bên cạnh
        redBoxes.push({
          key: `p2-${q.question}-${sub.sub}-box`,
          part: 2,
          question: q.question,
          box: {
            ymin: rowYmin,
            xmin: q.box!.xmin,
            ymax: rowYmax,
            xmax: q.box!.xmax,
          },
          label:
            sub.student === "MULTI"
              ? `${sub.sub}) 2 ô • ĐA: ${correctText}`
              : `${sub.sub}) Trống • ĐA: ${correctText}`,
          labelSide: "right",
        });
      } else if (sub.student in PART2_INDEX) {
        // Chọn 1 đáp án sai -> chỉ chấm đỏ trực tiếp vào ô sai
        const colIdx = PART2_INDEX[sub.student as Part2Choice];
        const cx = q.box!.xmin + ((colIdx + 0.5) / 2) * w;
        redDots.push({
          key: `p2-${q.question}-${sub.sub}-dot`,
          part: 2,
          question: q.question,
          cx,
          cy,
          r,
          title: `II.${q.question}${sub.sub}: Chọn sai (ĐA: ${correctText})`,
        });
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
  grade,
  studentName,
  classNameLabel,
  onSelectQuestion,
}: GradedSheetOverlayProps) {
  const { redBoxes, redDots, part3Badges } = extractSheetMarks(grade);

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
            className="absolute rounded border-2 border-red-600 bg-red-500/20 transition-colors hover:bg-red-500/35"
          >
            {rb.labelSide === "right" ? (
              <span className="absolute left-full top-1/2 ml-1 -translate-y-1/2 whitespace-nowrap rounded bg-red-600 px-1.5 py-0.5 text-[9px] font-bold leading-none text-white shadow">
                {rb.label}
              </span>
            ) : (
              <span className="absolute -right-1 -top-3.5 whitespace-nowrap rounded bg-red-600 px-1 py-0.5 text-[9px] font-bold leading-none text-white shadow">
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
          className="absolute rounded-full bg-red-500/70 ring-2 ring-red-600 transition-transform active:scale-125"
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
          className="absolute flex items-center gap-1 whitespace-nowrap rounded-full bg-emerald-600/95 px-2 py-0.5 text-[10px] font-extrabold text-white shadow ring-1 ring-white/80"
        >
          <span className="inline-block h-2 w-2 rounded-full bg-red-400" />
          ĐA: {badge.correctLabel}
        </button>
      ))}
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
      const lineW = Math.max(2, Math.round(img.width * 0.0032));
      const fontSize = Math.max(12, Math.round(img.width * 0.015));
      ctx.font = `bold ${fontSize}px sans-serif`;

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

        const textW = ctx.measureText(rb.label).width + 10;
        const boxH = fontSize + 5;
        if (rb.labelSide === "right") {
          const lx = x + w + 6;
          const ly = y + hPx / 2 - boxH / 2;
          ctx.fillStyle = "#dc2626";
          ctx.fillRect(lx, ly, textW, boxH);
          ctx.fillStyle = "#ffffff";
          ctx.fillText(rb.label, lx + 5, ly + fontSize);
        } else {
          const ly = Math.max(boxH, y - 2);
          ctx.fillStyle = "#dc2626";
          ctx.fillRect(x, ly - boxH, textW, boxH);
          ctx.fillStyle = "#ffffff";
          ctx.fillText(rb.label, x + 5, ly - 4);
        }
      }

      // Vẽ chấm đỏ (Phần 2 chọn 1 ô sai)
      for (const d of redDots) {
        const cx = (d.cx / 1000) * img.width;
        const cy = (d.cy / 1000) * img.height;
        const r = (d.r / 1000) * img.width;

        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(239, 68, 68, 0.65)";
        ctx.fill();
        ctx.lineWidth = lineW;
        ctx.strokeStyle = "#dc2626";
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
