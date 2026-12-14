import { NextRequest, NextResponse } from "next/server";

interface SheetColumn {
  colIndex: number;
  name: string;
}

interface SheetStudent {
  row: number;
  className: string;
  fullName: string;
  school?: string;
}

interface PaperInput {
  id: string;
  studentName: string;
  className: string;
  score: number;
}

interface MatchItem {
  paperId: string;
  matchedRow: number | null;
  matchedName: string | null;
  confidence: "high" | "medium" | "low";
  reason?: string;
}

function normVN(s: string): string {
  return (s || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function stripAccents(s: string): string {
  return normVN(s)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (__, j) => (i === 0 ? j : j === 0 ? i : 0))
  );
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  return dp[m][n];
}

function deterministicFallback(
  columns: SheetColumn[],
  students: SheetStudent[],
  papers: PaperInput[],
  columnHint: string,
  answerKeyName: string,
  examDate: string
): {
  suggestedColumn: string;
  columnReason: string;
  matches: MatchItem[];
} {
  const hint = normVN(columnHint || answerKeyName);
  let suggestedColumn = columnHint || answerKeyName || examDate || "B-Checker";
  let columnReason = "Tạo hoặc dùng tên cột theo buổi chấm hiện tại";

  for (const col of columns) {
    const cn = normVN(col.name);
    if (cn === hint || (hint && (cn.includes(hint) || hint.includes(cn)))) {
      suggestedColumn = col.name;
      columnReason = `Khớp với cột "${col.name}" có sẵn trên Sheet`;
      break;
    }
  }
  if (
    suggestedColumn === (columnHint || answerKeyName || examDate || "B-Checker") &&
    columns.length > 0 &&
    !columnHint
  ) {
    suggestedColumn = columns[columns.length - 1].name;
    columnReason = `Gợi ý cột mới nhất trên Sheet ("${suggestedColumn}")`;
  }

  const matches: MatchItem[] = papers.map((p) => {
    const pClass = normVN(p.className);
    const classPool = pClass
      ? students.filter((s) => {
          const sc = normVN(s.className);
          return sc === pClass || sc.startsWith(pClass) || pClass.startsWith(sc);
        })
      : students;
    const pool = classPool.length > 0 ? classPool : students;

    const exact = pool.find((s) => normVN(s.fullName) === normVN(p.studentName));
    if (exact) {
      return {
        paperId: p.id,
        matchedRow: exact.row,
        matchedName: exact.fullName,
        confidence: "high",
        reason: "Khớp chính xác họ tên",
      };
    }

    const ascii = stripAccents(p.studentName);
    const noAccent = pool.find((s) => stripAccents(s.fullName) === ascii);
    if (noAccent) {
      return {
        paperId: p.id,
        matchedRow: noAccent.row,
        matchedName: noAccent.fullName,
        confidence: "high",
        reason: "Khớp họ tên không dấu",
      };
    }

    let best: SheetStudent | null = null;
    let bestDist = 99;
    for (const s of pool) {
      const d = levenshtein(ascii, stripAccents(s.fullName));
      if (d < bestDist) {
        bestDist = d;
        best = s;
      }
    }

    if (best && bestDist <= 3) {
      return {
        paperId: p.id,
        matchedRow: best.row,
        matchedName: best.fullName,
        confidence: "medium",
        reason: `Tên gần giống (sai khác ${bestDist} ký tự)`,
      };
    }

    return {
      paperId: p.id,
      matchedRow: null,
      matchedName: null,
      confidence: "low",
      reason: "Chưa tìm thấy tên phù hợp",
    };
  });

  return { suggestedColumn, columnReason, matches };
}

const MATCH_SCHEMA = {
  type: "OBJECT",
  properties: {
    suggestedColumn: { type: "STRING" },
    columnReason: { type: "STRING" },
    matches: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          paperId: { type: "STRING" },
          matchedRow: { type: "INTEGER", nullable: true },
          matchedName: { type: "STRING", nullable: true },
          confidence: { type: "STRING" },
          reason: { type: "STRING" },
        },
        required: ["paperId", "matchedRow", "matchedName", "confidence", "reason"],
      },
    },
  },
  required: ["suggestedColumn", "columnReason", "matches"],
};

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      columns?: SheetColumn[];
      students?: SheetStudent[];
      papers?: PaperInput[];
      columnHint?: string;
      answerKeyName?: string;
      examDate?: string;
    };

    const columns = body.columns || [];
    const students = body.students || [];
    const papers = body.papers || [];
    const columnHint = body.columnHint || "";
    const answerKeyName = body.answerKeyName || "";
    const examDate = body.examDate || "";

    const fallback = deterministicFallback(
      columns,
      students,
      papers,
      columnHint,
      answerKeyName,
      examDate
    );

    const apiKey =
      req.headers.get("x-gemini-key")?.trim() || process.env.GEMINI_API_KEY;

    if (!apiKey || papers.length === 0 || students.length === 0) {
      return NextResponse.json({ ok: true, ...fallback, usedAi: false });
    }

    const prompt = `Bạn là AI quản lý bảng điểm Google Sheet của giáo viên.
Nhiệm vụ:
1) Chọn tên cột điểm phù hợp nhất trong danh sách cột hiện có của Sheet (hoặc đề xuất tên cột mới ngắn gọn nếu bài kiểm tra này chưa có cột).
   - Các cột đang có trên Sheet: ${JSON.stringify(columns.map((c) => c.name))}
   - Gợi ý từ phiên chấm: columnHint="${columnHint}", tên bộ đáp án="${answerKeyName}", ngày="${examDate}".
   - Nếu có cột khớp hoặc gần nghĩa (VD: "Cuối kì 1 số 2" -> "CKI - S2", "Test 3-7" -> "TEST 3-7"), ưu tiên chọn đúng tên cột đó.
2) Đối chiếu tên học sinh đọc từ chữ viết tay (có thể sai dấu hoặc đọc nhầm 1-2 chữ như Thị/Vũ/Vi, Khánh/Nhân/Phước) với danh sách học sinh thật trên Sheet:
   - Danh sách học sinh trên Sheet: ${JSON.stringify(students.map((s) => ({ row: s.row, lop: s.className, ten: s.fullName })))}
   - Danh sách bài cần đẩy điểm: ${JSON.stringify(papers.map((p) => ({ paperId: p.id, lop: p.className, tenDocDuoc: p.studentName, diem: p.score })))}
   - Trả về đúng matchedRow (số hàng) và matchedName (họ tên chuẩn trên Sheet). Nếu không chắc chắn ai, để matchedRow=null, matchedName=null, confidence="low".`;

    for (const model of ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite-preview"]) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
            apiKey
          )}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: AbortSignal.timeout(8000),
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: prompt }] }],
              generationConfig: {
                temperature: 0,
                responseMimeType: "application/json",
                responseSchema: MATCH_SCHEMA,
              },
            }),
          }
        );

        if (!res.ok) continue;
        const json = await res.json();
        const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!rawText) continue;

        const parsed = JSON.parse(rawText) as {
          suggestedColumn?: string;
          columnReason?: string;
          matches?: MatchItem[];
        };

        const validRows = new Map(students.map((s) => [s.row, s.fullName]));
        const normalizedMatches: MatchItem[] = papers.map((p) => {
          const aiM = parsed.matches?.find((m) => m.paperId === p.id);
          if (aiM && aiM.matchedRow && validRows.has(aiM.matchedRow)) {
            return {
              paperId: p.id,
              matchedRow: aiM.matchedRow,
              matchedName: validRows.get(aiM.matchedRow) || aiM.matchedName,
              confidence:
                aiM.confidence === "high" ||
                aiM.confidence === "medium" ||
                aiM.confidence === "low"
                  ? aiM.confidence
                  : "medium",
              reason: aiM.reason || "AI đối chiếu",
            };
          }
          return (
            fallback.matches.find((m) => m.paperId === p.id) || {
              paperId: p.id,
              matchedRow: null,
              matchedName: null,
              confidence: "low",
              reason: "Chưa khớp tên",
            }
          );
        });

        return NextResponse.json({
          ok: true,
          suggestedColumn: parsed.suggestedColumn?.trim() || fallback.suggestedColumn,
          columnReason: parsed.columnReason?.trim() || fallback.columnReason,
          matches: normalizedMatches,
          usedAi: true,
        });
      } catch {
        // Thử model tiếp theo
      }
    }

    return NextResponse.json({ ok: true, ...fallback, usedAi: false });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Lỗi AI đối chiếu Sheet.",
      },
      { status: 500 }
    );
  }
}
