import type { ExamDocument } from './types';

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
