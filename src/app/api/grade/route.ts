import { NextRequest, NextResponse } from "next/server";
import { StudentExtraction } from "@/types/exam";

const GEMINI_SYSTEM_PROMPT = `Bạn là hệ thống nhận diện phiếu trả lời trắc nghiệm chuẩn THPT 2025 của Việt Nam (PHIẾU TRẢ LỜI TRẮC NGHIỆM).
Hãy đọc thật chính xác các ô đã tô đen/tô chì trên ảnh và trả về JSON theo đúng cấu trúc yêu cầu.

Quy tắc đọc từng phần:
1. "studentName": Đọc chữ viết tay ở mục "4. Họ và tên thí sinh". Nếu không rõ, ghi "Chưa rõ tên".
2. "examCode": Đọc 3 cột số ở mục "8. Mã đề thi" (từ trái sang phải, các hàng 0-9).
3. "part1": Đọc PHẦN I từ Câu 1 đến Câu 18 (Cột 1 là câu 1-10, Cột 2 là câu 11-18). Mỗi câu có 4 ô A, B, C, D.
   - Chỉ chọn ô được tô đậm nhất. Nếu bỏ trống hoặc tô 2 ô mờ không phân biệt được, trả null.
   - "box": Tọa độ chuẩn hóa [ymin, xmin, ymax, xmax] (từ 0 đến 1000) bao quanh hàng của câu đó (từ số thứ tự câu đến hết ô D).
4. "part2": Đọc PHẦN II từ Câu 1 đến Câu 4 (Khối 1 gồm Câu 1, Câu 2; Khối 2 gồm Câu 3, Câu 4).
   - Mỗi câu có 4 ý a, b, c, d. Mỗi ý có 2 ô: "Đúng" (trả về "D") và "Sai" (trả về "S").
   - Trả về "subBoxes" chứa tọa độ [ymin, xmin, ymax, xmax] (0-1000) cho từng ý a, b, c, d và "box" cho toàn bộ câu đó.
5. "part3": Đọc PHẦN III từ Câu 1 đến Câu 6 (6 cột lớn từ trái sang phải).
   - Mỗi câu có 4 cột ô tròn từ trái sang phải (tương ứng tối đa 4 ký tự). Hãy kiểm tra lần lượt từng cột con 1, 2, 3, 4 từ trên xuống dưới xem có ô nào tô chì đậm không:
     + Hàng "-" là dấu âm "-"
     + Hàng "," là dấu phẩy ","
     + Hàng "0" đến "9" là chữ số tương ứng.
   - Chú ý không bỏ sót chữ số ở cột đầu tiên (ví dụ "14", "12,2", "4,25", "-0,6"). Nếu cột nào không tô thì bỏ qua. Nếu cả 4 cột trống, trả chuỗi rỗng "".
   - "box": Tọa độ [ymin, xmin, ymax, xmax] (0-1000) bao quanh vùng các ô đã tô (hoặc toàn cột câu đó).

Chỉ trả về JSON hợp lệ đúng schema, không giải thích thêm.`;

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    studentName: { type: "STRING" },
    examCode: { type: "STRING" },
    part1: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          question: { type: "INTEGER" },
          answer: { type: "STRING", nullable: true },
          box: {
            type: "OBJECT",
            properties: {
              ymin: { type: "INTEGER" },
              xmin: { type: "INTEGER" },
              ymax: { type: "INTEGER" },
              xmax: { type: "INTEGER" },
            },
            required: ["ymin", "xmin", "ymax", "xmax"],
          },
        },
        required: ["question", "answer", "box"],
      },
    },
    part2: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          question: { type: "INTEGER" },
          a: { type: "STRING", nullable: true },
          b: { type: "STRING", nullable: true },
          c: { type: "STRING", nullable: true },
          d: { type: "STRING", nullable: true },
          box: {
            type: "OBJECT",
            properties: {
              ymin: { type: "INTEGER" },
              xmin: { type: "INTEGER" },
              ymax: { type: "INTEGER" },
              xmax: { type: "INTEGER" },
            },
            required: ["ymin", "xmin", "ymax", "xmax"],
          },
          subBoxes: {
            type: "OBJECT",
            properties: {
              a: {
                type: "OBJECT",
                properties: {
                  ymin: { type: "INTEGER" },
                  xmin: { type: "INTEGER" },
                  ymax: { type: "INTEGER" },
                  xmax: { type: "INTEGER" },
                },
              },
              b: {
                type: "OBJECT",
                properties: {
                  ymin: { type: "INTEGER" },
                  xmin: { type: "INTEGER" },
                  ymax: { type: "INTEGER" },
                  xmax: { type: "INTEGER" },
                },
              },
              c: {
                type: "OBJECT",
                properties: {
                  ymin: { type: "INTEGER" },
                  xmin: { type: "INTEGER" },
                  ymax: { type: "INTEGER" },
                  xmax: { type: "INTEGER" },
                },
              },
              d: {
                type: "OBJECT",
                properties: {
                  ymin: { type: "INTEGER" },
                  xmin: { type: "INTEGER" },
                  ymax: { type: "INTEGER" },
                  xmax: { type: "INTEGER" },
                },
              },
            },
          },
        },
        required: ["question", "a", "b", "c", "d", "box"],
      },
    },
    part3: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          question: { type: "INTEGER" },
          answer: { type: "STRING" },
          box: {
            type: "OBJECT",
            properties: {
              ymin: { type: "INTEGER" },
              xmin: { type: "INTEGER" },
              ymax: { type: "INTEGER" },
              xmax: { type: "INTEGER" },
            },
            required: ["ymin", "xmin", "ymax", "xmax"],
          },
        },
        required: ["question", "answer", "box"],
      },
    },
  },
  required: ["studentName", "examCode", "part1", "part2", "part3"],
};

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

    const cleanBase64 = imageBase64.replace(/^data:image\/\w+;base64,/, "");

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
            parts: [{ text: GEMINI_SYSTEM_PROMPT }],
          },
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: "Hãy đọc thật chính xác toàn bộ phiếu trả lời trắc nghiệm trong ảnh (Họ tên, Mã đề, Phần I câu 1-18, Phần II câu 1-4, Phần III câu 1-6) cùng tọa độ các câu.",
                },
                {
                  inlineData: {
                    mimeType,
                    data: cleanBase64,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: "application/json",
            responseSchema: RESPONSE_SCHEMA,
            ...(useThinkingBudget
              ? { thinkingConfig: { thinkingBudget: 512 } }
              : {}),
          },
        }),
      });
    };

    let response = await callGeminiModel("gemini-3-flash-preview", true);
    if (response.status === 404 || response.status === 400) {
      response = await callGeminiModel("gemini-3.5-flash-lite", false);
    }

    if (!response.ok) {
      const errText = await response.text();
      return NextResponse.json(
        {
          error: "GEMINI_ERROR",
          message: `Lỗi từ Gemini API (${response.status}): ${errText.slice(0, 300)}`,
        },
        { status: response.status }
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
      studentName?: string;
      examCode?: string;
      part1?: Array<{ question: number; answer: string | null; box?: { ymin: number; xmin: number; ymax: number; xmax: number } }>;
      part2?: Array<{
        question: number;
        a: string | null;
        b: string | null;
        c: string | null;
        d: string | null;
        box?: { ymin: number; xmin: number; ymax: number; xmax: number };
        subBoxes?: Record<string, { ymin: number; xmin: number; ymax: number; xmax: number }>;
      }>;
      part3?: Array<{ question: number; answer: string; box?: { ymin: number; xmin: number; ymax: number; xmax: number } }>;
    };

    const normalizeP1 = (v: string | null | undefined) => {
      const up = (v || "").trim().toUpperCase();
      return up === "A" || up === "B" || up === "C" || up === "D" ? up : null;
    };

    const normalizeP2 = (v: string | null | undefined) => {
      const up = (v || "").trim().toUpperCase();
      if (up === "D" || up === "Đ" || up === "ĐÚNG" || up === "T") return "D";
      if (up === "S" || up === "SAI" || up === "F") return "S";
      return null;
    };

    const extraction: StudentExtraction = {
      studentName: parsed.studentName?.trim() || "Chưa rõ tên",
      examCode: parsed.examCode?.trim() || "",
      part1: Array.from({ length: 18 }, (_, i) => {
        const found = parsed.part1?.find((q) => q.question === i + 1) ?? parsed.part1?.[i];
        return {
          answer: normalizeP1(found?.answer),
          box: found?.box,
        };
      }),
      part2: Array.from({ length: 4 }, (_, i) => {
        const found = parsed.part2?.find((q) => q.question === i + 1) ?? parsed.part2?.[i];
        return {
          a: normalizeP2(found?.a),
          b: normalizeP2(found?.b),
          c: normalizeP2(found?.c),
          d: normalizeP2(found?.d),
          box: found?.box,
          subBoxes: found?.subBoxes,
        };
      }),
      part3: Array.from({ length: 6 }, (_, i) => {
        const found = parsed.part3?.find((q) => q.question === i + 1) ?? parsed.part3?.[i];
        return {
          answer: (found?.answer ?? "").trim(),
          box: found?.box,
        };
      }),
    };

    return NextResponse.json({ extraction });
  } catch (err) {
    console.error("Grade API error:", err);
    return NextResponse.json(
      { error: "Có lỗi xảy ra khi xử lý ảnh." },
      { status: 500 }
    );
  }
}
