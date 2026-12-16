import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { AnswerKey, GradedPaper, GradingSession } from "@/types/exam";
import { SAMPLE_ANSWER_KEY } from "./grading";

const LS_ANSWER_KEYS = "chambai_answer_keys_v1";
const LS_PAPERS = "chambai_papers_v1";
const LS_SESSIONS = "chambai_sessions_v1";
const LS_SETTINGS = "chambai_settings_v1";

export const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export interface AppSettings {
  geminiApiKey: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  googleSheetWebhookUrl?: string;
  googleSheetUrl?: string;
  lastSheetColumn?: string;
  autoSyncSheet?: boolean;
}

export function getAppSettings(): AppSettings {
  const envUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const envAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

  if (typeof window === "undefined") {
    return {
      geminiApiKey: "",
      supabaseUrl: envUrl,
      supabaseAnonKey: envAnon,
      googleSheetWebhookUrl: "",
      googleSheetUrl: "",
      lastSheetColumn: "",
      autoSyncSheet: true,
    };
  }

  try {
    const raw = localStorage.getItem(LS_SETTINGS);
    const parsed = raw ? (JSON.parse(raw) as Partial<AppSettings>) : {};
    return {
      geminiApiKey: parsed.geminiApiKey || "",
      supabaseUrl: parsed.supabaseUrl || envUrl,
      supabaseAnonKey: parsed.supabaseAnonKey || envAnon,
      googleSheetWebhookUrl: parsed.googleSheetWebhookUrl || "",
      googleSheetUrl: parsed.googleSheetUrl || "",
      lastSheetColumn: parsed.lastSheetColumn || "",
      autoSyncSheet: parsed.autoSyncSheet ?? true,
    };
  } catch {
    return {
      geminiApiKey: "",
      supabaseUrl: envUrl,
      supabaseAnonKey: envAnon,
      googleSheetWebhookUrl: "",
      googleSheetUrl: "",
      lastSheetColumn: "",
      autoSyncSheet: true,
    };
  }
}

export function saveAppSettings(settings: AppSettings): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(LS_SETTINGS, JSON.stringify(settings));
}

export function getSupabaseClient(): SupabaseClient | null {
  const { supabaseUrl, supabaseAnonKey } = getAppSettings();
  if (!supabaseUrl || !supabaseAnonKey) return null;
  try {
    return createClient(supabaseUrl, supabaseAnonKey);
  } catch {
    return null;
  }
}

export function isCloudEnabled(): boolean {
  const { supabaseUrl, supabaseAnonKey } = getAppSettings();
  return Boolean(supabaseUrl && supabaseAnonKey);
}

export function getSyncMode(): "supabase" | "sheet" | "local" {
  const { supabaseUrl, supabaseAnonKey, googleSheetWebhookUrl } = getAppSettings();
  if (supabaseUrl && supabaseAnonKey) return "supabase";
  if (googleSheetWebhookUrl) return "sheet";
  return "local";
}

export function buildDeviceSyncUrl(origin: string): string {
  const s = getAppSettings();
  const json = JSON.stringify({
    g: s.geminiApiKey || undefined,
    u: s.supabaseUrl || undefined,
    k: s.supabaseAnonKey || undefined,
    w: s.googleSheetWebhookUrl || undefined,
    s: s.googleSheetUrl || undefined,
    c: s.lastSheetColumn || undefined,
    a: s.autoSyncSheet ?? true,
  });
  const b64 = btoa(unescape(encodeURIComponent(json)));
  return `${origin}/#sync=${encodeURIComponent(b64)}`;
}

export function applyDeviceSyncFromHash(): boolean {
  if (typeof window === "undefined") return false;
  const hash = window.location.hash || "";
  if (!hash.startsWith("#sync=")) return false;
  try {
    const b64 = decodeURIComponent(hash.slice(6));
    const parsed = JSON.parse(decodeURIComponent(escape(atob(b64)))) as {
      g?: string;
      u?: string;
      k?: string;
      w?: string;
      s?: string;
      c?: string;
      a?: boolean;
    };
    const cur = getAppSettings();
    saveAppSettings({
      geminiApiKey: parsed.g ?? cur.geminiApiKey,
      supabaseUrl: parsed.u ?? cur.supabaseUrl,
      supabaseAnonKey: parsed.k ?? cur.supabaseAnonKey,
      googleSheetWebhookUrl: parsed.w ?? cur.googleSheetWebhookUrl,
      googleSheetUrl: parsed.s ?? cur.googleSheetUrl,
      lastSheetColumn: parsed.c ?? cur.lastSheetColumn,
      autoSyncSheet: parsed.a ?? cur.autoSyncSheet,
    });
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    return true;
  } catch {
    return false;
  }
}

export async function syncSharedSettingsWithSupabase(push = false): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) return;
  try {
    const cur = getAppSettings();
    if (push) {
      await sb.from("app_config").upsert({
        key: "shared_settings",
        value: {
          googleSheetWebhookUrl: cur.googleSheetWebhookUrl || "",
          googleSheetUrl: cur.googleSheetUrl || "",
          lastSheetColumn: cur.lastSheetColumn || "",
          autoSyncSheet: cur.autoSyncSheet ?? true,
        },
        updated_at: new Date().toISOString(),
      });
    } else {
      const { data } = await sb
        .from("app_config")
        .select("value")
        .eq("key", "shared_settings")
        .maybeSingle();
      const val = data?.value as
        | {
            googleSheetWebhookUrl?: string;
            googleSheetUrl?: string;
            lastSheetColumn?: string;
            autoSyncSheet?: boolean;
          }
        | undefined;
      if (val && (val.googleSheetWebhookUrl || val.googleSheetUrl)) {
        saveAppSettings({
          ...cur,
          googleSheetWebhookUrl:
            cur.googleSheetWebhookUrl || val.googleSheetWebhookUrl || "",
          googleSheetUrl: cur.googleSheetUrl || val.googleSheetUrl || "",
          lastSheetColumn: cur.lastSheetColumn || val.lastSheetColumn || "",
          autoSyncSheet: val.autoSyncSheet ?? cur.autoSyncSheet,
        });
      }
    }
  } catch {
    // Bảng app_config chưa tạo -> bỏ qua êm
  }
}

async function sheetSyncLoadAll(): Promise<{
  keys: AnswerKey[];
  papers: GradedPaper[];
} | null> {
  const webhookUrl = getAppSettings().googleSheetWebhookUrl?.trim();
  if (!webhookUrl) return null;
  try {
    const res = await fetch(
      `/api/sheets-sync?webhookUrl=${encodeURIComponent(webhookUrl)}&action=loadSync`,
      { method: "GET" }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      keys?: AnswerKey[];
      papers?: GradedPaper[];
    };
    if (!data.ok) return null;
    return { keys: data.keys || [], papers: data.papers || [] };
  } catch {
    return null;
  }
}

async function sheetSyncUpsert(
  type: "key" | "paper",
  id: string,
  payload: unknown
): Promise<void> {
  const webhookUrl = getAppSettings().googleSheetWebhookUrl?.trim();
  if (!webhookUrl) return;
  try {
    await fetch("/api/sheets-sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        webhookUrl,
        action: "upsertSync",
        type,
        id,
        payload,
      }),
    });
  } catch {
    // ignore
  }
}

async function sheetSyncDelete(type: "key" | "paper", id: string): Promise<void> {
  const webhookUrl = getAppSettings().googleSheetWebhookUrl?.trim();
  if (!webhookUrl) return;
  try {
    await fetch("/api/sheets-sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        webhookUrl,
        action: "deleteSync",
        type,
        id,
      }),
    });
  } catch {
    // ignore
  }
}

// --- Answer Keys ---
export async function loadAnswerKeys(): Promise<AnswerKey[]> {
  const sb = getSupabaseClient();
  if (sb) {
    try {
      const { data, error } = await sb
        .from("answer_keys")
        .select("*")
        .order("created_at", { ascending: false });

      if (!error && data) {
        if (data.length === 0) {
          return [SAMPLE_ANSWER_KEY];
        }
        return data.map((row) => ({
          id: row.id,
          name: row.name,
          examCode: row.exam_code || "",
          part1: row.part1,
          part2: row.part2,
          part3: row.part3,
          createdAt: row.created_at,
        }));
      }
    } catch (e) {
      console.warn("Supabase loadAnswerKeys fallback to local:", e);
    }
  }

  if (typeof window === "undefined") return [SAMPLE_ANSWER_KEY];

  // Fallback đồng bộ qua Google Sheet nếu chưa cấu hình Supabase
  const sheetData = await sheetSyncLoadAll();
  if (sheetData && sheetData.keys.length > 0) {
    try {
      localStorage.setItem(LS_ANSWER_KEYS, JSON.stringify(sheetData.keys));
    } catch {
      // ignore
    }
    return sheetData.keys;
  }

  try {
    const raw = localStorage.getItem(LS_ANSWER_KEYS);
    if (!raw) {
      localStorage.setItem(LS_ANSWER_KEYS, JSON.stringify([SAMPLE_ANSWER_KEY]));
      return [SAMPLE_ANSWER_KEY];
    }
    const parsed = JSON.parse(raw) as AnswerKey[];
    return parsed.length > 0 ? parsed : [SAMPLE_ANSWER_KEY];
  } catch {
    return [SAMPLE_ANSWER_KEY];
  }
}

export async function saveAnswerKey(key: AnswerKey): Promise<void> {
  // Always save locally as cache
  if (typeof window !== "undefined") {
    const current = await loadLocalAnswerKeys();
    const idx = current.findIndex((k) => k.id === key.id);
    if (idx >= 0) current[idx] = key;
    else current.unshift(key);
    localStorage.setItem(LS_ANSWER_KEYS, JSON.stringify(current));
  }

  const sb = getSupabaseClient();
  if (sb) {
    const { error } = await sb.from("answer_keys").upsert({
      id: key.id,
      name: key.name,
      exam_code: key.examCode,
      part1: key.part1,
      part2: key.part2,
      part3: key.part3,
      created_at: key.createdAt,
    });
    if (error) console.error("Supabase saveAnswerKey error:", error);
  } else {
    await sheetSyncUpsert("key", key.id, key);
  }
}

export async function deleteAnswerKey(id: string): Promise<void> {
  if (typeof window !== "undefined") {
    const current = await loadLocalAnswerKeys();
    localStorage.setItem(
      LS_ANSWER_KEYS,
      JSON.stringify(current.filter((k) => k.id !== id))
    );
  }
  const sb = getSupabaseClient();
  if (sb) {
    await sb.from("answer_keys").delete().eq("id", id);
  } else {
    await sheetSyncDelete("key", id);
  }
}

async function loadLocalAnswerKeys(): Promise<AnswerKey[]> {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(LS_ANSWER_KEYS);
    return raw ? (JSON.parse(raw) as AnswerKey[]) : [];
  } catch {
    return [];
  }
}

// --- Graded Papers (7-Day Auto-Delete) ---
export function getRemainingDays(expiresAt: string): number {
  const diff = new Date(expiresAt).getTime() - Date.now();
  return Math.max(0, Math.ceil(diff / (24 * 60 * 60 * 1000)));
}

export function isExpired(expiresAt: string): boolean {
  return new Date(expiresAt).getTime() <= Date.now();
}

export async function loadGradedPapers(): Promise<GradedPaper[]> {
  const nowIso = new Date().toISOString();
  const sb = getSupabaseClient();

  if (sb) {
    try {
      // Tự động dọn các bài đã quá hạn 7 ngày trên Cloud
      await sb.from("graded_papers").delete().lt("expires_at", nowIso);

      const { data, error } = await sb
        .from("graded_papers")
        .select("*")
        .gte("expires_at", nowIso)
        .order("created_at", { ascending: false });

      if (!error && data) {
        return data.map((row) => ({
          id: row.id,
          sessionId: row.session_id,
          className: row.class_name,
          date: row.exam_date,
          answerKeyId: row.answer_key_id,
          answerKeyName: row.answer_key_name,
          studentName: row.student_name,
          examCode: row.exam_code || "",
          imageDataUrl: row.image_url,
          originalImageDataUrl: row.original_image_url || undefined,
          sheetColumn: row.sheet_column || undefined,
          sheetSyncStatus: row.sheet_sync_status || undefined,
          sheetSyncMessage: row.sheet_sync_message || undefined,
          extraction: row.extraction,
          grade: row.grade,
          createdAt: row.created_at,
          expiresAt: row.expires_at,
        }));
      }
    } catch (e) {
      console.warn("Supabase loadGradedPapers fallback to local:", e);
    }
  }

  if (typeof window === "undefined") return [];
  const localList = await loadLocalPapersIDB();

  // Nếu có Google Sheet Sync (mà chưa bật Supabase): gộp bài từ Sheet để PC & điện thoại thấy chung kết quả
  const sheetData = await sheetSyncLoadAll();
  if (sheetData && sheetData.papers.length > 0) {
    const byId = new Map<string, GradedPaper>();
    for (const p of localList) byId.set(p.id, p);
    for (const sp of sheetData.papers) {
      if (isExpired(sp.expiresAt)) continue;
      const existing = byId.get(sp.id);
      if (existing) {
        byId.set(sp.id, {
          ...sp,
          imageDataUrl: existing.imageDataUrl || sp.imageDataUrl,
          originalImageDataUrl:
            existing.originalImageDataUrl || sp.originalImageDataUrl,
        });
      } else {
        byId.set(sp.id, sp);
      }
    }
    return Array.from(byId.values()).sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  return localList;
}

async function uploadDataUrlToSupabase(
  sb: SupabaseClient,
  dataUrl: string,
  filePath: string
): Promise<string | null> {
  if (!dataUrl.startsWith("data:image/")) return null;
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  const { error } = await sb.storage.from("exam-sheets").upload(filePath, blob, {
    contentType: "image/jpeg",
    upsert: true,
  });
  if (error) return null;
  const { data } = sb.storage.from("exam-sheets").getPublicUrl(filePath);
  return data?.publicUrl || null;
}

export async function saveGradedPaper(paper: GradedPaper): Promise<void> {
  const sb = getSupabaseClient();
  let finalImageUrl = paper.imageDataUrl;
  let finalOrigUrl = paper.originalImageDataUrl;

  if (sb) {
    try {
      const safeClass = paper.className.replace(/[^a-zA-Z0-9_-]/g, "_");
      const uploadedImg = await uploadDataUrlToSupabase(
        sb,
        paper.imageDataUrl,
        `${safeClass}/${paper.date}/${paper.id}.jpg`
      );
      if (uploadedImg) finalImageUrl = uploadedImg;

      if (paper.originalImageDataUrl) {
        const uploadedOrig = await uploadDataUrlToSupabase(
          sb,
          paper.originalImageDataUrl,
          `${safeClass}/${paper.date}/orig_${paper.id}.jpg`
        );
        if (uploadedOrig) finalOrigUrl = uploadedOrig;
      }

      const fullPayload = {
        id: paper.id,
        session_id: paper.sessionId,
        class_name: paper.className,
        exam_date: paper.date,
        answer_key_id: paper.answerKeyId,
        answer_key_name: paper.answerKeyName,
        student_name: paper.studentName,
        exam_code: paper.examCode,
        image_url: finalImageUrl,
        original_image_url: finalOrigUrl || null,
        sheet_column: paper.sheetColumn || null,
        sheet_sync_status: paper.sheetSyncStatus || null,
        sheet_sync_message: paper.sheetSyncMessage || null,
        extraction: paper.extraction,
        grade: paper.grade,
        created_at: paper.createdAt,
        expires_at: paper.expiresAt,
      };

      const { error } = await sb.from("graded_papers").upsert(fullPayload);
      if (!error) return;

      // Fallback nếu schema Supabase chưa chạy bản cập nhật cột mới
      const { error: fallbackErr } = await sb.from("graded_papers").upsert({
        id: paper.id,
        session_id: paper.sessionId,
        class_name: paper.className,
        exam_date: paper.date,
        answer_key_id: paper.answerKeyId,
        answer_key_name: paper.answerKeyName,
        student_name: paper.studentName,
        exam_code: paper.examCode,
        image_url: finalImageUrl,
        extraction: paper.extraction,
        grade: paper.grade,
        created_at: paper.createdAt,
        expires_at: paper.expiresAt,
      });
      if (!fallbackErr) return;
      console.error("Supabase saveGradedPaper error:", fallbackErr);
    } catch (e) {
      console.error("Supabase save error:", e);
    }
  } else {
    // Lưu bản nhẹ lên tab B-Checker Sync của Google Sheet (không đẩy base64 để tránh quá giới hạn 50k ký tự/ô)
    const lightPaper: GradedPaper = {
      ...paper,
      imageDataUrl: paper.imageDataUrl.startsWith("http")
        ? paper.imageDataUrl
        : "",
      originalImageDataUrl: paper.originalImageDataUrl?.startsWith("http")
        ? paper.originalImageDataUrl
        : undefined,
    };
    await sheetSyncUpsert("paper", paper.id, lightPaper);
  }

  // Fallback IndexedDB (không bị giới hạn 5MB như localStorage trên điện thoại)
  if (typeof window !== "undefined") {
    const updatedPaper = {
      ...paper,
      imageDataUrl: finalImageUrl,
      originalImageDataUrl: finalOrigUrl,
    };
    await saveLocalPaperIDB(updatedPaper);
  }
}

export async function deleteGradedPaper(id: string): Promise<void> {
  const sb = getSupabaseClient();
  if (sb) {
    await sb.from("graded_papers").delete().eq("id", id);
  } else {
    await sheetSyncDelete("paper", id);
  }
  if (typeof window !== "undefined") {
    await deleteLocalPaperIDB(id);
    try {
      const raw = localStorage.getItem(LS_PAPERS);
      if (raw) {
        const list = JSON.parse(raw) as GradedPaper[];
        localStorage.setItem(
          LS_PAPERS,
          JSON.stringify(list.filter((p) => p.id !== id))
        );
      }
    } catch {
      // ignore
    }
  }
}

// --- IndexedDB Helper cho điện thoại (lưu hàng trăm ảnh bài thi trong 7 ngày) ---
const IDB_NAME = "chambai_local_db";
const IDB_STORE = "graded_papers";

function openPapersDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function loadLocalPapersIDB(): Promise<GradedPaper[]> {
  // Di chuyển dữ liệu cũ từ localStorage sang IndexedDB nếu có
  try {
    const legacyRaw = localStorage.getItem(LS_PAPERS);
    if (legacyRaw) {
      const legacyList = JSON.parse(legacyRaw) as GradedPaper[];
      for (const p of legacyList) {
        if (!isExpired(p.expiresAt)) {
          await saveLocalPaperIDB(p);
        }
      }
      localStorage.removeItem(LS_PAPERS);
    }
  } catch {
    // ignore
  }

  const db = await openPapersDB();
  if (!db) return [];

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const store = tx.objectStore(IDB_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const all = (req.result as GradedPaper[]) || [];
        const valid: GradedPaper[] = [];
        for (const p of all) {
          if (isExpired(p.expiresAt)) {
            store.delete(p.id);
          } else {
            valid.push(p);
          }
        }
        valid.sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
        resolve(valid);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function saveLocalPaperIDB(paper: GradedPaper): Promise<void> {
  const db = await openPapersDB();
  if (!db) {
    // Fallback cuối cùng nếu trình duyệt tắt IndexedDB
    try {
      const raw = localStorage.getItem(LS_PAPERS);
      const list = raw ? (JSON.parse(raw) as GradedPaper[]) : [];
      const valid = list.filter((p) => !isExpired(p.expiresAt));
      const idx = valid.findIndex((p) => p.id === paper.id);
      if (idx >= 0) valid[idx] = paper;
      else valid.unshift(paper);
      localStorage.setItem(LS_PAPERS, JSON.stringify(valid));
    } catch {
      // ignore
    }
    return;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(paper);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function deleteLocalPaperIDB(id: string): Promise<void> {
  const db = await openPapersDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

// --- Sessions History (Recent classes) ---
export function getRecentSessions(): GradingSession[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(LS_SESSIONS);
    return raw ? (JSON.parse(raw) as GradingSession[]) : [];
  } catch {
    return [];
  }
}

export function saveRecentSession(session: GradingSession): void {
  if (typeof window === "undefined") return;
  const list = getRecentSessions().filter(
    (s) => !(s.className === session.className && s.date === session.date)
  );
  list.unshift(session);
  localStorage.setItem(LS_SESSIONS, JSON.stringify(list.slice(0, 15)));
}

// --- Image Compression for Mobile (nhẹ RAM trên iOS/Android) ---
export async function compressImageFile(
  file: File,
  maxWidth = 1400,
  quality = 0.85
): Promise<string> {
  // Dùng createImageBitmap nếu hỗ trợ (tự xoay đúng hướng EXIF từ camera điện thoại)
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: "from-image",
      });
      const scale = Math.min(1, maxWidth / bitmap.width);
      const w = Math.round(bitmap.width * scale);
      const h = Math.round(bitmap.height * scale);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0, w, h);
        bitmap.close();
        return canvas.toDataURL("image/jpeg", quality);
      }
      bitmap.close();
    } catch {
      // Fallback sang ObjectURL + Image
    }
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, maxWidth / img.width);
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas not supported"));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", quality));
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Không đọc được file ảnh này."));
    };
    img.src = objectUrl;
  });
}

export async function compressImageDataUrl(
  dataUrl: string,
  maxWidth = 1400,
  quality = 0.82
): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxWidth / img.width);
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}
