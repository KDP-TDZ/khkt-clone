import type { ExamCatalogItem, ExamDocument } from './types';

function normalize(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Stable content key used to hide duplicated imports with different exam IDs. */
export function getExamContentKey(exam: ExamDocument): string {
  const questions = (exam.questions || [])
    .map((question) => [
      question.questionType,
      question.questionText,
      question.optionA,
      question.optionB,
      question.optionC,
      question.optionD,
      question.correctAnswer,
      ...(question.trueFalseStatements || []).flatMap((statement) => [statement.text, statement.isTrue]),
      ...(question.shortAnswerAccepted || []),
    ].map(normalize).join('|'))
    .sort()
    .join('||');

  return [exam.grade, exam.subject, exam.examType, normalize(exam.title), questions].join('::');
}

/** Keep the newest copy of each content-equivalent exam. */
export function dedupeExams(exams: ExamDocument[]): ExamDocument[] {
  const newestByKey = new Map<string, ExamDocument>();
  for (const exam of exams) {
    const key = getExamContentKey(exam);
    const current = newestByKey.get(key);
    if (!current || (exam.updatedAt || exam.createdAt || '') > (current.updatedAt || current.createdAt || '')) {
      newestByKey.set(key, exam);
    }
  }
  return Array.from(newestByKey.values()).sort((a, b) =>
    (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '')
  );
}

export type ExamCatalogMode = 'exam' | 'practice';

export function getExamCatalogMode(exam: Pick<ExamDocument, 'examType'>): ExamCatalogMode {
  return exam.examType === 'on_tap_tong_hop' ? 'practice' : 'exam';
}

/** Stable fallback identity; explicit IDs remain owned by their source. */
export function getStableExamId(exam: Pick<ExamDocument, 'grade' | 'subject' | 'examType' | 'title'>): string {
  const identity = JSON.stringify([exam.grade, exam.subject, exam.examType, normalize(exam.title)]);
  // Two independently seeded 32-bit hashes keep IDs short and valid for Firestore rules.
  const hash = (seed: number) => {
    let value = seed;
    for (let i = 0; i < identity.length; i += 1) value = Math.imul(value ^ identity.charCodeAt(i), 16777619);
    return (value >>> 0).toString(16).padStart(8, '0');
  };
  return `exam_${exam.grade}_${exam.subject}_${exam.examType}_${hash(2166136261)}${hash(3335557771)}`;
}

export function toExamCatalogItem(exam: ExamDocument): ExamCatalogItem {
  return {
    examId: exam.examId,
    blueprintId: exam.blueprintId,
    title: exam.title,
    description: exam.description,
    grade: exam.grade,
    subject: exam.subject,
    textbookSeries: exam.textbookSeries,
    examType: exam.examType,
    academicYear: exam.academicYear,
    semester: exam.semester,
    chapters: Array.from(new Set([
      ...(exam.chapters || []),
      ...(exam.questions || []).map((question) => question.chapterId),
    ].map((chapter) => String(chapter || '').trim()).filter(Boolean))),
    durationMinutes: exam.durationMinutes,
    totalScore: exam.totalScore,
    questionCount: (exam.questions || []).length,
    allowRetake: exam.allowRetake,
    published: exam.published,
    validationStatus: exam.validationStatus,
    createdBy: exam.createdBy,
    createdAt: exam.createdAt,
    updatedAt: exam.updatedAt,
  };
}
