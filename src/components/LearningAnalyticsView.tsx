import React, { useId, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  CloudUpload,
  Info,
  Layers,
  Repeat,
  TrendingUp,
} from 'lucide-react';
import {
  SUBJECT_LABELS,
  type AnalysisRecord,
  type KnowledgeProgress,
  type MasteryStatus,
  type QuizAttempt,
  type SubjectId,
} from '../core/types';

interface LearningAnalyticsViewProps {
  progressList: KnowledgeProgress[];
  quizAttempts: QuizAttempt[];
  analyses: AnalysisRecord[];
  onJumpToPractice: () => void;
  onStartUpload: () => void;
}

const CARD =
  'rounded-3xl bg-white/95 dark:bg-[#0B1E3B]/92 border-[1.5px] border-sky-200/90 dark:border-sky-400/30 shadow-sm dark:shadow-[0_12px_32px_-18px_rgba(34,211,238,0.28)]';
const FOCUS =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] focus-visible:ring-offset-2 dark:focus-visible:ring-cyan-300 dark:focus-visible:ring-offset-[#051226]';
const INK = 'text-[#0F1F38] dark:text-[#EAF2FF]';
const MUTED = 'text-[#475B78] dark:text-[#A9BCD6]';

const MASTERY_BADGE: Record<MasteryStatus, string> = {
  'Tạm nắm vững':
    'bg-emerald-50 text-emerald-700 border-emerald-200/90 dark:bg-emerald-400/15 dark:text-emerald-300 dark:border-emerald-400/30',
  'Đang củng cố':
    'bg-sky-50 text-sky-700 border-sky-200/90 dark:bg-sky-400/15 dark:text-sky-300 dark:border-sky-400/30',
  'Cần ôn tập':
    'bg-rose-50 text-rose-700 border-rose-200/90 dark:bg-rose-400/15 dark:text-rose-300 dark:border-rose-400/30',
  'Đã học qua':
    'bg-indigo-50 text-indigo-700 border-indigo-200/90 dark:bg-indigo-400/15 dark:text-indigo-300 dark:border-indigo-400/30',
  'Đã tiếp cận':
    'bg-slate-100 text-slate-600 border-slate-200/90 dark:bg-slate-700/40 dark:text-slate-300 dark:border-slate-600/50',
};

const SUBJECT_THEMES = [
  {
    card: 'bg-gradient-to-br from-[#E0F2FE] via-[#F0F9FF] to-[#FFFFFF] border-sky-300/90 dark:from-sky-900/55 dark:via-[#0B1E3B]/90 dark:to-[#081830] dark:border-sky-400/40',
    activeRing: 'ring-2 ring-[#0284C7] dark:ring-cyan-300 border-[#0284C7] dark:border-cyan-300',
    badge: 'bg-sky-600/12 text-sky-800 dark:bg-sky-400/20 dark:text-sky-200',
    bar: 'bg-gradient-to-r from-[#0284C7] to-[#38BDF8]',
  },
  {
    card: 'bg-gradient-to-br from-[#CCFBF1] via-[#EDFCF8] to-[#FFFFFF] border-teal-300/90 dark:from-teal-900/55 dark:via-[#0B1E3B]/90 dark:to-[#081830] dark:border-teal-400/40',
    activeRing: 'ring-2 ring-[#0D9488] dark:ring-teal-300 border-[#0D9488] dark:border-teal-300',
    badge: 'bg-teal-600/12 text-teal-800 dark:bg-teal-400/20 dark:text-teal-200',
    bar: 'bg-gradient-to-r from-[#0D9488] to-[#2DD4BF]',
  },
  {
    card: 'bg-gradient-to-br from-[#FEF0C7] via-[#FFF9E6] to-[#FFFFFF] border-amber-300/90 dark:from-amber-900/50 dark:via-[#0B1E3B]/90 dark:to-[#081830] dark:border-amber-400/40',
    activeRing: 'ring-2 ring-[#D97706] dark:ring-amber-300 border-[#D97706] dark:border-amber-300',
    badge: 'bg-amber-600/12 text-amber-900 dark:bg-amber-400/20 dark:text-amber-200',
    bar: 'bg-gradient-to-r from-[#D97706] to-[#FBBF24]',
  },
  {
    card: 'bg-gradient-to-br from-[#E0E7FF] via-[#EEF2FF] to-[#FFFFFF] border-indigo-300/90 dark:from-indigo-900/55 dark:via-[#0B1E3B]/90 dark:to-[#081830] dark:border-indigo-400/40',
    activeRing: 'ring-2 ring-[#4F46E5] dark:ring-indigo-300 border-[#4F46E5] dark:border-indigo-300',
    badge: 'bg-indigo-600/12 text-indigo-800 dark:bg-indigo-400/20 dark:text-indigo-200',
    bar: 'bg-gradient-to-r from-[#4F46E5] to-[#818CF8]',
  },
] as const;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function getAnalysisAccuracy(a: AnalysisRecord): number | null {
  if (isNum(a.accuracyScore)) return Math.round(a.accuracyScore);
  const bd = a.accuracyBreakdown;
  if (bd && isNum(bd.accuracyScore)) return Math.round(bd.accuracyScore);
  if (bd?.counts && bd.counts.total > 0) {
    return Math.round((bd.counts.correct / bd.counts.total) * 100);
  }
  const total = a.claims?.length || 0;
  if (total === 0) return null;
  const correct = a.claims.filter((c) => c.evaluationStatus === 'CORRECT').length;
  return Math.round((correct / total) * 100);
}

function formatShortDate(isoDay: string): string {
  const parts = isoDay.split('-');
  if (parts.length !== 3) return isoDay;
  return `${parts[2]}/${parts[1]}`;
}

function formatFullDate(isoDay: string): string {
  const parts = isoDay.split('-');
  if (parts.length !== 3) return isoDay;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

interface ChartPoint {
  id: string;
  date: string;
  pct: number;
  series: 'analysis' | 'quiz';
  detail: string;
  x: number;
  y: number;
}

function buildSmoothPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  return points.reduce((acc, pt, idx) => {
    if (idx === 0) return `M ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
    const prev = points[idx - 1];
    const cx = ((prev.x + pt.x) / 2).toFixed(1);
    return `${acc} C ${cx} ${prev.y.toFixed(1)}, ${cx} ${pt.y.toFixed(1)}, ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
  }, '');
}

const daysAgoIso = (days: number): string =>
  new Date(Date.now() - days * 86400_000).toISOString();

const makeDemoAnalysis = (
  analysisId: string,
  documentTitle: string,
  subject: SubjectId,
  chapter: string,
  accuracyScore: number,
  daysAgo: number
): AnalysisRecord => {
  const ts = daysAgoIso(daysAgo);
  return {
    analysisId,
    ownerUid: 'demo-user',
    documentTitle,
    originalFileName: `${analysisId}.pdf`,
    mimeType: 'application/pdf',
    storagePath: `demo/${analysisId}.pdf`,
    grade: '10',
    subject,
    textbookReferenceId: `demo-sgk-${subject}-10`,
    textbookTitle: `SGK ${SUBJECT_LABELS[subject]} 10 (Kết nối tri thức)`,
    selectedChapters: [chapter],
    scope: chapter,
    analysisStatus: 'completed',
    extractedPages: [],
    claims: [],
    coverageItems: [],
    annotations: [],
    accuracyScore,
    completenessScore: Math.min(95, accuracyScore + 4),
    evidenceCoverage: 85,
    confidenceLevel: 'Cao',
    confidenceReason: 'Dữ liệu mẫu xem trước',
    strengths: [],
    weaknesses: [],
    suggestions: [],
    webSources: [],
    usedWebGrounding: false,
    createdAt: ts,
    updatedAt: ts,
  };
};

const DEMO_ANALYSES: AnalysisRecord[] = [
  makeDemoAnalysis(
    'demo-an-1',
    'Phiếu ôn tập Mệnh đề & Tập hợp',
    'toan',
    'Chương 1: Mệnh đề và Tập hợp',
    52,
    13
  ),
  makeDemoAnalysis(
    'demo-an-2',
    'Tóm tắt Chuyển động thẳng biến đổi đều',
    'vat_ly',
    'Chương 1: Động học',
    61,
    10
  ),
  makeDemoAnalysis(
    'demo-an-3',
    'Bài tập Cấu tạo vỏ nguyên tử',
    'hoa_hoc',
    'Chương 1: Cấu tạo nguyên tử',
    68,
    8
  ),
  makeDemoAnalysis(
    'demo-an-4',
    'Hệ bất phương trình bậc nhất hai ẩn',
    'toan',
    'Chương 2: Bất phương trình bậc nhất hai ẩn',
    75,
    6
  ),
  makeDemoAnalysis(
    'demo-an-5',
    'Ba định luật Newton và ứng dụng',
    'vat_ly',
    'Chương 2: Động lực học',
    82,
    3
  ),
  makeDemoAnalysis(
    'demo-an-6',
    'Quy luật biến đổi tuần hoàn',
    'hoa_hoc',
    'Chương 2: Bảng tuần hoàn các nguyên tố hóa học',
    88,
    1
  ),
];

const makeDemoProgress = (
  conceptId: string,
  conceptTitle: string,
  subjectId: SubjectId,
  chapterId: string,
  masteryStatus: MasteryStatus,
  practiceAttemptCount: number,
  correctAttempts: number,
  daysAgo: number,
  lastMistakeNote?: string
): KnowledgeProgress => {
  const ts = daysAgoIso(daysAgo);
  const incorrectAttempts = Math.max(0, practiceAttemptCount - correctAttempts);
  const recentResults = Array.from({ length: Math.min(10, practiceAttemptCount) }, (_, idx) =>
    idx < correctAttempts
  );
  return {
    conceptId,
    conceptTitle,
    subjectId,
    grade: '10',
    chapterId,
    encounteredCount: Math.max(1, Math.ceil(practiceAttemptCount / 2)),
    practiceAttemptCount,
    correctAttempts,
    incorrectAttempts,
    recentResults,
    sessionIds: ['demo-s1', 'demo-s2'],
    recentAccuracy:
      practiceAttemptCount > 0
        ? Math.round((correctAttempts / practiceAttemptCount) * 100)
        : null,
    masteryStatus,
    lastMistakeNote,
    firstSeenAt: daysAgoIso(daysAgo + 4),
    lastAttemptAt: ts,
    updatedAt: ts,
  };
};

const DEMO_PROGRESS: KnowledgeProgress[] = [
  makeDemoProgress(
    'demo-c1',
    'Mệnh đề phủ định và mệnh đề kéo theo',
    'toan',
    'Chương 1: Mệnh đề và Tập hợp',
    'Tạm nắm vững',
    6,
    5,
    1
  ),
  makeDemoProgress(
    'demo-c2',
    'Các phép toán giao, hợp, hiệu trên tập hợp',
    'toan',
    'Chương 1: Mệnh đề và Tập hợp',
    'Đang củng cố',
    4,
    3,
    3
  ),
  makeDemoProgress(
    'demo-c3',
    'Miền nghiệm bất phương trình bậc nhất hai ẩn',
    'toan',
    'Chương 2: Bất phương trình bậc nhất hai ẩn',
    'Cần ôn tập',
    5,
    2,
    2,
    'Hay nhầm dấu bất đẳng thức khi chọn điểm thử ngoài biên.'
  ),
  makeDemoProgress(
    'demo-c4',
    'Bài toán tối ưu tuyến tính trên miền đa giác',
    'toan',
    'Chương 2: Bất phương trình bậc nhất hai ẩn',
    'Đã học qua',
    2,
    1,
    5
  ),
  makeDemoProgress(
    'demo-c5',
    'Đồ thị độ dịch chuyển - thời gian (d-t)',
    'vat_ly',
    'Chương 1: Động học',
    'Tạm nắm vững',
    6,
    6,
    2
  ),
  makeDemoProgress(
    'demo-c6',
    'Công thức tính gia tốc và vận tốc tức thời',
    'vat_ly',
    'Chương 1: Động học',
    'Cần ôn tập',
    6,
    2,
    4,
    'Quên đổi đơn vị km/h sang m/s trước khi tính gia tốc.'
  ),
  makeDemoProgress(
    'demo-c7',
    'Định luật II Newton và phép phân tích lực',
    'vat_ly',
    'Chương 2: Động lực học',
    'Đang củng cố',
    4,
    3,
    1
  ),
  makeDemoProgress(
    'demo-c8',
    'Lực ma sát trượt và hệ số ma sát',
    'vat_ly',
    'Chương 2: Động lực học',
    'Đã học qua',
    2,
    2,
    6
  ),
  makeDemoProgress(
    'demo-c9',
    'Cấu hình electron nguyên tử lớp ngoài cùng',
    'hoa_hoc',
    'Chương 1: Cấu tạo nguyên tử',
    'Tạm nắm vững',
    7,
    6,
    2
  ),
  makeDemoProgress(
    'demo-c10',
    'Đồng vị và nguyên tử khối trung bình',
    'hoa_hoc',
    'Chương 1: Cấu tạo nguyên tử',
    'Đang củng cố',
    3,
    2,
    4
  ),
  makeDemoProgress(
    'demo-c11',
    'Xu hướng biến đổi độ âm điện và bán kính nguyên tử',
    'hoa_hoc',
    'Chương 2: Bảng tuần hoàn các nguyên tố hóa học',
    'Cần ôn tập',
    4,
    1,
    1,
    'Nhầm chiều tăng bán kính nguyên tử trong cùng một chu kì.'
  ),
  makeDemoProgress(
    'demo-c12',
    'Định luật tuần hoàn và hóa trị cao nhất với oxygen',
    'hoa_hoc',
    'Chương 2: Bảng tuần hoàn các nguyên tố hóa học',
    'Tạm nắm vững',
    5,
    5,
    1
  ),
];

const makeDemoAttempt = (
  attemptId: string,
  subjectId: SubjectId,
  chapterId: string,
  conceptId: string,
  conceptTitle: string,
  isCorrect: boolean,
  daysAgo: number
): QuizAttempt => ({
  attemptId,
  uid: 'demo-user',
  questionId: `q-${attemptId}`,
  quizSetId: `qs-${daysAgo}`,
  conceptId,
  conceptTitle,
  subjectId,
  chapterId,
  selectedAnswer: isCorrect ? 'A' : 'B',
  correctAnswer: 'A',
  isCorrect,
  attemptedAt: daysAgoIso(daysAgo),
  sessionId: `demo-session-${daysAgo}`,
});

const DEMO_ATTEMPTS: QuizAttempt[] = [
  makeDemoAttempt('da-1', 'toan', 'Chương 1: Mệnh đề và Tập hợp', 'demo-c1', 'Mệnh đề phủ định và mệnh đề kéo theo', false, 12),
  makeDemoAttempt('da-2', 'toan', 'Chương 1: Mệnh đề và Tập hợp', 'demo-c2', 'Các phép toán giao, hợp, hiệu trên tập hợp', true, 12),
  makeDemoAttempt('da-3', 'vat_ly', 'Chương 1: Động học', 'demo-c6', 'Công thức tính gia tốc và vận tốc tức thời', false, 9),
  makeDemoAttempt('da-4', 'vat_ly', 'Chương 1: Động học', 'demo-c5', 'Đồ thị độ dịch chuyển - thời gian (d-t)', true, 9),
  makeDemoAttempt('da-5', 'hoa_hoc', 'Chương 1: Cấu tạo nguyên tử', 'demo-c9', 'Cấu hình electron nguyên tử lớp ngoài cùng', true, 7),
  makeDemoAttempt('da-6', 'hoa_hoc', 'Chương 1: Cấu tạo nguyên tử', 'demo-c10', 'Đồng vị và nguyên tử khối trung bình', true, 7),
  makeDemoAttempt('da-7', 'toan', 'Chương 2: Bất phương trình bậc nhất hai ẩn', 'demo-c3', 'Miền nghiệm bất phương trình bậc nhất hai ẩn', false, 5),
  makeDemoAttempt('da-8', 'toan', 'Chương 2: Bất phương trình bậc nhất hai ẩn', 'demo-c3', 'Miền nghiệm bất phương trình bậc nhất hai ẩn', true, 5),
  makeDemoAttempt('da-9', 'toan', 'Chương 1: Mệnh đề và Tập hợp', 'demo-c1', 'Mệnh đề phủ định và mệnh đề kéo theo', true, 5),
  makeDemoAttempt('da-10', 'vat_ly', 'Chương 2: Động lực học', 'demo-c7', 'Định luật II Newton và phép phân tích lực', true, 3),
  makeDemoAttempt('da-11', 'vat_ly', 'Chương 1: Động học', 'demo-c5', 'Đồ thị độ dịch chuyển - thời gian (d-t)', true, 3),
  makeDemoAttempt('da-12', 'hoa_hoc', 'Chương 2: Bảng tuần hoàn các nguyên tố hóa học', 'demo-c12', 'Định luật tuần hoàn và hóa trị cao nhất với oxygen', true, 1),
  makeDemoAttempt('da-13', 'hoa_hoc', 'Chương 2: Bảng tuần hoàn các nguyên tố hóa học', 'demo-c11', 'Xu hướng biến đổi độ âm điện và bán kính nguyên tử', false, 1),
  makeDemoAttempt('da-14', 'toan', 'Chương 1: Mệnh đề và Tập hợp', 'demo-c1', 'Mệnh đề phủ định và mệnh đề kéo theo', true, 1),
  makeDemoAttempt('da-15', 'vat_ly', 'Chương 2: Động lực học', 'demo-c7', 'Định luật II Newton và phép phân tích lực', true, 1),
];

export const LearningAnalyticsView: React.FC<LearningAnalyticsViewProps> = ({
  progressList,
  quizAttempts,
  analyses,
  onJumpToPractice,
  onStartUpload,
}) => {
  const [timeRange, setTimeRange] = useState<'7d' | '30d' | '90d' | 'all'>('30d');
  const [selectedSubject, setSelectedSubject] = useState<SubjectId | 'all'>('all');
  const [selectedChapter, setSelectedChapter] = useState<string | null>(null);
  const [activePointId, setActivePointId] = useState<string | null>(null);
  const [showRuleInfo, setShowRuleInfo] = useState(false);
  const [previewDemo, setPreviewDemo] = useState(false);

  const activeAnalyses = previewDemo ? DEMO_ANALYSES : analyses;
  const activeProgress = previewDemo ? DEMO_PROGRESS : progressList;
  const activeAttempts = previewDemo ? DEMO_ATTEMPTS : quizAttempts;

  const togglePreviewDemo = () => {
    setPreviewDemo((prev) => !prev);
    setSelectedSubject('all');
    setSelectedChapter(null);
    setActivePointId(null);
  };

  const chartUid = useId().replace(/:/g, '');

  // Overall stats for "Tất cả các môn"
  const overallSummary = useMemo(() => {
    const totalConcepts = activeProgress.length;
    const mastered = activeProgress.filter((p) => p.masteryStatus === 'Tạm nắm vững').length;
    const masteryPct = totalConcepts > 0 ? Math.round((mastered / totalConcepts) * 100) : 0;
    const totalAttempts = activeAttempts.length;
    const correctAttempts = activeAttempts.filter((a) => a.isCorrect).length;
    const avgQuizAccuracy =
      totalAttempts > 0 ? Math.round((correctAttempts / totalAttempts) * 100) : null;
    return { totalConcepts, mastered, masteryPct, totalAttempts, avgQuizAccuracy };
  }, [activeProgress, activeAttempts]);

  // Scoped summary (respects selectedSubject) for 4-group breakdown
  const scopedSummary = useMemo(() => {
    const scoped =
      selectedSubject === 'all'
        ? activeProgress
        : activeProgress.filter((p) => p.subjectId === selectedSubject);
    const mastered = scoped.filter((p) => p.masteryStatus === 'Tạm nắm vững').length;
    const reinforcing = scoped.filter((p) => p.masteryStatus === 'Đang củng cố').length;
    const needsReview = scoped.filter((p) => p.masteryStatus === 'Cần ôn tập').length;
    const studiedOrSeen = scoped.filter(
      (p) => p.masteryStatus === 'Đã học qua' || p.masteryStatus === 'Đã tiếp cận'
    ).length;
    return {
      total: scoped.length,
      mastered,
      reinforcing,
      needsReview,
      studiedOrSeen,
    };
  }, [activeProgress, selectedSubject]);

  const subjectStats = useMemo(() => {
    const map = new Map<
      SubjectId,
      {
        subject: SubjectId;
        total: number;
        mastered: number;
        needsReview: number;
        attempts: number;
        correct: number;
      }
    >();
    for (const item of activeProgress) {
      const cur = map.get(item.subjectId) || {
        subject: item.subjectId,
        total: 0,
        mastered: 0,
        needsReview: 0,
        attempts: 0,
        correct: 0,
      };
      cur.total += 1;
      if (item.masteryStatus === 'Tạm nắm vững') cur.mastered += 1;
      if (item.masteryStatus === 'Cần ôn tập') cur.needsReview += 1;
      cur.attempts += item.practiceAttemptCount;
      cur.correct += item.correctAttempts;
      map.set(item.subjectId, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [activeProgress]);

  const chaptersForSubject = useMemo(() => {
    const map = new Map<
      string,
      { chapter: string; total: number; mastered: number; reinforcing: number; needsReview: number }
    >();
    for (const p of activeProgress) {
      if (selectedSubject !== 'all' && p.subjectId !== selectedSubject) continue;
      const cur = map.get(p.chapterId) || {
        chapter: p.chapterId,
        total: 0,
        mastered: 0,
        reinforcing: 0,
        needsReview: 0,
      };
      cur.total += 1;
      if (p.masteryStatus === 'Tạm nắm vững') cur.mastered += 1;
      if (p.masteryStatus === 'Đang củng cố') cur.reinforcing += 1;
      if (p.masteryStatus === 'Cần ôn tập') cur.needsReview += 1;
      map.set(p.chapterId, cur);
    }
    return Array.from(map.values()).sort((a, b) => {
      const pctA = a.total > 0 ? a.mastered / a.total : 0;
      const pctB = b.total > 0 ? b.mastered / b.total : 0;
      return pctB - pctA || b.total - a.total;
    });
  }, [activeProgress, selectedSubject]);

  const filteredConcepts = useMemo(() => {
    return activeProgress.filter((p) => {
      if (selectedSubject !== 'all' && p.subjectId !== selectedSubject) return false;
      if (selectedChapter && p.chapterId !== selectedChapter) return false;
      return true;
    });
  }, [activeProgress, selectedSubject, selectedChapter]);

  const weakConcepts = useMemo(() => {
    return activeProgress
      .filter((p) => {
        if (p.masteryStatus !== 'Cần ôn tập') return false;
        if (selectedSubject !== 'all' && p.subjectId !== selectedSubject) return false;
        if (selectedChapter && p.chapterId !== selectedChapter) return false;
        return true;
      })
      .sort((a, b) => b.incorrectAttempts - a.incorrectAttempts)
      .slice(0, 5);
  }, [activeProgress, selectedSubject, selectedChapter]);

  // Unified chart series for Performance Area Chart
  const chartData = useMemo(() => {
    const now = Date.now();
    const cutoffMs =
      timeRange === '7d'
        ? now - 7 * 86400_000
        : timeRange === '30d'
          ? now - 30 * 86400_000
          : timeRange === '90d'
            ? now - 90 * 86400_000
            : 0;

    // 1. Quiz daily buckets
    const quizBucket = new Map<string, { date: string; total: number; correct: number }>();
    for (const a of activeAttempts) {
      if (selectedSubject !== 'all' && a.subjectId !== selectedSubject) continue;
      const ts = new Date(a.attemptedAt).getTime();
      if (!Number.isFinite(ts) || ts < cutoffMs) continue;
      const day = a.attemptedAt.slice(0, 10);
      const cur = quizBucket.get(day) || { date: day, total: 0, correct: 0 };
      cur.total += 1;
      if (a.isCorrect) cur.correct += 1;
      quizBucket.set(day, cur);
    }

    // 2. Analysis daily buckets
    const analysisBucket = new Map<
      string,
      { date: string; sumPct: number; count: number; lastTitle: string }
    >();
    for (const a of activeAnalyses) {
      if (selectedSubject !== 'all' && a.subject !== selectedSubject) continue;
      const ts = new Date(a.createdAt).getTime();
      if (!Number.isFinite(ts) || ts < cutoffMs) continue;
      const pct = getAnalysisAccuracy(a);
      if (pct === null) continue;
      const day = a.createdAt.slice(0, 10);
      const cur = analysisBucket.get(day) || {
        date: day,
        sumPct: 0,
        count: 0,
        lastTitle: a.documentTitle,
      };
      cur.sumPct += pct;
      cur.count += 1;
      cur.lastTitle = a.documentTitle;
      analysisBucket.set(day, cur);
    }

    const allDates = Array.from(
      new Set([...quizBucket.keys(), ...analysisBucket.keys()])
    ).sort((a, b) => a.localeCompare(b));

    const W = 680;
    const H = 228;
    const padL = 38;
    const padR = 18;
    const padT = 18;
    const padB = 30;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const xForDate = (day: string) => {
      if (allDates.length <= 1) return padL + plotW / 2;
      const idx = allDates.indexOf(day);
      return padL + (idx / (allDates.length - 1)) * plotW;
    };
    const yForPct = (pct: number) => {
      const clamped = Math.max(0, Math.min(100, pct));
      return padT + (1 - clamped / 100) * plotH;
    };

    const analysisPoints: ChartPoint[] = Array.from(analysisBucket.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((row) => {
        const pct = Math.round(row.sumPct / row.count);
        return {
          id: `analysis-${row.date}`,
          date: row.date,
          pct,
          series: 'analysis',
          detail: row.count > 1 ? `${row.count} tài liệu kiểm định` : row.lastTitle,
          x: xForDate(row.date),
          y: yForPct(pct),
        };
      });

    const quizPoints: ChartPoint[] = Array.from(quizBucket.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((row) => {
        const pct = row.total > 0 ? Math.round((row.correct / row.total) * 100) : 0;
        return {
          id: `quiz-${row.date}`,
          date: row.date,
          pct,
          series: 'quiz',
          detail: `${row.correct}/${row.total} câu trắc nghiệm đúng`,
          x: xForDate(row.date),
          y: yForPct(pct),
        };
      });

    const totalPoints = analysisPoints.length + quizPoints.length;
    const hasEnoughData = allDates.length >= 2 || totalPoints >= 2;

    // Sample up to 6 X-axis labels cleanly
    const xTicks: { date: string; x: number }[] = [];
    if (allDates.length > 0) {
      const maxTicks = 6;
      if (allDates.length <= maxTicks) {
        for (const d of allDates) xTicks.push({ date: d, x: xForDate(d) });
      } else {
        for (let i = 0; i < maxTicks; i++) {
          const idx = Math.round((i / (maxTicks - 1)) * (allDates.length - 1));
          const d = allDates[idx];
          xTicks.push({ date: d, x: xForDate(d) });
        }
      }
    }

    return {
      W,
      H,
      padL,
      padR,
      padT,
      padB,
      plotW,
      plotH,
      baselineY: padT + plotH,
      analysisPoints,
      quizPoints,
      allPoints: [...analysisPoints, ...quizPoints],
      xTicks,
      hasEnoughData,
    };
  }, [activeAnalyses, activeAttempts, timeRange, selectedSubject]);

  const activePoint = useMemo(
    () => chartData.allPoints.find((p) => p.id === activePointId) || null,
    [chartData.allPoints, activePointId]
  );

  // Full empty state
  if (activeProgress.length === 0 && activeAttempts.length === 0 && activeAnalyses.length === 0) {
    return (
      <section className={`${CARD} relative overflow-hidden p-8 sm:p-10 text-center space-y-4`}>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -top-12 size-48 rounded-full bg-sky-200/40 dark:bg-cyan-400/10 blur-3xl"
        />
        <svg viewBox="0 0 120 84" className="w-28 h-20 mx-auto relative" aria-hidden="true">
          <rect x="6" y="8" width="108" height="68" rx="16" className="fill-[#EAF4FF] dark:fill-[#071832]" />
          <path
            d="M20 58 C38 52, 48 38, 66 34 C82 30, 92 20, 102 18 L102 64 L20 64 Z"
            className="fill-sky-400/25 dark:fill-cyan-400/20"
          />
          <path
            d="M20 58 C38 52, 48 38, 66 34 C82 30, 92 20, 102 18"
            fill="none"
            stroke="#0284C7"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <circle cx="66" cy="34" r="4" className="fill-white stroke-[#0284C7]" strokeWidth="2.5" />
          <circle cx="102" cy="18" r="4.5" className="fill-[#0D9488] stroke-white" strokeWidth="2" />
        </svg>
        <h1 className={`font-display text-2xl font-bold ${INK}`}>Thống kê kiến thức đã học</h1>
        <p className={`text-sm ${MUTED} max-w-lg mx-auto leading-relaxed`}>
          Chưa có dữ liệu khái niệm nào được ghi nhận. Tải tài liệu kiểm định đầu tiên hoặc làm bài
          trắc nghiệm để mở bản đồ tiến bộ theo từng môn và chương.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onStartUpload}
            className={`inline-flex items-center gap-2 min-h-[44px] px-6 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-sm font-semibold shadow-md shadow-sky-500/25 cursor-pointer transition-colors ${FOCUS}`}
          >
            <CloudUpload className="w-4 h-4" aria-hidden="true" />
            Kiểm định tài liệu đầu tiên
          </button>
          <button
            type="button"
            onClick={togglePreviewDemo}
            aria-pressed={previewDemo}
            className={`inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl text-sm font-semibold bg-white/95 dark:bg-[#0B1E3B]/90 border-[1.5px] border-sky-200/90 dark:border-sky-400/30 text-[#0369A1] dark:text-cyan-300 hover:border-sky-300 dark:hover:border-sky-400/60 cursor-pointer transition-colors ${FOCUS}`}
          >
            👁 Xem thử dữ liệu mẫu
          </button>
        </div>
      </section>
    );
  }

  const analysisLine = buildSmoothPath(chartData.analysisPoints);
  const analysisArea =
    chartData.analysisPoints.length >= 2
      ? `${analysisLine} L ${chartData.analysisPoints[chartData.analysisPoints.length - 1].x.toFixed(1)} ${chartData.baselineY} L ${chartData.analysisPoints[0].x.toFixed(1)} ${chartData.baselineY} Z`
      : '';

  const quizLine = buildSmoothPath(chartData.quizPoints);
  const quizArea =
    chartData.quizPoints.length >= 2
      ? `${quizLine} L ${chartData.quizPoints[chartData.quizPoints.length - 1].x.toFixed(1)} ${chartData.baselineY} L ${chartData.quizPoints[0].x.toFixed(1)} ${chartData.baselineY} Z`
      : '';

  return (
    <div className={`space-y-5 ${INK}`}>
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className={`font-display text-2xl sm:text-[1.75rem] font-extrabold tracking-tight ${INK}`}>
            Thống kê kiến thức đã học
          </h1>
          <p className={`text-sm mt-1 ${MUTED}`}>
            Theo dõi độ chính xác theo thời gian, độ chắc kiến thức từng chương và các khái niệm cần củng cố.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={togglePreviewDemo}
            aria-pressed={previewDemo}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border-[1.5px] cursor-pointer transition-colors ${FOCUS} ${
              previewDemo
                ? 'bg-sky-100/90 dark:bg-sky-900/50 border-sky-400/80 dark:border-cyan-400/50 text-[#0369A1] dark:text-cyan-200 hover:bg-sky-200/70 dark:hover:bg-sky-900/70'
                : 'bg-white/95 dark:bg-[#0B1E3B]/90 border-sky-200/90 dark:border-sky-400/30 text-[#0369A1] dark:text-cyan-300 hover:border-sky-300 dark:hover:border-sky-400/60'
            }`}
          >
            {previewDemo ? '✕ Tắt dữ liệu mẫu' : '👁 Xem thử dữ liệu mẫu'}
          </button>

          <button
            type="button"
            onClick={() => setShowRuleInfo((v) => !v)}
            aria-expanded={showRuleInfo}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/95 dark:bg-[#0B1E3B]/90 border-[1.5px] border-sky-200/90 dark:border-sky-400/30 text-[#0369A1] dark:text-cyan-300 hover:border-sky-300 dark:hover:border-sky-400/60 cursor-pointer transition-colors ${FOCUS}`}
          >
            <Info className="w-3.5 h-3.5" aria-hidden="true" />
            Quy tắc “Tạm nắm vững”
          </button>
        </div>
      </div>

      {previewDemo && (
        <div
          role="status"
          className="rounded-2xl px-4 py-2.5 text-xs font-medium bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-400/35 text-[#0369A1] dark:text-sky-200 flex items-center justify-between gap-3"
        >
          <span>Đang xem trước giao diện bằng dữ liệu mẫu (không ảnh hưởng dữ liệu thật)</span>
        </div>
      )}

      {showRuleInfo && (
        <div className="rounded-2xl px-4 py-3 text-xs leading-relaxed bg-[#F0F7FF] dark:bg-[#0B1E3B]/95 border-[1.5px] border-sky-200/90 dark:border-sky-400/35 text-[#1E3A5F] dark:text-sky-100 flex items-start gap-2.5">
          <Info className="w-4 h-4 text-[#0284C7] dark:text-cyan-300 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Hệ thống không đánh dấu nắm vững chỉ sau 1 lần trả lời đúng. Một khái niệm đạt{' '}
            <strong>Tạm nắm vững</strong> khi có ít nhất <strong>5 lần luyện tập</strong> qua tối
            thiểu <strong>2 phiên học khác nhau</strong> và đạt độ chính xác <strong>≥ 80%</strong>{' '}
            trong 5 lần gần nhất.
          </span>
        </div>
      )}

      {/* Main 2-Column Bento Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN (lg:col-span-4): Subject / Course Selector Cards */}
        <aside className={`${CARD} lg:col-span-4 p-5 space-y-3.5`} aria-label="Bộ lọc môn học">
          <div className="flex items-center justify-between gap-2">
            <h2 className={`font-display text-base font-bold flex items-center gap-2 ${INK}`}>
              <Layers className="w-4 h-4 text-[#0284C7] dark:text-cyan-300" aria-hidden="true" />
              Môn học của bạn
            </h2>
            <span className={`text-xs font-semibold tabular-nums ${MUTED}`}>
              {subjectStats.length} môn
            </span>
          </div>

          <div className="space-y-2.5">
            {/* All Subjects Card */}
            <button
              type="button"
              onClick={() => {
                setSelectedSubject('all');
                setSelectedChapter(null);
                setActivePointId(null);
              }}
              aria-pressed={selectedSubject === 'all'}
              className={`w-full text-left rounded-2xl p-4 border-[1.5px] transition-all cursor-pointer ${FOCUS} ${
                selectedSubject === 'all'
                  ? 'bg-gradient-to-br from-[#D6ECFF] via-[#EAF5FF] to-[#FFFFFF] dark:from-sky-900/75 dark:via-[#0B1E3B] dark:to-[#081830] border-[#0284C7] dark:border-cyan-300 ring-2 ring-[#0284C7]/25 dark:ring-cyan-300/30 shadow-sm'
                  : 'bg-[#F8FBFF] dark:bg-[#081830]/80 border-sky-200/80 dark:border-sky-400/25 hover:border-sky-300 dark:hover:border-sky-400/45'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`font-display text-sm font-bold ${INK}`}>Tất cả các môn</span>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold tabular-nums bg-[#0284C7] text-white">
                  {overallSummary.masteryPct}%
                </span>
              </div>
              <div className={`mt-1.5 flex items-center justify-between text-xs tabular-nums ${MUTED}`}>
                <span>{overallSummary.totalConcepts} khái niệm đã học</span>
                <span>
                  {overallSummary.avgQuizAccuracy !== null
                    ? `Quiz TB ${overallSummary.avgQuizAccuracy}%`
                    : `${overallSummary.mastered} nắm vững`}
                </span>
              </div>
              <div className="mt-2.5 h-1.5 w-full rounded-full bg-sky-950/10 dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#0284C7] via-[#0EA5E9] to-[#0D9488]"
                  style={{ width: `${Math.max(4, overallSummary.masteryPct)}%` }}
                />
              </div>
            </button>

            {/* Individual Subject Pastel Cards */}
            {subjectStats.map((st, idx) => {
              const masteryPct = st.total > 0 ? Math.round((st.mastered / st.total) * 100) : 0;
              const theme = SUBJECT_THEMES[idx % SUBJECT_THEMES.length];
              const isSelected = selectedSubject === st.subject;

              return (
                <button
                  key={st.subject}
                  type="button"
                  onClick={() => {
                    setSelectedSubject(st.subject);
                    setSelectedChapter(null);
                    setActivePointId(null);
                  }}
                  aria-pressed={isSelected}
                  className={`w-full text-left rounded-2xl p-4 border-[1.5px] transition-all cursor-pointer ${theme.card} ${
                    isSelected ? `${theme.activeRing} shadow-sm` : 'hover:shadow-sm'
                  } ${FOCUS}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`font-display text-sm font-bold truncate ${INK}`}>
                      {SUBJECT_LABELS[st.subject]}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-bold tabular-nums shrink-0 ${theme.badge}`}
                    >
                      {masteryPct}%
                    </span>
                  </div>
                  <div className={`mt-1.5 flex items-center justify-between text-xs tabular-nums ${MUTED}`}>
                    <span>{st.total} khái niệm</span>
                    <span>
                      {st.mastered} nắm vững{st.needsReview > 0 ? ` · ${st.needsReview} cần ôn` : ''}
                    </span>
                  </div>
                  <div className="mt-2.5 h-1.5 w-full rounded-full bg-slate-900/10 dark:bg-white/10 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${theme.bar}`}
                      style={{ width: `${Math.max(4, masteryPct)}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* RIGHT COLUMN (lg:col-span-8): 2 Visualization Tiers */}
        <div className="lg:col-span-8 space-y-5">
          {/* TIER 1: Performance Area Chart (Pure SVG) */}
          <section className={`${CARD} p-5 sm:p-6 space-y-4`} aria-labelledby="analytics-chart-title">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2
                  id="analytics-chart-title"
                  className={`font-display text-base sm:text-lg font-bold flex items-center gap-2 ${INK}`}
                >
                  <TrendingUp className="w-4.5 h-4.5 text-[#0284C7] dark:text-cyan-300" aria-hidden="true" />
                  Biểu đồ tiến bộ theo thời gian
                </h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                  <span className={`inline-flex items-center gap-1.5 ${MUTED}`}>
                    <span className="size-2.5 rounded-full bg-[#0284C7] dark:bg-sky-400" aria-hidden="true" />
                    Độ chính xác bài kiểm định
                  </span>
                  <span className={`inline-flex items-center gap-1.5 ${MUTED}`}>
                    <span className="size-2.5 rounded-full bg-[#0D9488] dark:bg-teal-400" aria-hidden="true" />
                    Độ chính xác trắc nghiệm
                  </span>
                </div>
              </div>

              {/* Pill Time Range Filter */}
              <div
                className="inline-flex rounded-full p-1 bg-[#EAF4FF] dark:bg-[#051226] border border-sky-200/80 dark:border-sky-400/25 text-xs font-semibold self-start"
                role="group"
                aria-label="Khoảng thời gian"
              >
                {(
                  [
                    ['7d', '7 ngày'],
                    ['30d', '30 ngày'],
                    ['90d', '90 ngày'],
                    ['all', 'Tất cả'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setTimeRange(id);
                      setActivePointId(null);
                    }}
                    aria-pressed={timeRange === id}
                    className={`px-3 py-1.5 rounded-full cursor-pointer transition-colors ${FOCUS} ${
                      timeRange === id
                        ? 'bg-[#0284C7] text-white shadow-sm'
                        : 'text-[#33507A] dark:text-sky-200/80 hover:text-[#0F1F38] dark:hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {!chartData.hasEnoughData ? (
              <div className="rounded-2xl border border-dashed border-sky-300/90 dark:border-sky-400/35 bg-[#F4F9FF] dark:bg-[#071832]/80 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className={`text-sm font-semibold ${INK}`}>
                    Cần thêm ít nhất 2 mốc dữ liệu để vẽ đường tiến bộ
                  </p>
                  <p className={`text-xs ${MUTED}`}>
                    Kiểm định thêm tài liệu hoặc hoàn thành một lượt trắc nghiệm để xem xu hướng chính xác theo ngày.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onStartUpload}
                  className={`inline-flex items-center gap-2 min-h-[40px] px-4 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold shrink-0 cursor-pointer transition-colors ${FOCUS}`}
                >
                  <CloudUpload className="w-4 h-4" aria-hidden="true" />
                  Tải tài liệu mới
                </button>
              </div>
            ) : (
              <div
                className="relative"
                onMouseLeave={() => setActivePointId(null)}
              >
                <svg
                  viewBox={`0 0 ${chartData.W} ${chartData.H}`}
                  className="w-full h-[210px] sm:h-[232px] overflow-visible select-none"
                  role="img"
                  aria-label="Biểu đồ vùng độ chính xác theo thời gian"
                >
                  <defs>
                    <linearGradient id={`an-fill-${chartUid}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#0284C7" stopOpacity="0.28" />
                      <stop offset="100%" stopColor="#0284C7" stopOpacity="0.01" />
                    </linearGradient>
                    <linearGradient id={`qz-fill-${chartUid}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#0D9488" stopOpacity="0.26" />
                      <stop offset="100%" stopColor="#0D9488" stopOpacity="0.01" />
                    </linearGradient>
                  </defs>

                  {/* Horizontal gridlines + Y labels */}
                  {[0, 25, 50, 75, 100].map((val) => {
                    const y = chartData.padT + (1 - val / 100) * chartData.plotH;
                    return (
                      <g key={val}>
                        <line
                          x1={chartData.padL}
                          y1={y}
                          x2={chartData.W - chartData.padR}
                          y2={y}
                          className="stroke-sky-200/80 dark:stroke-sky-400/15"
                          strokeDasharray={val === 0 ? undefined : '4 4'}
                          strokeWidth="1"
                        />
                        <text
                          x={chartData.padL - 8}
                          y={y + 3.5}
                          textAnchor="end"
                          className="fill-[#64748B] dark:fill-[#94A3B8] text-[10px] tabular-nums"
                        >
                          {val}%
                        </text>
                      </g>
                    );
                  })}

                  {/* X-axis date labels */}
                  {chartData.xTicks.map((tick) => (
                    <text
                      key={tick.date}
                      x={tick.x}
                      y={chartData.H - 6}
                      textAnchor="middle"
                      className="fill-[#64748B] dark:fill-[#94A3B8] text-[10px] tabular-nums"
                    >
                      {formatShortDate(tick.date)}
                    </text>
                  ))}

                  {/* Analysis Area & Curve */}
                  {analysisArea && <path d={analysisArea} fill={`url(#an-fill-${chartUid})`} />}
                  {analysisLine && chartData.analysisPoints.length >= 2 && (
                    <path
                      d={analysisLine}
                      fill="none"
                      className="stroke-[#0284C7] dark:stroke-sky-400"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                    />
                  )}

                  {/* Quiz Area & Curve */}
                  {quizArea && <path d={quizArea} fill={`url(#qz-fill-${chartUid})`} />}
                  {quizLine && chartData.quizPoints.length >= 2 && (
                    <path
                      d={quizLine}
                      fill="none"
                      className="stroke-[#0D9488] dark:stroke-teal-400"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                    />
                  )}

                  {/* Active guide line */}
                  {activePoint && (
                    <line
                      x1={activePoint.x}
                      y1={chartData.padT}
                      x2={activePoint.x}
                      y2={chartData.baselineY}
                      className="stroke-sky-400/55 dark:stroke-cyan-300/45"
                      strokeDasharray="3 3"
                      strokeWidth="1.2"
                    />
                  )}

                  {/* Interactive Data Points */}
                  {chartData.allPoints.map((pt) => {
                    const isActive = activePointId === pt.id;
                    const isAnalysis = pt.series === 'analysis';
                    return (
                      <g
                        key={pt.id}
                        tabIndex={0}
                        role="button"
                        aria-label={`${formatFullDate(pt.date)}: ${pt.pct}% (${pt.detail})`}
                        onMouseEnter={() => setActivePointId(pt.id)}
                        onFocus={() => setActivePointId(pt.id)}
                        onClick={() => setActivePointId(pt.id)}
                        className="cursor-pointer outline-none"
                      >
                        <circle cx={pt.x} cy={pt.y} r="13" fill="transparent" />
                        {isActive && (
                          <circle
                            cx={pt.x}
                            cy={pt.y}
                            r="8.5"
                            className={
                              isAnalysis
                                ? 'fill-sky-400/25 dark:fill-sky-400/30'
                                : 'fill-teal-400/25 dark:fill-teal-400/30'
                            }
                          />
                        )}
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={isActive ? '5' : '3.8'}
                          className={
                            isAnalysis
                              ? 'fill-[#0284C7] dark:fill-sky-300 stroke-white dark:stroke-[#0B1E3B]'
                              : 'fill-[#0D9488] dark:fill-teal-300 stroke-white dark:stroke-[#0B1E3B]'
                          }
                          strokeWidth="2"
                        />
                      </g>
                    );
                  })}
                </svg>

                {/* Floating Tooltip */}
                {activePoint && (
                  <div
                    role="status"
                    className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full rounded-xl px-3 py-2 bg-[#0F1F38] dark:bg-[#051226] text-white border border-sky-400/40 shadow-lg text-xs whitespace-nowrap"
                    style={{
                      left: `${Math.max(16, Math.min(84, (activePoint.x / chartData.W) * 100))}%`,
                      top: `${Math.max(12, (activePoint.y / chartData.H) * 100 - 4)}%`,
                    }}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sky-200/90 tabular-nums">
                        {formatFullDate(activePoint.date)}
                      </span>
                      <span
                        className={`font-display text-sm font-extrabold tabular-nums ${
                          activePoint.series === 'analysis' ? 'text-sky-300' : 'text-teal-300'
                        }`}
                      >
                        {activePoint.pct}%
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300 mt-0.5 max-w-[200px] truncate">
                      {activePoint.detail}
                    </p>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* TIER 2: Mastery Bars + Weak Concepts & Quick Action */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Left Card: Chapter Mastery Bars */}
            <section className={`${CARD} p-5 space-y-4 flex flex-col`} aria-labelledby="analytics-chapters">
              <div className="flex items-center justify-between gap-2">
                <h2
                  id="analytics-chapters"
                  className={`font-display text-base font-bold flex items-center gap-2 ${INK}`}
                >
                  <BookOpen className="w-4 h-4 text-[#0284C7] dark:text-cyan-300" aria-hidden="true" />
                  Độ chắc kiến thức theo chương
                </h2>
                {selectedChapter && (
                  <button
                    type="button"
                    onClick={() => setSelectedChapter(null)}
                    className={`text-xs font-semibold text-[#0284C7] dark:text-cyan-300 hover:underline cursor-pointer rounded ${FOCUS}`}
                  >
                    Bỏ lọc
                  </button>
                )}
              </div>

              {chaptersForSubject.length === 0 ? (
                <p className={`text-xs ${MUTED}`}>
                  Chưa có chương học nào được ghi nhận cho môn này.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                  {chaptersForSubject.map((ch) => {
                    const pct = ch.total > 0 ? Math.round((ch.mastered / ch.total) * 100) : 0;
                    const isSelected = selectedChapter === ch.chapter;
                    const barColor =
                      pct >= 80
                        ? 'bg-emerald-500 dark:bg-emerald-400'
                        : pct >= 50
                          ? 'bg-sky-500 dark:bg-sky-400'
                          : 'bg-amber-500 dark:bg-rose-400';
                    const pctText =
                      pct >= 80
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : pct >= 50
                          ? 'text-sky-700 dark:text-sky-300'
                          : 'text-amber-700 dark:text-rose-300';

                    return (
                      <button
                        key={ch.chapter}
                        type="button"
                        onClick={() =>
                          setSelectedChapter(isSelected ? null : ch.chapter)
                        }
                        aria-pressed={isSelected}
                        className={`w-full text-left rounded-2xl p-3 border transition-all cursor-pointer ${FOCUS} ${
                          isSelected
                            ? 'bg-[#EAF4FF] dark:bg-sky-900/50 border-[#0284C7] dark:border-cyan-300'
                            : 'bg-[#F8FBFF] dark:bg-[#071832]/80 border-sky-100 dark:border-sky-400/20 hover:border-sky-300 dark:hover:border-sky-400/45'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className={`font-semibold truncate ${INK}`}>{ch.chapter}</span>
                          <span className={`font-bold tabular-nums shrink-0 ${pctText}`}>
                            {pct}%
                          </span>
                        </div>
                        <div className="mt-2 h-2 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${barColor}`}
                            style={{ width: `${Math.max(4, pct)}%` }}
                          />
                        </div>
                        <p className={`mt-1.5 text-[11px] tabular-nums ${MUTED}`}>
                          {ch.mastered}/{ch.total} khái niệm nắm vững
                          {ch.needsReview > 0 ? ` · ${ch.needsReview} cần ôn` : ''}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Filtered Concepts Detail List */}
              {filteredConcepts.length > 0 && (
                <div className="pt-3 border-t border-sky-100 dark:border-sky-400/15 space-y-2">
                  <p className={`text-xs font-semibold ${MUTED}`}>
                    {selectedChapter
                      ? `Khái niệm trong ${selectedChapter} (${filteredConcepts.length})`
                      : `Chi tiết khái niệm (${filteredConcepts.length})`}
                  </p>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                    {filteredConcepts.slice(0, 8).map((c) => (
                      <div
                        key={c.conceptId}
                        className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 bg-[#F8FBFF] dark:bg-[#071832]/70 text-xs"
                      >
                        <span className={`font-medium truncate ${INK}`}>{c.conceptTitle}</span>
                        <span
                          className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${MASTERY_BADGE[c.masteryStatus]}`}
                        >
                          {c.masteryStatus}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* Right Card: Weak Concepts & Quick Action */}
            <section className={`${CARD} p-5 flex flex-col justify-between gap-4`} aria-labelledby="analytics-weak">
              <div className="space-y-4">
                <h2
                  id="analytics-weak"
                  className={`font-display text-base font-bold flex items-center gap-2 ${INK}`}
                >
                  {weakConcepts.length > 0 ? (
                    <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  )}
                  Điểm cần củng cố &amp; Hành động nhanh
                </h2>

                {/* 4 Mastery Group Quick Stats */}
                <div className="grid grid-cols-2 gap-2.5">
                  {[
                    {
                      label: 'Tạm nắm vững',
                      val: scopedSummary.mastered,
                      cls: 'bg-emerald-50/90 border-emerald-200/90 text-emerald-700 dark:bg-emerald-400/12 dark:border-emerald-400/25 dark:text-emerald-300',
                    },
                    {
                      label: 'Đang củng cố',
                      val: scopedSummary.reinforcing,
                      cls: 'bg-sky-50/90 border-sky-200/90 text-sky-700 dark:bg-sky-400/12 dark:border-sky-400/25 dark:text-sky-300',
                    },
                    {
                      label: 'Cần ôn tập',
                      val: scopedSummary.needsReview,
                      cls: 'bg-rose-50/90 border-rose-200/90 text-rose-700 dark:bg-rose-400/12 dark:border-rose-400/25 dark:text-rose-300',
                    },
                    {
                      label: 'Đã học qua',
                      val: scopedSummary.studiedOrSeen,
                      cls: 'bg-indigo-50/90 border-indigo-200/90 text-indigo-700 dark:bg-indigo-400/12 dark:border-indigo-400/25 dark:text-indigo-300',
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className={`rounded-2xl border px-3 py-2.5 flex items-center justify-between gap-2 ${item.cls}`}
                    >
                      <span className="text-[11px] font-semibold">{item.label}</span>
                      <span className="font-display text-lg font-extrabold tabular-nums">
                        {item.val}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Top 3-5 Weakest Concepts */}
                {weakConcepts.length === 0 ? (
                  <div className="rounded-2xl p-4 bg-emerald-50/75 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-400/25 text-xs leading-relaxed text-emerald-900 dark:text-emerald-200">
                    Không có khái niệm nào đang ở mức “Cần ôn tập” trong phạm vi đã chọn. Tiếp tục
                    duy trì luyện tập đa phiên để giữ phong độ.
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className={`text-xs font-semibold ${MUTED}`}>
                      Ưu tiên ôn lại ({weakConcepts.length} khái niệm yếu nhất)
                    </p>
                    <ul className="space-y-2">
                      {weakConcepts.map((wc) => (
                        <li
                          key={wc.conceptId}
                          className="rounded-2xl bg-rose-50/75 dark:bg-rose-950/35 border border-rose-200/90 dark:border-rose-400/30 px-3.5 py-2.5 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold text-rose-950 dark:text-rose-100 leading-snug">
                              {wc.conceptTitle}
                            </span>
                            <span className="shrink-0 font-bold tabular-nums text-rose-700 dark:text-rose-300">
                              Sai {wc.incorrectAttempts}
                            </span>
                          </div>
                          <p className={`text-[11px] mt-0.5 ${MUTED}`}>
                            {SUBJECT_LABELS[wc.subjectId]} · {wc.chapterId}
                          </p>
                          {wc.lastMistakeNote && (
                            <p className="text-[11px] text-rose-900/80 dark:text-rose-200/80 italic mt-1 line-clamp-2">
                              “{wc.lastMistakeNote}”
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Prominent Practice CTA */}
              <button
                type="button"
                onClick={onJumpToPractice}
                className={`w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-2xl bg-gradient-to-r from-[#0284C7] via-[#0EA5E9] to-[#0D9488] hover:brightness-105 text-white text-sm font-bold shadow-md shadow-sky-500/20 cursor-pointer transition-all ${FOCUS}`}
              >
                <Repeat className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Ôn ngay trong Sổ tay Lỗi sai →</span>
              </button>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};
