import type { ExtractedClaim, ExtractedPage, ExtractedTextBlock, KnowledgeCoverageItem } from './types.js';

// Require a separator after a bare number so decimals are not headings.
const HEADING = /^(?:(?:phần|bài|mục|chương|chủ đề)\s+(?:\d+|[ivxlcdm]+)(?=\s|[:.)–—-]|$)\s*[:.)–—-]?|(?:\d+|[ivxlcdm]+)[.:)](?=\s|$))\s*/i;

export function documentHeadings(text: string): string[] {
  return text.normalize('NFC').split(/\r\n?|\n/).map((line) => line.trim()).filter((line) => HEADING.test(line));
}

export function scopeSample(text: string, headings = documentHeadings(text)): string {
  if (text.length <= 1800) return text;
  return [text.slice(0, 900), ...headings, text.slice(-900)].join('\n');
}

export interface DocumentSection {
  heading: string;
  anchor: ExtractedTextBlock;
  blockIds: Set<string>;
  hasContent: boolean;
}

export function documentSections(pages: ExtractedPage[]): DocumentSection[] {
  const sections: DocumentSection[] = [];
  let current: DocumentSection | undefined;
  for (const page of pages) {
    for (const block of page.blocks) {
      for (const raw of block.extractedText.normalize('NFC').split(/\r\n?|\n/)) {
        const line = raw.trim();
        const prefix = line.match(HEADING);
        if (prefix) {
          const title = line.slice(prefix[0].length);
          current = {
            heading: line,
            anchor: block,
            blockIds: new Set([block.blockId]),
            // An equation or a complete sentence may follow the number on the same line.
            hasContent: /[=≈≠≤≥]|[^.\s]\.$|\[KHÔNG NHÌN RÕ\]/i.test(title),
          };
          sections.push(current);
        } else if (current) {
          current.blockIds.add(block.blockId);
          if (/[^\s.…·_]/u.test(line)) current.hasContent = true;
        }
      }
    }
  }
  return sections;
}

export function sectionCoverage(sections: DocumentSection[], claims: ExtractedClaim[]): KnowledgeCoverageItem[] {
  return sections.map(({ heading, blockIds, hasContent, anchor }, index) => {
    const related = claims.filter((c) => (c.blockId && blockIds.has(c.blockId)) || c.blockIds?.some((id) => blockIds.has(id)));
    const complete = related.length > 0 && related.every((c) => c.evaluationStatus === 'CORRECT');
    return {
      itemId: `section_${index + 1}`,
      concept: heading,
      chapter: heading,
      importanceWeight: 2,
      status: !hasContent ? 'MISSING' : complete ? 'COVERED' : 'PARTIALLY_COVERED',
      suggestedAddition: hasContent ? '' : 'Bổ sung nội dung cho mục đang để trống.',
      referenceExcerpt: '',
      ...(!hasContent ? { anchorBlockId: anchor.blockId } : {}),
    };
  });
}
