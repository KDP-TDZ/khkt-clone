import assert from 'node:assert/strict';
import test from 'node:test';
import { getExamCatalogMode, getStableExamId, toExamCatalogItem } from './examCatalog';
import { buildSampleExamFileJson, generateExamBatchFromRawQuestions, parseRawExamQuestions } from './rawExamParser';

const sample = () => parseRawExamQuestions(buildSampleExamFileJson()).examDocuments![0];

test('catalog selects all card metadata without question content and merges chapters', () => {
  const exam = sample();
  exam.chapters = [' Chương 1 ', 'Chương 1'];
  exam.questions[0].chapterId = 'Chương 2';
  const item = toExamCatalogItem(exam);
  assert.equal(item.questionCount, exam.questions.length);
  assert.equal('questions' in item, false);
  assert.ok(item.chapters.includes('Chương 1'));
  assert.ok(item.chapters.includes('Chương 2'));
  assert.equal(item.chapters.length, new Set(item.chapters).size);
  const { questions, chapters, ...metadata } = exam;
  const { questionCount, chapters: catalogChapters, ...catalogMetadata } = item;
  assert.deepEqual(catalogMetadata, metadata);
  assert.deepEqual(exam.chapters, [' Chương 1 ', 'Chương 1']);
});

test('fallback exam identity normalizes title and distinguishes grade, subject and type', () => {
  const exam = sample();
  assert.equal(getStableExamId({ ...exam, title: '  ĐỀ   kiểm TRA  ' }), getStableExamId({ ...exam, title: 'de kiem tra' }));
  const variants = [exam, { ...exam, grade: '10' as const }, { ...exam, subject: 'hoa_hoc' as const }, { ...exam, examType: 'on_tap_tong_hop' as const }];
  assert.equal(new Set(variants.map(getStableExamId)).size, variants.length);
  assert.match(getStableExamId(exam), /^[a-zA-Z0-9_-]+$/);
  assert.ok(getStableExamId(exam).length < 120);
});

test('reimporting the same JSON preserves fallback identity and explicit source IDs', () => {
  assert.equal(sample().examId, sample().examId);
  const json = JSON.parse(buildSampleExamFileJson());
  json.exams[0].examId = 'fixed_source_id';
  const parsed = parseRawExamQuestions(JSON.stringify(json));
  assert.equal(parsed.examDocuments![0].examId, 'fixed_source_id');
  assert.equal(parsed.examFile!.exams[0].examId, 'fixed_source_id');
});

test('catalog modes follow examType and retain full metadata', () => {
  const exam = sample();
  assert.equal(getExamCatalogMode(exam), 'exam');
  const practice = toExamCatalogItem({ ...exam, examType: 'on_tap_tong_hop' });
  assert.equal(getExamCatalogMode(practice), 'practice');
});

test('per-file preview preserves all 200 structured exam documents', () => {
  const exam = sample();
  const docs = Array.from({ length: 200 }, (_, index) => ({ ...exam, examId: `source_${index}` }));
  const output = generateExamBatchFromRawQuestions({
    pool: [], fileGroups: [{ fileName: 'batch.json', questions: [], examDocuments: docs }],
    config: {
      ...exam, baseTitle: exam.title, mode: 'per_file', examCount: 1,
      questionsPerExam: 10, shuffleOptionsInVariants: false,
    },
  });
  assert.equal(output.length, 200);
  assert.deepEqual(output.map((item) => item.examId), docs.map((item) => item.examId));
});
