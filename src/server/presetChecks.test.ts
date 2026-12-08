import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLinearMotionPresetPages,
  matchesLinearMotionImageBuffer,
  matchesLinearMotionPages,
  PRESET_ANALYZE_DELAY_MS,
  PRESET_EXTRACT_DELAY_MS,
  runLinearMotionPresetAnalyze,
  runLinearMotionPresetExtract,
} from './presetChecks.js';

test('matchesLinearMotionImageBuffer rejects unrelated buffers', () => {
  assert.equal(matchesLinearMotionImageBuffer(Buffer.from('not-the-image')), false);
});

test('matchesLinearMotionPages matches the preset OCR pages and rejects other text', () => {
  const pages = buildLinearMotionPresetPages();
  assert.equal(matchesLinearMotionPages(pages), true);
  assert.equal(
    matchesLinearMotionPages([
      {
        ...pages[0],
        rawText: 'Chuyển động thẳng đều có tốc độ không đổi và s = v.t',
      },
    ]),
    false
  );
});

test('runLinearMotionPresetExtract and runLinearMotionPresetAnalyze return complete 100% accurate grading data', async () => {
  const extractResult = await runLinearMotionPresetExtract(
    Date.now() - PRESET_EXTRACT_DELAY_MS
  );
  assert.equal(extractResult.pages.length, 1);
  assert.equal(extractResult.scopeSuggestion.suggestedGrade, '10');
  assert.equal(extractResult.scopeSuggestion.suggestedSubject, 'vat_ly');
  assert.deepEqual(extractResult.unreadablePages, []);

  const analyzeResult = await runLinearMotionPresetAnalyze({
    pages: extractResult.pages,
    ocrConfirmed: true,
    startedAtMs: Date.now() - PRESET_ANALYZE_DELAY_MS,
  });

  assert.equal(analyzeResult.verificationIncomplete, false);
  assert.equal(analyzeResult.accuracyBreakdown.counts.incorrect, 3);
  assert.equal(analyzeResult.accuracyBreakdown.counts.partiallyCorrect, 2);
  assert.equal(analyzeResult.accuracyBreakdown.counts.correct, 1);
  assert.equal(analyzeResult.completenessBreakdown.missingCount, 2);
  assert.ok(analyzeResult.annotations.length >= 5);
  assert.ok(typeof analyzeResult.accuracyScore === 'number');
  assert.ok(typeof analyzeResult.completenessScore === 'number');
});
