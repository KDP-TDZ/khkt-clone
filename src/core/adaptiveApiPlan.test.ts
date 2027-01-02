import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ADAPTIVE_LONG_TEXT_CHAR_THRESHOLD,
  ADAPTIVE_LONG_TEXT_WORD_THRESHOLD,
  GEMINI_STRONG_VERIFY_MODEL,
  GROQ_GRADE_FALLBACK_MODEL,
  GROQ_VERIFY_SLOT1_MODEL,
  GROQ_VERIFY_SLOT2_MODEL,
  MAX_ADAPTIVE_THRESHOLD_CHARS,
  MIN_ADAPTIVE_THRESHOLD_CHARS,
  buildAdaptiveGradingClusters,
  buildCompactReadOnlyContext,
  clampAdaptiveThresholdChars,
  computeAdaptiveApiPlan,
  computeNormalizedTextLength,
  computeNormalizedWordCount,
  filterClaimsToAssignedCluster,
  findUncoveredGradableBlocks,
  formatStudentBlocksForPrompt,
  groupBlocksIntoAtomicUnits,
  mergeClusterGradings,
  mergeGradedHalves,
  reconcileDualFullContextGradings,
  resolveScopedStageApiKey,
  selectCrossProviderVerifierModel,
  selectSecondGraderModel,
  splitClaimsIntoTwoHalves,
  splitStudentBlocksIntoTwoHalves,
} from './adaptiveApiPlan.js';

describe('adaptiveApiPlan — threshold clamping & short/long classification (1500-word rule)', () => {
  it('clamps threshold to [300, 20000] and defaults to 1500 words', () => {
    assert.equal(clampAdaptiveThresholdChars(undefined), ADAPTIVE_LONG_TEXT_WORD_THRESHOLD);
    assert.equal(ADAPTIVE_LONG_TEXT_CHAR_THRESHOLD, 1500);
    assert.equal(clampAdaptiveThresholdChars(null), 1500);
    assert.equal(clampAdaptiveThresholdChars('not-a-number'), 1500);
    assert.equal(clampAdaptiveThresholdChars(120), MIN_ADAPTIVE_THRESHOLD_CHARS);
    assert.equal(clampAdaptiveThresholdChars(50000), MAX_ADAPTIVE_THRESHOLD_CHARS);
    assert.equal(clampAdaptiveThresholdChars('2400'), 2400);
    assert.equal(clampAdaptiveThresholdChars(1799.6), 1800);
  });

  it('returns 1-1-1 plan for < 1500 words and 1-2-1 plan (2 Grade APIs + 1 Verify API) for >= 1500 words', () => {
    const shortPlan = computeAdaptiveApiPlan(1499);
    assert.equal(shortPlan.isLongText, false);
    assert.equal(shortPlan.thresholdChars, 1500);
    assert.equal(shortPlan.scanApiCount, 1);
    assert.equal(shortPlan.gradeApiCount, 1);
    assert.equal(shortPlan.verifyApiCount, 1);

    const boundaryPlan = computeAdaptiveApiPlan(1500);
    assert.equal(boundaryPlan.isLongText, true);
    assert.equal(boundaryPlan.scanApiCount, 1);
    assert.equal(boundaryPlan.gradeApiCount, 2);
    assert.equal(boundaryPlan.verifyApiCount, 1);

    const longPlan = computeAdaptiveApiPlan(2500, 1500, 14200);
    assert.equal(longPlan.isLongText, true);
    assert.equal(longPlan.wordCount, 2500);
    assert.equal(longPlan.textLength, 14200);
    assert.equal(longPlan.thresholdChars, 1500);
    assert.equal(longPlan.scanApiCount, 1);
    assert.equal(longPlan.gradeApiCount, 2);
    assert.equal(longPlan.verifyApiCount, 1);
  });

  it('computes NFC-normalized trimmed text length and word count from strings and pages', () => {
    // Decomposed Vietnamese 'e' + combining acute vs NFC composed 'é'
    const nfd = '  e\u0301  ';
    assert.equal(computeNormalizedTextLength(nfd), 1);
    assert.equal(computeNormalizedWordCount(nfd), 1);

    const pages = [
      { pageNumber: 1, rawText: 'Trang 1 raw', confirmedText: 'Trang 1 confirmed!' },
      { pageNumber: 2, rawText: 'Trang 2 raw', confirmedText: '' },
    ];
    assert.equal(
      computeNormalizedTextLength(pages, true),
      'Trang 1 confirmed!\nTrang 2 raw'.length
    );
    assert.equal(
      computeNormalizedTextLength(pages, false),
      'Trang 1 raw\nTrang 2 raw'.length
    );
    assert.equal(computeNormalizedWordCount(pages, true), 6);

    const longEssay = Array.from({ length: 1500 }, (_, i) => `chữ_${i + 1}`).join(' ');
    assert.equal(computeNormalizedWordCount(longEssay), 1500);
    const planFor1500Words = computeAdaptiveApiPlan(computeNormalizedWordCount(longEssay));
    assert.equal(planFor1500Words.gradeApiCount, 2);
    assert.equal(planFor1500Words.verifyApiCount, 1);
  });

  it('reconciles dual full-context gradings by preferring CORRECT over pure omission complaints while keeping real INCORRECT errors', () => {
    const eval1 = {
      claims: [
        {
          blockId: 'p1_b2',
          sourcePage: 1,
          sourceText: 'Khi đó quãng đường đi được là s = v.t',
          chapter: 'Chương 1',
          concept: 'Quãng đường chuyển động thẳng đều',
          importanceWeight: 3,
          evaluationStatus: 'PARTIALLY_CORRECT',
          explanation: 'Thiếu nêu điều kiện vận tốc không đổi và chưa giải thích đơn vị ở dòng này.',
          correctKnowledge: 's = v.t với v không đổi (m/s), t (s)',
          errorSpan: 's = v.t',
          shortFix: 'Bổ sung điều kiện v không đổi.',
        },
        {
          blockId: 'p1_b3',
          sourcePage: 1,
          sourceText: 'Gia tốc trong chuyển động thẳng đều tăng dần theo thời gian.',
          chapter: 'Chương 1',
          concept: 'Gia tốc chuyển động thẳng đều',
          importanceWeight: 3,
          evaluationStatus: 'CORRECT',
          explanation: 'Đúng.',
          correctKnowledge: 'a = 0',
        },
      ],
      coverageItems: [],
      strengths: [{ title: 'Trình bày mạch lạc', detail: 'Đủ các mục' }],
      weaknesses: [],
      suggestions: [],
    };

    const eval2 = {
      claims: [
        {
          blockId: 'p1_b2',
          sourcePage: 1,
          sourceText: 'Khi đó quãng đường đi được là s = v.t',
          chapter: 'Chương 1',
          concept: 'Quãng đường chuyển động thẳng đều',
          importanceWeight: 3,
          evaluationStatus: 'CORRECT',
          explanation: 'Đúng vì điều kiện chuyển động thẳng đều và đơn vị đã nêu ở đoạn 1 phía trên.',
          correctKnowledge: 's = v.t',
        },
        {
          blockId: 'p1_b3',
          sourcePage: 1,
          sourceText: 'Gia tốc trong chuyển động thẳng đều tăng dần theo thời gian.',
          chapter: 'Chương 1',
          concept: 'Gia tốc chuyển động thẳng đều',
          importanceWeight: 3,
          evaluationStatus: 'INCORRECT',
          explanation: 'Sai bản chất: chuyển động thẳng đều có vận tốc không đổi nên gia tốc bằng 0.',
          correctKnowledge: 'a = 0',
          errorSpan: 'tăng dần theo thời gian',
          shortFix: 'Sửa thành gia tốc luôn bằng 0.',
        },
      ],
      coverageItems: [],
      strengths: [{ title: 'Trình bày mạch lạc', detail: 'Đủ các mục' }],
      weaknesses: [{ title: 'Nhầm gia tốc chuyển động thẳng đều', detail: 'Gia tốc phải bằng 0' }],
      suggestions: [],
    };

    const reconciled = reconcileDualFullContextGradings(eval1, eval2);
    assert.equal(reconciled.claims.length, 2);
    // Claim 1: resolved to CORRECT because eval2 recognized upstream context and eval1 was only an omission complaint
    assert.equal(reconciled.claims[0].evaluationStatus, 'CORRECT');
    assert.equal(reconciled.claims[0].errorSpan, undefined);
    // Claim 2: retained INCORRECT with errorSpan so the 1 Verifier API can audit it
    assert.equal(reconciled.claims[1].evaluationStatus, 'INCORRECT');
    assert.equal(reconciled.claims[1].errorSpan, 'tăng dần theo thời gian');

    const secondGrader = selectSecondGraderModel({
      slot1Provider: 'gemini',
      configuredProviders: { gemini: true, groq: true },
    });
    assert.equal(secondGrader.primaryProvider, 'groq');
    assert.equal(secondGrader.primaryModel, GROQ_GRADE_FALLBACK_MODEL);
    assert.equal(secondGrader.fallbackModel, GEMINI_STRONG_VERIFY_MODEL);

    const secondGraderNoGroq = selectSecondGraderModel({
      slot1Provider: 'gemini',
      configuredProviders: { gemini: true, groq: false },
    });
    assert.equal(secondGraderNoGroq.primaryProvider, 'gemini');
    assert.equal(secondGraderNoGroq.primaryModel, GEMINI_STRONG_VERIFY_MODEL);
  });
});

describe('adaptiveApiPlan — block & claim splitting and deterministic merging', () => {
  it('splits multiple student blocks into 2 character-balanced halves preserving page headers & blockIds', () => {
    const blocks = [
      { pageNumber: 1, blockId: 'p1_b1', text: 'A'.repeat(400) },
      { pageNumber: 1, blockId: 'p1_b2', text: 'B'.repeat(450) },
      { pageNumber: 2, blockId: 'p2_b1', text: 'C'.repeat(420) },
      { pageNumber: 2, blockId: 'p2_b2', text: 'D'.repeat(430) },
    ];
    const [h1, h2] = splitStudentBlocksIntoTwoHalves(blocks);
    assert.equal(h1.length, 2);
    assert.equal(h2.length, 2);
    assert.equal(h1[0].blockId, 'p1_b1');
    assert.equal(h2[0].blockId, 'p2_b1');
    assert.match(formatStudentBlocksForPrompt(h1), /=== TRANG 1 ===/);
    assert.match(formatStudentBlocksForPrompt(h2), /=== TRANG 2 ===/);
  });

  it('splits a single giant block cleanly near midpoint on newline or sentence boundary', () => {
    const giant = [
      'Đoạn một: Định luật bảo toàn khối lượng phát biểu rằng tổng khối lượng các chất tham gia bằng tổng khối lượng sản phẩm.',
      'Đoạn hai: Phương trình hóa học cần cân bằng đúng hệ số nguyên tử của từng nguyên tố ở hai vế.',
      'Đoạn ba: Trong phản ứng oxi hóa khử, chất khử nhường electron còn chất oxi hóa nhận electron.',
      'Đoạn bốn: Tốc độ phản ứng phụ thuộc vào nồng độ, nhiệt độ, áp suất, diện tích bề mặt và chất xúc tác.',
    ].join('\n');

    const [h1, h2] = splitStudentBlocksIntoTwoHalves([
      { pageNumber: 1, blockId: 'p1_b1', text: giant },
    ]);

    assert.equal(h1.length, 1);
    assert.equal(h2.length, 1);
    assert.equal(h1[0].blockId, 'p1_b1');
    assert.equal(h2[0].blockId, 'p1_b1_part2');
    assert.equal(h2[0].sourceBlockId, 'p1_b1');
    assert.ok(h1[0].text.length > 50);
    assert.ok(h2[0].text.length > 50);
    assert.equal(`${h1[0].text}\n${h2[0].text}`, giant);
  });

  it('drops same-page OCR fragments but keeps the fuller claim and never drops MISSING fragments', () => {
    const claim = (sourceText: string, evaluationStatus = 'INCORRECT') => ({
      blockId: `p1_${sourceText.length}`,
      sourcePage: 1,
      sourceText,
      chapter: 'Cơ học',
      concept: 'Quỹ đạo',
      importanceWeight: 3,
      evaluationStatus,
      explanation: 'Sai.',
      correctKnowledge: 'Đúng.',
    });

    const eval1 = {
      claims: [claim('quỹ đạo là đường t'), claim('n t.')],
      coverageItems: [], strengths: [], weaknesses: [], suggestions: [],
    };
    const eval2 = {
      claims: [claim('Quỹ đạo là đường tròn t.')],
      coverageItems: [], strengths: [], weaknesses: [], suggestions: [],
    };
    assert.deepEqual(
      reconcileDualFullContextGradings(eval1, eval2).claims.map((c) => c.sourceText),
      ['Quỹ đạo là đường tròn t.']
    );
    assert.deepEqual(
      mergeClusterGradings([eval1, eval2]).claims.map((c) => c.sourceText),
      ['Quỹ đạo là đường tròn t.']
    );

    const missing = claim('n t.', 'MISSING');
    const withMissing = mergeClusterGradings([
      { claims: [missing], coverageItems: [], strengths: [], weaknesses: [], suggestions: [] },
      eval2,
    ]);
    assert.equal(withMissing.claims.length, 2);
    assert.ok(withMissing.claims.some((c) => c.evaluationStatus === 'MISSING'));
  });

  it('does not retain pure heading claims during either merge path', () => {
    const heading = {
      blockId: 'p1_heading', sourcePage: 1, sourceText: 'Công thức quãng đường:',
      chapter: 'Cơ học', concept: 'Tiêu đề', importanceWeight: 1,
      evaluationStatus: 'CORRECT', explanation: 'Đúng.', correctKnowledge: '',
    };
    const payload = { claims: [heading], coverageItems: [], strengths: [], weaknesses: [], suggestions: [] };
    assert.equal(reconcileDualFullContextGradings(payload, payload).claims.length, 0);
    assert.equal(mergeClusterGradings([payload]).claims.length, 0);
  });

  it('splits claims into 2 balanced halves and merges coverage with strict precedence', () => {
    const [c1, c2] = splitClaimsIntoTwoHalves(['c1', 'c2', 'c3', 'c4', 'c5']);
    assert.deepEqual(c1, ['c1', 'c2', 'c3']);
    assert.deepEqual(c2, ['c4', 'c5']);

    const merged = mergeGradedHalves(
      {
        claims: [{ id: 1 }, { id: 2 }],
        coverageItems: [
          { criterionId: 'crit_1', concept: 'Khái niệm A', status: 'MISSING' as const, suggestedAddition: 'Bổ sung A' },
          { criterionId: 'crit_2', concept: 'Khái niệm B', status: 'PARTIALLY_COVERED' as const, suggestedAddition: 'Thêm ví dụ B' },
          { criterionId: 'crit_3', concept: 'Khái niệm C', status: 'OUT_OF_SCOPE' as const, suggestedAddition: '' },
        ] as Array<{ criterionId: string; concept: string; status: 'COVERED' | 'PARTIALLY_COVERED' | 'MISSING' | 'OUT_OF_SCOPE'; suggestedAddition: string }>,
        strengths: ['Trình bày rõ ràng', 'Ghi đủ công thức'],
        weaknesses: ['Thiếu điều kiện nhiệt độ'],
        suggestions: ['Ôn lại Chương 2'],
      },
      {
        claims: [{ id: 3 }],
        coverageItems: [
          { criterionId: 'crit_1', concept: 'Khái niệm A', status: 'COVERED', suggestedAddition: '' },
          { criterionId: 'crit_2', concept: 'Khái niệm B', status: 'MISSING', suggestedAddition: 'Bổ sung B' },
          { criterionId: 'crit_3', concept: 'Khái niệm C', status: 'MISSING', suggestedAddition: 'Bổ sung C' },
        ],
        strengths: ['trình bày rõ ràng', 'Ví dụ sát SGK'],
        weaknesses: ['Thiếu điều kiện nhiệt độ', 'Nhầm đơn vị mol'],
        suggestions: ['Ôn lại Chương 2', 'Luyện thêm bài tập'],
      }
    );

    assert.equal(merged.claims.length, 3);
    assert.equal(merged.coverageItems.find((c) => c.criterionId === 'crit_1')?.status, 'COVERED');
    assert.equal(merged.coverageItems.find((c) => c.criterionId === 'crit_2')?.status, 'PARTIALLY_COVERED');
    assert.equal(merged.coverageItems.find((c) => c.criterionId === 'crit_3')?.status, 'MISSING');
    assert.deepEqual(merged.strengths, ['Trình bày rõ ràng', 'Ghi đủ công thức', 'Ví dụ sát SGK']);
    assert.deepEqual(merged.weaknesses, ['Thiếu điều kiện nhiệt độ', 'Nhầm đơn vị mol']);
    assert.deepEqual(merged.suggestions, ['Ôn lại Chương 2', 'Luyện thêm bài tập']);
  });
});

describe('adaptiveApiPlan — cross-provider verification & strong-only model selection', () => {
  it('never reuses the grading provider when >= 2 strong providers are configured', () => {
    const allStrong = { gemini: true, groq: true };

    const vFromGemini = selectCrossProviderVerifierModel({
      gradedByProvider: 'gemini',
      slot: 1,
      configuredProviders: allStrong,
    });
    assert.equal(vFromGemini.primaryProvider, 'groq');
    assert.equal(vFromGemini.primaryModel, GROQ_VERIFY_SLOT1_MODEL);
    assert.equal(vFromGemini.fallbackModel, GEMINI_STRONG_VERIFY_MODEL);
    assert.notEqual(vFromGemini.primaryProvider, 'gemini');

    const v1 = selectCrossProviderVerifierModel({
      gradedByProvider: 'gemini',
      slot: 2,
      configuredProviders: allStrong,
    });
    assert.equal(v1.primaryProvider, 'groq');
    assert.equal(v1.primaryModel, GROQ_VERIFY_SLOT2_MODEL);
    assert.notEqual(v1.primaryProvider, 'gemini');

    const vFromGroq = selectCrossProviderVerifierModel({
      gradedByProvider: 'groq',
      slot: 1,
      configuredProviders: allStrong,
    });
    assert.notEqual(vFromGroq.primaryProvider, 'groq');
    assert.equal(vFromGroq.primaryProvider, 'gemini');
    assert.equal(vFromGroq.primaryModel, GEMINI_STRONG_VERIFY_MODEL);

    const vNoGroq = selectCrossProviderVerifierModel({
      gradedByProvider: 'gemini',
      slot: 1,
      configuredProviders: { gemini: true, groq: false },
    });
    assert.equal(vNoGroq.primaryProvider, 'gemini');
    assert.equal(vNoGroq.primaryModel, GEMINI_STRONG_VERIFY_MODEL);

    const vDual = selectCrossProviderVerifierModel({
      gradedByProvider: 'gemini',
      gradedByProviders: ['gemini', 'groq'],
      slot: 1,
      configuredProviders: allStrong,
    });
    assert.equal(vDual.primaryProvider, 'groq');
    assert.equal(vDual.primaryModel, GROQ_VERIFY_SLOT1_MODEL);

    const vDualGroqGemini = selectCrossProviderVerifierModel({
      gradedByProvider: 'groq',
      gradedByProviders: ['groq', 'gemini'],
      slot: 1,
      configuredProviders: allStrong,
    });
    assert.equal(vDualGroqGemini.primaryProvider, 'gemini');
    assert.equal(vDualGroqGemini.primaryModel, 'gemini:gemini-3.1-flash-lite');
  });
});

describe('adaptiveApiPlan — scoped stage & slot API key resolution priority', () => {
  it('resolves exact provider+stage+slot -> short KEY_<STAGE>_<SLOT> -> numbered -> default', () => {
    const env = {
      GROQ_KEY_QUET_1: 'gsk_exact_quet_1',
      KEY_QUET_2: 'gsk_short_quet_2',
      GROQ_API_KEY_1: 'gsk_numbered_1',
      GROQ_API_KEY: 'gsk_default',
    };

    assert.equal(
      resolveScopedStageApiKey({ provider: 'groq', stage: 'QUET', slot: 1, env }),
      'gsk_exact_quet_1'
    );
    assert.equal(
      resolveScopedStageApiKey({ provider: 'groq', stage: 'QUET', slot: 2, env }),
      'gsk_short_quet_2'
    );
    assert.equal(
      resolveScopedStageApiKey({ provider: 'groq', stage: 'DO', slot: 1, env }),
      'gsk_numbered_1'
    );
    assert.equal(
      resolveScopedStageApiKey({ provider: 'groq', stage: 'DO', slot: 2, env }),
      'gsk_default'
    );
  });
});

describe('adaptiveApiPlan — 3-tier split cluster planner, scope fence & coverage check', () => {
  const makeSimplePage = (pageNumber: number, blockCount = 3, fillerLen = 90) => ({
    pageNumber,
    blocks: Array.from({ length: blockCount }, (_, idx) => ({
      blockId: `p${pageNumber}_b${idx + 1}`,
      pageNumber,
      textType: 'paragraph',
      extractedText: `Nội dung kiến thức trang ${pageNumber} đoạn ${idx + 1}: ${'kiến thức '.repeat(Math.max(1, Math.floor(fillerLen / 10)))}`,
    })),
  });

  it('implements default page split matrix: 1p->API1 only, 2p->P1/P2, 3p->P1-2/P3, 4p->P1-2/P3-4', () => {
    // 1 page -> 1 cluster on API 1 only
    const c1 = buildAdaptiveGradingClusters([makeSimplePage(1)]);
    assert.equal(c1.length, 1);
    assert.equal(c1[0].slot, 1);
    assert.deepEqual(c1[0].pageNumbers, [1]);

    // 2 pages -> Page 1 (API 1) and Page 2 (API 2)
    const c2 = buildAdaptiveGradingClusters([makeSimplePage(1), makeSimplePage(2)]);
    assert.equal(c2.length, 2);
    assert.equal(c2[0].slot, 1);
    assert.deepEqual(c2[0].pageNumbers, [1]);
    assert.equal(c2[1].slot, 2);
    assert.deepEqual(c2[1].pageNumbers, [2]);

    // 3 balanced pages -> Pages 1–2 (API 1) and Page 3 (API 2)
    const c3 = buildAdaptiveGradingClusters([
      makeSimplePage(1),
      makeSimplePage(2),
      makeSimplePage(3),
    ]);
    assert.equal(c3.length, 2);
    assert.equal(c3[0].slot, 1);
    assert.deepEqual(c3[0].pageNumbers, [1, 2]);
    assert.equal(c3[1].slot, 2);
    assert.deepEqual(c3[1].pageNumbers, [3]);

    // 3 pages where Page 1 is very heavy (>= 55% load) -> server rebalances to Page 1 (API 1) vs Pages 2–3 (API 2)
    const c3HeavyP1 = buildAdaptiveGradingClusters([
      makeSimplePage(1, 6, 300),
      makeSimplePage(2, 2, 80),
      makeSimplePage(3, 2, 80),
    ]);
    assert.equal(c3HeavyP1.length, 2);
    assert.deepEqual(c3HeavyP1[0].pageNumbers, [1]);
    assert.deepEqual(c3HeavyP1[1].pageNumbers, [2, 3]);

    // 4 normal pages -> Pages 1–2 (API 1) and Pages 3–4 (API 2)
    const c4 = buildAdaptiveGradingClusters([
      makeSimplePage(1),
      makeSimplePage(2),
      makeSimplePage(3),
      makeSimplePage(4),
    ]);
    assert.equal(c4.length, 2);
    assert.equal(c4[0].slot, 1);
    assert.deepEqual(c4[0].pageNumbers, [1, 2]);
    assert.equal(c4[1].slot, 2);
    assert.deepEqual(c4[1].pageNumbers, [3, 4]);
  });

  it('subdivides dense Pages 1–2 by blockId without splitting a formula from its explanation and alternates across API 1 & API 2', () => {
    const densePage1 = {
      pageNumber: 1,
      blocks: [
        { blockId: 'p1_b1', textType: 'heading', extractedText: '1. Định luật II Newton:' },
        { blockId: 'p1_b2', textType: 'formula', extractedText: 'F = m . a (lực tác dụng lên vật có khối lượng m gây ra gia tốc a).' },
        { blockId: 'p1_b3', textType: 'paragraph', extractedText: 'Trong đó: F là hợp lực (N), m là khối lượng (kg), a là gia tốc (m/s²). ' + 'Giải thích chi tiết '.repeat(40) },
        { blockId: 'p1_b4', textType: 'heading', extractedText: '2. Công thức vận tốc chuyển động thẳng biến đổi đều:' },
        { blockId: 'p1_b5', textType: 'formula', extractedText: 'v = v0 + a.t và s = v0.t + 1/2 a.t^2' },
        { blockId: 'p1_b6', textType: 'paragraph', extractedText: 'Trong đó: v0 là vận tốc ban đầu (m/s), a là gia tốc không đổi (m/s²), t là thời gian (s). ' + 'Phân tích bổ sung '.repeat(40) },
        { blockId: 'p1_b7', textType: 'formula', extractedText: 'v^2 - v0^2 = 2.a.s (công thức độc lập thời gian).' },
        { blockId: 'p1_b8', textType: 'paragraph', extractedText: 'Do đó khi vật chuyển động chậm dần đều thì a và v trái dấu. ' + 'Ví dụ minh họa '.repeat(40) },
      ],
    };
    const densePage2 = {
      pageNumber: 2,
      blocks: [
        { blockId: 'p2_b1', textType: 'heading', extractedText: '3. Định luật vạn vật hấp dẫn:' },
        { blockId: 'p2_b2', textType: 'formula', extractedText: 'F_hd = G . (m1 . m2) / r^2' },
        { blockId: 'p2_b3', textType: 'paragraph', extractedText: 'Trong đó: G = 6,67.10^-11 N.m²/kg², r là khoảng cách giữa hai chất điểm (m). ' + 'Áp dụng thực tế '.repeat(40) },
        { blockId: 'p2_b4', textType: 'formula', extractedText: 'P = m.g với g = G.M / (R + h)^2' },
        { blockId: 'p2_b5', textType: 'paragraph', extractedText: 'Trong đó: g là gia tốc rơi tự do tại độ cao h so với mặt đất. ' + 'Chú ý thêm '.repeat(40) },
      ],
    };
    const lightPage3 = makeSimplePage(3, 2, 100);
    const lightPage4 = makeSimplePage(4, 2, 100);

    // Atomic unit check: formula + "Trong đó:" MUST remain in the same atomic unit
    const p1Units = groupBlocksIntoAtomicUnits(
      densePage1.blocks.map((b) => ({
        pageNumber: 1,
        blockId: b.blockId,
        text: b.extractedText,
        textType: b.textType,
      }))
    );
    const newtonUnit = p1Units.find((u) => u.blocks.some((b) => b.blockId === 'p1_b2'));
    assert.ok(newtonUnit);
    assert.ok(newtonUnit.blocks.some((b) => b.blockId === 'p1_b1'), 'heading stays with formula');
    assert.ok(newtonUnit.blocks.some((b) => b.blockId === 'p1_b3'), 'explanation stays with formula');

    const clusters = buildAdaptiveGradingClusters([densePage1, densePage2, lightPage3, lightPage4]);
    // Pages 1–2 got subdivided into smaller clusters, total <= 4, no cluster spans > 2 pages
    assert.ok(clusters.length >= 3 && clusters.length <= 4);
    for (const cl of clusters) {
      assert.ok(cl.pageNumbers.length <= 2, 'No cluster may exceed 2 pages');
    }

    // Verify formula p1_b2 and its explanation p1_b3 ended up in the EXACT same cluster
    const clusterOfFormula = clusters.find((cl) => cl.blockIds.includes('p1_b2'));
    assert.ok(clusterOfFormula);
    assert.ok(clusterOfFormula.blockIds.includes('p1_b3'));

    // Verify all blockIds are disjoint and cover 100% of blocks
    const allIds = clusters.flatMap((cl) => cl.blockIds);
    assert.equal(new Set(allIds).size, allIds.length, 'Clusters must be strictly disjoint');
    assert.equal(allIds.length, 8 + 5 + 2 + 2);

    // Verify both API 1 and API 2 receive alternating clusters
    assert.equal(clusters[0].slot, 1);
    assert.equal(clusters[1].slot, 2);

    // Typical 2-page Physics 10 document (~7 formulas total) stays in 2 clusters (1 single parallel wave)
    const normalPhysicsP1 = {
      pageNumber: 1,
      blocks: [
        { blockId: 'np1_b1', textType: 'formula', extractedText: 'v_tb = s / t (tốc độ trung bình)' },
        { blockId: 'np1_b2', textType: 'paragraph', extractedText: 'Trong đó: s là quãng đường (m), t là thời gian (s).' },
        { blockId: 'np1_b3', textType: 'formula', extractedText: 'v = v0 + a.t (vận tốc chuyển động thẳng biến đổi đều)' },
        { blockId: 'np1_b4', textType: 'formula', extractedText: 'd = v0.t + 1/2 a.t^2 (độ dịch chuyển)' },
      ],
    };
    const normalPhysicsP2 = {
      pageNumber: 2,
      blocks: [
        { blockId: 'np2_b1', textType: 'formula', extractedText: 'v^2 - v0^2 = 2.a.d (công thức độc lập thời gian)' },
        { blockId: 'np2_b2', textType: 'formula', extractedText: 'F = m.a (định luật II Newton)' },
        { blockId: 'np2_b3', textType: 'formula', extractedText: 'P = m.g (trọng lực)' },
        { blockId: 'np2_b4', textType: 'formula', extractedText: 'F_ms = μ.N (lực ma sát trượt)' },
      ],
    };
    const normalClusters = buildAdaptiveGradingClusters([normalPhysicsP1, normalPhysicsP2]);
    assert.equal(normalClusters.length, 2, 'Normal 2-page physics doc must run in 1 parallel wave (2 clusters)');
    assert.equal(normalClusters[0].slot, 1);
    assert.equal(normalClusters[1].slot, 2);
  });

  it('enforces hard server-side blockId scope fence and detects uncovered pages/blocks for compensation', () => {
    const fenced = filterClaimsToAssignedCluster(
      [
        { blockId: 'p1_b1', sourcePage: 1, sourceText: 'Ngữ cảnh trang 1 (bị chấm lấn)' },
        { blockId: 'p3_b1', sourcePage: 3, sourceText: 'Mệnh đề đúng phạm vi trang 3' },
        { blockIds: ['p1_b2', 'p3_b2'], sourcePage: 3, sourceText: 'Mệnh đề giao biên' },
        { sourcePage: 4, sourceText: 'Mệnh đề không có blockId thuộc trang 4 được giao' },
        { sourcePage: 2, sourceText: 'Mệnh đề không có blockId thuộc trang 2 ngoài phạm vi' },
      ],
      ['p3_b1', 'p3_b2', 'p4_b1'],
      [3, 4]
    );

    assert.equal(fenced.length, 3);
    assert.deepEqual(
      fenced.map((c) => c.blockId || `page_${c.sourcePage}`),
      ['p3_b1', 'p3_b2', 'page_4']
    );

    // Coverage detector catches when Page 2 inside a [Page 1, Page 2] cluster is completely skipped
    const clusterBlocks = [
      { pageNumber: 1, blockId: 'p1_b1', text: 'Chuyển động thẳng đều có vận tốc không đổi theo thời gian.' },
      { pageNumber: 1, blockId: 'p1_b2', text: 'Công thức quãng đường s = v.t với v (m/s), t (s).' },
      { pageNumber: 2, blockId: 'p2_b1', text: 'Phương trình tọa độ chuyển động thẳng đều là x = x0 + v.t.' },
      { pageNumber: 2, blockId: 'p2_b2', text: 'Đồ thị tọa độ theo thời gian là một đường thẳng xiên góc.' },
    ];
    const covSkippedPage2 = findUncoveredGradableBlocks(clusterBlocks, [
      { blockId: 'p1_b1', sourcePage: 1, sourceText: 'Chuyển động thẳng đều có vận tốc không đổi theo thời gian.' },
      { blockId: 'p1_b2', sourcePage: 1, sourceText: 'Công thức quãng đường s = v.t với v (m/s), t (s).' },
    ]);
    assert.equal(covSkippedPage2.needsCompensation, true);
    assert.deepEqual(covSkippedPage2.missingPageNumbers, [2]);
    assert.deepEqual(
      covSkippedPage2.uncoveredBlocks.map((b) => b.blockId),
      ['p2_b1', 'p2_b2']
    );

    // Continuation blocks ("Trong đó: ...") attached to a covered formula do NOT falsely trigger compensation
    const formulaWithContinuation = [
      { pageNumber: 1, blockId: 'f1', text: 'Công thức quãng đường chuyển động thẳng đều: s = v.t' },
      { pageNumber: 1, blockId: 'f2', text: 'Trong đó: s là quãng đường (m), v là tốc độ (m/s), t là thời gian (s).' },
      { pageNumber: 1, blockId: 'f3', text: 'Định luật II Newton: F = m.a' },
      { pageNumber: 1, blockId: 'f4', text: 'Trong đó: F là hợp lực (N), m là khối lượng (kg), a là gia tốc (m/s²).' },
    ];
    const covGrouped = findUncoveredGradableBlocks(formulaWithContinuation, [
      { blockId: 'f1', sourcePage: 1, sourceText: 'Công thức quãng đường chuyển động thẳng đều: s = v.t' },
      { blockId: 'f3', sourcePage: 1, sourceText: 'Định luật II Newton: F = m.a' },
    ]);
    assert.equal(covGrouped.needsCompensation, false);
    assert.equal(covGrouped.uncoveredBlocks.length, 0);

    // Full coverage needs no compensation
    const covFull = findUncoveredGradableBlocks(clusterBlocks, [
      { blockId: 'p1_b1', sourcePage: 1, sourceText: 'Chuyển động thẳng đều' },
      { blockId: 'p1_b2', sourcePage: 1, sourceText: 's = v.t' },
      { blockId: 'p2_b1', sourcePage: 2, sourceText: 'x = x0 + v.t' },
      { blockId: 'p2_b2', sourcePage: 2, sourceText: 'Đồ thị tọa độ' },
    ]);
    assert.equal(covFull.needsCompensation, false);
    assert.equal(covFull.missingPageNumbers.length, 0);

    // Read-only context excludes assigned blocks and stays within maxChars
    const roCtx = buildCompactReadOnlyContext(
      [makeSimplePage(1, 2, 120), makeSimplePage(2, 2, 120)],
      ['p2_b1', 'p2_b2'],
      1000
    );
    assert.match(roCtx, /TRANG 1 \(CHỈ ĐỌC NGỮ CẢNH\)/);
    assert.doesNotMatch(roCtx, /p2_b1/);
    assert.ok(roCtx.length <= 1000);

    // Merging multiple clusters preserves order, deduplicates overlap preferring higher severity, and merges coverage
    const merged = mergeClusterGradings([
      {
        claims: [
          {
            blockId: 'p1_b1',
            sourcePage: 1,
            sourceText: 'Mệnh đề 1',
            chapter: 'C1',
            concept: 'K1',
            importanceWeight: 3,
            evaluationStatus: 'CORRECT',
            explanation: 'Đúng',
            correctKnowledge: 'Đúng',
          },
        ],
        coverageItems: [{ criterionId: 'KT01', concept: 'A', status: 'MISSING' }],
        strengths: [{ title: 'Mạch lạc', detail: 'Tốt' }],
        weaknesses: [],
        suggestions: [],
      },
      {
        claims: [
          {
            blockId: 'p3_b1',
            sourcePage: 3,
            sourceText: 's = v + t',
            chapter: 'C1',
            concept: 'Quãng đường',
            importanceWeight: 3,
            evaluationStatus: 'INCORRECT',
            errorSpan: 's = v + t',
            explanation: 'Sai phép toán',
            correctKnowledge: 's = v.t',
          },
        ],
        coverageItems: [{ criterionId: 'KT01', concept: 'A', status: 'COVERED' }],
        strengths: [{ title: 'mạch lạc', detail: 'Tốt' }],
        weaknesses: [{ title: 'Sai công thức trang 3', detail: 's = v + t' }],
        suggestions: [{ priority: 1, title: 'Ôn lại công thức', description: 'Sửa s = v.t' }],
      },
    ]);
    assert.equal(merged.claims.length, 2);
    assert.equal(merged.claims[1].evaluationStatus, 'INCORRECT');
    assert.equal(merged.coverageItems[0].status, 'COVERED');
    assert.equal(merged.strengths.length, 1);
    assert.equal(merged.weaknesses.length, 1);
  });
});

