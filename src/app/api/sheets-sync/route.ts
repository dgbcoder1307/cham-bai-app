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
  const spreadsheetUrl =
    req.nextUrl.searchParams.get("spreadsheetUrl")?.trim() || "";

  if (!baseUrl) {
    return NextResponse.json(
      { ok: false, error: "Chưa cấu hình Google Apps Script Webhook URL." },
      { status: 400 }
    );
  }

  const qs = new URLSearchParams();
  if (action) qs.set("action", action);
  if (spreadsheetUrl) qs.set("spreadsheetUrl", spreadsheetUrl);
  const qsStr = qs.toString();
  const targetUrl = qsStr
    ? `${baseUrl}${baseUrl.includes("?") ? "&" : "?"}${qsStr}`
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
      const lower = text.toLowerCase();
      let detail =
        "URL trả về không phải JSON hợp lệ (hãy kiểm tra lại URL Web App kết thúc bằng /exec).";
      if (res.status === 404) {
        detail =
          "URL không tồn tại (404). Hãy bấm nút Copy ngay dưới mục 'Web app -> URL' (kết thúc bằng /exec), không copy Deployment ID.";
      } else if (
        lower.includes("servicelogin") ||
        lower.includes("accounts.google.com") ||
        lower.includes("sign in")
      ) {
        detail =
          "Web App đang yêu cầu đăng nhập Google. Hãy vào Triển khai -> Quản lý các bản triển khai -> Chỉnh sửa -> chọn 'Ai cũng có quyền truy cập: Bất kỳ ai (Anyone)'.";
      } else if (
        lower.includes("permission") ||
        lower.includes("access") ||
        lower.includes("exception")
      ) {
        const msgMatch = text.match(/Exception:[^<\n]+/i);
        detail = msgMatch
          ? `Lỗi quyền trong Apps Script: ${msgMatch[0]}. Hãy đảm bảo tài khoản Google tạo Apps Script có quyền Chỉnh sửa (Editor) trên file Sheet Checker.`
          : "Tài khoản tạo Apps Script chưa có quyền Chỉnh sửa (Editor) trên file Sheet Checker, hoặc chưa bấm Cấp quyền khi Triển khai.";
      }
      return NextResponse.json(
        {
          ok: false,
          error: detail,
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
