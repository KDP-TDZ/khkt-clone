import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSampleExamFileJson, parseRawExamQuestions } from './rawExamParser';
import { asPracticeExam, filterExamsForCatalogMode, findRawImportSyncMismatches, normalizeRawImportExam, validatePracticeQuestions, validateRawImportFormat } from './rawPracticeImport';

const text = 'Q1: 2 + 2 bằng bao nhiêu?: A. 1: B. 2: C. 3: D. 4: Đáp án: D';
const csv = 'type,question,a,b,c,d,answer,explanation\nabcd,2 + 2 bằng bao nhiêu?,1,2,3,4,D,2 + 2 = 4\nshort_answer,3 + 2 bằng bao nhiêu?,,,,,5,3 + 2 = 5';

test('raw practice import accepts JSON, CSV, TSV and text only with matching format', () => {
  const json = parseRawExamQuestions(buildSampleExamFileJson());
  const table = parseRawExamQuestions(csv);
  const tsv = parseRawExamQuestions(csv.replace(/,/g, '\t'));
  const raw = parseRawExamQuestions(text);
  assert.equal(validateRawImportFormat(json, 'exam_file'), null);
  assert.equal(table.format, 'delimited_table');
  assert.equal(tsv.format, 'delimited_table');
  assert.equal(validateRawImportFormat(table, 'csv'), null);
  assert.equal(validateRawImportFormat(tsv, 'csv'), null);
  assert.equal(validateRawImportFormat(raw, 'text'), null);
  assert.equal(table.questions.length, 2);
  for (const result of [json, table, tsv, raw]) {
    assert.equal(validateRawImportFormat(result, 'auto'), null);
    assert.deepEqual(validatePracticeQuestions(result), []);
  }
  assert.match(validateRawImportFormat(raw, 'csv')!, /CSV\/TSV/);
  assert.match(validateRawImportFormat(table, 'text')!, /văn bản/);
  assert.match(validateRawImportFormat(raw, 'exam_file')!, /JSON/);
  assert.ok(validateRawImportFormat(parseRawExamQuestions(''), 'auto'));
  assert.ok(validateRawImportFormat(parseRawExamQuestions('{"exams": ['), 'exam_file'));
});

test('raw practice import rejects missing answers and incomplete choices without changing legacy parser', () => {
  const missing = parseRawExamQuestions('Q1: 2 + 2 bằng bao nhiêu?: A. 1: B. 2: C. 3: D. 4');
  assert.equal(missing.questions.length, 1);
  assert.ok(validatePracticeQuestions(missing).some((error) => error.includes('đáp án')));
  const parsed = parseRawExamQuestions(text);
  parsed.questions[0].optionD = '';
  assert.ok(validatePracticeQuestions(parsed).some((error) => error.includes('4 lựa chọn')));
});

test('practice conversion preserves title, questions, metadata and original exam', () => {
  const exam = parseRawExamQuestions(buildSampleExamFileJson()).examDocuments![0];
  const copy = asPracticeExam(exam);
  assert.equal(copy.examType, 'on_tap_tong_hop');
  assert.notEqual(copy, exam);
  assert.notEqual(exam.examType, 'on_tap_tong_hop');
  assert.deepEqual({ ...copy, examType: exam.examType }, exam);
});

test('raw import target normalization keeps exam and practice catalogs separate', () => {
  const exam = parseRawExamQuestions(buildSampleExamFileJson()).examDocuments![0];
  const practice = normalizeRawImportExam(exam, 'practice');
  const restoredExam = normalizeRawImportExam(practice, 'exam', 'cuoi_ky_1');
  assert.equal(practice.examType, 'on_tap_tong_hop');
  assert.equal(restoredExam.examType, 'cuoi_ky_1');
  assert.equal(normalizeRawImportExam(exam, 'exam', 'cuoi_ky_1').examType, exam.examType);
  assert.deepEqual(filterExamsForCatalogMode([exam, practice], 'exam'), [exam]);
  assert.deepEqual(filterExamsForCatalogMode([exam, practice], 'practice'), [practice]);
});

test('raw import sync verification detects missing or misclassified persisted exams', () => {
  const exam = parseRawExamQuestions(buildSampleExamFileJson()).examDocuments![0];
  const saved = normalizeRawImportExam(exam, 'practice');
  assert.deepEqual(findRawImportSyncMismatches([saved], [saved]), []);
  assert.deepEqual(findRawImportSyncMismatches([saved], []), [saved]);
  assert.deepEqual(
    findRawImportSyncMismatches([saved], [{ ...saved, examType: 'giua_ky_1' }]),
    [saved]
  );
  assert.deepEqual(
    findRawImportSyncMismatches([saved], [{ ...saved, published: !saved.published }]),
    [saved]
  );
});
