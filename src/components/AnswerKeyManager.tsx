"use client";

import React, { useState } from "react";
import { Plus, Trash2, Check, Sparkles, Edit3 } from "lucide-react";
import {
  AnswerKey,
  Part1Choice,
  Part2Choice,
  Part2SubKey,
} from "@/types/exam";
import {
  createEmptyAnswerKey,
  PART1_COUNT,
  PART2_COUNT,
  PART2_SUBS,
  PART3_COUNT,
} from "@/lib/grading";

interface AnswerKeyManagerProps {
  answerKeys: AnswerKey[];
  activeKeyId: string;
  onSaveKey: (key: AnswerKey) => Promise<void>;
  onDeleteKey: (id: string) => Promise<void>;
  onSelectActiveKey: (id: string) => void;
}

export default function AnswerKeyManager({
  answerKeys,
  activeKeyId,
  onSaveKey,
  onDeleteKey,
  onSelectActiveKey,
}: AnswerKeyManagerProps) {
  const [editing, setEditing] = useState<AnswerKey | null>(null);
  const [quickText, setQuickText] = useState("");
  const [showQuickImport, setShowQuickImport] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleStartNew = () => {
    setEditing(createEmptyAnswerKey("Đề kiểm tra mới", "111"));
    setShowQuickImport(false);
  };

  const handleEdit = (key: AnswerKey) => {
    setEditing(JSON.parse(JSON.stringify(key)));
    setShowQuickImport(false);
  };

  const handleSave = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      await onSaveKey(editing);
      onSelectActiveKey(editing.id);
      setEditing(null);
    } finally {
      setSaving(false);
    }
  };

  // Nhập nhanh Phần I bằng chuỗi 18 chữ cái (VD: DCAAABBADACDBACBBB)
  const applyQuickPart1 = () => {
    if (!editing) return;
    const chars = quickText
      .toUpperCase()
      .replace(/[^ABCD]/g, "")
      .split("") as Part1Choice[];
    if (chars.length === 0) return;

    const next = [...editing.part1];
    for (let i = 0; i < Math.min(PART1_COUNT, chars.length); i++) {
      next[i] = chars[i];
    }
    setEditing({ ...editing, part1: next });
    setQuickText("");
    setShowQuickImport(false);
  };

  if (editing) {
    return (
      <div className="animate-tab-enter space-y-4 pb-24">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-white/10 bg-zinc-950/90 py-3 backdrop-blur-md">
          <button
            type="button"
            onClick={() => setEditing(null)}
            className="rounded-lg px-3 py-1.5 text-sm font-semibold text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          >
            Hủy
          </button>
          <span className="text-sm font-bold text-white">
            Soạn bộ đáp án
          </span>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="flex items-center gap-1 rounded-lg bg-gradient-to-r from-orange-500 to-amber-500 px-3.5 py-1.5 text-sm font-extrabold text-zinc-950 shadow disabled:opacity-50"
          >
            <Check className="h-4 w-4" />
            {saving ? "Đang lưu..." : "Lưu"}
          </button>
        </div>

        {/* Tên đề & Mã đề */}
        <div className="grid grid-cols-3 gap-2.5 rounded-2xl border border-white/10 bg-zinc-900/90 p-3.5 shadow-lg">
          <div className="col-span-2">
            <label className="mb-1 block text-xs font-semibold text-zinc-400">
              Tên bài kiểm tra
            </label>
            <input
              type="text"
              value={editing.name}
              onChange={(e) =>
                setEditing({ ...editing, name: e.target.value })
              }
              className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-sm font-semibold text-white outline-none focus:border-orange-500"
              placeholder="Toán 12 - Giữa kỳ 1"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-zinc-400">
              Mã đề
            </label>
            <input
              type="text"
              value={editing.examCode}
              onChange={(e) =>
                setEditing({ ...editing, examCode: e.target.value })
              }
              className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-center text-sm font-bold text-white outline-none focus:border-orange-500"
              placeholder="111"
            />
          </div>
        </div>

        {/* Phần I */}
        <div className="rounded-2xl border border-white/10 bg-zinc-900/90 p-3.5 shadow-lg">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-white">
                Phần I: Trắc nghiệm (18 câu)
              </h3>
              <p className="text-xs text-zinc-400">
                0,25 điểm / câu • Tối đa 4,5 điểm
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowQuickImport(!showQuickImport)}
              className="flex items-center gap-1 rounded-lg bg-orange-500/15 px-2.5 py-1 text-xs font-semibold text-orange-300 ring-1 ring-orange-500/30"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Dán nhanh
            </button>
          </div>

          {showQuickImport && (
            <div className="mb-3 flex gap-2 rounded-xl border border-orange-500/30 bg-orange-500/10 p-2.5">
              <input
                type="text"
                value={quickText}
                onChange={(e) => setQuickText(e.target.value)}
                placeholder="Dán 18 chữ ABCD... (VD: DCAAABBADACDBACBBB)"
                className="flex-1 rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-1.5 text-xs font-mono uppercase text-white outline-none focus:border-orange-500"
              />
              <button
                type="button"
                onClick={applyQuickPart1}
                className="rounded-lg bg-orange-500 px-3 py-1.5 text-xs font-extrabold text-zinc-950"
              >
                Điền
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {Array.from({ length: PART1_COUNT }, (_, idx) => {
              const current = editing.part1[idx];
              return (
                <div
                  key={idx}
                  className="flex items-center justify-between rounded-xl border border-white/5 bg-zinc-950/60 px-3 py-1.5"
                >
                  <span className="w-14 shrink-0 whitespace-nowrap text-xs font-bold text-zinc-400">
                    Câu {idx + 1}
                  </span>
                  <div className="flex gap-1.5">
                    {(["A", "B", "C", "D"] as Part1Choice[]).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => {
                          const next = [...editing.part1];
                          next[idx] = current === opt ? null : opt;
                          setEditing({ ...editing, part1: next });
                        }}
                        className={`h-8 w-8 rounded-full text-xs font-bold transition ${
                          current === opt
                            ? "bg-orange-500 text-zinc-950 shadow-sm shadow-orange-500/30"
                            : "border border-white/10 bg-zinc-800 text-zinc-300"
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Phần II */}
        <div className="rounded-2xl border border-white/10 bg-zinc-900/90 p-3.5 shadow-lg">
          <div className="mb-3">
            <h3 className="text-sm font-bold text-white">
              Phần II: Đúng / Sai (4 câu)
            </h3>
            <p className="text-xs text-zinc-400">
              Đúng 1ý: 0,1 • 2ý: 0,25 • 3ý: 0,5 • 4ý: 1,0 điểm
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {Array.from({ length: PART2_COUNT }, (_, qIdx) => (
              <div
                key={qIdx}
                className="rounded-xl border border-white/10 bg-zinc-950/60 p-3"
              >
                <div className="mb-2 text-xs font-bold text-zinc-200">
                  Câu {qIdx + 1}
                </div>
                <div className="space-y-1.5">
                  {PART2_SUBS.map((sub: Part2SubKey) => {
                    const val = editing.part2[qIdx]?.[sub];
                    return (
                      <div
                        key={sub}
                        className="flex items-center justify-between"
                      >
                        <span className="text-xs font-semibold text-zinc-400">
                          Ý {sub})
                        </span>
                        <div className="flex gap-1.5">
                          {(
                            [
                              { code: "D", label: "Đúng" },
                              { code: "S", label: "Sai" },
                            ] as { code: Part2Choice; label: string }[]
                          ).map((opt) => (
                            <button
                              key={opt.code}
                              type="button"
                              onClick={() => {
                                const next = [...editing.part2];
                                next[qIdx] = {
                                  ...next[qIdx],
                                  [sub]: val === opt.code ? null : opt.code,
                                };
                                setEditing({ ...editing, part2: next });
                              }}
                              className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
                                val === opt.code
                                  ? opt.code === "D"
                                    ? "bg-emerald-500 text-zinc-950"
                                    : "bg-rose-500 text-white"
                                  : "border border-white/10 bg-zinc-800 text-zinc-300"
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Phần III */}
        <div className="rounded-2xl border border-white/10 bg-zinc-900/90 p-3.5 shadow-lg">
          <div className="mb-3">
            <h3 className="text-sm font-bold text-white">
              Phần III: Trả lời ngắn (6 câu)
            </h3>
            <p className="text-xs text-zinc-400">
              0,25 điểm / câu • Chấp nhận dấu phẩy hoặc chấm (VD: -0,6)
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {Array.from({ length: PART3_COUNT }, (_, idx) => (
              <div key={idx} className="rounded-xl border border-white/5 bg-zinc-950/60 p-2.5">
                <label className="mb-1 block text-xs font-bold text-zinc-400">
                  Câu {idx + 1}
                </label>
                <input
                  type="text"
                  value={editing.part3[idx] || ""}
                  onChange={(e) => {
                    const next = [...editing.part3];
                    next[idx] = e.target.value;
                    setEditing({ ...editing, part3: next });
                  }}
                  placeholder="VD: 12,5"
                  className="w-full rounded-lg border border-white/10 bg-zinc-900 px-2.5 py-1.5 text-sm font-bold text-white outline-none focus:border-orange-500"
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 pb-24">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-white">Kho Đáp Án</h2>
          <p className="text-xs text-zinc-400">
            Chọn hoặc tạo mới bộ đáp án để chấm bài
          </p>
        </div>
        <button
          type="button"
          onClick={handleStartNew}
          className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-3.5 py-2 text-xs font-extrabold text-zinc-950 shadow-sm shadow-orange-500/20"
        >
          <Plus className="h-4 w-4" />
          Tạo đề mới
        </button>
      </div>

      <div className="space-y-2.5">
        {answerKeys.map((k) => {
          const isActive = k.id === activeKeyId;
          const p1Filled = k.part1.filter(Boolean).length;
          const p3Filled = k.part3.filter((x) => x.trim() !== "").length;

          return (
            <div
              key={k.id}
              onClick={() => onSelectActiveKey(k.id)}
              className={`cursor-pointer rounded-2xl border p-3.5 transition ${
                isActive
                  ? "border-orange-500/60 bg-orange-500/10 shadow-sm shadow-orange-500/10"
                  : "border-white/10 bg-zinc-900/90 hover:border-white/20"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-white">
                      {k.name}
                    </span>
                    {k.examCode && (
                      <span className="rounded-md bg-zinc-800 px-1.5 py-0.5 text-[11px] font-bold text-zinc-300">
                        Mã {k.examCode}
                      </span>
                    )}
                    {isActive && (
                      <span className="rounded-full bg-orange-500 px-2 py-0.5 text-[10px] font-extrabold text-zinc-950">
                        Đang chọn
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-zinc-400">
                    Phần I: {p1Filled}/18 • Phần II: 4 câu • Phần III:{" "}
                    {p3Filled}/6
                  </p>
                </div>

                <div
                  className="flex items-center gap-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => handleEdit(k)}
                    className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-800 hover:text-orange-400"
                    title="Sửa đáp án"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                  {answerKeys.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteKey(k.id)}
                      className="rounded-lg p-2 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-400"
                      title="Xóa"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
