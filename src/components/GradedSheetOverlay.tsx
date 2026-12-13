"use client";

import React from "react";
import { GradeResult, Part1Choice, Part2Choice } from "@/types/exam";
import { formatScoreVN } from "@/lib/grading";

interface GradedSheetOverlayProps {
  imageSrc: string;
  grade: GradeResult;
  studentName: string;
  classNameLabel?: string;
  onSelectQuestion?: (part: 1 | 2 | 3, question: number) => void;
}

interface BubbleMark {
  key: string;
  part: 1 | 2;
  question: number;
  cx: number; // 0..1000
  cy: number; // 0..1000
  r: number; // 0..1000 (radius in X-scale)
  color: "red" | "green";
  title: string;
}

interface Part3Badge {
  key: string;
  question: number;
  x: number; // 0..1000
  y: number; // 0..1000
  correctLabel: string;
}

const PART1_INDEX: Record<Part1Choice, number> = { A: 0, B: 1, C: 2, D: 3 };
const PART2_INDEX: Record<Part2Choice, number> = { D: 0, S: 1 };

export function extractBubbleMarks(grade: GradeResult): {
  bubbles: BubbleMark[];
  part3Badges: Part3Badge[];
} {
  const bubbles: BubbleMark[] = [];
  const part3Badges: Part3Badge[] = [];

  // Phần I: Bôi đỏ trực tiếp vào ô tô sai, bôi xanh vào ô đáp án đúng
  for (const q of grade.part1) {
    if (q.isCorrect || !q.box) continue;
    const w = q.box.xmax - q.box.xmin;
    const h = q.box.ymax - q.box.ymin;
    if (w <= 0 || h <= 0) continue;

    const cy = (q.box.ymin + q.box.ymax) / 2;
    const r = Math.max(6, Math.min(h * 0.45, w * 0.095));

    if (q.student) {
      const choices = (
        q.student.match(/[ABCD]/g) || []
      ) as Part1Choice[];
      if (choices.length > 0) {
        for (const ch of choices) {
          if (choices.length > 1 && ch === q.correct) continue; // Sẽ tô xanh đáp án đúng bên dưới
          const idx = PART1_INDEX[ch];
          const cx = q.box.xmin + ((idx + 0.5) / 4) * w;
          bubbles.push({
            key: `p1-${q.question}-wrong-${ch}`,
            part: 1,
            question: q.question,
            cx,
            cy,
            r,
            color: "red",
            title:
              choices.length > 1
                ? `Câu ${q.question}: Tô nhiều đáp án (${q.student}) - Tính sai`
                : `Câu ${q.question}: Khoanh sai (${ch})`,
          });
        }
      } else if (q.student === "MULTI") {
        // Trường hợp AI trả về MULTI chung: bôi đỏ cả 3 ô sai còn lại
        (["A", "B", "C", "D"] as Part1Choice[]).forEach((ch, idx) => {
          if (ch === q.correct) return;
          const cx = q.box!.xmin + ((idx + 0.5) / 4) * w;
          bubbles.push({
            key: `p1-${q.question}-multi-${ch}`,
            part: 1,
            question: q.question,
            cx,
            cy,
            r,
            color: "red",
            title: `Câu ${q.question}: Tô nhiều đáp án - Tính sai`,
          });
        });
      }
    }

    if (q.correct && q.correct in PART1_INDEX) {
      const idx = PART1_INDEX[q.correct];
      const cx = q.box.xmin + ((idx + 0.5) / 4) * w;
      bubbles.push({
        key: `p1-${q.question}-correct`,
        part: 1,
        question: q.question,
        cx,
        cy,
        r,
        color: "green",
        title: `Câu ${q.question}: Đáp án đúng (${q.correct})`,
      });
    }
  }

  // Phần II: Bôi đỏ ô Đúng/Sai tô nhầm, bôi xanh ô đáp án đúng cho từng ý sai
  for (const q of grade.part2) {
    if (!q.box) continue;
    const w = q.box.xmax - q.box.xmin;
    const h = q.box.ymax - q.box.ymin;
    if (w <= 0 || h <= 0) continue;

    const r = Math.max(6, Math.min((h / 4) * 0.42, (w / 2) * 0.22));

    q.items.forEach((sub, rowIdx) => {
      if (sub.isCorrect) return;
      const cy = q.box!.ymin + ((rowIdx + 0.5) / 4) * h;

      if (sub.student === "MULTI") {
        // Tô cả 2 ô Đúng & Sai => bôi đỏ ô sai, ô đúng bôi xanh bên dưới
        (["D", "S"] as Part2Choice[]).forEach((opt) => {
          if (opt === sub.correct) return;
          const colIdx = PART2_INDEX[opt];
          const cx = q.box!.xmin + ((colIdx + 0.5) / 2) * w;
          bubbles.push({
            key: `p2-${q.question}-${sub.sub}-multi-${opt}`,
            part: 2,
            question: q.question,
            cx,
            cy,
            r,
            color: "red",
            title: `II.${q.question}${sub.sub}: Tô cả 2 ô Đ/S (Tính sai)`,
          });
        });
      } else if (sub.student && sub.student in PART2_INDEX) {
        const colIdx = PART2_INDEX[sub.student];
        const cx = q.box!.xmin + ((colIdx + 0.5) / 2) * w;
        bubbles.push({
          key: `p2-${q.question}-${sub.sub}-wrong`,
          part: 2,
          question: q.question,
          cx,
          cy,
          r,
          color: "red",
          title: `II.${q.question}${sub.sub}: Chọn sai`,
        });
      }

      if (sub.correct && sub.correct in PART2_INDEX) {
        const colIdx = PART2_INDEX[sub.correct];
        const cx = q.box!.xmin + ((colIdx + 0.5) / 2) * w;
        bubbles.push({
          key: `p2-${q.question}-${sub.sub}-correct`,
          part: 2,
          question: q.question,
          cx,
          cy,
          r,
          color: "green",
          title: `II.${q.question}${sub.sub}: Đáp án đúng (${
            sub.correct === "D" ? "Đúng" : "Sai"
          })`,
        });
      }
    });
  }

  // Phần III: Không kẻ khung to, chỉ gắn nhãn xanh đáp án đúng gọn ở đầu cột câu sai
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

  return { bubbles, part3Badges };
}

export default function GradedSheetOverlay({
  imageSrc,
  grade,
  studentName,
  classNameLabel,
  onSelectQuestion,
}: GradedSheetOverlayProps) {
  const { bubbles, part3Badges } = extractBubbleMarks(grade);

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

      {/* Bôi đỏ trực tiếp vào ô sai, bôi xanh vào ô đúng */}
      {bubbles.map((b) => {
        const sizePct = `${(b.r * 2) / 10}%`;
        const left = `${b.cx / 10}%`;
        const top = `${b.cy / 10}%`;

        return (
          <button
            key={b.key}
            type="button"
            title={b.title}
            onClick={() => onSelectQuestion?.(b.part, b.question)}
            style={{
              left,
              top,
              width: sizePct,
              aspectRatio: "1 / 1",
              transform: "translate(-50%, -50%)",
            }}
            className={`absolute rounded-full transition-transform active:scale-125 ${
              b.color === "red"
                ? "bg-red-500/60 ring-2 ring-red-600"
                : "bg-emerald-500/65 ring-2 ring-emerald-600"
            }`}
          />
        );
      })}

      {/* Nhãn gọn cho Phần III (trả lời ngắn) */}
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
 * Vẽ trực tiếp chấm đỏ (ô sai) & chấm xanh (ô đúng) lên ảnh để lưu Cloud / tải về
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

      const { bubbles, part3Badges } = extractBubbleMarks(grade);
      const strokeW = Math.max(2, Math.round(img.width * 0.0028));
      const fontSize = Math.max(13, Math.round(img.width * 0.017));

      for (const b of bubbles) {
        const cx = (b.cx / 1000) * img.width;
        const cy = (b.cy / 1000) * img.height;
        const r = (b.r / 1000) * img.width;

        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle =
          b.color === "red"
            ? "rgba(239, 68, 68, 0.58)"
            : "rgba(16, 185, 129, 0.62)";
        ctx.fill();
        ctx.lineWidth = strokeW;
        ctx.strokeStyle = b.color === "red" ? "#dc2626" : "#059669";
        ctx.stroke();
      }

      // Nhãn đáp án đúng gọn cho Phần III
      ctx.font = `bold ${fontSize}px sans-serif`;
      for (const badge of part3Badges) {
        const x = (badge.x / 1000) * img.width;
        const y = (badge.y / 1000) * img.height;
        const text = `ĐA: ${badge.correctLabel}`;
        const textW = ctx.measureText(text).width + 14;
        const boxH = fontSize + 8;

        ctx.fillStyle = "rgba(5, 150, 105, 0.92)";
        ctx.fillRect(x - textW / 2, y - boxH / 2, textW, boxH);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(text, x - textW / 2 + 7, y + fontSize / 3);
      }

      // Tem điểm ở góc trên trái
      const stampW = Math.round(img.width * 0.28);
      const stampH = Math.round(img.width * 0.11);
      const pad = Math.round(img.width * 0.02);

      ctx.fillStyle = "rgba(255,255,255,0.94)";
      ctx.fillRect(pad, pad, stampW, stampH);
      ctx.strokeStyle = "#dc2626";
      ctx.lineWidth = strokeW + 2;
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
