import { NextRequest, NextResponse } from "next/server";
import { BoundingBox, StudentExtraction } from "@/types/exam";
import { runOmrOnJpeg } from "@/lib/omr";

const COMPACT_SYSTEM_PROMPT = `Đọc phiếu trả lời trắc nghiệm THPT 2025 trong ảnh. Trả JSON đúng schema:
- n: Họ tên thí sinh (mục 4, ghi "Chưa rõ tên" nếu trống)
- c: Mã đề 3 chữ số (mục 8)
- p1: Mảng 18 phần tử cho Câu 1-18 Phần I (Cột 1 câu 1-10, Cột 2 câu 11-18): { a: string | null, b: [ymin, xmin, ymax, xmax] }.
  + Kiểm tra kỹ cả 4 ô A, B, C, D của câu đó:
    * Nếu không tô ô nào: trả null.
    * Nếu chỉ tô 1 ô: trả "A", "B", "C", hoặc "D".
    * QUAN TRỌNG: Nếu học sinh tô từ 2 ô trở lên trong cùng 1 câu (ví dụ tô cả A và C, hoặc gạch bỏ rồi tô ô khác mà cả 2 ô đều đậm): KHÔNG tự chọn 1 ô, hãy liệt kê các ô đã tô cách nhau bằng dấu phẩy (ví dụ "A,C") hoặc trả "MULTI".
  + b là tọa độ 0-1000 bao CHÍNH XÁC 4 ô tròn A, B, C, D của câu đó (từ mép trái ô A đến mép phải ô D, KHÔNG bao gồm số thứ tự câu).
- p2: Mảng 4 phần tử cho Câu 1-4 Phần II: { a, b, c, d: string | null, box: [ymin, xmin, ymax, xmax] }.
  + Với mỗi ý a, b, c, d: chỉ tô Đúng trả "D", chỉ tô Sai trả "S", bỏ trống trả null. Nếu tô CẢ 2 ô Đúng và Sai trong cùng 1 ý: trả "MULTI".
  + box là tọa độ 0-1000 bao CHÍNH XÁC lưới 8 ô tròn (4 hàng a,b,c,d x 2 cột Đúng, Sai), KHÔNG bao gồm chữ a) b) c) d) hay tiêu đề.
- p3: Mảng 6 phần tử cho Câu 1-6 Phần III: { a: chuỗi đáp án, b: [ymin, xmin, ymax, xmax] }. Lưu ý bố cục 4 cột con của mỗi câu: hàng "-" chỉ có ở cột 1, hàng "," chỉ có ở cột 2 và cột 3, hàng "0"-"9" có đủ 4 cột. Nếu trong CÙNG 1 cột con có >= 2 ô được tô, trả "MULTI". Trống hết thì "".`;

const COMPACT_SCHEMA = {
  type: "OBJECT",
  properties: {
    n: { type: "STRING" },
    c: { type: "STRING" },
    p1: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          a: { type: "STRING", nullable: true },
          b: { type: "ARRAY", items: { type: "INTEGER" } },
        },
        required: ["a", "b"],
      },
    },
    p2: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          a: { type: "STRING", nullable: true },
          b: { type: "STRING", nullable: true },
          c: { type: "STRING", nullable: true },
          d: { type: "STRING", nullable: true },
          box: { type: "ARRAY", items: { type: "INTEGER" } },
        },
        required: ["a", "b", "c", "d", "box"],
      },
    },
    p3: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          a: { type: "STRING" },
          b: { type: "ARRAY", items: { type: "INTEGER" } },
        },
        required: ["a", "b"],
      },
    },
  },
  required: ["n", "c", "p1", "p2", "p3"],
};

function toBox(arr?: number[]): BoundingBox | undefined {
  if (!Array.isArray(arr) || arr.length < 4) return undefined;
  return { ymin: arr[0], xmin: arr[1], ymax: arr[2], xmax: arr[3] };
}

async function readStudentNameFromCrop(
  apiKey: string,
  cropBase64: string
): Promise<string> {
  const models = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite-preview"];

  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
        apiKey
      )}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(5000),
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: "Đọc chính xác họ và tên viết tay của học sinh sau dòng '4. Họ và tên thí sinh:' (tiếng Việt có dấu). Chỉ trả về đúng họ và tên, không giải thích. Nếu để trống hoàn toàn thì trả về: Chưa rõ tên",
                },
                {
                  inlineData: {
                    mimeType: "image/jpeg",
                    data: cropBase64,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0,
          },
        }),
      });

      if (!res.ok) continue;

      const json = await res.json();
      const parts = (json?.candidates?.[0]?.content?.parts || []) as Array<{
        thought?: boolean;
        text?: string;
      }>;
      const raw = parts
        .filter((p) => !p.thought && typeof p.text === "string")
        .map((p) => p.text)
        .join("")
        .trim();

      if (raw) {
        const cleaned = raw
          .replace(/^["'`]+|["'`]+$/g, "")
          .replace(/^4\.\s*Họ và tên thí sinh:\s*/i, "")
          .replace(/\s+/g, " ")
          .trim();
        if (cleaned) return cleaned;
      }
    } catch {
      // Thử model tiếp theo hoặc trả về fallback "Chưa rõ tên"
    }
  }

  return "Chưa rõ tên";
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { imageBase64, mimeType = "image/jpeg" } = body as {
      imageBase64?: string;
      mimeType?: string;
    };

    if (!imageBase64) {
      return NextResponse.json(
        { error: "Thiếu dữ liệu ảnh bài làm." },
        { status: 400 }
      );
    }

    const apiKey =
      req.headers.get("x-gemini-key")?.trim() || process.env.GEMINI_API_KEY;

    const cleanBase64 = imageBase64.replace(/^data:image\/[\w+.-]+;base64,/, "");

    // 1) Thuật toán OMR Homography chuẩn xác & siêu tốc (~150ms)
    try {
      const imgBuffer = Buffer.from(cleanBase64, "base64");
      const omrResult = runOmrOnJpeg(imgBuffer);
      if (omrResult) {
        if (apiKey) {
          omrResult.extraction.studentName = await readStudentNameFromCrop(
            apiKey,
            omrResult.nameCropBase64
          );
        }
        return NextResponse.json({
          extraction: omrResult.extraction,
          method: "omr",
        });
      }
    } catch (omrErr) {
      console.warn("OMR fallback to Gemini:", omrErr);
    }

    // 2) Fallback sang Gemini Vision toàn phiếu nếu ảnh bị cắt mất 4 góc định vị
    if (!apiKey) {
      return NextResponse.json(
        {
          error: "MISSING_API_KEY",
          message:
            "Chưa cấu hình Gemini API Key. Vui lòng nhập API Key trong mục Cài đặt để chấm bài tự động.",
        },
        { status: 401 }
      );
    }

    const callGeminiModel = async (
      model: string,
      useThinkingBudget: boolean
    ) => {
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
        apiKey
      )}`;
      return fetch(geminiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: COMPACT_SYSTEM_PROMPT }],
          },
          contents: [
            {
              role: "user",
              parts: [
                { text: "Đọc phiếu trả lời trong ảnh." },
                { inlineData: { mimeType, data: cleanBase64 } },
              ],
            },
          ],
          generationConfig: {
            temperature: 0,
            responseMimeType: "application/json",
            responseSchema: COMPACT_SCHEMA,
            ...(useThinkingBudget
              ? { thinkingConfig: { thinkingBudget: 256 } }
              : {}),
          },
        }),
      });
    };

    const fallbackModels: Array<[string, boolean]> = [
      ["gemini-3.5-flash-lite", false],
      ["gemini-3.1-flash-lite-preview", false],
      ["gemini-3-flash-preview", true],
    ];

    let response: Response | null = null;
    for (const [model, useBudget] of fallbackModels) {
      const res = await callGeminiModel(model, useBudget);
      response = res;
      if (res.ok) break;
      if (res.status !== 404 && res.status !== 400 && res.status !== 429) break;
    }

    if (!response || !response.ok) {
      const errText = response ? await response.text() : "No response";
      const status = response?.status || 500;
      return NextResponse.json(
        {
          error: "GEMINI_ERROR",
          message: `Lỗi từ Gemini API (${status}): ${errText.slice(0, 300)}`,
        },
        { status }
      );
    }

    const data = await response.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!rawText) {
      return NextResponse.json(
        { error: "Không nhận được kết quả phân tích từ AI." },
        { status: 500 }
      );
    }

    const parsed = JSON.parse(rawText) as {
      n?: string;
      c?: string;
      p1?: Array<{ a: string | null; b?: number[] }>;
      p2?: Array<{
        a: string | null;
        b: string | null;
        c: string | null;
        d: string | null;
        box?: number[];
      }>;
      p3?: Array<{ a: string; b?: number[] }>;
    };

    const normalizeP1 = (v: string | null | undefined): string | null => {
      const up = (v || "").trim().toUpperCase();
      if (!up || up === "NULL" || up === "NONE") return null;
      if (up.includes("MULTI")) return "MULTI";
      const letters = Array.from(new Set(up.match(/[ABCD]/g) || []));
      if (letters.length === 0) return null;
      if (letters.length === 1) return letters[0];
      return letters.join(",");
    };

    const normalizeP2 = (
      v: string | null | undefined
    ): "D" | "S" | "MULTI" | null => {
      const up = (v || "").trim().toUpperCase();
      if (!up || up === "NULL" || up === "NONE") return null;
      if (up.includes("MULTI")) return "MULTI";
      const hasD =
        up.includes("D") ||
        up.includes("Đ") ||
        up.includes("ĐÚNG") ||
        up === "T";
      const hasS = up.includes("S") || up.includes("SAI") || up === "F";
      if (hasD && hasS) return "MULTI";
      if (hasD) return "D";
      if (hasS) return "S";
      return null;
    };

    const extraction: StudentExtraction = {
      studentName: parsed.n?.trim() || "Chưa rõ tên",
      examCode: parsed.c?.trim() || "",
      part1: Array.from({ length: 18 }, (_, i) => {
        const found = parsed.p1?.[i];
        return {
          answer: normalizeP1(found?.a),
          box: toBox(found?.b),
        };
      }),
      part2: Array.from({ length: 4 }, (_, i) => {
        const found = parsed.p2?.[i];
        return {
          a: normalizeP2(found?.a),
          b: normalizeP2(found?.b),
          c: normalizeP2(found?.c),
          d: normalizeP2(found?.d),
          box: toBox(found?.box),
        };
      }),
      part3: Array.from({ length: 6 }, (_, i) => {
        const found = parsed.p3?.[i];
        return {
          answer: (found?.a ?? "").trim(),
          box: toBox(found?.b),
        };
      }),
    };

    return NextResponse.json({ extraction, method: "gemini" });
  } catch (err) {
    console.error("Grade API error:", err);
    return NextResponse.json(
      { error: "Có lỗi xảy ra khi xử lý ảnh." },
      { status: 500 }
    );
  }
}
