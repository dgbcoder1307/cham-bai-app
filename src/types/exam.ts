export type Part1Choice = "A" | "B" | "C" | "D";
export type Part1StudentAnswer = Part1Choice | "MULTI" | string | null;
export type Part2Choice = "D" | "S"; // Đúng / Sai
export type Part2StudentAnswer = Part2Choice | "MULTI" | null;
export type Part2SubKey = "a" | "b" | "c" | "d";

export interface Part2Answer {
  a: Part2Choice | null;
  b: Part2Choice | null;
  c: Part2Choice | null;
  d: Part2Choice | null;
}

export interface AnswerKey {
  id: string;
  name: string; // VD: "Toán 12 - GK1"
  examCode: string; // VD: "111"
  part1: (Part1Choice | null)[]; // 18 câu
  part2: Part2Answer[]; // 4 câu
  part3: string[]; // 6 câu
  createdAt: string;
}

export interface BoundingBox {
  // Normalized 0..1000 [ymin, xmin, ymax, xmax]
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
}

export interface BubbleDot {
  // Normalized 0..1000 (cx, r theo chiều rộng ảnh; cy theo chiều cao ảnh)
  cx: number;
  cy: number;
  r: number;
}

export interface StudentExtraction {
  studentName: string;
  examCode: string;
  part1: {
    answer: Part1StudentAnswer;
    box?: BoundingBox;
  }[];
  part2: {
    a: Part2StudentAnswer;
    b: Part2StudentAnswer;
    c: Part2StudentAnswer;
    d: Part2StudentAnswer;
    box?: BoundingBox;
    subBoxes?: Partial<Record<Part2SubKey, BoundingBox>>;
    subDots?: Partial<Record<Part2SubKey, BubbleDot>>;
  }[];
  part3: {
    answer: string;
    box?: BoundingBox;
  }[];
}

export interface GradedPart1Item {
  question: number; // 1..18
  student: Part1StudentAnswer;
  correct: Part1Choice | null;
  isCorrect: boolean;
  score: number;
  box?: BoundingBox;
}

export interface GradedPart2SubItem {
  sub: Part2SubKey;
  student: Part2StudentAnswer;
  correct: Part2Choice | null;
  isCorrect: boolean;
  box?: BoundingBox;
  dot?: BubbleDot;
}

export interface GradedPart2Item {
  question: number; // 1..4
  items: GradedPart2SubItem[];
  correctCount: number;
  score: number;
  box?: BoundingBox;
}

export interface GradedPart3Item {
  question: number; // 1..6
  student: string;
  correct: string;
  isCorrect: boolean;
  score: number;
  box?: BoundingBox;
}

export interface GradeResult {
  totalScore: number;
  part1Score: number;
  part2Score: number;
  part3Score: number;
  part1: GradedPart1Item[];
  part2: GradedPart2Item[];
  part3: GradedPart3Item[];
}

export interface GradingSession {
  id: string;
  className: string;
  date: string; // YYYY-MM-DD
  answerKeyId: string;
  sheetColumn?: string; // Cột điểm trên Google Sheet (VD: "CKI - S2")
  createdAt: string;
}

export interface GradedPaper {
  id: string;
  sessionId: string;
  className: string;
  date: string;
  answerKeyId: string;
  answerKeyName: string;
  studentName: string;
  examCode: string;
  imageDataUrl: string; // Annotated image URL/dataUrl
  originalImageDataUrl?: string; // Clean original photo for side-by-side comparison
  extraction: StudentExtraction;
  grade: GradeResult;
  sheetColumn?: string;
  sheetSyncStatus?: "synced" | "unmatched" | "error";
  sheetSyncMessage?: string;
  createdAt: string;
  expiresAt: string; // createdAt + 7 days
}
