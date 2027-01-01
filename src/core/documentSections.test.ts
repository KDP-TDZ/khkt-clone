import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCoveragePercentage,
  documentSections,
  sectionCoverage,
} from './documentSections.js';
import {
  calculateCompletenessScore,
} from './scoring.js';
import type { ExtractedClaim, ExtractedPage } from './types.js';

function makePage(headings: string[], blankIndexes: Set<number>): ExtractedPage {
  return {
    pageNumber: 1,
    rawText: '',
    ocrAverageConfidence: 1,
    blocks: headings.map((heading, index) => ({
      blockId: `p1_b${index + 1}`,
      pageNumber: 1,
      extractedText: blankIndexes.has(index) ? heading : `${heading}\nNội dung đã trình bày.`,
      textType: 'paragraph',
      confidence: 1,
      readingOrder: index,
    })),
  };
}

function claim(blockId: string, evaluationStatus: ExtractedClaim['evaluationStatus']): ExtractedClaim {
  return { blockId, evaluationStatus } as ExtractedClaim;
}

test('Chem10 coverage counts six content sections and two blank sections', () => {
  const headings = Array.from({ length: 8 }, (_, i) => `Phần ${i + 1}: Hóa học`);
  const page = makePage(headings, new Set([6, 7]));
  const sections = documentSections([page]);
  const claims = sections
    .filter((section) => section.hasContent)
    .map((section) => claim([...section.blockIds][0], 'INCORRECT'));
  const coverage = sectionCoverage(sections, claims);

  assert.equal(coverage.filter((item) => item.status === 'COVERED').length, 6);
  assert.equal(coverage.filter((item) => item.status === 'MISSING').length, 2);
  assert.equal(calculateCoveragePercentage(coverage), 75);
});

test('Chem12 coverage counts nine content sections and one blank section', () => {
  const headings = Array.from({ length: 10 }, (_, i) => `Phần ${i + 1}: Hóa học`);
  const page = makePage(headings, new Set([4]));
  const sections = documentSections([page]);
  const claims = sections
    .filter((section) => section.hasContent)
    .map((section) => claim([...section.blockIds][0], 'PARTIALLY_CORRECT'));
  const coverage = sectionCoverage(sections, claims);

  assert.equal(coverage.filter((item) => item.status === 'COVERED').length, 9);
  assert.equal(coverage.filter((item) => item.status === 'MISSING').length, 1);
  assert.equal(calculateCoveragePercentage(coverage), 90);
});

test('Physics content with a wrong claim remains covered, while an ungraded section is not blank', () => {
  const page = makePage(['Phần 1: Chuyển động', 'Phần 2: Lực'], new Set());
  const sections = documentSections([page]);
  const firstBlockId = [...sections[0].blockIds][0];
  const coverage = sectionCoverage(sections, [claim(firstBlockId, 'INCORRECT')]);
  const unassessed = sectionCoverage(sections, [claim(firstBlockId, 'INCORRECT')], {
    unassessedBlockIds: new Set([...sections[1].blockIds]),
  });

  assert.equal(coverage[0].status, 'COVERED');
  assert.equal(calculateCoveragePercentage(coverage), 100);
  assert.equal(unassessed[1].status, 'UNASSESSED');
  assert.equal(calculateCoveragePercentage(unassessed), 100);
  assert.equal(calculateCompletenessScore(unassessed, true).completenessScore, 100);
});
