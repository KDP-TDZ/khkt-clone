import type { RawParseResult } from './rawExamParser';
import type { ExamDocument } from './types';

export type RawInputFormat = 'auto' | 'exam_file' | 'text' | 'csv';

export function validateRawImportFormat(parsed: RawParseResult, format: RawInputFormat): string | null {
  if (format === 'exam_file' && parsed.format !== 'exam_file') {
    return 'Sai định dạng ExamFile JSON: cần { "exams": [...] }, mỗi đề có mảng questions. Kiểm tra dấu ngoặc, dấu phẩy và chuỗi JSON.';
  }
  if (format === 'csv' && parsed.format !== 'delimited_table') {
    return 'Sai định dạng CSV/TSV: cần bảng phân cách bằng dấu phẩy hoặc tab, với cột type, question, a, b, c, d, answer, explanation.';
  }
  if (format === 'text' && parsed.format !== 'legacy_raw') {
    return 'Sai định dạng văn bản: dùng các khối Câu 1 / Q1 với lựa chọn A–D, [TF] hoặc [TLN]; JSON và bảng CSV/TSV phải chọn định dạng tương ứng.';
  }
  if (!parsed.questions.length) return 'Không nhận diện được câu hỏi. Hãy đối chiếu mẫu của định dạng đã chọn; chưa có dữ liệu nào được lưu.';
  return null;
}

export function validatePracticeQuestions(parsed: RawParseResult): string[] {
  return parsed.questions.flatMap((q) => {
    const errors: string[] = [];
    if (!q.questionText.trim()) errors.push('thiếu nội dung');
    if (!q.hasExplicitAnswer) errors.push('thiếu hoặc sai đáp án (không chấp nhận đáp án mặc định)');
    if (q.questionType === 'abcd' && [q.optionA, q.optionB, q.optionC, q.optionD].some((v) => !v?.trim())) {
      errors.push('cần đủ 4 lựa chọn A–D');
    }
    if (q.questionType === 'true_false' && (q.trueFalseStatements?.length !== 4 || q.trueFalseStatements.some((s) => !s.text.trim()))) {
      errors.push('cần đủ 4 mệnh đề Đúng/Sai');
    }
    if (q.questionType === 'short_answer' && !q.shortAnswerAccepted?.some((v) => v.trim())) errors.push('cần ít nhất một đáp số');
    return errors.map((error) => `Câu ${q.sourceIndex}: ${error}.`);
  });
}

export function asPracticeExam(exam: ExamDocument): ExamDocument {
  return { ...exam, examType: 'on_tap_tong_hop' };
}
