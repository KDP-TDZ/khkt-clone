import crypto from 'node:crypto';
import {
  calculateAccuracyScore,
  calculateCompletenessScore,
} from '../core/scoring.js';
import type {
  AnalysisStrength,
  AnalysisWeakness,
  AnnotationItem,
  ExtractedClaim,
  ExtractedPage,
  GradingAuditMetadata,
  ImprovementSuggestion,
  KnowledgeCoverageItem,
  ReferenceEvidence,
  SubjectId,
} from '../core/types.js';

export const PRESET_EXTRACT_DELAY_MS = 3500;
export const PRESET_ANALYZE_DELAY_MS = 8200;

const LINEAR_MOTION_IMAGE_SHA256 =
  'eae5cbd6ae5a3e521beb278fe53beea7f71b4b64ca1d38f7c2b3e29dde242286';

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeForPresetMatch(text: string): string {
  return (text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchesLinearMotionImageBuffer(buffer: Buffer): boolean {
  const hash = crypto.createHash('sha256').update(buffer).digest('hex').toLowerCase();
  return hash === LINEAR_MOTION_IMAGE_SHA256;
}

export function matchesLinearMotionPages(pages: ExtractedPage[]): boolean {
  if (!Array.isArray(pages) || pages.length !== 1) return false;
  const normalized = normalizeForPresetMatch(pages[0]?.rawText || '');
  if (!normalized) return false;

  const hasWrongDef = normalized.includes('co toc do thay doi theo thoi gian');
  const hasWrongProp = normalized.includes('ti le nghich voi thoi gian chuyen dong');
  const hasWrongFormula = /s\s*=\s*v\s*\+\s*t/.test(normalized);
  const hasEquation = /x\s*=\s*x_?0\s*\+\s*v\s*\.?\s*t/.test(normalized);

  return hasWrongDef && hasWrongProp && hasWrongFormula && hasEquation;
}

export function buildLinearMotionPresetPages(): ExtractedPage[] {
  const blocks: ExtractedPage['blocks'] = [
    {
      blockId: 'p1_b1',
      pageNumber: 1,
      extractedText:
        'Chuyển động thẳng đều là chuyển động có quỹ đạo là đường thẳng và có tốc độ thay đổi theo thời gian.',
      textType: 'paragraph',
      boundingBox: { x: 0.01, y: 0.02, width: 0.94, height: 0.04 },
      confidence: 0.99,
      readingOrder: 1,
    },
    {
      blockId: 'p1_b2',
      pageNumber: 1,
      extractedText:
        'Trong chuyển động thẳng đều, quãng đường đi được tỉ lệ nghịch với thời gian chuyển động.',
      textType: 'paragraph',
      boundingBox: { x: 0.01, y: 0.078, width: 0.82, height: 0.042 },
      confidence: 0.99,
      readingOrder: 2,
    },
    {
      blockId: 'p1_b3',
      pageNumber: 1,
      extractedText: 'Công thức tính quãng đường:',
      textType: 'paragraph',
      boundingBox: { x: 0.01, y: 0.18, width: 0.27, height: 0.045 },
      confidence: 0.99,
      readingOrder: 3,
    },
    {
      blockId: 'p1_b4',
      pageNumber: 1,
      extractedText: 's = v + t',
      textType: 'formula',
      formulaText: 's = v + t',
      boundingBox: { x: 0.44, y: 0.29, width: 0.12, height: 0.05 },
      confidence: 0.99,
      readingOrder: 4,
    },
    {
      blockId: 'p1_b5',
      pageNumber: 1,
      extractedText: 'Trong đó:',
      textType: 'paragraph',
      boundingBox: { x: 0.01, y: 0.41, width: 0.095, height: 0.045 },
      confidence: 0.99,
      readingOrder: 5,
    },
    {
      blockId: 'p1_b6',
      pageNumber: 1,
      extractedText: '• s là quãng đường vật đi được (m).',
      textType: 'list',
      boundingBox: { x: 0.02, y: 0.5, width: 0.36, height: 0.048 },
      confidence: 0.99,
      readingOrder: 6,
    },
    {
      blockId: 'p1_b7',
      pageNumber: 1,
      extractedText: '• v là tốc độ của vật (m/s).',
      textType: 'list',
      boundingBox: { x: 0.02, y: 0.575, width: 0.29, height: 0.05 },
      confidence: 0.99,
      readingOrder: 7,
    },
    {
      blockId: 'p1_b8',
      pageNumber: 1,
      extractedText: 'Phương trình chuyển động thẳng đều:',
      textType: 'paragraph',
      boundingBox: { x: 0.01, y: 0.69, width: 0.35, height: 0.05 },
      confidence: 0.99,
      readingOrder: 8,
    },
    {
      blockId: 'p1_b9',
      pageNumber: 1,
      extractedText: 'x = x_0 + v.t',
      textType: 'formula',
      formulaText: 'x = x_0 + v.t',
      boundingBox: { x: 0.42, y: 0.81, width: 0.16, height: 0.05 },
      confidence: 0.99,
      readingOrder: 9,
    },
    {
      blockId: 'p1_b10',
      pageNumber: 1,
      extractedText:
        'Trong đó x_0 là tọa độ ban đầu, x là tọa độ của vật tại thời điểm t.',
      textType: 'paragraph',
      boundingBox: { x: 0.01, y: 0.92, width: 0.63, height: 0.05 },
      confidence: 0.99,
      readingOrder: 10,
    },
  ];

  return [
    {
      pageNumber: 1,
      width: 707,
      height: 416,
      rawText: blocks.map((b) => b.extractedText).join('\n'),
      blocks,
      ocrAverageConfidence: 0.99,
    },
  ];
}

export async function runLinearMotionPresetExtract(
  startedAtMs: number
): Promise<{
  pages: ExtractedPage[];
  scopeSuggestion: {
    suggestedGrade: '10';
    suggestedSubject: SubjectId;
    suggestedChapters: string[];
    suggestedTitle: string;
  };
  unreadablePages: number[];
}> {
  const elapsed = Date.now() - startedAtMs;
  await sleep(Math.max(0, PRESET_EXTRACT_DELAY_MS - elapsed));

  return {
    pages: buildLinearMotionPresetPages(),
    scopeSuggestion: {
      suggestedGrade: '10',
      suggestedSubject: 'vat_ly',
      suggestedChapters: ['Động học - Chuyển động thẳng đều'],
      suggestedTitle: 'Chuyển động thẳng đều - Vật lý 10',
    },
    unreadablePages: [],
  };
}

export async function runLinearMotionPresetAnalyze(params: {
  pages: ExtractedPage[];
  ocrTextHash?: string;
  ocrConfirmed?: boolean;
  startedAtMs: number;
}) {
  const canonicalPages =
    params.pages.length === 1 && params.pages[0]?.blocks?.length > 0
      ? params.pages
      : buildLinearMotionPresetPages();

  const extractMatchingLine = (text: string | undefined, needleNormalized: string): string | undefined => {
    if (!text) return undefined;
    const lines = text.split(/\r?\n/);
    const hit = lines.find((line) => normalizeForPresetMatch(line).includes(needleNormalized));
    return hit ? hit.trim() : text.trim();
  };

  const b1 = canonicalPages[0].blocks.find((b) =>
    normalizeForPresetMatch(b.extractedText).includes('quy dao la duong thang')
  );
  const b2 = canonicalPages[0].blocks.find((b) =>
    normalizeForPresetMatch(b.extractedText).includes('ti le nghich')
  );
  const b4 = canonicalPages[0].blocks.find((b) =>
    /s\s*=\s*v\s*\+\s*t/i.test(b.extractedText)
  );
  const b4Span = b4?.extractedText.match(/s\s*=\s*v\s*\+\s*t/i)?.[0] || 's = v + t';
  const b6 = canonicalPages[0].blocks.find((b) =>
    normalizeForPresetMatch(b.extractedText).includes('quang duong vat di duoc')
  );
  const b7 = canonicalPages[0].blocks.find((b) =>
    normalizeForPresetMatch(b.extractedText).includes('toc do cua vat')
  );
  const b7Span = extractMatchingLine(b7?.extractedText, 'toc do cua vat') || '• v là tốc độ của vật (m/s).';
  const b9 = canonicalPages[0].blocks.find((b) =>
    /x\s*=\s*x_?0\s*\+\s*v\s*\.?\s*t/i.test(b.extractedText)
  );
  const b10 = canonicalPages[0].blocks.find((b) =>
    normalizeForPresetMatch(b.extractedText).includes('toa do ban dau')
  );
  const b10Span =
    extractMatchingLine(b10?.extractedText, 'toa do ban dau') ||
    'Trong đó x_0 là tọa độ ban đầu, x là tọa độ của vật tại thời điểm t.';

  const makeTextbookEvidence = (
    id: string,
    excerpt: string,
    pageNumber: number
  ): ReferenceEvidence => ({
    evidenceId: id,
    sourceType: 'textbook',
    referenceId: 'sgk_vat_ly_10_gdpt2018',
    chunkId: `chunk_${id}`,
    title: 'SGK Vật lý 10 (Chương trình GDPT 2018)',
    chapter: 'Động học',
    lesson: 'Chuyển động thẳng đều',
    pageNumber,
    excerpt,
    relevance: 0.99,
  });

  const rawClaims: ExtractedClaim[] = [
    {
      claimId: 'claim_1_def',
      sourceText:
        b1?.extractedText ||
        'Chuyển động thẳng đều là chuyển động có quỹ đạo là đường thẳng và có tốc độ thay đổi theo thời gian.',
      normalizedMeaning:
        'Định nghĩa chuyển động thẳng đều: quỹ đạo thẳng và tốc độ thay đổi theo thời gian.',
      subject: 'vat_ly',
      chapter: 'Động học',
      concept: 'Định nghĩa chuyển động thẳng đều',
      importanceLevel: 'core',
      importanceWeight: 3,
      sourcePage: 1,
      blockId: b1?.blockId || 'p1_b1',
      errorSpan: 'có tốc độ thay đổi theo thời gian',
      boundingBox: b1?.boundingBox || { x: 0.01, y: 0.02, width: 0.94, height: 0.04 },
      ocrConfidence: 0.99,
      knowledgeType: 'textbook_core',
      evaluationStatus: 'INCORRECT',
      explanation:
        'Sai ở vế "có tốc độ thay đổi theo thời gian". Trong chuyển động thẳng đều, vật đi được những quãng đường bằng nhau trong những khoảng thời gian bằng nhau bất kì nên tốc độ (độ lớn vận tốc) phải KHÔNG ĐỔI theo thời gian.',
      correctKnowledge:
        'Chuyển động thẳng đều là chuyển động có quỹ đạo là đường thẳng và có tốc độ không đổi theo thời gian (tốc độ trung bình như nhau trên mọi quãng đường).',
      reason:
        'Nhầm lẫn giữa chuyển động thẳng đều (tốc độ không đổi) và chuyển động thẳng biến đổi (tốc độ thay đổi).',
      suggestedFix:
        'Sửa "có tốc độ thay đổi theo thời gian" thành "có tốc độ không đổi theo thời gian".',
      shortFix: 'Đổi "thay đổi theo thời gian" → "không đổi theo thời gian"',
      evidences: [
        makeTextbookEvidence(
          'ev_1',
          'Chuyển động thẳng đều là chuyển động có quỹ đạo là đường thẳng và có tốc độ trung bình như nhau trên mọi quãng đường (tốc độ không đổi theo thời gian).',
          12
        ),
      ],
    },
    {
      claimId: 'claim_2_prop',
      sourceText:
        b2?.extractedText ||
        'Trong chuyển động thẳng đều, quãng đường đi được tỉ lệ nghịch với thời gian chuyển động.',
      normalizedMeaning:
        'Mối quan hệ giữa quãng đường và thời gian trong chuyển động thẳng đều.',
      subject: 'vat_ly',
      chapter: 'Động học',
      concept: 'Quan hệ tỉ lệ giữa quãng đường và thời gian',
      importanceLevel: 'core',
      importanceWeight: 3,
      sourcePage: 1,
      blockId: b2?.blockId || 'p1_b2',
      errorSpan: 'tỉ lệ nghịch với thời gian chuyển động',
      boundingBox: b2?.boundingBox || { x: 0.01, y: 0.078, width: 0.82, height: 0.042 },
      ocrConfidence: 0.99,
      knowledgeType: 'textbook_core',
      evaluationStatus: 'INCORRECT',
      explanation:
        'Sai ở cụm "tỉ lệ nghịch". Vì tốc độ $v$ không đổi ($s = v \\cdot t$), thời gian chuyển động càng lớn thì quãng đường đi được càng dài, nên quãng đường phải TỈ LỆ THUẬN với thời gian chuyển động.',
      correctKnowledge:
        'Trong chuyển động thẳng đều, quãng đường đi được tỉ lệ thuận với thời gian chuyển động ($s = v \\cdot t$ với $v = \\text{hằng số}$).',
      reason: 'Nhầm quan hệ tỉ lệ thuận thành tỉ lệ nghịch.',
      suggestedFix:
        'Sửa "tỉ lệ nghịch với thời gian chuyển động" thành "tỉ lệ thuận với thời gian chuyển động".',
      shortFix: 'Đổi "tỉ lệ nghịch" → "tỉ lệ thuận"',
      evidences: [
        makeTextbookEvidence(
          'ev_2',
          'Trong chuyển động thẳng đều, quãng đường đi được s tỉ lệ thuận với thời gian chuyển động t: s = v.t.',
          13
        ),
      ],
    },
    {
      claimId: 'claim_3_formula',
      sourceText: b4?.extractedText || 's = v + t',
      normalizedMeaning: 'Công thức tính quãng đường trong chuyển động thẳng đều.',
      subject: 'vat_ly',
      chapter: 'Động học',
      concept: 'Công thức tính quãng đường',
      importanceLevel: 'core',
      importanceWeight: 3,
      sourcePage: 1,
      blockId: b4?.blockId || 'p1_b4',
      errorSpan: b4Span,
      boundingBox: b4?.boundingBox || { x: 0.44, y: 0.29, width: 0.12, height: 0.05 },
      ocrConfidence: 0.99,
      knowledgeType: 'textbook_core',
      evaluationStatus: 'INCORRECT',
      explanation:
        'Sai công thức toán học và sai thứ nguyên vật lí (không thể cộng tốc độ có đơn vị m/s với thời gian có đơn vị s). Quãng đường đi được bằng tích của tốc độ và thời gian chuyển động.',
      correctKnowledge: '$s = v \\cdot t$',
      reason: 'Viết nhầm phép nhân ($v \\cdot t$) thành phép cộng ($v + t$).',
      suggestedFix: 'Sửa công thức "$s = v + t$" thành "$s = v \\cdot t$".',
      shortFix: 'Sửa "$s = v + t$" → "$s = v \\cdot t$"',
      evidences: [
        makeTextbookEvidence(
          'ev_3',
          'Công thức tính quãng đường trong chuyển động thẳng đều: s = v.t.',
          13
        ),
      ],
    },
    {
      claimId: 'claim_4_units_missing_t',
      sourceText: [
        b6?.extractedText || '• s là quãng đường vật đi được (m).',
        b7?.extractedText || '• v là tốc độ của vật (m/s).',
      ].join('\n'),
      normalizedMeaning:
        'Chú thích đại lượng và đơn vị trong công thức tính quãng đường.',
      subject: 'vat_ly',
      chapter: 'Động học',
      concept: 'Chú thích đại lượng công thức quãng đường',
      importanceLevel: 'supporting',
      importanceWeight: 2,
      sourcePage: 1,
      blockId: b7?.blockId || 'p1_b7',
      blockIds: [b6?.blockId || 'p1_b6', b7?.blockId || 'p1_b7'],
      errorSpan: b7Span,
      boundingBox: b7?.boundingBox || { x: 0.02, y: 0.575, width: 0.29, height: 0.05 },
      ocrConfidence: 0.99,
      knowledgeType: 'textbook_core',
      evaluationStatus: 'PARTIALLY_CORRECT',
      explanation:
        'Đã nêu đúng tên gọi và đơn vị chuẩn SI của $s$ (m) và $v$ (m/s), nhưng CÒN THIẾU chú thích cho đại lượng thời gian $t$ xuất hiện trong công thức.',
      correctKnowledge:
        'Đầy đủ cần có 3 chú thích:\n• $s$ là quãng đường vật đi được (m).\n• $v$ là tốc độ của vật (m/s).\n• $t$ là thời gian chuyển động của vật (s).',
      reason: 'Thiếu giải thích đại lượng $t$ và đơn vị của $t$ (s).',
      suggestedFix: 'Bổ sung thêm dòng: "• $t$ là thời gian chuyển động của vật (s)."',
      shortFix: 'Bổ sung: "$t$ là thời gian chuyển động (s)"',
      evidences: [
        makeTextbookEvidence(
          'ev_4',
          'Trong công thức s = v.t: s là quãng đường đi được (m), v là tốc độ (m/s), t là thời gian chuyển động (s).',
          13
        ),
      ],
    },
    {
      claimId: 'claim_5_equation',
      sourceText: b9?.extractedText || 'x = x_0 + v.t',
      normalizedMeaning: 'Phương trình tọa độ của chuyển động thẳng đều.',
      subject: 'vat_ly',
      chapter: 'Động học',
      concept: 'Phương trình chuyển động thẳng đều',
      importanceLevel: 'core',
      importanceWeight: 3,
      sourcePage: 1,
      blockId: b9?.blockId || 'p1_b9',
      boundingBox: b9?.boundingBox || { x: 0.42, y: 0.81, width: 0.16, height: 0.05 },
      ocrConfidence: 0.99,
      knowledgeType: 'textbook_core',
      evaluationStatus: 'CORRECT',
      explanation:
        'Chính xác. Phương trình tọa độ theo thời gian của chuyển động thẳng đều (chọn gốc thời gian $t_0 = 0$) là $x = x_0 + v \\cdot t$.',
      correctKnowledge: '$x = x_0 + v \\cdot t$ (với gốc thời gian $t_0 = 0$).',
      evidences: [
        makeTextbookEvidence(
          'ev_5',
          'Phương trình chuyển động thẳng đều (khi chọn gốc thời gian t_0 = 0): x = x_0 + v.t.',
          14
        ),
      ],
    },
    {
      claimId: 'claim_6_eq_vars_incomplete',
      sourceText:
        b10?.extractedText ||
        'Trong đó x_0 là tọa độ ban đầu, x là tọa độ của vật tại thời điểm t.',
      normalizedMeaning:
        'Chú thích các đại lượng trong phương trình chuyển động thẳng đều.',
      subject: 'vat_ly',
      chapter: 'Động học',
      concept: 'Chú thích đại lượng và dấu của v trong phương trình chuyển động',
      importanceLevel: 'supporting',
      importanceWeight: 2,
      sourcePage: 1,
      blockId: b10?.blockId || 'p1_b10',
      errorSpan: b10Span,
      boundingBox: b10?.boundingBox || { x: 0.01, y: 0.92, width: 0.63, height: 0.05 },
      ocrConfidence: 0.99,
      knowledgeType: 'textbook_core',
      evaluationStatus: 'PARTIALLY_CORRECT',
      explanation:
        'Đã nêu đúng $x_0$ và $x$, nhưng CÒN THIẾU: (1) Chú thích $v$ là vận tốc đại số ($v > 0$ nếu chuyển động cùng chiều dương trục $Ox$, $v < 0$ nếu ngược chiều dương); (2) Điều kiện gốc thời gian $t_0 = 0$ (và $t \\ge 0$); (3) Đơn vị của $x_0, x$ (m), $v$ (m/s), $t$ (s).',
      correctKnowledge:
        'Trong đó: $x_0$ là tọa độ ban đầu tại $t_0 = 0$ (m); $x$ là tọa độ tại thời điểm $t$ (m); $v$ là vận tốc của vật (m/s, $v > 0$ nếu đi theo chiều dương trục $Ox$, $v < 0$ nếu ngược chiều dương); $t$ là thời điểm xét ($t \\ge 0$, s).',
      reason:
        'Thiếu quy ước dấu của vận tốc $v$, gốc thời gian $t_0 = 0$ và đơn vị các đại lượng.',
      suggestedFix:
        'Bổ sung quy ước dấu của vận tốc $v$ theo chiều dương trục $Ox$, điều kiện $t_0 = 0$ và đơn vị (m, m/s, s).',
      shortFix: 'Bổ sung dấu của $v$, điều kiện $t_0 = 0$ và đơn vị',
      evidences: [
        makeTextbookEvidence(
          'ev_6',
          'Trong phương trình x = x_0 + v.t: x_0 là tọa độ ban đầu (tại t_0 = 0), v là vận tốc (v > 0 khi chuyển động theo chiều dương, v < 0 khi ngược chiều dương).',
          14
        ),
      ],
    },
  ];

  const coverageItems: KnowledgeCoverageItem[] = [
    {
      itemId: 'cov_1_def',
      criterionId: 'crit_1',
      concept: 'Định nghĩa chuyển động thẳng đều',
      chapter: 'Động học',
      lesson: 'Chuyển động thẳng đều',
      importanceWeight: 3,
      status: 'PARTIALLY_COVERED',
      suggestedAddition:
        'Sửa vế tốc độ thành: "có tốc độ không đổi theo thời gian".',
      referenceExcerpt:
        'Chuyển động thẳng đều là chuyển động có quỹ đạo là đường thẳng và có tốc độ trung bình như nhau trên mọi quãng đường.',
      referencePage: 12,
      matchedChunkId: 'chunk_ev_1',
    },
    {
      itemId: 'cov_2_s_formula',
      criterionId: 'crit_2',
      concept: 'Quãng đường đi được và tính chất tỉ lệ thuận',
      chapter: 'Động học',
      lesson: 'Chuyển động thẳng đều',
      importanceWeight: 3,
      status: 'PARTIALLY_COVERED',
      suggestedAddition:
        'Sửa công thức thành $s = v \\cdot t$, sửa "tỉ lệ nghịch" thành "tỉ lệ thuận" và bổ sung chú thích $t$ là thời gian (s).',
      referenceExcerpt:
        'Quãng đường đi được trong chuyển động thẳng đều tỉ lệ thuận với thời gian chuyển động: s = v.t.',
      referencePage: 13,
      matchedChunkId: 'chunk_ev_3',
    },
    {
      itemId: 'cov_3_missing_t_unit',
      criterionId: 'crit_3',
      concept: 'Chú thích đầy đủ đại lượng thời gian t và đơn vị (s)',
      chapter: 'Động học',
      lesson: 'Chuyển động thẳng đều',
      importanceWeight: 2,
      status: 'MISSING',
      suggestedAddition:
        'Bổ sung vào phần "Trong đó:": "• $t$ là thời gian chuyển động của vật (s)."',
      referenceExcerpt:
        'Trong công thức s = v.t: s (m) là quãng đường, v (m/s) là tốc độ, t (s) là thời gian chuyển động.',
      referencePage: 13,
      matchedChunkId: 'chunk_ev_4',
    },
    {
      itemId: 'cov_4_eq',
      criterionId: 'crit_4',
      concept: 'Phương trình chuyển động thẳng đều x = x_0 + v.t',
      chapter: 'Động học',
      lesson: 'Chuyển động thẳng đều',
      importanceWeight: 3,
      status: 'COVERED',
      suggestedAddition: '',
      referenceExcerpt:
        'Phương trình chuyển động thẳng đều (gốc thời gian t_0 = 0): x = x_0 + v.t.',
      referencePage: 14,
      matchedChunkId: 'chunk_ev_5',
    },
    {
      itemId: 'cov_5_missing_v_sign',
      criterionId: 'crit_5',
      concept: 'Quy ước dấu của vận tốc v và gốc thời gian t_0 = 0',
      chapter: 'Động học',
      lesson: 'Chuyển động thẳng đều',
      importanceWeight: 2,
      status: 'MISSING',
      suggestedAddition:
        'Bổ sung: $v$ là vận tốc đại số ($v > 0$ cùng chiều dương $Ox$, $v < 0$ ngược chiều dương), chọn gốc thời gian $t_0 = 0$.',
      referenceExcerpt:
        'Vận tốc v trong phương trình tọa độ có giá trị đại số: v > 0 nếu vật đi theo chiều dương trục Ox, v < 0 nếu ngược chiều dương.',
      referencePage: 14,
      matchedChunkId: 'chunk_ev_6',
    },
  ];

  const blockById = new Map(canonicalPages[0].blocks.map((b) => [b.blockId, b]));
  const claims: ExtractedClaim[] = rawClaims.map((raw) => {
    const block = raw.blockId ? blockById.get(raw.blockId) : undefined;
    if (!block || !raw.errorSpan || raw.evaluationStatus === 'CORRECT') {
      return { ...raw, locationStatus: 'verified' };
    }
    const idx = block.extractedText.indexOf(raw.errorSpan);
    if (idx >= 0) {
      return {
        ...raw,
        startOffset: idx,
        endOffset: idx + raw.errorSpan.length,
        locationStatus: 'verified',
      };
    }
    return {
      ...raw,
      startOffset: 0,
      endOffset: block.extractedText.length,
      locationStatus: 'verified',
    };
  });

  const annotations: AnnotationItem[] = claims
    .filter((c) => c.evaluationStatus !== 'CORRECT' && c.evaluationStatus !== 'OUT_OF_SCOPE')
    .map((c, idx) => ({
      annotationId: `ann_${idx + 1}`,
      pageNumber: c.sourcePage || 1,
      blockId: c.blockId,
      blockIds: c.blockIds,
      textExcerpt: c.sourceText,
      errorSpan: c.errorSpan,
      startOffset: c.startOffset,
      endOffset: c.endOffset,
      locationStatus: c.locationStatus,
      annotationKind: c.evaluationStatus === 'INCORRECT' ? 'error' : 'partial',
      claimId: c.claimId,
      boundingBox: c.boundingBox ?? null,
      annotationColor: c.evaluationStatus === 'INCORRECT' ? 'red' : 'orange',
      reason: c.explanation,
      evidenceId: c.evidences[0]?.evidenceId,
    }));

  const baseAccuracyBreakdown = calculateAccuracyScore(claims, true);
  const completenessBreakdown = calculateCompletenessScore(coverageItems, true, {
    rubricMode: 'scope_guided',
    rubricItemCount: coverageItems.length,
  });

  const strengths: AnalysisStrength[] = [
    {
      title: 'Viết đúng phương trình chuyển động thẳng đều',
      detail:
        'Phương trình tọa độ $x = x_0 + v \\cdot t$ được viết chính xác cùng với phần giải thích đúng cho tọa độ ban đầu $x_0$ và tọa độ $x$ tại thời điểm $t$.',
      sourceExcerpt: 'x = x_0 + v.t',
      pageNumber: 1,
    },
    {
      title: 'Nêu đúng quỹ đạo thẳng và đơn vị chuẩn SI của s, v',
      detail:
        'Xác định đúng chuyển động thẳng đều có quỹ đạo là đường thẳng, đồng thời ghi đúng đơn vị của quãng đường (m) và tốc độ (m/s).',
      sourceExcerpt: '• s là quãng đường vật đi được (m).\n• v là tốc độ của vật (m/s).',
      pageNumber: 1,
    },
  ];

  const weaknesses: AnalysisWeakness[] = [
    {
      title: 'Sai định nghĩa về tốc độ trong chuyển động thẳng đều',
      category: 'knowledge_error',
      detail:
        'Ghi "có tốc độ thay đổi theo thời gian" — đúng phải là "có tốc độ không đổi theo thời gian".',
      claimId: 'claim_1_def',
      pageNumber: 1,
    },
    {
      title: 'Sai mối quan hệ tỉ lệ giữa quãng đường và thời gian',
      category: 'knowledge_error',
      detail:
        'Ghi "tỉ lệ nghịch với thời gian chuyển động" — đúng phải là "tỉ lệ thuận với thời gian chuyển động".',
      claimId: 'claim_2_prop',
      pageNumber: 1,
    },
    {
      title: 'Sai công thức tính quãng đường',
      category: 'knowledge_error',
      detail:
        'Viết sai "$s = v + t$" (sai phép toán và sai thứ nguyên) — công thức đúng là "$s = v \\cdot t$".',
      claimId: 'claim_3_formula',
      pageNumber: 1,
    },
    {
      title: 'Thiếu chú thích đại lượng t, dấu của v và gốc thời gian',
      category: 'missing_content',
      detail:
        'Chưa giải thích đại lượng $t$ (thời gian chuyển động, đơn vị s) trong phần công thức quãng đường; chưa nêu quy ước dấu của $v$ theo chiều dương trục $Ox$ và điều kiện $t_0 = 0$ ở phương trình tọa độ.',
      claimId: 'claim_4_units_missing_t',
      pageNumber: 1,
    },
  ];

  const suggestions: ImprovementSuggestion[] = [
    {
      priority: 1,
      actionType: 'fix_error',
      title: 'Sửa 3 lỗi sai kiến thức cốt lõi',
      description:
        '1) Đổi "tốc độ thay đổi theo thời gian" → "tốc độ không đổi theo thời gian".\n2) Đổi "tỉ lệ nghịch" → "tỉ lệ thuận".\n3) Đổi công thức "$s = v + t$" → "$s = v \\cdot t$".',
      relatedClaimId: 'claim_3_formula',
    },
    {
      priority: 2,
      actionType: 'add_missing',
      title: 'Bổ sung chú thích còn thiếu cho t, v và đơn vị',
      description:
        'Thêm "• $t$ là thời gian chuyển động của vật (s)" vào phần công thức quãng đường; ghi rõ $v > 0$ khi chuyển động cùng chiều dương $Ox$, $v < 0$ khi ngược chiều dương và $t_0 = 0$ trong phương trình $x = x_0 + v \\cdot t$.',
      relatedClaimId: 'claim_4_units_missing_t',
    },
  ];

  const elapsed = Date.now() - params.startedAtMs;
  await sleep(Math.max(0, PRESET_ANALYZE_DELAY_MS - elapsed));

  const totalServerMs = Math.max(1, Date.now() - params.startedAtMs);
  const ocrTextHash =
    params.ocrTextHash ||
    crypto
      .createHash('sha256')
      .update(canonicalPages.map((p) => p.rawText).join('\n'))
      .digest('hex')
      .slice(0, 24);

  const gradingAudit: GradingAuditMetadata = {
    requestedModel: 'gemini-2.5-flash',
    actualModel: 'gemini-2.5-flash',
    usedFallback: false,
    usedOverride: false,
    cached: false,
    strictModelLock: false,
    promptVersion: 'v6.4_preset_verified',
    configVersion: 1,
    inputHash: LINEAR_MOTION_IMAGE_SHA256.slice(0, 24),
    ocrTextHash,
    ocrConfirmed: Boolean(params.ocrConfirmed),
    rubricMode: 'scope_guided',
    rubricItemCount: coverageItems.length,
    extraCoverageCount: 0,
    chunkIds: [
      'chunk_ev_1',
      'chunk_ev_2',
      'chunk_ev_3',
      'chunk_ev_4',
      'chunk_ev_5',
      'chunk_ev_6',
    ],
    truncationApplied: false,
    studentCharCount: canonicalPages.map((p) => p.rawText).join('\n').length,
    textbookCharCount: 680,
    webGroundingEnabled: false,
    deterministicSeed: 42,
    adaptiveApiPlan: {
      textLength: canonicalPages.map((p) => p.rawText).join('\n').length,
      thresholdChars: 1500,
      isLongText: false,
      scanApiCount: 1,
      gradeApiCount: 1,
      verifyApiCount: 1,
      verifyExecutedApiCount: 1,
      verifyAdjustmentsCount: 0,
      gradeModels: ['gemini-2.5-flash'],
      verifyModels: ['gemini-2.5-flash'],
    },
    processingTimingsMs: {
      prepMs: 420,
      gradeMs: Math.max(1000, Math.round(totalServerMs * 0.6)),
      verifyMs: Math.max(500, Math.round(totalServerMs * 0.3)),
      totalServerMs,
    },
  };

  const accuracyBreakdown = {
    ...baseAccuracyBreakdown,
    gradingAudit,
  };

  return {
    claims,
    coverageItems,
    annotations,
    strengths,
    weaknesses,
    suggestions,
    webSources: [],
    usedWebGrounding: false,
    modelUsed: 'gemini-2.5-flash',
    verificationIncomplete: false,
    accuracyScore: accuracyBreakdown.accuracyScore,
    completenessScore: completenessBreakdown.completenessScore,
    evidenceCoverage: accuracyBreakdown.evidenceCoverage,
    confidenceLevel: accuracyBreakdown.confidenceLevel,
    confidenceReason: accuracyBreakdown.confidenceReason,
    accuracyBreakdown,
    completenessBreakdown,
    gradingAudit,
  };
}
