import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookCheck,
  CheckCircle2,
  ChevronDown,
  Clock,
  ExternalLink,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Flag,
  Globe,
  HelpCircle,
  Layers,
  Lightbulb,
  Printer,
  ScrollText,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  buildVerificationSummaryReport,
  type VerificationSummaryReport,
} from '../core/summaryReportBuilder';
import {
  SUBJECT_LABELS,
  type AnalysisRecord,
  type FeedbackEntry,
  type FlashcardItem,
} from '../core/types';
import { sanitizeExternalHttpUrl } from '../core/urlSecurity';
import { calculateCoveragePercentage } from '../core/documentSections';
import { authorizedFetch } from '../services/apiClient';
import { saveFlashcard, submitFeedback } from '../services/firestoreService';
import {
  exportSummaryAsDocx,
  exportSummaryAsTxt,
  exportSummaryAsXlsx,
  type SummaryExportFormat,
} from '../services/summaryExportService';
import { CalmDots } from './CalmLoadingIndicator';
import { GlassSurface } from './LiquidGlass/GlassSurface';
import { WaterRippleButton } from './LiquidGlass/WaterRippleButton';
import { MathText } from './MathText';
import { SplitDocumentViewer } from './SplitDocumentViewer';
import { SummaryExportModal } from './SummaryExportModal';
import { VerificationFiveStepBar } from './VerificationFiveStepBar';
import {
  buildErrorCorrectionQueue,
  type VerificationStepId,
} from '../core/verificationStepper';

interface StudentCorrectionRecord {
  studentText: string;
  resolved: boolean;
  updatedAt: string;
}

interface AnalysisReportViewProps {
  analysis: AnalysisRecord;
  allAnalyses?: AnalysisRecord[];
  localFile?: File | null;
  onStartQuiz: (analysis: AnalysisRecord) => void;
  onOpenFlashcards?: () => void;
  onBack?: () => void;
  onStartNewUpload?: () => void;
  onReverify?: () => void;
}

const FEEDBACK_CATEGORIES: FeedbackEntry['category'][] = [
  'Đáp án đúng nhưng bị đánh dấu sai',
  'Thiếu dẫn chứng',
  'Giải thích chưa đúng',
  'Ngoài phạm vi',
  'Khó hiểu',
];

function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0 ms';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return `${minutes}p ${seconds}s`;
}

export const AnalysisReportView: React.FC<AnalysisReportViewProps> = ({
  analysis,
  localFile,
  onStartQuiz,
  onOpenFlashcards,
  onBack,
  onStartNewUpload,
  onReverify,
}) => {
  const reportRef = useRef<HTMLDivElement>(null);
  const { user, profile } = useAuth();

  // Confirmed Summary Report Export State (strictly null until user explicitly confirms)
  const [summaryModalOpen, setSummaryModalOpen] = useState(false);
  const [confirmedSummary, setConfirmedSummary] = useState<VerificationSummaryReport | null>(null);
  const [includeStudentCorrections, setIncludeStudentCorrections] = useState(true);
  const [includeCoverageAndSources, setIncludeCoverageAndSources] = useState(true);
  const [summaryCustomNote, setSummaryCustomNote] = useState('');
  const [printSheetMode, setPrintSheetMode] = useState<'fix_sheet' | 'full_summary'>('fix_sheet');
  const [inlineExportingFormat, setInlineExportingFormat] = useState<SummaryExportFormat | null>(null);
  const [inlineExportNotice, setInlineExportNotice] = useState<string | null>(null);
  const [inlineExportError, setInlineExportError] = useState<string | null>(null);

  // Flashcard generation state
  const [generatingCards, setGeneratingCards] = useState(false);
  const [flashcardNotice, setFlashcardNotice] = useState<string | null>(null);

  // Feedback reporting state
  const [reportingClaimId, setReportingClaimId] = useState<string | null>(null);
  const [feedbackCategory, setFeedbackCategory] = useState<FeedbackEntry['category']>(
    'Đáp án đúng nhưng bị đánh dấu sai'
  );
  const [feedbackNote, setFeedbackNote] = useState('');
  const [sendingFeedback, setSendingFeedback] = useState(false);
  const [feedbackResult, setFeedbackResult] = useState<string | null>(null);

  // Step 4 & Step 5 Guided Error-Correction Workflow State
  const actionableQueue = useMemo(() => buildErrorCorrectionQueue(analysis), [analysis]);
  const storageKey = `studycheck_corrections_v1_${analysis.analysisId}`;

  const [correctionsMap, setCorrectionsMap] = useState<Record<string, StudentCorrectionRecord>>(() => {
    try {
      const raw = window.localStorage.getItem(`studycheck_corrections_v1_${analysis.analysisId}`);
      return raw ? (JSON.parse(raw) as Record<string, StudentCorrectionRecord>) : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      setCorrectionsMap(raw ? (JSON.parse(raw) as Record<string, StudentCorrectionRecord>) : {});
    } catch {
      setCorrectionsMap({});
    }
  }, [storageKey]);

  const persistCorrectionsMap = (next: Record<string, StudentCorrectionRecord>) => {
    setCorrectionsMap(next);
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  };

  const resolvedItemsCount = useMemo(
    () => actionableQueue.filter((item) => Boolean(correctionsMap[item.id]?.resolved)).length,
    [actionableQueue, correctionsMap]
  );

  const allActionableResolved =
    actionableQueue.length === 0 || resolvedItemsCount >= actionableQueue.length;

  const [activeWorkflowStep, setActiveWorkflowStep] = useState<4 | 5>(() =>
    actionableQueue.length === 0 ? 5 : 4
  );
  const [correctionFilter, setCorrectionFilter] = useState<
    'all' | 'claim_error' | 'gaps' | 'resolved'
  >('all');
  const [workspaceView, setWorkspaceView] = useState<
    'all' | 'inspect' | 'fix' | 'overview'
  >('all');

  useEffect(() => {
    setActiveWorkflowStep(actionableQueue.length === 0 ? 5 : 4);
    setCorrectionFilter('all');
    setWorkspaceView('all');
    setConfirmedSummary(null);
    setSummaryModalOpen(false);
    setSummaryCustomNote('');
    setPrintSheetMode('fix_sheet');
    setInlineExportNotice(null);
    setInlineExportError(null);
  }, [analysis.analysisId, actionableQueue.length]);

  useEffect(() => {
    const handleAfterPrint = () => {
      setPrintSheetMode('fix_sheet');
    };
    window.addEventListener('afterprint', handleAfterPrint);
    return () => window.removeEventListener('afterprint', handleAfterPrint);
  }, []);

  const triggerPrintWithMode = (mode: 'fix_sheet' | 'full_summary') => {
    if (mode === 'full_summary' && !confirmedSummary) return;
    setPrintSheetMode(mode);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        window.print();
      });
    });
  };

  const handleConfirmCreateSummary = () => {
    const generatedByName =
      profile?.displayName || user?.displayName || user?.email || 'Học sinh StudyCheck AI';
    const report = buildVerificationSummaryReport(analysis, {
      confirmed: true,
      confirmedAt: new Date().toISOString(),
      includeStudentCorrections,
      includeCoverageAndSources,
      customNote: summaryCustomNote,
      correctionsMap,
      generatedByName,
    });
    setConfirmedSummary(report);
    setInlineExportNotice(null);
    setInlineExportError(null);
  };

  const handleInlineSummaryDownload = async (format: SummaryExportFormat) => {
    if (!confirmedSummary || inlineExportingFormat) return;
    setInlineExportingFormat(format);
    setInlineExportNotice(null);
    setInlineExportError(null);
    try {
      if (format === 'txt') {
        const fileName = exportSummaryAsTxt(confirmedSummary);
        setInlineExportNotice(`Đã tải xuống bản tổng kết TXT: ${fileName}`);
      } else if (format === 'docx') {
        const fileName = await exportSummaryAsDocx(confirmedSummary);
        setInlineExportNotice(`Đã tải xuống bản tổng kết Word: ${fileName}`);
      } else if (format === 'xlsx') {
        const fileName = await exportSummaryAsXlsx(confirmedSummary);
        setInlineExportNotice(`Đã tải xuống bản tổng kết Excel: ${fileName}`);
      } else if (format === 'pdf') {
        triggerPrintWithMode('full_summary');
        setInlineExportNotice('Đã mở hộp thoại In / Lưu PDF cho bản tổng kết.');
      }
    } catch (err) {
      setInlineExportError(
        err instanceof Error ? err.message : 'Không thể tạo tệp bản tổng kết lúc này.'
      );
    } finally {
      setInlineExportingFormat(null);
    }
  };

  const handleUpdateStudentCorrectionText = (itemId: string, text: string) => {
    const existing = correctionsMap[itemId];
    persistCorrectionsMap({
      ...correctionsMap,
      [itemId]: {
        studentText: text,
        resolved: existing?.resolved ?? false,
        updatedAt: new Date().toISOString(),
      },
    });
  };

  const handleToggleItemResolved = (itemId: string, suggestedFallback: string) => {
    const existing = correctionsMap[itemId];
    const nextResolved = !existing?.resolved;
    const nextMap: Record<string, StudentCorrectionRecord> = {
      ...correctionsMap,
      [itemId]: {
        studentText: existing?.studentText?.trim()
          ? existing.studentText
          : nextResolved
          ? suggestedFallback
          : '',
        resolved: nextResolved,
        updatedAt: new Date().toISOString(),
      },
    };
    persistCorrectionsMap(nextMap);
  };

  const handleMarkAllItemsResolved = () => {
    const now = new Date().toISOString();
    const nextMap: Record<string, StudentCorrectionRecord> = { ...correctionsMap };
    for (const item of actionableQueue) {
      const existing = nextMap[item.id];
      nextMap[item.id] = {
        studentText: existing?.studentText?.trim() ? existing.studentText : item.suggestedFix,
        resolved: true,
        updatedAt: now,
      };
    }
    persistCorrectionsMap(nextMap);
    setActiveWorkflowStep(5);
  };

  const filteredActionableQueue = useMemo(() => {
    return actionableQueue.filter((item) => {
      const isResolved = Boolean(correctionsMap[item.id]?.resolved);
      if (correctionFilter === 'claim_error') return item.kind === 'claim_error';
      if (correctionFilter === 'gaps')
        return item.kind === 'claim_partial' || item.kind === 'coverage_gap';
      if (correctionFilter === 'resolved') return isResolved;
      return true;
    });
  }, [actionableQueue, correctionsMap, correctionFilter]);

  const dynamicProgressPct =
    activeWorkflowStep === 5
      ? 100
      : actionableQueue.length === 0
      ? 100
      : Math.min(96, 80 + Math.round((resolvedItemsCount / actionableQueue.length) * 16));

  const incorrectClaims = useMemo(
    () =>
      analysis.claims.filter(
        (c) =>
          c.evaluationStatus === 'INCORRECT' ||
          c.evaluationStatus === 'PARTIALLY_CORRECT' ||
          c.evaluationStatus === 'MISSING'
      ),
    [analysis.claims]
  );

  const correctClaimsCount = useMemo(
    () => analysis.claims.filter((c) => c.evaluationStatus === 'CORRECT').length,
    [analysis.claims]
  );

  const errorClaimsCount = useMemo(
    () => analysis.claims.filter((c) => c.evaluationStatus === 'INCORRECT').length,
    [analysis.claims]
  );

  const missingInfoCount = useMemo(() => {
    return analysis.claims.filter(
      (c) => c.evaluationStatus === 'PARTIALLY_CORRECT' || c.evaluationStatus === 'MISSING'
    ).length;
  }, [analysis.claims]);

  const accuracyPct = analysis.claims.length > 0 ? Math.round((correctClaimsCount / analysis.claims.length) * 100) : 0;
  const coveragePct = calculateCoveragePercentage(analysis.coverageItems);

  const handleCreateFlashcards = async () => {
    if (!user || generatingCards) return;
    setGeneratingCards(true);
    setFlashcardNotice(null);
    try {
      const toSafeKey = (raw: string, fallbackIdx: number) =>
        (raw || `item_${fallbackIdx}`).replace(/[^a-zA-Z0-9_-]/g, '_');

      const safeAnalysisKey = toSafeKey(analysis.analysisId, 0);
      const now = new Date().toISOString();
      const nextReviewAt = new Date(Date.now() + 86400000).toISOString();
      const cards: FlashcardItem[] = [];

      const prioritizedClaims = [...incorrectClaims].sort((a, b) => {
        const rank = (status: typeof a.evaluationStatus) =>
          status === 'INCORRECT' ? 0 : status === 'PARTIALLY_CORRECT' ? 1 : 2;
        return rank(a.evaluationStatus) - rank(b.evaluationStatus);
      });

      for (let idx = 0; idx < prioritizedClaims.length && cards.length < 10; idx += 1) {
        const claim = prioritizedClaims[idx];
        const errorLabel =
          claim.evaluationStatus === 'INCORRECT' ? 'Sai kiến thức' : 'Cần bổ sung';
        const studentExcerpt = (
          claim.sourceText ||
          claim.normalizedMeaning ||
          claim.concept ||
          ''
        ).trim();
        const conceptHeading = claim.concept?.trim() ? `${claim.concept.trim()}\n` : '';
        const front = `[${errorLabel}] ${conceptHeading}Câu/ý cần sửa: “${studentExcerpt}”`;

        const primaryEv =
          claim.evidences.find((ev) => ev.sourceType === 'textbook') || claim.evidences[0];
        const standardKnowledge = (claim.correctKnowledge || claim.explanation || '').trim();
        const fixHint = (claim.suggestedFix || claim.shortFix || '').trim();
        const citationParts = [
          primaryEv?.title || analysis.textbookTitle || SUBJECT_LABELS[analysis.subject],
          primaryEv?.chapter || claim.chapter,
          primaryEv?.lesson,
          primaryEv?.pageNumber ? `Trang ${primaryEv.pageNumber}` : '',
        ].filter(Boolean);
        const sourceReference = citationParts.join(' · ');

        const backLines = [
          `Kiến thức chuẩn SGK: ${
            standardKnowledge || fixHint || 'Đối chiếu lại khái niệm và điều kiện chuẩn trong SGK.'
          }`,
        ];
        if (fixHint && fixHint !== standardKnowledge) {
          backLines.push(`Gợi ý sửa: ${fixHint}`);
        }
        if (sourceReference) {
          backLines.push(`Nguồn đối chiếu: ${sourceReference}`);
        }

        cards.push({
          flashcardId: `err_${safeAnalysisKey}_${toSafeKey(claim.claimId, idx)}`,
          ownerUid: user.uid,
          front,
          back: backLines.join('\n\n'),
          sourceReference: sourceReference || analysis.textbookTitle || 'SGK đối chiếu',
          ...(typeof primaryEv?.pageNumber === 'number'
            ? { sourcePage: primaryEv.pageNumber }
            : {}),
          subject: claim.subject || analysis.subject,
          grade: analysis.grade,
          chapter: claim.chapter || analysis.scope || 'Tổng hợp',
          concept: claim.concept || 'Kiến thức cần khắc phục',
          cardType: claim.evaluationStatus === 'INCORRECT' ? 'mistake_fix' : 'condition',
          masteryStatus: 'Mới tạo',
          reviewStage: 0,
          nextReviewAt,
          createdAt: now,
          updatedAt: now,
        });
      }

      if (cards.length < 10) {
        const uncoveredItems = analysis.coverageItems.filter(
          (item) => item.status === 'MISSING' || item.status === 'PARTIALLY_COVERED'
        );
        for (let idx = 0; idx < uncoveredItems.length && cards.length < 10; idx += 1) {
          const cov = uncoveredItems[idx];
          const front = `[Cần bổ sung] ${cov.concept}\nÝ kiến thức còn thiếu trong bài làm (${
            cov.chapter || analysis.scope || 'Chương trình SGK'
          })`;

          const citationParts = [
            analysis.textbookTitle || SUBJECT_LABELS[analysis.subject],
            cov.chapter,
            cov.lesson,
            cov.referencePage ? `Trang ${cov.referencePage}` : '',
          ].filter(Boolean);
          const sourceReference = citationParts.join(' · ');

          const standardExcerpt = (cov.referenceExcerpt || '').trim();
          const additionHint = (cov.suggestedAddition || '').trim();
          const backLines = [
            `Kiến thức chuẩn SGK: ${
              standardExcerpt || additionHint || `Bổ sung đầy đủ nội dung về ${cov.concept}.`
            }`,
          ];
          if (additionHint && additionHint !== standardExcerpt) {
            backLines.push(`Gợi ý sửa / bổ sung: ${additionHint}`);
          }
          if (sourceReference) {
            backLines.push(`Nguồn đối chiếu: ${sourceReference}`);
          }

          cards.push({
            flashcardId: `err_${safeAnalysisKey}_cov_${toSafeKey(cov.itemId, idx)}`,
            ownerUid: user.uid,
            front,
            back: backLines.join('\n\n'),
            sourceReference: sourceReference || analysis.textbookTitle || 'SGK đối chiếu',
            ...(typeof cov.referencePage === 'number' ? { sourcePage: cov.referencePage } : {}),
            subject: analysis.subject,
            grade: analysis.grade,
            chapter: cov.chapter || analysis.scope || 'Tổng hợp',
            concept: cov.concept || 'Kiến thức cần bổ sung',
            cardType: 'concept',
            masteryStatus: 'Mới tạo',
            reviewStage: 0,
            nextReviewAt,
            createdAt: now,
            updatedAt: now,
          });
        }
      }

      if (cards.length === 0) {
        setFlashcardNotice('Bài làm này không có lỗi sai nào cần lưu vào Sổ tay Lỗi sai.');
        return;
      }

      await Promise.all(cards.map((card) => saveFlashcard(card)));
      setFlashcardNotice(
        `Đã lưu ${cards.length} mục vào Sổ tay Lỗi sai (tức thì, không tốn AI).`
      );
    } catch (err) {
      setFlashcardNotice(
        err instanceof Error ? err.message : 'Lỗi khi lưu vào Sổ tay Lỗi sai.'
      );
    } finally {
      setGeneratingCards(false);
    }
  };

  const handleSubmitClaimFeedback = async (claimId: string) => {
    if (!user || !feedbackNote.trim()) return;
    setSendingFeedback(true);
    setFeedbackResult(null);
    try {
      let aiClassification: string | undefined;
      try {
        const res = await authorizedFetch('/api/feedback/classify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetType: 'claim',
            category: feedbackCategory,
            note: feedbackNote.trim(),
          }),
        });
        if (res.ok) {
          const parsed = await res.json();
          aiClassification = parsed.classification;
        }
      } catch {
        // Optional enrichment
      }

      const now = new Date().toISOString();
      await submitFeedback({
        feedbackId: `fb_${user.uid}_${Date.now()}`,
        ownerUid: user.uid,
        ownerEmail: user.email || undefined,
        targetType: 'claim',
        targetId: claimId,
        analysisId: analysis.analysisId,
        category: feedbackCategory,
        note: feedbackNote.trim(),
        status: 'pending',
        ...(aiClassification ? { aiClassification } : {}),
        createdAt: now,
        updatedAt: now,
      });
      setReportingClaimId(null);
      setFeedbackNote('');
      setFeedbackResult('Đã gửi phản hồi tới Quản trị viên để rà soát chất lượng kiểm định.');
    } catch (err) {
      setFeedbackResult(err instanceof Error ? err.message : 'Không thể gửi phản hồi.');
    } finally {
      setSendingFeedback(false);
    }
  };

  const incompleteClusters = analysis.accuracyBreakdown?.gradingAudit?.incompleteClusters;
  const incompleteTitle = incompleteClusters?.length
    ? `Chưa chấm xong: ${incompleteClusters.join(', ')}`
    : 'Chưa hoàn tất kiểm định chéo độc lập';
  const incompleteDetail = incompleteClusters?.length
    ? 'Báo cáo chỉ có kết quả của các cụm đã chấm. Điểm số là tạm tính.'
    : 'Bước phản biện độc lập bị gián đoạn hoặc quá thời gian chờ nên có thể còn sót lỗi kiến thức hoặc điều kiện áp dụng.';
  const isVerificationIncomplete = Boolean(
    analysis.verificationIncomplete ||
      analysis.accuracyBreakdown?.gradingAudit?.verificationIncomplete
  );
  const reverifyHandler = onReverify ?? onStartNewUpload;
  const verifierModels =
    analysis.accuracyBreakdown?.gradingAudit?.adaptiveApiPlan?.verifyModels ?? [];
  const displayedModelUsed =
    analysis.modelUsed || analysis.accuracyBreakdown?.gradingAudit?.actualModel || '';

  const reportInteractiveSteps: VerificationStepId[] = [
    ...(onStartNewUpload ? ([1] as VerificationStepId[]) : []),
    4,
    5,
  ];

  return (
    <div ref={reportRef} className="space-y-5 sm:space-y-6">
      {/* 5-Step Progress Stepper Card */}
      <VerificationFiveStepBar
        activeStep={activeWorkflowStep}
        customProgressPct={dynamicProgressPct}
        interactiveSteps={reportInteractiveSteps}
        statusSummaryText={
          activeWorkflowStep === 4
            ? actionableQueue.length === 0
              ? isVerificationIncomplete
                ? incompleteTitle
                : 'Bài làm đạt chuẩn — Không có lỗi kiến thức cần chỉnh sửa'
              : `Đã rà soát & sửa ${resolvedItemsCount}/${actionableQueue.length} mục cần khắc phục`
            : isVerificationIncomplete
              ? `${incompleteTitle} · ${analysis.claims.length} mệnh đề đã đối chiếu sơ bộ`
              : `Đã hoàn tất kiểm định · ${analysis.claims.length} mệnh đề đã đối chiếu · Đã sửa ${resolvedItemsCount}/${actionableQueue.length} mục`
        }
        onSelectStep={(stepId) => {
          if (stepId === 1 && onStartNewUpload) {
            onStartNewUpload();
          } else if (stepId === 4 || stepId === 5) {
            setActiveWorkflowStep(stepId);
          }
        }}
      />

      {isVerificationIncomplete && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/45 px-4 py-3.5 text-amber-950 dark:text-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5">
              <p className="text-sm font-bold">
                {incompleteTitle}
              </p>
              <p className="text-xs text-amber-900/90 dark:text-amber-200/90 leading-relaxed">
                {incompleteDetail}
              </p>
            </div>
          </div>
          {reverifyHandler && (
            <button
              type="button"
              onClick={reverifyHandler}
              className="min-h-[38px] px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
            >
              Kiểm định lại
            </button>
          )}
        </div>
      )}

      {/* Header, Concrete Verification Breakdown & Workspace Switcher */}
      <div className="report-hero-block rounded-2xl border border-[#E2ECF4] dark:border-[#2A2926] bg-[#FCFDFE] dark:bg-[#141413] p-4 sm:p-5 space-y-4 no-print">
        <div>
          <div>
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="text-xs font-medium text-sky-700 dark:text-sky-400 hover:underline mb-1.5 cursor-pointer min-h-[28px] inline-flex items-center"
              >
                ← Quay lại danh sách
              </button>
            )}
            <h1 className="font-display text-[clamp(1.25rem,3.6vw,1.75rem)] font-bold text-[#16243E] dark:text-[#E6EFFC] leading-[1.25]">
              {analysis.documentTitle}
            </h1>
            <p className="text-xs text-[#475B78] dark:text-[#B4C7E2] mt-1 leading-[1.5]">
              {SUBJECT_LABELS[analysis.subject]} · Lớp {analysis.grade} ·{' '}
              {analysis.textbookTitle || 'Đối chiếu chương trình phổ thông'} ·{' '}
              {new Date(analysis.createdAt).toLocaleString('vi-VN')}
              {analysis.scope ? ` · Phạm vi: ${analysis.scope}` : ''}
              {(() => {
                const pt = analysis.processingTimings;
                const st = analysis.accuracyBreakdown?.gradingAudit?.processingTimingsMs;
                const totalMs = pt?.clientTotalMs ?? pt?.serverTotalMs ?? st?.totalServerMs;
                return typeof totalMs === 'number' && totalMs > 0
                  ? ` · Thời gian xử lí: ${formatDurationMs(totalMs)}`
                  : '';
              })()}
            </p>
          </div>
        </div>

        {/* Executive summary strip: score + coverage | verdict counters | primary actions */}
        <div className="grid grid-cols-1 xl:grid-cols-[auto_1fr_auto] items-stretch gap-3 rounded-xl border border-[#E2ECF4] dark:border-[#2A2926] bg-white dark:bg-[#1C1B19] p-3">
          <div className="flex items-center gap-5 px-2 xl:pr-5 xl:border-r border-[#E2ECF4] dark:border-[#2A2926]">
            <div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Độ chính xác</p>
              <p className="text-3xl font-bold font-mono tabular-nums leading-none mt-1 text-[#0284C7] dark:text-[#38BDF8]">
                {accuracyPct}
                <span className="text-base font-semibold">%</span>
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Bao phủ nội dung</p>
              <p className="text-3xl font-bold font-mono tabular-nums leading-none mt-1 text-[#0D9488] dark:text-[#2DD4BF]">
                {coveragePct === null ? '—' : coveragePct}
                {coveragePct !== null && <span className="text-base font-semibold">%</span>}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2" role="group" aria-label="Số nhận định theo nhóm">
            <div className="rounded-lg border border-[#0D9488]/25 bg-[#0D9488]/[0.07] px-3 py-2 flex items-center gap-2.5 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-[#0D9488] dark:text-[#2DD4BF] shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-xl font-bold font-mono tabular-nums leading-none text-[#0D9488] dark:text-[#2DD4BF]">{correctClaimsCount}</p>
                <p className="text-[11px] font-medium text-slate-700 dark:text-slate-300 mt-1 truncate">Đúng chuẩn</p>
              </div>
            </div>
            <div className="rounded-lg border border-[#D97706]/30 bg-[#D97706]/[0.07] px-3 py-2 flex items-center gap-2.5 min-w-0">
              <AlertTriangle className="w-4 h-4 text-[#D97706] dark:text-[#FBBF24] shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-xl font-bold font-mono tabular-nums leading-none text-[#B45309] dark:text-[#FBBF24]">{missingInfoCount}</p>
                <p className="text-[11px] font-medium text-slate-700 dark:text-slate-300 mt-1 truncate">Cần bổ sung</p>
              </div>
            </div>
            <div className="rounded-lg border border-[#B91C1C]/25 bg-[#B91C1C]/[0.06] px-3 py-2 flex items-center gap-2.5 min-w-0">
              <XCircle className="w-4 h-4 text-[#B91C1C] dark:text-[#F87171] shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-xl font-bold font-mono tabular-nums leading-none text-[#B91C1C] dark:text-[#F87171]">{errorClaimsCount}</p>
                <p className="text-[11px] font-medium text-slate-700 dark:text-slate-300 mt-1 truncate">Sai kiến thức</p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 xl:pl-5 xl:border-l border-[#E2ECF4] dark:border-[#2A2926]">
            <WaterRippleButton size="md" onClick={() => onStartQuiz(analysis)}>
              <HelpCircle className="w-3.5 h-3.5" />
              Làm trắc nghiệm từ bài này
            </WaterRippleButton>
            <button
              type="button"
              onClick={() => setSummaryModalOpen(true)}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#0284C7]/40 bg-white dark:bg-[#1C1B19] text-xs font-semibold text-[#0284C7] dark:text-[#38BDF8] hover:bg-[#0284C7]/10 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7]"
            >
              <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
              {confirmedSummary ? 'Tải báo cáo' : 'Xuất báo cáo'}
            </button>
            {onStartNewUpload && (
              <button
                type="button"
                onClick={onStartNewUpload}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E2ECF4] dark:border-[#2A2926] bg-white dark:bg-[#1C1B19] text-xs font-semibold text-[#16243E] dark:text-[#E6EFFC] hover:bg-slate-50 dark:hover:bg-[#232220] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7]"
              >
                <BookCheck className="w-3.5 h-3.5 text-[#0D9488]" aria-hidden="true" />
                Kiểm định tài liệu mới
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => triggerPrintWithMode('fix_sheet')}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-[#F0F9FF] hover:bg-[#E0F2FE] dark:bg-sky-950/40 dark:hover:bg-sky-900/50 border border-[#BAE6FD] dark:border-sky-800 text-[#0369A1] dark:text-sky-300 shadow-xs transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4 text-[#0369A1] dark:text-sky-300" aria-hidden="true" />
            Phiếu sửa lỗi (In / PDF)
          </button>
          <button
            type="button"
            disabled={generatingCards}
            onClick={handleCreateFlashcards}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-[#0D9488] hover:bg-[#0F766E] text-white shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
          >
            {generatingCards ? (
              <CalmDots className="text-white" />
            ) : (
              <Layers className="w-4 h-4 text-white" aria-hidden="true" />
            )}
            Lưu vào Sổ tay Lỗi sai
          </button>
        </div>

        {/* Workspace Section Switcher for Focused Verification */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800">
            {[
              { id: 'all' as const, label: 'Xem tất cả' },
              {
                id: 'inspect' as const,
                label: `1. Đối chiếu trên bài làm (${analysis.claims.length})`,
              },
              {
                id: 'fix' as const,
                label: `2. Sửa lỗi từng mục (${resolvedItemsCount}/${actionableQueue.length})`,
              },
              {
                id: 'overview' as const,
                label: `3. Nhận xét & Bao phủ SGK (${analysis.coverageItems.length})`,
              },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setWorkspaceView(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  workspaceView === tab.id
                    ? 'bg-[#2563EB] text-white shadow-xs'
                    : 'text-[#475B78] dark:text-[#B4C7E2] hover:text-[#16243E] dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Chọn chế độ hiển thị để tập trung đối chiếu hoặc sửa lỗi nhanh hơn
          </span>
        </div>

        {flashcardNotice && (
          <div className="rounded-xl border border-blue-200 dark:border-blue-800/70 bg-blue-50/80 dark:bg-blue-950/40 px-4 py-2.5 text-xs text-blue-900 dark:text-blue-200 flex flex-wrap items-center justify-between gap-2">
            <span>{flashcardNotice}</span>
            {onOpenFlashcards && (
              <button
                type="button"
                onClick={onOpenFlashcards}
                className="font-semibold underline cursor-pointer"
              >
                Mở Sổ tay Lỗi sai →
              </button>
            )}
          </div>
        )}

        {feedbackResult && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 text-xs text-emerald-900 dark:text-emerald-200">
            {feedbackResult}
          </div>
        )}
      </div>

      {/* Printable Sheet (Error Fix Sheet OR Confirmed Full Summary Report) */}
      {printSheetMode === 'full_summary' && confirmedSummary ? (
        <div className="hidden print:block document-paper p-6 space-y-5 text-slate-900">
          <div className="border-b border-slate-300 pb-3">
            <h2 className="text-xl font-bold">BẢN TỔNG KẾT KIỂM ĐỊNH KIẾN THỨC — STUDYCHECK AI</h2>
            <p className="text-xs mt-1">
              Tài liệu: <strong>{confirmedSummary.documentTitle}</strong> ·{' '}
              {confirmedSummary.subjectLabel} Lớp {confirmedSummary.grade} · Nguồn:{' '}
              {confirmedSummary.textbookTitle}
            </p>
            <p className="text-xs mt-0.5">
              Phạm vi: {confirmedSummary.scope} · Kiểm định: {confirmedSummary.analyzedAtDisplay} ·
              Xác nhận tạo bản tổng kết: {confirmedSummary.confirmedAtDisplay}
            </p>
            {confirmedSummary.customNote && (
              <p className="text-xs mt-1 italic">Ghi chú: {confirmedSummary.customNote}</p>
            )}
            <p className="text-xs font-semibold mt-2">
              Tổng mệnh đề: {confirmedSummary.metrics.totalClaims} (Đúng chuẩn:{' '}
              {confirmedSummary.metrics.correctCount} · Cần sửa/bổ sung:{' '}
              {confirmedSummary.metrics.actionableTotal}) · Độ đầy đủ:{' '}
              {confirmedSummary.metrics.completenessScoreDisplay} · Tỷ lệ dẫn chứng:{' '}
              {confirmedSummary.metrics.evidenceCoverageDisplay}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-4 text-xs">
            <div>
              <h3 className="font-bold mb-1">Điểm mạnh ({confirmedSummary.strengths.length})</h3>
              {confirmedSummary.strengths.length === 0 ? (
                <p>Chưa ghi nhận điểm mạnh nổi bật.</p>
              ) : (
                <ul className="space-y-1">
                  {confirmedSummary.strengths.map((s, idx) => (
                    <li key={idx}>• {s.title}: {s.detail}</li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3 className="font-bold mb-1">Cần khắc phục ({confirmedSummary.weaknesses.length})</h3>
              {confirmedSummary.weaknesses.length === 0 ? (
                <p>Không phát hiện lỗi sai nghiêm trọng.</p>
              ) : (
                <ul className="space-y-1">
                  {confirmedSummary.weaknesses.map((w, idx) => (
                    <li key={idx}>• [{w.categoryLabel}] {w.title}: {w.detail}</li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3 className="font-bold mb-1">Gợi ý ưu tiên ({confirmedSummary.suggestions.length})</h3>
              {confirmedSummary.suggestions.length === 0 ? (
                <p>Tiếp tục ôn tập đều qua đề trắc nghiệm.</p>
              ) : (
                <ul className="space-y-1">
                  {confirmedSummary.suggestions.map((sg) => (
                    <li key={sg.priority}>• #{sg.priority} {sg.title}: {sg.description}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div>
            <h3 className="text-sm font-bold mb-2">
              Chi tiết mệnh đề đã kiểm định ({confirmedSummary.claims.length})
            </h3>
            {confirmedSummary.claims.length === 0 ? (
              <p className="text-xs">Không có mệnh đề trích xuất.</p>
            ) : (
              <ul className="space-y-2 text-xs">
                {confirmedSummary.claims.map((c) => (
                  <li key={c.claimId} className="border-b border-slate-200 pb-2">
                    <p className="font-semibold">
                      #{c.index} [{c.statusLabel}] <MathText text={c.concept} /> (Tr. {c.sourcePage}): “<MathText text={c.sourceText} />”
                    </p>
                    <p>Giải thích: <MathText text={c.explanation} /></p>
                    {(c.suggestedFix || c.correctKnowledge) && (
                      <p>Kiến thức chuẩn / Gợi ý sửa: <MathText text={c.suggestedFix || c.correctKnowledge} /></p>
                    )}
                    {confirmedSummary.includeStudentCorrections && c.status !== 'CORRECT' && (
                      <p>
                        Tự sửa của học sinh ({c.studentResolved ? 'Đã sửa' : 'Chưa đánh dấu sửa'}):{' '}
                        {c.studentFixText ? <MathText text={c.studentFixText} /> : '(Chưa nhập)'}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {confirmedSummary.includeCoverageAndSources && confirmedSummary.coverageItems.length > 0 && (
            <div>
              <h3 className="text-sm font-bold mb-2">
                Bảng kiểm độ bao phủ chương ({confirmedSummary.coverageItems.length})
              </h3>
              <ul className="space-y-1 text-xs">
                {confirmedSummary.coverageItems.map((cov) => (
                  <li key={cov.itemId}>
                    • [{cov.statusLabel}] <strong><MathText text={cov.concept} /></strong> ({cov.chapter}):{' '}
                    {cov.status === 'COVERED'
                      ? 'Đã bao phủ đầy đủ'
                      : cov.status === 'UNASSESSED'
                      ? 'Chưa đủ dữ liệu chấm; không quy là để trống'
                      : <MathText text={cov.suggestedAddition || cov.referenceExcerpt} />}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="pt-4 border-t border-slate-200 flex items-center justify-between text-xs">
            <span>
              Người xuất: {confirmedSummary.generatedByName} · Xác thực bởi StudyCheck AI
            </span>
            <span className="font-semibold">Tác giả hệ thống: Tuấn Khang</span>
          </div>
        </div>
      ) : (
        <div className="hidden print:block document-paper p-6 space-y-4">
          <div className="border-b border-slate-300 pb-3">
            <h2 className="text-xl font-bold">PHIẾU SỬA LỖI & BỔ SUNG KIẾN THỨC — STUDYCHECK AI</h2>
            <p className="text-xs mt-1">
              Tài liệu: {analysis.documentTitle} · {SUBJECT_LABELS[analysis.subject]} Lớp {analysis.grade} · Ngày:{' '}
              {new Date(analysis.createdAt).toLocaleDateString('vi-VN')}
            </p>
            <p className="text-xs font-semibold mt-1">
              Tổng mệnh đề đã đối chiếu: {analysis.claims.length} · Đúng chuẩn SGK:{' '}
              {correctClaimsCount} · Mục cần chỉnh sửa/bổ sung: {actionableQueue.length}
            </p>
          </div>

          <div>
            <h3 className="text-sm font-bold mb-2">1. Các nội dung cần chỉnh sửa ({incorrectClaims.length})</h3>
            {incorrectClaims.length === 0 ? (
              <p className="text-xs">Không có lỗi sai cần chỉnh sửa.</p>
            ) : (
              <ul className="space-y-2 text-xs">
                {incorrectClaims.map((c, idx) => (
                  <li key={c.claimId} className="border-b border-slate-200 pb-2">
                    <p className="font-semibold">
                      {idx + 1}. [{c.evaluationStatus}] <MathText text={c.concept} /> (Tr. {c.sourcePage}): “<MathText text={c.sourceText} />”
                    </p>
                    <p>Cách sửa chuẩn: <MathText text={c.suggestedFix || c.correctKnowledge} /></p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3 className="text-sm font-bold mb-2">2. Kiến thức nên tìm hiểu theo phạm vi chương</h3>
            {analysis.coverageItems.filter(
              (i) => i.status === 'MISSING' || i.status === 'PARTIALLY_COVERED'
            ).length === 0 ? (
              <p className="text-xs">
                {analysis.coverageItems.some((i) => i.status === 'UNASSESSED')
                  ? 'Một số mục chưa đủ dữ liệu chấm; không quy là học sinh để trống.'
                  : 'Đã bao phủ đầy đủ các mục tiêu kiểm tra.'}
              </p>
            ) : (
              <ul className="space-y-1 text-xs">
                {analysis.coverageItems
                  .filter((i) => i.status === 'MISSING' || i.status === 'PARTIALLY_COVERED')
                  .map((cov) => (
                    <li key={cov.itemId}>
                      • <strong><MathText text={cov.concept} /></strong>: <MathText text={cov.suggestedAddition} />
                    </li>
                  ))}
              </ul>
            )}
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-between text-xs">
            <span>Xác thực bởi hệ thống StudyCheck AI</span>
            <span className="font-semibold">Tác giả hệ thống: Tuấn Khang</span>
          </div>
        </div>
      )}

      {/* Split Document & Evidence Workspace */}
      {(workspaceView === 'all' || workspaceView === 'inspect') && (
        <section className="report-scroll-section space-y-2.5 no-print">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base sm:text-lg font-bold text-[#16243E] dark:text-[#E6EFFC]">
              Đối chiếu trực tiếp trên bài làm & dẫn chứng SGK
            </h2>
            {workspaceView === 'inspect' && (
              <button
                type="button"
                onClick={() => setWorkspaceView('fix')}
                className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
              >
                Chuyển sang Sửa lỗi từng mục ({resolvedItemsCount}/{actionableQueue.length}) →
              </button>
            )}
          </div>
          <SplitDocumentViewer analysis={analysis} localFile={localFile} />
        </section>
      )}

      {/* STEP 4 & STEP 5: Guided 5-Part Error-Correction Workflow & Completion Workspace */}
      {(workspaceView === 'all' || workspaceView === 'fix') && (
        <GlassSurface className="report-scroll-section rounded-3xl p-4 sm:p-6 space-y-5 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-sky-200/70 dark:border-slate-700/80 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#525E75] dark:text-[#94A3B8] mb-1">
              <span className="font-semibold text-[#2563EB] dark:text-[#60A5FA] font-mono tabular-nums">
                {activeWorkflowStep === 4 ? 'Bước 4 / 5 · Không gian sửa lỗi chi tiết' : 'Bước 5 / 5 · Tổng kết & Hoàn tất'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Đã khắc phục {resolvedItemsCount}/{actionableQueue.length} mục
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {errorClaimsCount} lỗi sai kiến thức/công thức · {missingInfoCount} mục thiếu điều kiện/ý SGK
              </span>
            </div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-[#172033] dark:text-[#E6EFFC]">
              {activeWorkflowStep === 4
                ? 'Quy trình sửa lỗi từng mệnh đề & bổ sung kiến thức thiếu'
                : 'Hoàn tất rà soát lỗi & củng cố kiến thức sau kiểm định'}
            </h2>
          </div>

          {/* Interactive Mode Switcher between Step 4 (Sửa lỗi) and Step 5 (Hoàn tất) */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F1F5FA] dark:bg-[#0D1628] border border-[#E6ECF5] dark:border-[#1E293B]">
              <button
                type="button"
                onClick={() => setActiveWorkflowStep(4)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  activeWorkflowStep === 4
                    ? 'bg-[#2563EB] text-white shadow-xs'
                    : 'text-[#525E75] dark:text-[#94A3B8] hover:text-[#172033] dark:hover:text-white'
                }`}
              >
                4. Sửa lỗi ({resolvedItemsCount}/{actionableQueue.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveWorkflowStep(5)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  activeWorkflowStep === 5
                    ? 'bg-[#2563EB] text-white shadow-xs'
                    : 'text-[#525E75] dark:text-[#94A3B8] hover:text-[#172033] dark:hover:text-white'
                }`}
              >
                5. Hoàn tất (100%)
              </button>
            </div>
          </div>
        </div>

        {activeWorkflowStep === 4 ? (
          actionableQueue.length === 0 ? (
            isVerificationIncomplete ? (
              <div className="rounded-2xl border border-amber-300 dark:border-amber-700/80 bg-amber-50/85 dark:bg-amber-950/40 p-6 text-center space-y-3">
                <AlertTriangle className="w-10 h-10 text-amber-600 dark:text-amber-400 mx-auto" />
                <div className="space-y-1">
                  <h3 className="font-display text-base font-bold text-amber-950 dark:text-amber-100">
                    {incompleteTitle}
                  </h3>
                  <p className="text-xs text-amber-900 dark:text-amber-200 max-w-xl mx-auto leading-relaxed">
                    {incompleteDetail}
                    Vui lòng kiểm định lại để đảm bảo không bỏ sót lỗi công thức hoặc kiến thức hiển nhiên.
                  </p>
                </div>
                <div className="pt-1 flex flex-wrap items-center justify-center gap-2.5">
                  {reverifyHandler && (
                    <button
                      type="button"
                      onClick={reverifyHandler}
                      className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <AlertTriangle className="w-4 h-4" />
                      Kiểm định lại ngay
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveWorkflowStep(5)}
                    className="glass-control min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold text-[#172033] dark:text-[#E6EFFC] cursor-pointer"
                  >
                    Vẫn xem Bước 5 →
                  </button>
                </div>
              </div>
            ) : (
              /* Zero-error positive empty state required by contract */
              <div className="rounded-2xl border border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/75 dark:bg-emerald-950/35 p-6 text-center space-y-3">
                <CheckCircle2 className="w-10 h-10 text-emerald-600 dark:text-emerald-400 mx-auto" />
                <div className="space-y-1">
                  <h3 className="font-display text-base font-bold text-emerald-950 dark:text-emerald-200">
                    Bài làm không có lỗi kiến thức cần chỉnh sửa
                  </h3>
                  <p className="text-xs text-slate-700 dark:text-slate-300 max-w-xl mx-auto leading-relaxed">
                    Toàn bộ mệnh đề đã kiểm chứng trong bài làm đều chính xác và các mục tiêu chương
                    tham chiếu đã được bao phủ đầy đủ. Bạn có thể chuyển thẳng sang Bước 5 để xuất
                    phiếu xác nhận hoặc luyện đề nâng cao.
                  </p>
                </div>
                <div className="pt-1">
                  <WaterRippleButton onClick={() => setActiveWorkflowStep(5)}>
                    <CheckCircle2 className="w-4 h-4" />
                    Chuyển thẳng sang Bước 5: Hoàn tất →
                  </WaterRippleButton>
                </div>
              </div>
            )
          ) : (
            <div className="space-y-4">
              {/* Filter Tabs & Bulk Complete Action */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/80">
                  {[
                    { id: 'all' as const, label: `Tất cả cần sửa (${actionableQueue.length})` },
                    {
                      id: 'claim_error' as const,
                      label: `Sai kiến thức / CT (${
                        actionableQueue.filter((i) => i.kind === 'claim_error').length
                      })`,
                    },
                    {
                      id: 'gaps' as const,
                      label: `Thiếu điều kiện / Ý SGK (${
                        actionableQueue.filter(
                          (i) => i.kind === 'claim_partial' || i.kind === 'coverage_gap'
                        ).length
                      })`,
                    },
                    {
                      id: 'resolved' as const,
                      label: `Đã đánh dấu sửa (${resolvedItemsCount})`,
                    },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setCorrectionFilter(tab.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        correctionFilter === tab.id
                          ? 'bg-white dark:bg-[#111C2D] text-[#0F172A] dark:text-white font-semibold shadow-xs'
                          : 'text-[#475B78] dark:text-[#B4C7E2] hover:text-[#0F172A] dark:hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!allActionableResolved && (
                    <button
                      type="button"
                      onClick={handleMarkAllItemsResolved}
                      className="glass-control min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold text-[#1746A2] dark:text-[#93C5FD] cursor-pointer whitespace-nowrap"
                    >
                      Áp dụng gợi ý chuẩn cho tất cả & Hoàn tất
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveWorkflowStep(5)}
                    className="min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1746A2] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Sang Bước 5: Hoàn tất →
                  </button>
                </div>
              </div>

              {/* 5-Part Error Correction Cards (a..e) */}
              {filteredActionableQueue.length === 0 ? (
                <div className="document-paper rounded-2xl p-6 text-center text-xs text-slate-600 dark:text-slate-300">
                  Không có mục nào trong bộ lọc này. Hãy chọn tab “Tất cả cần sửa” để xem toàn bộ danh sách.
                </div>
              ) : (
                <div className="space-y-4">
                  {filteredActionableQueue.map((item, idx) => {
                    const correctionState = correctionsMap[item.id];
                    const isResolved = Boolean(correctionState?.resolved);
                    const isReporting = Boolean(item.claimId && reportingClaimId === item.claimId);

                    return (
                      <article
                        key={item.id}
                        className={`document-paper rounded-2xl p-4 sm:p-5 text-xs space-y-3.5 border transition-colors ${
                          isResolved
                            ? 'border-emerald-300/90 dark:border-emerald-700/80 bg-emerald-50/40 dark:bg-emerald-950/20'
                            : item.kind === 'claim_error'
                            ? 'border-rose-200/90 dark:border-rose-800/70'
                            : 'border-amber-200/90 dark:border-amber-800/70'
                        }`}
                      >
                        {/* Card Header: Concept, Chapter & Dual-Coded Status */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200/80 dark:border-slate-700/80">
                          <div className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-[#16243E] dark:text-[#E6EFFC]">
                            <span className="font-mono tabular-nums text-[#2563EB] dark:text-[#60A5FA]">
                              #{idx + 1}
                            </span>
                            <span>·</span>
                            <span>{item.concept}</span>
                            <span className="text-xs font-normal text-[#475B78] dark:text-[#B4C7E2]">
                              · {item.chapter}
                              {item.sourcePage ? ` · Trang ${item.sourcePage}` : ''}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-3">
                            {/* Dual-coded Icon + Explicit Vietnamese Status Text */}
                            <span
                              className={`inline-flex items-center gap-1.5 font-semibold ${
                                isResolved
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : item.kind === 'claim_error'
                                  ? 'text-rose-700 dark:text-rose-400'
                                  : 'text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              {isResolved ? (
                                <CheckCircle2 className="w-4 h-4 shrink-0" />
                              ) : item.kind === 'claim_error' ? (
                                <XCircle className="w-4 h-4 shrink-0" />
                              ) : (
                                <AlertTriangle className="w-4 h-4 shrink-0" />
                              )}
                              <span>{isResolved ? 'Đã hiểu & đã sửa' : item.statusLabel}</span>
                            </span>

                            {item.claimId && (
                              <button
                                type="button"
                                onClick={() =>
                                  setReportingClaimId(isReporting ? null : item.claimId || null)
                                }
                                className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer"
                              >
                                <Flag className="w-3.5 h-3.5" />
                                <span>Báo sai / Phản hồi</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {/* (a) Trích đoạn bài làm & (b) Phân loại trạng thái + lý do */}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                          <div className="rounded-xl bg-slate-50/90 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 p-3 space-y-1">
                            <p className="text-[11px] font-semibold text-[#475B78] dark:text-[#B4C7E2]">
                              (a) Trích đoạn trong bài làm {item.sourcePage ? `· Trang ${item.sourcePage}` : ''}
                            </p>
                            <p className="text-slate-800 dark:text-slate-200 italic leading-relaxed">
                              “<MathText text={item.sourceText} />”
                            </p>
                          </div>

                          <div className="rounded-xl bg-slate-50/90 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 p-3 space-y-1">
                            <p className="text-[11px] font-semibold text-[#475B78] dark:text-[#B4C7E2]">
                              (b) Nguyên nhân & giải thích học thuật
                            </p>
                            <p className="text-slate-800 dark:text-slate-200 leading-relaxed">
                              <MathText text={item.explanation} />
                            </p>
                            {item.reason && item.reason !== item.explanation && (
                              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                                Lưu ý thêm: <MathText text={item.reason} />
                              </p>
                            )}
                          </div>
                        </div>

                        {/* (c) Kiến thức chuẩn & gợi ý sửa + (d) Nguồn đối chiếu SGK/Web */}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                          <div className="rounded-xl bg-sky-50/85 dark:bg-sky-950/35 border border-sky-200/80 dark:border-sky-800/60 p-3 space-y-1.5">
                            <p className="text-[11px] font-semibold text-sky-900 dark:text-sky-300">
                              (c) Kiến thức chuẩn & Gợi ý sửa
                            </p>
                            <p className="text-sky-950 dark:text-sky-100 font-medium leading-relaxed">
                              <MathText text={item.suggestedFix} />
                            </p>
                            {item.correctKnowledge &&
                              item.correctKnowledge !== item.suggestedFix && (
                                <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                                  Chuẩn SGK: <MathText text={item.correctKnowledge} />
                                </p>
                              )}
                          </div>

                          <div className="rounded-xl bg-slate-50/90 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 p-3 space-y-1.5">
                            <p className="text-[11px] font-semibold text-[#475B78] dark:text-[#B4C7E2]">
                              (d) Dẫn chứng SGK / Nguồn chuẩn ({item.evidences.length})
                            </p>
                            {item.evidences.length === 0 ? (
                              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                                Đối chiếu trực tiếp theo khung kiến thức chuẩn chương{' '}
                                {item.chapter || analysis.scope || SUBJECT_LABELS[analysis.subject]}.
                              </p>
                            ) : (
                              <div className="space-y-1.5">
                                {item.evidences.map((ev) => (
                                  <div key={ev.evidenceId} className="space-y-0.5">
                                    <p className="font-semibold text-[#16243E] dark:text-[#E6EFFC]">
                                      {ev.title}
                                      {ev.chapter ? ` · ${ev.chapter}` : ''}
                                      {ev.pageNumber ? ` · Tr. ${ev.pageNumber}` : ''}
                                    </p>
                                    <p className="text-slate-600 dark:text-slate-300 italic leading-relaxed">
                                      “<MathText text={ev.excerpt} />”
                                    </p>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* (e) Tương tác của học sinh: Ô tự sửa + Đánh dấu đã sửa + Báo sai */}
                        <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/70 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label
                              htmlFor={`student-fix-${item.id}`}
                              className="text-[11px] font-semibold text-[#16243E] dark:text-[#E6EFFC]"
                            >
                              (e) Bản tự sửa của bạn (tự viết lại câu đúng hoặc công thức chuẩn để ghi nhớ)
                            </label>
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateStudentCorrectionText(item.id, item.suggestedFix)
                              }
                              className="text-[11px] font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
                            >
                              Điền nhanh từ gợi ý chuẩn
                            </button>
                          </div>

                          <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
                            <input
                              id={`student-fix-${item.id}`}
                              type="text"
                              value={correctionState?.studentText || ''}
                              onChange={(e) =>
                                handleUpdateStudentCorrectionText(item.id, e.target.value)
                              }
                              placeholder="Nhập câu hoặc công thức đã sửa chuẩn của bạn..."
                              className="glass-control flex-1 min-h-[40px] px-3 py-2 rounded-xl text-xs text-[#172033] dark:text-[#E6EFFC]"
                            />

                            <button
                              type="button"
                              onClick={() =>
                                handleToggleItemResolved(item.id, item.suggestedFix)
                              }
                              className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                                isResolved
                                  ? 'bg-[#059669] hover:bg-emerald-700 text-white'
                                  : 'bg-[#2563EB] hover:bg-[#1746A2] text-white'
                              }`}
                            >
                              <CheckCircle2 className="w-4 h-4 shrink-0" />
                              <span>
                                {isResolved ? 'Đã sửa xong (Bấm để mở lại)' : 'Đã hiểu & đã sửa'}
                              </span>
                            </button>
                          </div>
                        </div>

                        {isReporting && item.claimId && (
                          <div className="pt-2 border-t border-sky-200/60 dark:border-slate-700 space-y-2">
                            <div className="flex flex-wrap gap-2">
                              <select
                                value={feedbackCategory}
                                onChange={(e) =>
                                  setFeedbackCategory(
                                    e.target.value as FeedbackEntry['category']
                                  )
                                }
                                className="glass-control px-2.5 py-1.5 rounded-xl text-xs"
                              >
                                {FEEDBACK_CATEGORIES.map((cat) => (
                                  <option key={cat} value={cat}>
                                    {cat}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="text"
                                value={feedbackNote}
                                onChange={(e) => setFeedbackNote(e.target.value)}
                                placeholder="Ghi rõ lý do hoặc dẫn chứng sách giáo khoa..."
                                className="glass-control flex-1 min-w-[200px] px-2.5 py-1.5 rounded-xl text-xs"
                              />
                              <button
                                type="button"
                                disabled={sendingFeedback || !feedbackNote.trim()}
                                onClick={() => handleSubmitClaimFeedback(item.claimId!)}
                                className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 text-white font-semibold disabled:opacity-50 cursor-pointer"
                              >
                                {sendingFeedback ? 'Đang gửi...' : 'Gửi phản hồi'}
                              </button>
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )
        ) : (
          /* STEP 5: Completion Summary Panel */
          <div className="rounded-2xl border border-[#BFDBFE] dark:border-[#3B82F6]/35 bg-[#EAF2FF]/65 dark:bg-[#0D1628] p-5 sm:p-6 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#1746A2] dark:text-[#93C5FD] font-semibold">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-[#059669] dark:text-emerald-400" />
                  <span>Hoàn tất quy trình 5 bước kiểm định & sửa lỗi bài tập</span>
                </div>
                <h3 className="font-display text-base sm:text-lg font-bold text-[#172033] dark:text-[#E6EFFC]">
                  Đã khắc phục {resolvedItemsCount}/{actionableQueue.length} mục cần chỉnh sửa · Sẵn sàng xuất phiếu hoặc luyện tập
                </h3>
                <p className="text-xs text-[#525E75] dark:text-[#94A3B8] leading-relaxed prose-measure">
                  Kết quả đối chiếu SGK: {correctClaimsCount}/{analysis.claims.length} mệnh đề đúng chuẩn · {errorClaimsCount} mệnh đề sai kiến thức/công thức · {missingInfoCount} mục cần bổ sung điều kiện hoặc ý SGK.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveWorkflowStep(4)}
                  className="glass-control min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold text-[#172033] dark:text-[#E6EFFC] cursor-pointer"
                >
                  ← Xem lại Bước 4 (Sửa lỗi)
                </button>
                <button
                  type="button"
                  onClick={() => triggerPrintWithMode('fix_sheet')}
                  className="glass-control min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-[#172033] dark:text-[#E6EFFC] cursor-pointer"
                >
                  <Printer className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" />
                  <span>In Phiếu sửa lỗi</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSummaryModalOpen(true)}
                  className="glass-control min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-[#1746A2] dark:text-[#93C5FD] cursor-pointer"
                >
                  <FileCheck2 className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" />
                  <span>{confirmedSummary ? 'Tải bản tổng kết' : 'Tạo bản tổng kết'}</span>
                </button>
                <WaterRippleButton onClick={() => onStartQuiz(analysis)}>
                  <HelpCircle className="w-4 h-4" />
                  <span>Làm trắc nghiệm củng cố</span>
                </WaterRippleButton>
              </div>
            </div>
          </div>
        )}
        </GlassSurface>
      )}

      {/* Dedicated Confirmed Summary Report Download Card */}
      <GlassSurface className="report-scroll-section rounded-3xl p-4 sm:p-6 border border-sky-200/80 dark:border-sky-800/60 space-y-4 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="size-10 rounded-2xl bg-sky-500/15 dark:bg-sky-400/15 border border-sky-300/60 dark:border-sky-500/30 flex items-center justify-center shrink-0">
              <FileCheck2 className="w-5 h-5 text-sky-600 dark:text-sky-400" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base sm:text-lg font-bold text-[#16243E] dark:text-[#E6EFFC]">
                  Tải bản tổng kết kiểm định (DOCX / Excel / TXT / PDF)
                </h2>
                {confirmedSummary && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-500/12 px-2.5 py-0.5 rounded-lg border border-emerald-300/60 dark:border-emerald-700/60">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Đã xác nhận tạo lúc {confirmedSummary.confirmedAtDisplay}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#475B78] dark:text-[#B4C7E2] leading-relaxed prose-measure">
                {confirmedSummary
                  ? `Bản tổng kết cho "${confirmedSummary.documentTitle}" đã được tạo theo xác nhận của bạn. Bạn có thể tải xuống ngay ở bất kỳ định dạng nào bên dưới.`
                  : 'Hệ thống không tự động tạo tệp tổng kết. Hãy bấm nút xác nhận để tổng hợp điểm độc lập, chi tiết lỗi, bản tự sửa ở Bước 4 và bảng bao phủ chương rồi chọn định dạng tải về.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {!confirmedSummary ? (
              <WaterRippleButton onClick={() => setSummaryModalOpen(true)}>
                <FileCheck2 className="w-4 h-4" />
                <span>Xác nhận & Tạo bản tổng kết</span>
              </WaterRippleButton>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setConfirmedSummary(null);
                  setInlineExportNotice(null);
                  setInlineExportError(null);
                  setSummaryModalOpen(true);
                }}
                className="glass-control min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Tạo lại với tùy chọn khác
              </button>
            )}
          </div>
        </div>

        {confirmedSummary && (
          <div className="space-y-3 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <button
                type="button"
                disabled={inlineExportingFormat !== null}
                onClick={() => handleInlineSummaryDownload('docx')}
                className="glass-control min-h-[44px] px-3.5 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {inlineExportingFormat === 'docx' ? (
                  <CalmDots className="text-blue-600" />
                ) : (
                  <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                )}
                <span>Tải Word (.docx)</span>
              </button>

              <button
                type="button"
                disabled={inlineExportingFormat !== null}
                onClick={() => handleInlineSummaryDownload('xlsx')}
                className="glass-control min-h-[44px] px-3.5 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {inlineExportingFormat === 'xlsx' ? (
                  <CalmDots className="text-emerald-600" />
                ) : (
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                )}
                <span>Tải Excel (.xlsx)</span>
              </button>

              <button
                type="button"
                disabled={inlineExportingFormat !== null}
                onClick={() => handleInlineSummaryDownload('txt')}
                className="glass-control min-h-[44px] px-3.5 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {inlineExportingFormat === 'txt' ? (
                  <CalmDots className="text-[#2563EB]" />
                ) : (
                  <ScrollText className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" />
                )}
                <span>Tải Văn bản (.txt)</span>
              </button>

              <button
                type="button"
                disabled={inlineExportingFormat !== null}
                onClick={() => handleInlineSummaryDownload('pdf')}
                className="glass-control min-h-[44px] px-3.5 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {inlineExportingFormat === 'pdf' ? (
                  <CalmDots className="text-rose-600" />
                ) : (
                  <Printer className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                )}
                <span>Xuất PDF (In / Lưu)</span>
              </button>
            </div>

            {inlineExportNotice && (
              <p className="text-xs text-sky-900 dark:text-sky-200 bg-sky-50/80 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/70 rounded-xl px-3.5 py-2">
                {inlineExportNotice}
              </p>
            )}
            {inlineExportError && (
              <p className="text-xs text-rose-800 dark:text-rose-200 bg-rose-50/80 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 rounded-xl px-3.5 py-2">
                {inlineExportError}
              </p>
            )}
          </div>
        )}
      </GlassSurface>

      {/* Strengths, Weaknesses, Suggestions */}
      {(workspaceView === 'all' || workspaceView === 'overview') && (
        <div className="report-scroll-section grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6 no-print">
          <GlassSurface className="rounded-3xl p-4 sm:p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-emerald-900 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              Điểm mạnh đã thể hiện ({analysis.strengths.length})
            </h3>
            {analysis.strengths.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">Chưa ghi nhận điểm mạnh nổi bật đủ căn cứ.</p>
            ) : (
              <div className="space-y-3">
                {analysis.strengths.map((s, idx) => (
                  <div
                    key={idx}
                    className="rounded-2xl bg-emerald-50/75 dark:bg-emerald-950/35 border border-emerald-200/80 dark:border-emerald-800/60 p-3.5 text-xs space-y-1"
                  >
                    <p className="font-semibold text-emerald-950 dark:text-emerald-200">{s.title}</p>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{s.detail}</p>
                    {s.sourceExcerpt && (
                      <p className="text-emerald-800 dark:text-emerald-300 italic">
                        “{s.sourceExcerpt}” (Tr. {s.pageNumber})
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </GlassSurface>

          <GlassSurface className="rounded-3xl p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-rose-900 dark:text-rose-300 flex items-center gap-2">
              <XCircle className="w-5 h-5 text-rose-600 dark:text-rose-400" />
              Điểm cần khắc phục ({analysis.weaknesses.length})
            </h3>
            {analysis.weaknesses.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">Không phát hiện lỗ hổng hay lỗi sai nghiêm trọng.</p>
            ) : (
              <div className="space-y-3">
                {analysis.weaknesses.map((w, idx) => (
                  <div
                    key={idx}
                    className="rounded-2xl bg-rose-50/75 dark:bg-rose-950/35 border border-rose-200/80 dark:border-rose-800/60 p-3.5 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-rose-950 dark:text-rose-200">{w.title}</p>
                      {w.pageNumber && <span className="font-mono text-rose-700 dark:text-rose-400">Tr. {w.pageNumber}</span>}
                    </div>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{w.detail}</p>
                  </div>
                ))}
              </div>
            )}
          </GlassSurface>

          <GlassSurface className="rounded-3xl p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-sky-900 dark:text-sky-300 flex items-center gap-2">
              <Lightbulb className="w-5 h-5 text-sky-600 dark:text-sky-400" />
              Gợi ý cải thiện theo thứ tự ưu tiên
            </h3>
            {analysis.suggestions.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">Tiếp tục ôn tập đều qua bộ câu hỏi trắc nghiệm.</p>
            ) : (
              <div className="space-y-3">
                {analysis.suggestions.map((sg, idx) => (
                  <div
                    key={idx}
                    className="rounded-2xl bg-sky-50/75 dark:bg-sky-950/35 border border-sky-200/80 dark:border-sky-800/60 p-3.5 text-xs space-y-1"
                  >
                    <p className="font-semibold text-sky-950 dark:text-sky-200">
                      #{sg.priority || idx + 1} · {sg.title}
                    </p>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{sg.description}</p>
                  </div>
                ))}
              </div>
            )}
          </GlassSurface>
        </div>
      )}

      {/* Coverage Checklist & Grounded Web Sources */}
      {(workspaceView === 'all' || workspaceView === 'overview') && (
        <div className="report-scroll-section grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 no-print">
          <div className="lg:col-span-7 glass-surface rounded-3xl p-4 sm:p-6">
            <h3 className="font-display text-base font-bold text-[#16243E] dark:text-[#E6EFFC] mb-4 flex items-center gap-2">
              <BookCheck className="w-5 h-5 text-sky-600 dark:text-sky-400" />
              Bảng kiểm mức độ bao phủ kiến thức chương ({analysis.coverageItems.length})
            </h3>
            {analysis.coverageItems.length === 0 ? (
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Không có danh sách mục tiêu chương cụ thể cho lần phân tích này.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                {analysis.coverageItems.map((cov) => (
                  <div
                    key={cov.itemId}
                    className="document-paper rounded-2xl p-3.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#16243E] dark:text-[#E6EFFC]">{cov.concept}</span>
                      <span
                        className={`font-semibold shrink-0 ${
                          cov.status === 'COVERED'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : cov.status === 'PARTIALLY_COVERED'
                            ? 'text-amber-700 dark:text-amber-400'
                            : cov.status === 'UNASSESSED'
                            ? 'text-slate-600 dark:text-slate-300'
                            : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {cov.status === 'COVERED'
                          ? 'Đã bao phủ'
                          : cov.status === 'PARTIALLY_COVERED'
                          ? 'Thiếu một phần'
                          : cov.status === 'UNASSESSED'
                          ? 'Chưa đủ dữ liệu chấm'
                          : 'Còn thiếu'}
                      </span>
                    </div>
                    <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                      {cov.chapter}
                      {cov.referencePage ? ` · SGK Tr. ${cov.referencePage}` : ''}
                    </p>
                    {(
                      cov.status === 'MISSING' || cov.status === 'PARTIALLY_COVERED'
                    ) && cov.suggestedAddition && (
                      <p className="text-slate-700 dark:text-slate-200 mt-1.5 bg-amber-50/75 dark:bg-amber-950/35 rounded-xl px-2.5 py-1.5">
                        Cần bổ sung: {cov.suggestedAddition}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 glass-surface rounded-3xl p-6">
            <h3 className="font-display text-base font-bold text-[#16243E] dark:text-[#E6EFFC] mb-4 flex items-center gap-2">
              <Globe className="w-5 h-5 text-sky-600 dark:text-sky-400" />
              Nguồn tham khảo ngoài sách (Web Grounding)
            </h3>
            {analysis.webGroundingNotice && (
              <div className="mb-3 rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/40 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <span>{analysis.webGroundingNotice}</span>
              </div>
            )}
            {analysis.webSources.length === 0 ? (
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {analysis.usedWebGrounding
                  ? 'Google Search Grounding không trả về liên kết ngoài bổ sung cho truy vấn này.'
                  : 'Phiên kiểm định này chỉ đối chiếu trên bộ sách giáo khoa và kiến thức chuẩn chương trình.'}
              </p>
            ) : (
              <div className="space-y-2.5">
                {analysis.webSources.map((src) => {
                  const safeUrl = sanitizeExternalHttpUrl(src.url);
                  if (!safeUrl) {
                    return (
                      <div
                        key={src.evidenceId}
                        className="block document-paper rounded-2xl p-3.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2 font-semibold text-slate-700 dark:text-slate-300">
                          <span className="truncate">{src.title}</span>
                        </div>
                        <p className="text-slate-500 dark:text-slate-400 font-mono text-[11px] mt-1 truncate">
                          {src.domain || 'Nguồn tham khảo'}
                        </p>
                      </div>
                    );
                  }
                  return (
                    <a
                      key={src.evidenceId}
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block document-paper rounded-2xl p-3.5 text-xs hover:border-sky-400 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2 font-semibold text-sky-700 dark:text-sky-400">
                        <span className="truncate">{src.title}</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </div>
                      <p className="text-slate-500 dark:text-slate-400 font-mono text-[11px] mt-1 truncate">
                        {src.domain || safeUrl}
                      </p>
                    </a>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Processing Time Statistics */}
      {(() => {
        const pt = analysis.processingTimings;
        const st = analysis.accuracyBreakdown?.gradingAudit?.processingTimingsMs;
        const ocrMs = pt?.ocrMs;
        const referenceLookupMs = pt?.referenceLookupMs;
        const gradeMs = pt?.gradeMs ?? st?.gradeMs;
        const verifyMs = pt?.verifyMs ?? st?.verifyMs;
        const serverTotalMs = pt?.serverTotalMs ?? st?.totalServerMs;
        const totalMs = pt?.clientTotalMs ?? serverTotalMs;

        const timingItems = [
          typeof ocrMs === 'number' ? { label: 'Trích xuất OCR', value: formatDurationMs(ocrMs) } : null,
          typeof referenceLookupMs === 'number'
            ? { label: 'Truy xuất SGK', value: formatDurationMs(referenceLookupMs) }
            : null,
          typeof gradeMs === 'number' ? { label: 'Chấm & đối chiếu', value: formatDurationMs(gradeMs) } : null,
          typeof verifyMs === 'number' && verifyMs > 0
            ? { label: 'Kiểm định chéo', value: formatDurationMs(verifyMs) }
            : null,
          typeof serverTotalMs === 'number'
            ? { label: 'Xử lí máy chủ', value: formatDurationMs(serverTotalMs) }
            : null,
        ].filter((item): item is { label: string; value: string } => item !== null);

        if (timingItems.length === 0 && typeof totalMs !== 'number') return null;

        return (
          <section
            aria-label="Thống kê thời gian xử lí kiểm định"
            className="rounded-2xl border border-[#E2ECF4] dark:border-[#2A2926] bg-[#FCFDFE] dark:bg-[#141413] px-4 py-3 text-xs text-[#475B78] dark:text-[#94A3B8] space-y-2 no-print"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#16243E] dark:text-[#E6EFFC]">
                <Clock className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#38BDF8]" aria-hidden="true" />
                Thống kê thời gian xử lí
              </span>
              {typeof totalMs === 'number' && totalMs > 0 && (
                <span className="font-mono font-semibold text-[#0284C7] dark:text-[#38BDF8]">
                  Tổng thời gian: {formatDurationMs(totalMs)}
                </span>
              )}
            </div>
            {timingItems.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {timingItems.map((item) => (
                  <span
                    key={item.label}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2ECF4] dark:border-[#2A2926] bg-white dark:bg-[#1C1B19] px-2.5 py-1 text-[11px]"
                  >
                    <span>{item.label}:</span>
                    <code className="font-mono font-semibold text-[#16243E] dark:text-[#E6EFFC]">
                      {item.value}
                    </code>
                  </span>
                ))}
              </div>
            )}
          </section>
        );
      })()}

      {/* Compact AI Model Transparency Footer */}
      {(displayedModelUsed || isVerificationIncomplete) && (
        <footer className="rounded-2xl border border-[#E2ECF4] dark:border-[#2A2926] bg-[#FCFDFE] dark:bg-[#141413] px-4 py-2.5 text-[11px] text-[#475B78] dark:text-[#94A3B8] flex flex-wrap items-center justify-between gap-2 no-print">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {displayedModelUsed && (
              <span>
                Model chấm:{' '}
                <code className="font-mono text-[#16243E] dark:text-[#E6EFFC]">
                  {displayedModelUsed}
                </code>
              </span>
            )}
            {verifierModels.length > 0 && (
              <span>
                · Kiểm định chéo:{' '}
                <code className="font-mono text-[#16243E] dark:text-[#E6EFFC]">
                  {Array.from(new Set(verifierModels)).join(', ')}
                </code>
              </span>
            )}
          </div>
          {isVerificationIncomplete && (
            <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {incompleteTitle}
            </span>
          )}
        </footer>
      )}

      <SummaryExportModal
        open={summaryModalOpen}
        onClose={() => setSummaryModalOpen(false)}
        analysis={analysis}
        actionableCount={actionableQueue.length}
        resolvedCount={resolvedItemsCount}
        confirmedSummary={confirmedSummary}
        includeStudentCorrections={includeStudentCorrections}
        onChangeIncludeStudentCorrections={setIncludeStudentCorrections}
        includeCoverageAndSources={includeCoverageAndSources}
        onChangeIncludeCoverageAndSources={setIncludeCoverageAndSources}
        customNote={summaryCustomNote}
        onChangeCustomNote={setSummaryCustomNote}
        onConfirmCreate={handleConfirmCreateSummary}
        onResetConfirmation={() => setConfirmedSummary(null)}
        onPrintSummaryPdf={() => triggerPrintWithMode('full_summary')}
      />
    </div>
  );
};
