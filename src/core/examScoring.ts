import type {
  AnalysisRecord,
  ExamAttemptBreakdownItem,
  ExamAnswerKey,
  ExamDocument,
  ExamQuestionAnswer,
  GradeLevel,
  LeaderboardEntry,
} from './types.js';

function normalizeShortAnswer(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/,/g, '.')
    .replace(/\s+/g, '');
}

export function mergeExamAnswerKey(exam: ExamDocument, answerKey: ExamAnswerKey): ExamDocument {
  if (
    answerKey.examId !== exam.examId ||
    answerKey.updatedAt !== exam.updatedAt ||
    answerKey.questions.length !== exam.questions.length
  ) {
    throw new Error('Exam answer key is missing or out of date.');
  }
  const keyById = new Map(answerKey.questions.map((question) => [question.questionId, question]));
  return {
    ...exam,
    questions: exam.questions.map((question) => {
      const key = keyById.get(question.questionId);
      if (!key) throw new Error(`Exam answer key is missing question ${question.questionId}.`);
      return {
        ...question,
        ...key,
        trueFalseStatements: key.trueFalseStatements?.map((statement) => ({
          ...statement,
          text: question.trueFalseStatements?.find((publicStatement) => publicStatement.label === statement.label)?.text || '',
        })),
      };
    }),
  };
}

/**
 * Parses a normalized short answer string as either a finite decimal number or a simple fraction a/b (b !== 0).
 */
export function parseFlexibleNumericAnswer(raw: string): number | null {
  const cleaned = normalizeShortAnswer(raw);
  if (!cleaned) return null;

  const fractionMatch = cleaned.match(/^([+-]?\d+(?:\.\d+)?)\/([+-]?\d+(?:\.\d+)?)$/);
  if (fractionMatch) {
    const numerator = Number(fractionMatch[1]);
    const denominator = Number(fractionMatch[2]);
    if (Number.isFinite(numerator) && Number.isFinite(denominator) && denominator !== 0) {
      return numerator / denominator;
    }
    return null;
  }

  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(cleaned)) {
    return null;
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

/**
 * Deterministically grades an exam submission across ABCD, True/False (partial rubric), and Short Answer items.
 */
export function gradeExamSubmission(
  exam: ExamDocument,
  answers: ExamQuestionAnswer[],
  answerKey?: ExamAnswerKey
): {
  earnedScore: number;
  maxScore: number;
  percentScore: number;
  breakdown: ExamAttemptBreakdownItem[];
} {
  const answerMap = new Map<string, ExamQuestionAnswer>();
  for (const ans of answers) {
    answerMap.set(ans.questionId, ans);
  }

  let earnedScore = 0;
  let maxScore = 0;
  const breakdown: ExamAttemptBreakdownItem[] = [];

  const keyByQuestionId = new Map((answerKey?.questions || []).map((q) => [q.questionId, q]));

  for (const publicQuestion of exam.questions) {
    const answerQuestion = keyByQuestionId.get(publicQuestion.questionId);
    const q = answerQuestion
      ? {
          ...publicQuestion,
          ...answerQuestion,
          trueFalseStatements: answerQuestion.trueFalseStatements,
        }
      : publicQuestion;
    const qMax = q.scoreWeight ?? 0.25;
    maxScore += qMax;
    const ans = answerMap.get(q.questionId);
    let qEarned = 0;
    let isFullCorrect = false;
    let correctDisplay = '';
    let studentDisplay = 'Chưa trả lời';

    if (q.questionType === 'abcd') {
      correctDisplay = q.correctAnswer || 'A';
      studentDisplay = ans?.selectedOption || 'Chưa chọn';
      if (ans?.selectedOption && ans.selectedOption === q.correctAnswer) {
        qEarned = qMax;
        isFullCorrect = true;
      }
    } else if (q.questionType === 'true_false') {
      const statements = q.trueFalseStatements || [];
      correctDisplay = statements
        .map((s) => `${s.label}:${s.isTrue ? 'Đ' : 'S'}`)
        .join(' · ');

      const chosen = ans?.trueFalseChoices || {};
      const normalizeBool = (val: unknown): boolean | undefined => {
        if (typeof val === 'boolean') return val;
        if (typeof val === 'string') {
          const v = val.trim().toLowerCase();
          if (v === 'true' || v === 'đúng' || v === 'dung' || v === 'đ' || v === 'd' || v === '1') return true;
          if (v === 'false' || v === 'sai' || v === 's' || v === '0') return false;
        }
        return undefined;
      };

      studentDisplay = statements
        .map((s) => {
          const val = normalizeBool(chosen[s.label]);
          return `${s.label}:${val === undefined ? '-' : val ? 'Đ' : 'S'}`;
        })
        .join(' · ');

      let matchCount = 0;
      for (const s of statements) {
        const chosenBool = normalizeBool(chosen[s.label]);
        const expectedBool = normalizeBool(s.isTrue);
        if (chosenBool !== undefined && expectedBool !== undefined && chosenBool === expectedBool) {
          matchCount += 1;
        }
      }

      // Standard Vietnamese GDPT 2025 Đúng/Sai rubric for 4 statements: 1->0.1, 2->0.25, 3->0.5, 4->1.0 of question maxScore
      // When an imported/custom question has != 4 statements, scale linearly so all-correct earns 100% of qMax.
      let ratio = 0;
      if (statements.length === 4) {
        ratio =
          matchCount === 4
            ? 1.0
            : matchCount === 3
              ? 0.5
              : matchCount === 2
                ? 0.25
                : matchCount === 1
                  ? 0.1
                  : 0;
      } else if (statements.length > 0) {
        ratio = Math.min(1, matchCount / statements.length);
      }
      qEarned = Math.round(qMax * ratio * 1000) / 1000;
      isFullCorrect = statements.length > 0 && matchCount === statements.length;
    } else {
      const accepted = (q.shortAnswerAccepted || []).map(normalizeShortAnswer).filter(Boolean);
      correctDisplay = (q.shortAnswerAccepted || [])[0] || '';
      const rawInput = (ans?.shortAnswerText || '').trim();
      studentDisplay = rawInput || 'Chưa trả lời';
      const normalizedInput = normalizeShortAnswer(rawInput);

      if (normalizedInput && accepted.includes(normalizedInput)) {
        qEarned = qMax;
        isFullCorrect = true;
      } else if (normalizedInput) {
        const numInput = parseFlexibleNumericAnswer(normalizedInput);
        if (numInput !== null) {
          const numericMatch = accepted.some((acc) => {
            const accNum = parseFlexibleNumericAnswer(acc);
            if (accNum === null) return false;
            // Prevent "0" from matching small non-zero numbers via absolute tolerance
            if (accNum === 0 || numInput === 0) {
              return accNum === numInput;
            }
            const tolerance = Math.abs(accNum) < 0.1 ? Math.abs(accNum) * 0.01 : 0.01;
            return Math.abs(accNum - numInput) <= tolerance + 1e-12;
          });
          if (numericMatch) {
            qEarned = qMax;
            isFullCorrect = true;
          }
        }
      }
    }

    earnedScore += qEarned;
    breakdown.push({
      questionId: q.questionId,
      questionType: q.questionType,
      earnedScore: Math.round(qEarned * 100) / 100,
      maxScore: qMax,
      isFullCorrect,
      correctDisplay,
      studentDisplay,
    });
  }

  earnedScore = Math.round(earnedScore * 100) / 100;
  maxScore = Math.round(maxScore * 100) / 100;
  const percentScore = maxScore > 0 ? Math.round((earnedScore / maxScore) * 1000) / 10 : 0;

  return {
    earnedScore,
    maxScore,
    percentScore,
    breakdown,
  };
}

/**
 * Calculates Đua Top leaderboard points from an exam attempt without allowing infinite score farming on retakes:
 * Each exam contributes its first percentage-derived score on the exam's own point scale.
 * Retakes are graded for review but never add another leaderboard contribution.
 */
export function computeLeaderboardUpdate(params: {
  existing: LeaderboardEntry | null;
  uid: string;
  displayName: string;
  grade: GradeLevel;
  examId: string;
  earnedScore: number;
  maxScore: number;
  examTotalScore?: number;
  nowIso: string;
}): {
  pointsDelta: number;
  examPoints: number;
  nextEntry: LeaderboardEntry;
} {
  const { existing, uid, displayName, grade, examId, earnedScore, maxScore, examTotalScore, nowIso } = params;
  const examPoints = maxScore > 0
    ? Math.round((earnedScore / maxScore) * Math.max(1, examTotalScore ?? maxScore) * 100) / 100
    : 0;

  // A submission can be retried for study, but an exam contributes only once.
  // Keep scores across grade changes so a profile edit cannot erase history.
  const prevScores = { ...(existing?.awardedExamScores || {}) };
  const alreadyAwarded = typeof prevScores[examId] === 'number';
  const pointsDelta = alreadyAwarded ? 0 : examPoints;
  if (!alreadyAwarded) prevScores[examId] = examPoints;
  const allExamScores = Object.values(prevScores).filter((v) => typeof v === 'number');
  const totalScore = allExamScores.reduce((acc, v) => acc + v, 0);
  const examCount = allExamScores.length;
  const bestExamScore = allExamScores.length > 0 ? Math.max(...allExamScores) : 0;
  const averagePercent = examCount > 0 ? Math.round((allExamScores.reduce((acc, score) => acc + score, 0) / examCount) * 10) / 10 : 0;

  return {
    pointsDelta,
    examPoints,
    nextEntry: {
      uid,
      displayName: displayName || existing?.displayName || 'Học sinh',
      grade,
      totalScore,
      examCount,
      bestExamScore,
      averagePercent,
      awardedExamScores: prevScores,
      updatedAt: nowIso,
    },
  };
}

/**
 * Spaced Repetition interval scheduler (1 / 3 / 7 / 14 days). Pure code, 0 AI calls.
 */
export function calculateNextReviewSchedule(params: {
  currentStage: 0 | 1 | 2 | 3 | undefined;
  isCorrect: boolean;
  fromIso: string;
}): {
  nextStage: 0 | 1 | 2 | 3;
  intervalDays: number;
  nextReviewAt: string;
} {
  const current = params.currentStage ?? 0;
  let nextStage: 0 | 1 | 2 | 3 = 0;

  if (params.isCorrect) {
    nextStage = (Math.min(3, current + 1) as 0 | 1 | 2 | 3);
  } else {
    nextStage = 0;
  }

  const intervalMap: Record<0 | 1 | 2 | 3, number> = {
    0: 1,
    1: 3,
    2: 7,
    3: 14,
  };
  const intervalDays = intervalMap[nextStage];
  const baseMs = Date.parse(params.fromIso) || Date.now();
  const nextMs = baseMs + intervalDays * 24 * 60 * 60 * 1000;

  return {
    nextStage,
    intervalDays,
    nextReviewAt: new Date(nextMs).toISOString(),
  };
}

/**
 * Before/After analysis delta helper for comparing two analyses on the same subject/chapter.
 */
export function compareAnalysesBeforeAfter(
  older: AnalysisRecord,
  newer: AnalysisRecord
): {
  accuracyDelta: number | null;
  completenessDelta: number | null;
  incorrectDelta: number;
  summary: string;
} {
  const accDelta =
    older.accuracyScore !== null && newer.accuracyScore !== null
      ? Math.round((newer.accuracyScore - older.accuracyScore) * 10) / 10
      : null;

  const compDelta =
    older.completenessScore !== null && newer.completenessScore !== null
      ? Math.round((newer.completenessScore - older.completenessScore) * 10) / 10
      : null;

  const olderWrong = older.claims.filter((c) => c.evaluationStatus === 'INCORRECT').length;
  const newerWrong = newer.claims.filter((c) => c.evaluationStatus === 'INCORRECT').length;
  const incorrectDelta = newerWrong - olderWrong;

  const parts: string[] = [];
  if (accDelta !== null) {
    parts.push(
      accDelta >= 0
        ? `Độ chính xác tăng +${accDelta}%`
        : `Độ chính xác thay đổi ${accDelta}%`
    );
  }
  if (compDelta !== null) {
    parts.push(
      compDelta >= 0
        ? `Độ đầy đủ tăng +${compDelta}%`
        : `Độ đầy đủ thay đổi ${compDelta}%`
    );
  }
  if (incorrectDelta < 0) {
    parts.push(`Giảm ${Math.abs(incorrectDelta)} lỗi sai kiến thức`);
  }

  return {
    accuracyDelta: accDelta,
    completenessDelta: compDelta,
    incorrectDelta,
    summary: parts.length > 0 ? parts.join(' · ') : 'Hai bản phân tích có mức độ tương đương.',
  };
}
