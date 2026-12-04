import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findUncoveredAssignedBlockIds,
  normalizeSalvagedClaim,
  salvageTruncatedGradingPayload,
} from './gradingSalvage.js';

const cutOff = `{"claims":[
{"blockId":"p1_b1","sourcePage":1,"sourceText":"Gia tốc đặc trưng cho sự thay đổi vận tốc","chapter":"C1","concept":"Gia tốc","importanceWeight":3,"evaluationStatus":"CORRECT","explanation":"Đúng chuẩn.","correctKnowledge":""},
{"blockId":"p1_b2","sourcePage":1,"sourceText":"a = (v - v0) / t","chapter":"C1","concept":"Gia tốc","importanceWeight":3,"evaluationStatus":"PARTIALLY_CORRECT","explanation":"Thiếu điều kiện t > t0","correctKnowledge":"a = (v-v0)/(t-t0)","errorSpan":"a = (v - v0) / t","shortFix":"Thêm điều kiện t > t0"},
{"blockId":"p2_b1","sourcePage":2,"sourceText":"Trong chuyển động thẳng đều gia tốc bằng 0","chapter":"C1","concept":"Chuyển động thẳng đều","importanceWeight":2,"evaluationStatus":"CORRECT","explanation":"Đúng chuẩn."},
{"blockId":"p2_b2","sourcePage":2,"sourceText":"Quãng đường s = v`;

test('salvageTruncatedGradingPayload keeps only complete claim objects and flags the cut section', () => {
  const salvaged = salvageTruncatedGradingPayload(cutOff);
  assert.equal(salvaged.claims.length, 3);
  assert.deepEqual(salvaged.truncatedSections, ['claims']);
  assert.equal(salvaged.claims[0].blockId, 'p1_b1');
  assert.equal(salvaged.claims[2].blockId, 'p2_b1');
});

test('salvageTruncatedGradingPayload never invents data and ignores trailing partial sections', () => {
  // claims array closes cleanly, then the model was cut off inside coverageItems
  const closedClaims = [
    '{"claims":[',
    '{"blockId":"p1_b1","sourcePage":1,"sourceText":"Gia tốc đặc trưng cho sự thay đổi vận tốc","evaluationStatus":"CORRECT"},',
    '{"blockId":"p1_b2","sourcePage":1,"sourceText":"a = (v - v0) / t","evaluationStatus":"PARTIALLY_CORRECT"},',
    '{"blockId":"p2_b1","sourcePage":2,"sourceText":"Trong chuyển động thẳng đều gia tốc bằng 0","evaluationStatus":"CORRECT"}',
    '],"coverageItems":[{"criterionId":"KT01","status":"COVERED"},{"criterionId":"KT02"',
  ].join('');
  const salvaged = salvageTruncatedGradingPayload(closedClaims);
  assert.equal(salvaged.claims.length, 3);
  assert.equal(salvaged.coverageItems.length, 1);
  assert.deepEqual(salvaged.truncatedSections, ['coverageItems']);
});

test('salvageTruncatedGradingPayload fast-path accepts an intact payload even when flagged as truncated', () => {
  const intact = `{"claims":[{"blockId":"p1_b1","sourcePage":1,"sourceText":"s = v.t","evaluationStatus":"CORRECT"}],"coverageItems":[],"strengths":[],"weaknesses":[],"suggestions":[]}`;
  const salvaged = salvageTruncatedGradingPayload(intact);
  assert.equal(salvaged.claims.length, 1);
  assert.deepEqual(salvaged.truncatedSections, []);
});

test('salvageTruncatedGradingPayload returns an empty envelope for prose without JSON', () => {
  const salvaged = salvageTruncatedGradingPayload('Xin chào, tôi không thể chấm bài này.');
  assert.equal(salvaged.claims.length, 0);
  assert.deepEqual(salvaged.truncatedSections, []);
});

test('normalizeSalvagedClaim drops entries without verbatim source text or status', () => {
  assert.equal(normalizeSalvagedClaim({ blockId: 'p1_b1', evaluationStatus: 'CORRECT' }), null);
  assert.equal(normalizeSalvagedClaim({ sourceText: 's = v.t' }), null);

  const normalized = normalizeSalvagedClaim({
    blockId: 'p1_b2',
    sourcePage: '2',
    sourceText: '  a = (v - v0)/t ',
    importanceWeight: 9,
    evaluationStatus: 'incorrect',
    errorSpan: ' a = (v - v0)/t ',
    shortFix: 'Thiếu điều kiện',
  });
  assert.ok(normalized);
  assert.equal(normalized!.sourcePage, 2);
  assert.equal(normalized!.sourceText, 'a = (v - v0)/t');
  assert.equal(normalized!.evaluationStatus, 'INCORRECT');
  assert.equal(normalized!.importanceWeight, 2, 'out-of-range weight falls back to 2');
  assert.equal(normalized!.errorSpan, 'a = (v - v0)/t');
});

test('findUncoveredAssignedBlockIds reports blocks missing from a cut-off grading', () => {
  const claims = [
    { blockId: 'p1_b1' },
    { blockIds: ['p1_b2', 'p1_b3'] },
    { sourcePage: 1 } as { blockId?: string; blockIds?: string[] },
  ];
  assert.deepEqual(findUncoveredAssignedBlockIds(['p1_b1', 'p1_b2', 'p1_b3'], claims), []);
  assert.deepEqual(findUncoveredAssignedBlockIds(['p1_b1', 'p2_b1'], claims), ['p2_b1']);
});

test('salvage acceptance requires full block coverage — a cut-off grading is never reported as complete', async () => {
  const { findUncoveredGradableBlocks } = await import('./adaptiveApiPlan.js');
  const { isNonGradableLeadInClaim } = await import('./semanticBlocks.js');

  const blocks = [
    { pageNumber: 1, blockId: 'p1_b1', text: 'Gia tốc đặc trưng cho sự thay đổi vận tốc theo thời gian' },
    { pageNumber: 1, blockId: 'p1_b2', text: 'Trong chuyển động thẳng đều, gia tốc luôn bằng không' },
    { pageNumber: 2, blockId: 'p2_b1', text: 'Quãng đường đi được tính bằng công thức s = v.t' },
    { pageNumber: 2, blockId: 'p2_b2', text: 'Vận tốc trung bình bằng thương của quãng đường và thời gian' },
  ];

  const salvageClaims = (raw: string) =>
    salvageTruncatedGradingPayload(raw).claims
      .map((c) => normalizeSalvagedClaim(c))
      .filter((c): c is NonNullable<typeof c> => c !== null);

  // Claim 3 omits blockId and only carries sourcePage — coverage must still be recognised via text overlap
  const goodTail =
    '{"claims":[' +
    '{"blockId":"p1_b1","sourcePage":1,"sourceText":"Gia tốc đặc trưng cho sự thay đổi vận tốc theo thời gian","evaluationStatus":"CORRECT"},' +
    '{"blockId":"p1_b2","sourcePage":1,"sourceText":"Trong chuyển động thẳng đều, gia tốc luôn bằng không","evaluationStatus":"CORRECT"},' +
    '{"sourcePage":2,"sourceText":"Quãng đường đi được tính bằng công thức s = v.t","evaluationStatus":"CORRECT"},' +
    '{"blockId":"p2_b2","sourcePage":2,"sourceText":"Vận tốc trung bình bằng thương của quãng đường và thời gian","evaluationStatus":"CORRECT"},' +
    '{"sourcePage":2,"sourceText":"Ví dụ: ô tô đi 60 km trong';

  const covered = findUncoveredGradableBlocks(blocks, salvageClaims(goodTail), isNonGradableLeadInClaim);
  assert.deepEqual(covered.uncoveredBlocks, [], 'full coverage must be accepted');

  // Truncated before the last two blocks were graded: must be rejected so no partial report ships
  const partialTail =
    '{"claims":[' +
    '{"blockId":"p1_b1","sourcePage":1,"sourceText":"Gia tốc đặc trưng cho sự thay đổi vận tốc theo thời gian","evaluationStatus":"CORRECT"},' +
    '{"blockId":"p1_b2","sourcePage":1,"sourceText":"Trong chuyển động thẳng đều, gia tốc luôn bằng không","evaluationStatus":"CORRECT"},' +
    '{"blockId":"p2_b1","sourceText":"Quãng đ';

  const uncovered = findUncoveredGradableBlocks(blocks, salvageClaims(partialTail), isNonGradableLeadInClaim);
  assert.deepEqual(
    uncovered.uncoveredBlocks.map((b) => b.blockId),
    ['p2_b1', 'p2_b2'],
    'missing blocks must be detected so the partial salvage is refused'
  );
});
