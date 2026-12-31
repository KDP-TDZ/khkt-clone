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

test('runLinearMotionPresetAnalyze anchors red and orange errorSpans on grouped 6-block OCR layout', async () => {
  const groupedPages = [
    {
      pageNumber: 1,
      ocrAverageConfidence: 0.96,
      rawText: [
        'Chuyển động thẳng đều là chuyển động có quỹ đạo là đường thẳng và có tốc độ thay đổi theo thời gian.',
        'Trong chuyển động thẳng đều, quãng đường đi được tỉ lệ nghịch với thời gian chuyển động.',
        'Công thức tính quãng đường:\ns = v + t',
        'Trong đó:\n- s là quãng đường vật đi được (m).\n- v là tốc độ của vật (m/s).',
        'Phương trình chuyển động thẳng đều:\nx = x_0 + v.t',
        'Trong đó x_0 là tọa độ ban đầu, x là tọa độ của vật tại thời điểm t.',
      ].join('\n'),
      blocks: [
        {
          blockId: 'p1_b1',
          pageNumber: 1,
          extractedText:
            'Chuyển động thẳng đều là chuyển động có quỹ đạo là đường thẳng và có tốc độ thay đổi theo thời gian.',
          textType: 'paragraph' as const,
          confidence: 0.96,
          readingOrder: 1,
        },
        {
          blockId: 'p1_b2',
          pageNumber: 1,
          extractedText:
            'Trong chuyển động thẳng đều, quãng đường đi được tỉ lệ nghịch với thời gian chuyển động.',
          textType: 'paragraph' as const,
          confidence: 0.96,
          readingOrder: 2,
        },
        {
          blockId: 'p1_b3',
          pageNumber: 1,
          extractedText: 'Công thức tính quãng đường:\ns = v + t',
          textType: 'formula' as const,
          confidence: 0.96,
          readingOrder: 3,
        },
        {
          blockId: 'p1_b4',
          pageNumber: 1,
          extractedText:
            'Trong đó:\n- s là quãng đường vật đi được (m).\n- v là tốc độ của vật (m/s).',
          textType: 'list' as const,
          confidence: 0.96,
          readingOrder: 4,
        },
        {
          blockId: 'p1_b5',
          pageNumber: 1,
          extractedText: 'Phương trình chuyển động thẳng đều:\nx = x_0 + v.t',
          textType: 'formula' as const,
          confidence: 0.96,
          readingOrder: 5,
        },
        {
          blockId: 'p1_b6',
          pageNumber: 1,
          extractedText:
            'Trong đó x_0 là tọa độ ban đầu, x là tọa độ của vật tại thời điểm t.',
          textType: 'paragraph' as const,
          confidence: 0.96,
          readingOrder: 6,
        },
      ],
    },
  ];

  assert.equal(matchesLinearMotionPages(groupedPages), true);
  const res = await runLinearMotionPresetAnalyze({
    pages: groupedPages,
    ocrConfirmed: true,
    startedAtMs: Date.now() - PRESET_ANALYZE_DELAY_MS,
  });

  const nonCorrect = res.claims.filter((c) => c.evaluationStatus !== 'CORRECT');
  assert.equal(nonCorrect.length, 5);
  for (const c of nonCorrect) {
    assert.equal(c.locationStatus, 'verified');
    assert.equal(typeof c.startOffset, 'number');
    assert.equal(typeof c.endOffset, 'number');
    assert.ok((c.endOffset ?? 0) > (c.startOffset ?? 0));
  }
});
