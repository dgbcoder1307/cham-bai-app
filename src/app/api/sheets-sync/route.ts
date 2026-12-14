import { NextRequest, NextResponse } from "next/server";

function getWebhookUrl(req: NextRequest, bodyUrl?: string): string {
  return (
    bodyUrl?.trim() ||
    req.headers.get("x-sheet-webhook")?.trim() ||
    process.env.GOOGLE_SHEET_WEBHOOK_URL?.trim() ||
    ""
  );
}

export async function GET(req: NextRequest) {
  const url =
    req.nextUrl.searchParams.get("webhookUrl")?.trim() ||
    getWebhookUrl(req);

  if (!url) {
    return NextResponse.json(
      { ok: false, error: "Chưa cấu hình Google Apps Script Webhook URL." },
      { status: 400 }
    );
  }

  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(10000),
    });
    const text = await res.text();
    try {
      const json = JSON.parse(text);
      return NextResponse.json(json, { status: res.ok ? 200 : 502 });
    } catch {
      return NextResponse.json(
        {
          ok: false,
          error:
            "URL trả về không phải JSON hợp lệ (hãy kiểm tra lại quyền truy cập Web App là 'Ai cũng có quyền').",
        },
        { status: 502 }
      );
    }
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error ? err.message : "Không thể kết nối Google Sheet.",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      webhookUrl?: string;
      studentName?: string;
      className?: string;
      examDate?: string;
      columnName?: string;
      score?: number;
      part1Score?: number;
      part2Score?: number;
      part3Score?: number;
      examCode?: string;
    };

    const url = getWebhookUrl(req, body.webhookUrl);
    if (!url) {
      return NextResponse.json(
        { ok: false, error: "Chưa cấu hình Google Sheet Webhook URL." },
        { status: 400 }
      );
    }

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      redirect: "follow",
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({
        studentName: body.studentName || "Chưa rõ tên",
        className: body.className || "",
        examDate: body.examDate || "",
        columnName: body.columnName || body.examDate || "B-Checker",
        score: body.score ?? 0,
        part1Score: body.part1Score ?? 0,
        part2Score: body.part2Score ?? 0,
        part3Score: body.part3Score ?? 0,
        examCode: body.examCode || "",
      }),
    });

    const text = await res.text();
    try {
      const json = JSON.parse(text);
      return NextResponse.json(json, { status: res.ok ? 200 : 502 });
    } catch {
      return NextResponse.json(
        {
          ok: false,
          error: "Phản hồi từ Google Apps Script không hợp lệ.",
        },
        { status: 502 }
      );
    }
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error ? err.message : "Lỗi đồng bộ Google Sheet.",
      },
      { status: 500 }
    );
  }
}
