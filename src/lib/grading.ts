import {
  AnswerKey,
  GradeResult,
  GradedPart1Item,
  GradedPart2Item,
  GradedPart2SubItem,
  GradedPart3Item,
  Part2SubKey,
  StudentExtraction,
} from "@/types/exam";

export const PART1_COUNT = 18;
export const PART1_POINT_PER_Q = 0.25;

export const PART2_COUNT = 4;
export const PART2_SUBS: Part2SubKey[] = ["a", "b", "c", "d"];

export const PART3_COUNT = 6;
export const PART3_POINT_PER_Q = 0.25;

export function getPart2ScoreByCorrectCount(correctCount: number): number {
  switch (correctCount) {
    case 1:
      return 0.1;
    case 2:
      return 0.25;
    case 3:
      return 0.5;
    case 4:
      return 1.0;
    default:
      return 0;
  }
}

export function normalizeShortAnswer(val: string | null | undefined): string {
  if (!val) return "";
  return val
    .trim()
    .replace(/\s+/g, "")
    .replace(/\./g, ",") // Chuẩn hóa dấu chấm thành dấu phẩy như phiếu Bộ GD
    .replace(/^0+(?=\d)/, ""); // Bỏ số 0 vô nghĩa ở đầu số nguyên
}

export function isSinglePart1Choice(val: string | null | undefined): boolean {
  return val === "A" || val === "B" || val === "C" || val === "D";
}

export function isSinglePart2Choice(val: string | null | undefined): boolean {
  return val === "D" || val === "S";
}

export function gradeStudentExam(
  extraction: StudentExtraction,
  answerKey: AnswerKey
): GradeResult {
  // Phần I: 18 câu, mỗi câu 0.25đ (Bỏ trống hoặc tô >= 2 đáp án => SAI)
  const part1: GradedPart1Item[] = Array.from({ length: PART1_COUNT }, (_, idx) => {
    const studentItem = extraction.part1[idx];
    const student = studentItem?.answer ?? null;
    const correct = answerKey.part1[idx] ?? null;
    const isCorrect = Boolean(
      isSinglePart1Choice(student) && correct && student === correct
    );
    return {
      question: idx + 1,
      student,
      correct,
      isCorrect,
      score: isCorrect ? PART1_POINT_PER_Q : 0,
      box: studentItem?.box,
    };
  });

  const part1Score = roundScore(part1.reduce((sum, item) => sum + item.score, 0));

  // Phần II: 4 câu Đúng/Sai, mỗi câu 4 ý a,b,c,d (Bỏ trống hoặc tô cả 2 ô Đ/S => SAI ý đó)
  const part2: GradedPart2Item[] = Array.from({ length: PART2_COUNT }, (_, idx) => {
    const studentQ = extraction.part2[idx];
    const correctQ = answerKey.part2[idx];
    const items: GradedPart2SubItem[] = PART2_SUBS.map((sub) => {
      const student = studentQ?.[sub] ?? null;
      const correct = correctQ?.[sub] ?? null;
      const isCorrect = Boolean(
        isSinglePart2Choice(student) && correct && student === correct
      );
      return {
        sub,
        student,
        correct,
        isCorrect,
        box: studentQ?.subBoxes?.[sub],
        dot: studentQ?.subDots?.[sub],
      };
    });

    const correctCount = items.filter((i) => i.isCorrect).length;
    const score = getPart2ScoreByCorrectCount(correctCount);

    return {
      question: idx + 1,
      items,
      correctCount,
      score,
      box: studentQ?.box,
    };
  });

  const part2Score = roundScore(part2.reduce((sum, item) => sum + item.score, 0));

  // Phần III: 6 câu trả lời ngắn, mỗi câu 0.25đ
  const part3: GradedPart3Item[] = Array.from({ length: PART3_COUNT }, (_, idx) => {
    const studentItem = extraction.part3[idx];
    const studentRaw = studentItem?.answer ?? "";
    const correctRaw = answerKey.part3[idx] ?? "";

    const normStudent = normalizeShortAnswer(studentRaw);
    const normCorrect = normalizeShortAnswer(correctRaw);

    // Cho phép đáp án đúng có nhiều phương án phân tách bằng "|" (VD: "0,5|0.5|1/2")
    const acceptedAnswers = correctRaw
      .split("|")
      .map((s) => normalizeShortAnswer(s))
      .filter(Boolean);

    const isCorrect =
      normStudent !== "" &&
      (acceptedAnswers.length > 0
        ? acceptedAnswers.includes(normStudent)
        : normCorrect !== "" && normStudent === normCorrect);

    return {
      question: idx + 1,
      student: studentRaw,
      correct: correctRaw,
      isCorrect,
      score: isCorrect ? PART3_POINT_PER_Q : 0,
      box: studentItem?.box,
    };
  });

  const part3Score = roundScore(part3.reduce((sum, item) => sum + item.score, 0));
  const totalScore = roundScore(part1Score + part2Score + part3Score);

  return {
    totalScore,
    part1Score,
    part2Score,
    part3Score,
    part1,
    part2,
    part3,
  };
}

export function roundScore(num: number): number {
  return Math.round(num * 100) / 100;
}

export function formatScoreVN(num: number): string {
  return roundScore(num).toFixed(2).replace(/\.?0+$/, "").replace(".", ",");
}

export function safeId(prefix = "id"): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function createEmptyAnswerKey(name = "Đề kiểm tra mới", examCode = "111"): AnswerKey {
  return {
    id: safeId("ak"),
    name,
    examCode,
    part1: Array(PART1_COUNT).fill(null),
    part2: Array.from({ length: PART2_COUNT }, () => ({
      a: null,
      b: null,
      c: null,
      d: null,
    })),
    part3: Array(PART3_COUNT).fill(""),
    createdAt: new Date().toISOString(),
  };
}

export const SAMPLE_ANSWER_KEY: AnswerKey = {
  id: "sample-111",
  name: "Đề kiểm tra mẫu",
  examCode: "111",
  part1: [
    "D", "C", "A", "A", "A", "B", "B", "A", "D", "A",
    "C", "D", "B", "A", "C", "B", "B", "B",
  ],
  part2: [
    { a: "S", b: "S", c: "S", d: "D" },
    { a: "D", b: "S", c: "D", d: "S" },
    { a: "S", b: "S", c: "D", d: "S" },
    { a: "D", b: "S", c: "D", d: "D" },
  ],
  part3: ["1", "111", "14", "-0,6", "12,2", "4,25"],
  createdAt: "2026-01-01T00:00:00.000Z",
};
