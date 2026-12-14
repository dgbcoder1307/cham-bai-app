import { GradedPaper } from "@/types/exam";
import { getAppSettings } from "./storage";

export interface SheetColumnInfo {
  colIndex: number;
  name: string;
}

export interface SheetStudentInfo {
  row: number;
  className: string;
  fullName: string;
  school?: string;
}

export interface SheetStructureResponse {
  ok: boolean;
  spreadsheetTitle?: string;
  sheetName?: string;
  columns?: SheetColumnInfo[];
  students?: SheetStudentInfo[];
  error?: string;
}

export interface SheetSyncResult {
  status: "synced" | "unmatched" | "error";
  message: string;
  matchedName?: string;
}

export async function fetchSheetStructure(
  webhookUrl?: string
): Promise<SheetStructureResponse> {
  const url = webhookUrl?.trim() || getAppSettings().googleSheetWebhookUrl?.trim() || "";
  if (!url) {
    return { ok: false, error: "Chưa nhập Webhook URL." };
  }
  const res = await fetch(
    `/api/sheets-sync?webhookUrl=${encodeURIComponent(url)}`,
    { method: "GET" }
  );
  return (await res.json()) as SheetStructureResponse;
}

export async function syncPaperToSheet(
  paper: GradedPaper,
  columnOverride?: string
): Promise<SheetSyncResult> {
  const settings = getAppSettings();
  const webhookUrl = settings.googleSheetWebhookUrl?.trim() || "";
  if (!webhookUrl) {
    return {
      status: "error",
      message: "Chưa cấu hình Google Sheet Webhook URL trong Cài đặt.",
    };
  }

  const columnName =
    columnOverride?.trim() ||
    paper.sheetColumn?.trim() ||
    paper.answerKeyName ||
    paper.date;

  try {
    const res = await fetch("/api/sheets-sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        webhookUrl,
        studentName: paper.studentName,
        className: paper.className,
        examDate: paper.date,
        columnName,
        score: paper.grade.totalScore,
        part1Score: paper.grade.part1Score,
        part2Score: paper.grade.part2Score,
        part3Score: paper.grade.part3Score,
        examCode: paper.examCode,
      }),
    });

    const data = (await res.json()) as {
      ok?: boolean;
      matched?: boolean;
      matchedName?: string;
      columnName?: string;
      message?: string;
      error?: string;
    };

    if (!res.ok || !data.ok) {
      return {
        status: "error",
        message: data.error || "Không thể ghi điểm lên Google Sheet.",
      };
    }

    if (data.matched) {
      return {
        status: "synced",
        matchedName: data.matchedName,
        message: `Đã ghi ${data.matchedName || paper.studentName} vào cột "${data.columnName || columnName}"`,
      };
    }

    return {
      status: "unmatched",
      message:
        data.message ||
        `Chưa khớp tên "${paper.studentName}" trên Sheet (đã lưu vào B-Checker Log).`,
    };
  } catch (err) {
    return {
      status: "error",
      message:
        err instanceof Error ? err.message : "Lỗi kết nối khi đẩy điểm lên Sheet.",
    };
  }
}
