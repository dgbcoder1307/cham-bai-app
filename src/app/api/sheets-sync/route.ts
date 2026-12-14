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
  const baseUrl =
    req.nextUrl.searchParams.get("webhookUrl")?.trim() ||
    getWebhookUrl(req);
  const action = req.nextUrl.searchParams.get("action")?.trim() || "";

  if (!baseUrl) {
    return NextResponse.json(
      { ok: false, error: "Chưa cấu hình Google Apps Script Webhook URL." },
      { status: 400 }
    );
  }

  const targetUrl = action
    ? `${baseUrl}${baseUrl.includes("?") ? "&" : "?"}action=${encodeURIComponent(action)}`
    : baseUrl;

  try {
    const res = await fetch(targetUrl, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(12000),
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
            "URL trả về không phải JSON hợp lệ (hãy kiểm tra lại quyền truy cập Web App là 'Bất kỳ ai').",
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
      action?: string;
      [key: string]: unknown;
    };

    const url = getWebhookUrl(req, body.webhookUrl);
    if (!url) {
      return NextResponse.json(
        { ok: false, error: "Chưa cấu hình Google Sheet Webhook URL." },
        { status: 400 }
      );
    }

    const forwardPayload = { ...body };
    delete forwardPayload.webhookUrl;

    if (!forwardPayload.action) {
      forwardPayload.studentName = body.studentName || "Chưa rõ tên";
      forwardPayload.className = body.className || "";
      forwardPayload.examDate = body.examDate || "";
      forwardPayload.columnName =
        body.columnName || body.examDate || "B-Checker";
      forwardPayload.score = body.score ?? 0;
      forwardPayload.part1Score = body.part1Score ?? 0;
      forwardPayload.part2Score = body.part2Score ?? 0;
      forwardPayload.part3Score = body.part3Score ?? 0;
      forwardPayload.examCode = body.examCode || "";
    }

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      redirect: "follow",
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify(forwardPayload),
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
