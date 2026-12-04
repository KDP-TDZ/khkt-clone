import React, { useId, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  CloudUpload,
  FileCheck2,
  GraduationCap,
  Repeat,
  Rocket,
  Settings2,
  Sparkles,
  Trophy,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  SUBJECT_LABELS,
  type AnalysisRecord,
  type GradeLevel,
  type PracticeItem,
  type SubjectId,
} from '../core/types';
import { updateUserPreferences } from '../services/firestoreService';

interface StudentDashboardProps {
  analyses: AnalysisRecord[];
  practiceItems: PracticeItem[];
  loading: boolean;
  onNavigate: (
    view: 'upload' | 'history' | 'practice' | 'analytics' | 'exams' | 'leaderboard',
    analysisId?: string
  ) => void;
}

const CARD =
  'rounded-3xl bg-white/95 border-[1.5px] border-sky-200/90 shadow-md dark:bg-[#0A1B36]/90 dark:border-sky-400/35 dark:shadow-[0_12px_32px_-16px_rgba(34,211,238,0.28)]';
const CARD_LINK_BASE =
  'rounded-3xl text-left cursor-pointer transition-[transform,border-color,box-shadow] duration-200 hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0';
const FOCUS =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] focus-visible:ring-offset-2 dark:focus-visible:ring-cyan-300 dark:focus-visible:ring-offset-[#051226]';
const INK = 'text-[#0F1F38] dark:text-[#EAF2FF]';
const MUTED = 'text-[#475B78] dark:text-[#A9BCD6]';
const HAND = { fontFamily: "'Dancing Script', cursive" } as const;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Điểm chính xác của một bài: accuracyScore → breakdown → mệnh đề đúng / tổng mệnh đề. */
function getAnalysisScore(a: AnalysisRecord): number | null {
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

/** Đường cong sóng xanh có mảng gradient mờ bên dưới — luôn hiển thị đẹp kể cả khi chưa có bài. */
const AreaWaveSparkline: React.FC<{ values: number[] }> = ({ values }) => {
  const uid = useId().replace(/:/g, '');
  const gradId = `sc-wave-fill-${uid}`;
  const strokeId = `sc-wave-stroke-${uid}`;
  const w = 180;
  const h = 44;

  // Baseline gentle wave when < 2 points so card never shows an empty dashed box
  const data = values.length >= 2 ? values : [24, 34, 30, 46, 54, 68];

  const coords = data.map((v, i) => ({
    x: (i / (data.length - 1)) * w,
    y: h - 5 - (Math.max(8, Math.min(100, v)) / 100) * (h - 12),
  }));

  const linePath = coords.reduce((acc, pt, idx) => {
    if (idx === 0) return `M ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
    const prev = coords[idx - 1];
    const cx = ((prev.x + pt.x) / 2).toFixed(1);
    return `${acc} C ${cx} ${prev.y.toFixed(1)}, ${cx} ${pt.y.toFixed(1)}, ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
  }, '');

  const areaPath = `${linePath} L ${w} ${h} L 0 ${h} Z`;
  const last = coords[coords.length - 1];
  const peak = coords.reduce((best, pt) => (pt.y < best.y ? pt : best), coords[0]);

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="w-full h-11 overflow-visible"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#0EA5E9" stopOpacity="0.34" />
          <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0.02" />
        </linearGradient>
        <linearGradient id={strokeId} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={`url(#${strokeId})`}
        strokeWidth="2.4"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
      {/* Chấm sáng nhẹ ở đỉnh đường sóng */}
      <circle cx={peak.x} cy={peak.y} r="7.5" className="fill-sky-400/30 dark:fill-cyan-300/30" />
      <circle cx={peak.x} cy={peak.y} r="4.5" className="fill-sky-300/45 dark:fill-cyan-200/45" />
      <circle
        cx={peak.x}
        cy={peak.y}
        r="2.4"
        className="fill-white stroke-[#0284C7] dark:stroke-cyan-300"
        strokeWidth="1.4"
      />
      {peak !== last && (
        <circle
          cx={last.x}
          cy={last.y}
          r="3.2"
          className="fill-[#0284C7] dark:fill-cyan-300 stroke-white dark:stroke-[#0A1B36]"
          strokeWidth="1.5"
        />
      )}
    </svg>
  );
};

/** Cụm 3 biểu tượng file 3D xếp chồng nghiêng nhẹ (PDF đỏ, W xanh dương, IMG xanh lá) trong vòng hào quang. */
const StackedFilesHalo: React.FC = () => (
  <div
    aria-hidden="true"
    className="relative size-[88px] sm:size-[96px] shrink-0 flex items-center justify-center"
  >
    {/* 2 concentric thin rings + circular glowing halo */}
    <div className="pointer-events-none absolute -inset-3 rounded-full border border-white/20" />
    <div className="pointer-events-none absolute -inset-1 rounded-full border border-white/20" />
    <div className="pointer-events-none absolute inset-0 rounded-full bg-white/20 ring-1 ring-white/35 shadow-[0_0_26px_rgba(255,255,255,0.35)]" />
    <div className="pointer-events-none absolute inset-2 rounded-full border border-white/25" />

    {/* IMG green card (back bottom-center) */}
    <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 rotate-2 w-10 h-11 rounded-lg bg-gradient-to-br from-[#34D399] to-[#059669] border border-white/70 shadow-md flex flex-col items-center justify-center">
      <svg viewBox="0 0 20 20" fill="none" className="w-4 h-4 text-white">
        <rect x="2.5" y="3.5" width="15" height="13" rx="2.5" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="7" cy="8" r="1.4" fill="currentColor" />
        <path d="M4.5 14L8.5 10.5L11.5 13L13.5 11.2L15.5 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="text-[7px] font-extrabold tracking-tight text-white/95 leading-none mt-0.5">
        IMG
      </span>
    </div>

    {/* W blue card (right tilted) */}
    <div className="absolute right-2 top-5 rotate-[11deg] w-10 h-12 rounded-lg bg-gradient-to-br from-[#3B82F6] to-[#1D4ED8] border border-white/75 shadow-lg flex flex-col items-center justify-center">
      <span className="text-[14px] font-black text-white leading-none">W</span>
      <span className="mt-1 w-5 h-[2px] rounded-full bg-white/75" />
      <span className="mt-0.5 w-3.5 h-[2px] rounded-full bg-white/55" />
    </div>

    {/* PDF red card (left front tilted) */}
    <div className="absolute left-2 top-3.5 -rotate-[10deg] w-11 h-12 rounded-lg bg-gradient-to-br from-[#FB7185] via-[#EF4444] to-[#B91C1C] border border-white/85 shadow-xl flex flex-col items-center justify-center">
      <span className="text-[10px] font-black tracking-tight text-white leading-none">PDF</span>
      <span className="mt-1.5 w-6 h-[2px] rounded-full bg-white/80" />
      <span className="mt-0.5 w-4 h-[2px] rounded-full bg-white/60" />
    </div>
  </div>
);

/** Cúp vàng phát sáng kèm vòng nguyệt quế SVG nổi bật ở góc phải khối Lối tắt & Xếp hạng. */
const GoldenTrophyBadge: React.FC = () => (
  <div
    aria-hidden="true"
    className="relative size-[108px] sm:size-[120px] shrink-0 flex items-center justify-center"
  >
    <div className="pointer-events-none absolute inset-0 rounded-full bg-gradient-to-br from-[#FEF08A]/85 via-[#FDE047]/45 to-transparent dark:from-amber-400/30 dark:via-amber-500/15 dark:to-transparent blur-md" />
    <svg viewBox="0 0 120 120" fill="none" className="relative w-full h-full drop-shadow-[0_10px_18px_rgba(217,119,6,0.35)]">
      <defs>
        <linearGradient id="sc-gold-cup" x1="32" y1="22" x2="88" y2="86" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="45%" stopColor="#FBBF24" />
          <stop offset="100%" stopColor="#D97706" />
        </linearGradient>
        <linearGradient id="sc-gold-base" x1="36" y1="88" x2="84" y2="104" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#78350F" />
          <stop offset="100%" stopColor="#451A03" />
        </linearGradient>
        <linearGradient id="sc-laurel" x1="12" y1="30" x2="108" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDE047" />
          <stop offset="55%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#B45309" />
        </linearGradient>
      </defs>

      {/* Vòng nguyệt quế (Laurel wreath) trái & phải */}
      <g opacity="0.92">
        {/* Left stem */}
        <path
          d="M42 104C22 96 12 76 15 53C17 41 23 31 30 24"
          stroke="url(#sc-laurel)"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        {/* Left leaves */}
        <ellipse cx="14" cy="60" rx="5.5" ry="2.6" transform="rotate(-55 14 60)" fill="url(#sc-laurel)" />
        <ellipse cx="17" cy="46" rx="5.2" ry="2.5" transform="rotate(-38 17 46)" fill="url(#sc-laurel)" />
        <ellipse cx="23" cy="34" rx="4.8" ry="2.3" transform="rotate(-22 23 34)" fill="url(#sc-laurel)" />
        <ellipse cx="16" cy="74" rx="5.5" ry="2.6" transform="rotate(-72 16 74)" fill="url(#sc-laurel)" />
        <ellipse cx="22" cy="87" rx="5.4" ry="2.6" transform="rotate(-105 22 87)" fill="url(#sc-laurel)" />
        <ellipse cx="32" cy="98" rx="5.2" ry="2.5" transform="rotate(-138 32 98)" fill="url(#sc-laurel)" />

        {/* Right stem */}
        <path
          d="M78 104C98 96 108 76 105 53C103 41 97 31 90 24"
          stroke="url(#sc-laurel)"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        {/* Right leaves */}
        <ellipse cx="106" cy="60" rx="5.5" ry="2.6" transform="rotate(55 106 60)" fill="url(#sc-laurel)" />
        <ellipse cx="103" cy="46" rx="5.2" ry="2.5" transform="rotate(38 103 46)" fill="url(#sc-laurel)" />
        <ellipse cx="97" cy="34" rx="4.8" ry="2.3" transform="rotate(22 97 34)" fill="url(#sc-laurel)" />
        <ellipse cx="104" cy="74" rx="5.5" ry="2.6" transform="rotate(72 104 74)" fill="url(#sc-laurel)" />
        <ellipse cx="98" cy="87" rx="5.4" ry="2.6" transform="rotate(105 98 87)" fill="url(#sc-laurel)" />
        <ellipse cx="88" cy="98" rx="5.2" ry="2.5" transform="rotate(138 88 98)" fill="url(#sc-laurel)" />
      </g>

      {/* Sparkle rays */}
      <path d="M24 18L26.5 23L31.5 25.5L26.5 28L24 33L21.5 28L16.5 25.5L21.5 23L24 18Z" fill="#FBBF24" opacity="0.95" />
      <path d="M96 16L98 20L102 22L98 24L96 28L94 24L90 22L94 20L96 16Z" fill="#FDE047" opacity="0.95" />
      <circle cx="60" cy="14" r="2.2" fill="#FEF08A" opacity="0.9" />

      {/* Handles */}
      <path
        d="M38 33H28C28 48 33 58 44 59"
        stroke="#F59E0B"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <path
        d="M82 33H92C92 48 87 58 76 59"
        stroke="#F59E0B"
        strokeWidth="5"
        strokeLinecap="round"
      />
      {/* Cup body */}
      <path
        d="M37 26H83V47C83 61.5 72.5 72 60 72C47.5 72 37 61.5 37 47V26Z"
        fill="url(#sc-gold-cup)"
        stroke="#FEF3C7"
        strokeWidth="1.5"
      />
      {/* Glossy highlight */}
      <path d="M45 33V48C45 55 49 60.5 53.5 63.5" stroke="#FFFBEB" strokeWidth="3.2" strokeLinecap="round" opacity="0.65" />
      {/* Center star */}
      <path
        d="M60 36.5L63.1 42.8L70 43.8L65 48.7L66.2 55.6L60 52.3L53.8 55.6L55 48.7L50 43.8L56.9 42.8L60 36.5Z"
        fill="#FFFBEB"
      />
      {/* Stem & pedestal */}
      <rect x="54.5" y="71" width="11" height="13" rx="3" fill="#D97706" />
      <rect x="45" y="82" width="30" height="6.5" rx="3.25" fill="#F59E0B" />
      <rect x="39" y="88.5" width="42" height="11" rx="4" fill="url(#sc-gold-base)" />
      <rect x="49" y="92" width="22" height="3.8" rx="1.9" fill="#FBBF24" opacity="0.92" />
    </svg>
  </div>
);

export const StudentDashboard: React.FC<StudentDashboardProps> = ({
  analyses,
  practiceItems,
  loading,
  onNavigate,
}) => {
  const { user, profile, refreshProfile } = useAuth();
  const [editingProfile, setEditingProfile] = useState(false);
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [grade, setGrade] = useState<GradeLevel>(profile?.grade || '10');
  const [preferredSubjects, setPreferredSubjects] = useState<SubjectId[]>(
    profile?.preferredSubjects || ['toan', 'hoa_hoc']
  );
  const [savingProfile, setSavingProfile] = useState(false);

  const completed = analyses.filter((a) => a.analysisStatus === 'completed');
  const completedScores = completed
    .map(getAnalysisScore)
    .filter((v): v is number => typeof v === 'number');
  const avgAccuracy =
    completedScores.length > 0
      ? Math.round(completedScores.reduce((s, v) => s + v, 0) / completedScores.length)
      : null;

  // analyses are newest-first; sparkline reads oldest → newest
  const sparkValues = completed
    .slice(0, 8)
    .map(getAnalysisScore)
    .filter((v): v is number => typeof v === 'number')
    .reverse();

  const nowIso = new Date().toISOString();
  const dueTodayCount = practiceItems.filter((p) => !p.nextReviewAt || p.nextReviewAt <= nowIso).length;

  const studentName = (profile?.displayName || user?.displayName || 'Học sinh').trim();
  const studentGrade = profile?.grade || '10';

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingProfile(true);
    try {
      await updateUserPreferences(user.uid, {
        displayName: displayName.trim() || profile?.displayName,
        grade,
        preferredSubjects,
      });
      await refreshProfile();
      setEditingProfile(false);
    } finally {
      setSavingProfile(false);
    }
  };

  const togglePreferredSubject = (sub: SubjectId) => {
    setPreferredSubjects((prev) =>
      prev.includes(sub) ? prev.filter((s) => s !== sub) : [...prev, sub].slice(0, 6)
    );
  };

  const openProfileEditor = () => {
    setDisplayName(profile?.displayName || user?.displayName || '');
    setGrade(profile?.grade || '10');
    setPreferredSubjects(profile?.preferredSubjects || ['toan', 'hoa_hoc']);
    setEditingProfile((v) => !v);
  };

  const fieldClass =
    'w-full px-3.5 py-2.5 rounded-xl text-sm bg-[#F4F9FE] dark:bg-[#051226] border border-[#D5E6F5] dark:border-cyan-300/25 text-[#0F1F38] dark:text-[#EAF2FF] ' +
    FOCUS;

  const recent = analyses.slice(0, 5);

  const chips = [
    { icon: GraduationCap, label: 'Học tốt hơn', tone: 'text-[#0284C7] dark:text-cyan-300' },
    { icon: Zap, label: 'Tiến bộ mỗi ngày', tone: 'text-[#0D9488] dark:text-teal-300' },
    { icon: Rocket, label: 'Vươn tới tương lai', tone: 'text-[#D97706] dark:text-amber-300' },
  ];

  return (
    <div className={`relative isolate space-y-6 ${INK}`}>
      {/* Aurora radial-gradient glows behind Hero Banner & Bento gap */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-x-6 -top-8 bottom-0 -z-10 overflow-hidden"
      >
        <div
          className="hidden dark:block absolute -left-20 -top-10 h-[360px] w-[540px] rounded-full blur-3xl"
          style={{
            background:
              'radial-gradient(circle, rgba(2,132,199,0.20) 0%, rgba(2,132,199,0.06) 52%, transparent 74%)',
          }}
        />
        <div
          className="hidden dark:block absolute right-[-6%] top-[150px] h-[340px] w-[520px] rounded-full blur-3xl"
          style={{
            background:
              'radial-gradient(circle, rgba(13,148,136,0.18) 0%, rgba(2,132,199,0.08) 50%, transparent 74%)',
          }}
        />
        <div
          className="hidden dark:block absolute left-[24%] top-[230px] h-[280px] w-[560px] rounded-full blur-3xl"
          style={{
            background:
              'radial-gradient(ellipse, rgba(2,132,199,0.16) 0%, rgba(13,148,136,0.12) 48%, transparent 74%)',
          }}
        />

        <div
          className="dark:hidden absolute -left-20 -top-10 h-[360px] w-[540px] rounded-full blur-3xl"
          style={{
            background:
              'radial-gradient(circle, rgba(56,189,248,0.24) 0%, rgba(14,165,233,0.08) 52%, transparent 74%)',
          }}
        />
        <div
          className="dark:hidden absolute right-[-6%] top-[150px] h-[340px] w-[520px] rounded-full blur-3xl"
          style={{
            background:
              'radial-gradient(circle, rgba(45,212,191,0.20) 0%, rgba(56,189,248,0.08) 50%, transparent 74%)',
          }}
        />
        <div
          className="dark:hidden absolute left-[24%] top-[230px] h-[280px] w-[560px] rounded-full blur-3xl"
          style={{
            background:
              'radial-gradient(ellipse, rgba(125,211,252,0.24) 0%, rgba(94,234,212,0.14) 48%, transparent 74%)',
          }}
        />
      </div>

      {/* Hero Banner — Static 3D Robot background image with soft side gradients */}
      <section
        aria-labelledby="dash-greeting"
        className="relative min-h-[240px] rounded-3xl overflow-hidden border-[1.5px] border-sky-300/85 dark:border-sky-400/45 shadow-lg bg-[#E4F2FF] dark:bg-[#061630]"
      >
        {/* Static 3D Robot background images (Light / Dark) */}
        <img
          src="/assets/hero/dashboard-robot-light.png"
          alt=""
          aria-hidden="true"
          className="dark:hidden absolute inset-0 w-full h-full object-cover object-[58%_35%] select-none pointer-events-none"
        />
        <img
          src="/assets/hero/dashboard-robot-dark.png"
          alt=""
          aria-hidden="true"
          className="hidden dark:block absolute inset-0 w-full h-full object-cover object-[58%_35%] select-none pointer-events-none"
        />

        {/* Soft side gradients: crisp readability on left & right without covering the robot's face */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#EBF6FF]/95 via-[#EBF6FF]/75 via-35% to-transparent dark:from-[#051329]/95 dark:via-[#051329]/75 dark:via-35% dark:to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none hidden lg:block absolute inset-y-0 right-0 w-[34%] bg-gradient-to-l from-[#EBF6FF]/85 via-[#EBF6FF]/40 to-transparent dark:from-[#051329]/80 dark:via-[#051329]/35 dark:to-transparent"
        />

        <div className="relative z-10 min-h-[240px] grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(180px,0.7fr)_minmax(0,0.85fr)] items-center gap-4 px-6 py-6 sm:px-8 sm:py-7">
          {/* Left: Greeting + 3 pills + CTA buttons */}
          <div className="min-w-0">
            <h1
              id="dash-greeting"
              className="font-display text-[clamp(1.65rem,3vw,2.35rem)] font-extrabold leading-[1.15] tracking-tight text-[#0B2A55] dark:text-white drop-shadow-[0_1px_1px_rgba(255,255,255,0.65)] dark:drop-shadow-none"
            >
              Xin chào,{' '}
              <span className="text-[#0284C7] dark:text-cyan-300">{studentName}</span>
              <span aria-hidden="true"> 👋</span>
            </h1>
            <p className="mt-2 text-sm leading-[1.6] text-[#1E3A5F] dark:text-sky-100/90 max-w-lg font-medium">
              Chúc bạn học tập hiệu quả và đạt được nhiều thành công!
            </p>

            <ul className="mt-4 flex flex-wrap gap-2" aria-label="Mục tiêu học tập">
              {chips.map(({ icon: Icon, label, tone }) => (
                <li
                  key={label}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12px] font-semibold bg-white/95 text-[#0B3B63] border border-sky-200/90 shadow-sm dark:bg-[#0D274D]/90 dark:text-sky-100 dark:border-cyan-300/30"
                >
                  <Icon className={`w-3.5 h-3.5 ${tone}`} aria-hidden="true" />
                  {label}
                </li>
              ))}
            </ul>

            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('upload')}
                className={`inline-flex items-center gap-2 min-h-[42px] px-5 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-sm font-semibold shadow-[0_8px_20px_-8px_rgba(2,132,199,0.75)] cursor-pointer transition-colors ${FOCUS}`}
              >
                Kiểm định nội dung mới
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('exams')}
                className={`inline-flex items-center min-h-[42px] px-4 rounded-xl bg-white/95 border border-sky-200 text-[#0B3B63] hover:bg-white dark:bg-[#0D274D]/85 dark:border-cyan-300/35 dark:text-sky-100 dark:hover:bg-[#123261] text-sm font-semibold cursor-pointer transition-colors ${FOCUS}`}
              >
                Luyện đề 2025
              </button>
              <button
                type="button"
                onClick={openProfileEditor}
                aria-expanded={editingProfile}
                className={`inline-flex items-center gap-1.5 min-h-[42px] px-3 rounded-xl text-sm font-semibold text-[#1E3A5F] bg-white/75 hover:bg-white dark:text-sky-100 dark:bg-white/10 dark:hover:bg-white/15 cursor-pointer whitespace-nowrap transition-colors ${FOCUS}`}
              >
                <Settings2 className="w-3.5 h-3.5" aria-hidden="true" />
                Hồ sơ học tập
              </button>
            </div>
          </div>

          {/* Center spacer: keeps the 3D robot & book unobstructed */}
          <div aria-hidden="true" className="hidden lg:block" />

          {/* Right: Handwritten slogan on sky + luminous curved SVG underline */}
          <div className="hidden lg:flex flex-col items-end justify-center text-center pr-2">
            <div className="-rotate-2">
              <p
                className="text-[clamp(1.75rem,2.5vw,2.35rem)] font-bold leading-[1.12] text-[#0369A1] dark:text-cyan-200 drop-shadow-[0_2px_10px_rgba(255,255,255,0.9)] dark:drop-shadow-[0_0_16px_rgba(34,211,238,0.6)] whitespace-nowrap"
                style={HAND}
              >
                Học thông minh
                <br />
                <span className="text-[#0D9488] dark:text-teal-200">Vươn tới tương lai</span>
              </p>
              <svg
                viewBox="0 0 220 22"
                fill="none"
                aria-hidden="true"
                className="w-48 xl:w-56 h-5 mx-auto mt-1.5"
              >
                <defs>
                  <linearGradient id="sc-slogan-swoop" x1="0" y1="0" x2="220" y2="0" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#0EA5E9" stopOpacity="0.15" />
                    <stop offset="45%" stopColor="#0EA5E9" stopOpacity="0.95" />
                    <stop offset="100%" stopColor="#14B8A6" stopOpacity="0.25" />
                  </linearGradient>
                </defs>
                <path
                  d="M8 15C58 4 152 3 212 12"
                  stroke="url(#sc-slogan-swoop)"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                />
                <path
                  d="M44 19C94 12 148 12 192 17"
                  stroke="url(#sc-slogan-swoop)"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  opacity="0.7"
                />
              </svg>
            </div>
          </div>
        </div>
      </section>

      {/* Inline profile editor */}
      {editingProfile && (
        <section className={`profile-editor-panel ${CARD} p-6`} aria-label="Cập nhật hồ sơ cá nhân">
          <h2 className={`font-display text-base font-bold mb-4 ${INK}`}>Cập nhật hồ sơ cá nhân</h2>
          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="prof-name" className="block text-xs font-medium mb-1.5">
                  Tên hiển thị
                </label>
                <input
                  id="prof-name"
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className={fieldClass}
                />
              </div>
              <div>
                <label htmlFor="prof-grade" className="block text-xs font-medium mb-1.5">
                  Khối lớp
                </label>
                <select
                  id="prof-grade"
                  value={grade}
                  onChange={(e) => setGrade(e.target.value as GradeLevel)}
                  className={fieldClass}
                >
                  <option value="10">Lớp 10</option>
                  <option value="11">Lớp 11</option>
                  <option value="12">Lớp 12</option>
                </select>
              </div>
            </div>
            <div>
              <p className="text-xs font-medium mb-2">Môn học quan tâm (tối đa 6)</p>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(SUBJECT_LABELS) as SubjectId[]).map((sub) => {
                  const active = preferredSubjects.includes(sub);
                  return (
                    <button
                      key={sub}
                      type="button"
                      aria-pressed={active}
                      onClick={() => togglePreferredSubject(sub)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${FOCUS} ${
                        active
                          ? 'bg-[#0284C7] text-white border border-[#0284C7]'
                          : 'border border-[#D5E6F5] dark:border-cyan-300/25 hover:bg-[#F4F9FE] dark:hover:bg-cyan-300/10'
                      }`}
                    >
                      {SUBJECT_LABELS[sub]}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={savingProfile}
                className={`min-h-[40px] px-5 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer ${FOCUS}`}
              >
                {savingProfile ? 'Đang lưu...' : 'Lưu thay đổi'}
              </button>
              <button
                type="button"
                onClick={() => setEditingProfile(false)}
                className={`text-xs ${MUTED} hover:underline cursor-pointer ${FOCUS} rounded`}
              >
                Hủy
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Không gian học tập của tôi */}
      <section aria-labelledby="dash-space" className="relative isolate space-y-3">
        {/* 2 quầng sáng radial-gradient mờ phía sau lưới Bento tạo chiều sâu */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-x-6 -inset-y-8 -z-10 overflow-hidden"
        >
          <div
            className="absolute -left-10 -top-6 h-72 w-80 rounded-full opacity-75 dark:opacity-35 blur-3xl"
            style={{
              background:
                'radial-gradient(circle, rgba(56,189,248,0.38) 0%, rgba(14,165,233,0.12) 48%, transparent 72%)',
            }}
          />
          <div
            className="absolute -right-8 -bottom-10 h-72 w-80 rounded-full opacity-70 dark:opacity-30 blur-3xl"
            style={{
              background:
                'radial-gradient(circle, rgba(45,212,191,0.34) 0%, rgba(251,191,36,0.14) 50%, transparent 74%)',
            }}
          />
        </div>

        <h2 id="dash-space" className={`font-display text-lg sm:text-xl font-extrabold flex items-center gap-2 ${INK}`}>
          <span
            aria-hidden="true"
            className="inline-block w-1.5 h-5 rounded-full bg-gradient-to-b from-[#0EA5E9] to-[#0D9488] dark:from-cyan-300 dark:to-teal-300"
          />
          Không gian học tập của tôi
        </h2>

        {loading ? (
          <div
            className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.45fr)] gap-4"
            aria-busy="true"
          >
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={`${CARD} h-44 animate-pulse ${i === 3 ? 'sm:col-span-2 xl:col-span-1' : ''}`} />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.45fr)] gap-4">
            {/* 1. Tài liệu đã kiểm định */}
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className={`${CARD_LINK_BASE} relative overflow-hidden p-5 flex flex-col justify-between gap-2.5 min-h-[176px] bg-gradient-to-br from-[#D6ECFF] via-[#EAF5FF] to-[#FFFFFF] border-[1.5px] border-sky-300/90 shadow-md shadow-sky-200/50 hover:border-sky-400 dark:from-sky-900/80 dark:via-sky-950/85 dark:to-slate-900/90 dark:border-sky-400/50 dark:shadow-none dark:hover:border-sky-300/80 ${FOCUS}`}
            >
              {/* Bóng sáng tròn mờ góc trên phải */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -right-8 -top-8 size-32 rounded-full bg-sky-300/40 dark:bg-sky-400/20 blur-2xl"
              />
              <div className="relative z-10 flex items-start justify-between gap-2">
                <span className="size-9 rounded-xl bg-white/90 border border-sky-200/80 dark:bg-sky-400/20 dark:border-sky-400/30 flex items-center justify-center shrink-0">
                  <FileCheck2 className="w-4.5 h-4.5 text-[#0284C7] dark:text-cyan-300" aria-hidden="true" />
                </span>
                <span className="size-7 rounded-full bg-white/90 border border-sky-200/80 dark:bg-sky-400/15 dark:border-sky-400/30 flex items-center justify-center text-[#0284C7] dark:text-cyan-300">
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
              </div>

              <div className="relative z-10">
                <p className="font-display text-3xl font-extrabold tabular-nums leading-none">
                  {completed.length}
                  <span className={`ml-1.5 text-sm font-semibold ${MUTED}`}>hoàn tất</span>
                </p>
                <p className={`text-sm mt-1 tabular-nums ${MUTED}`}>
                  {avgAccuracy === null
                    ? 'Tài liệu đã kiểm định'
                    : `Điểm chính xác TB ${avgAccuracy}%`}
                </p>
              </div>

              <div className="relative z-10 space-y-1.5">
                <AreaWaveSparkline values={sparkValues} />
                <span className="inline-flex items-center gap-1.5 font-display text-base sm:text-[17px] font-bold text-[#0284C7] dark:text-cyan-300">
                  Tài liệu kiểm định
                  <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </span>
              </div>
            </button>

            {/* 2. Đề kiểm tra GDPT 2018 */}
            <button
              type="button"
              onClick={() => onNavigate('exams')}
              className={`${CARD_LINK_BASE} relative overflow-hidden p-5 flex flex-col justify-between gap-3 min-h-[176px] bg-gradient-to-br from-[#CCFBF1] via-[#E6FCF5] to-[#FFFFFF] border-[1.5px] border-teal-300/90 shadow-md shadow-teal-200/50 hover:border-teal-400 dark:from-teal-900/80 dark:via-teal-950/85 dark:to-slate-900/90 dark:border-teal-400/50 dark:shadow-none dark:hover:border-teal-300/80 ${FOCUS}`}
            >
              {/* Họa tiết chấm lưới mảnh góc phải */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-0 top-0 h-28 w-36 opacity-25 text-teal-600 dark:text-teal-300"
                style={{
                  backgroundImage: 'radial-gradient(currentColor 1.2px, transparent 1.2px)',
                  backgroundSize: '10px 10px',
                  maskImage: 'radial-gradient(ellipse at top right, black 25%, transparent 78%)',
                  WebkitMaskImage: 'radial-gradient(ellipse at top right, black 25%, transparent 78%)',
                }}
              />
              <div className="relative z-10 flex items-start justify-between gap-2">
                <span className="size-9 rounded-xl bg-white/90 border border-teal-200/80 dark:bg-teal-400/20 dark:border-teal-400/30 flex items-center justify-center shrink-0">
                  <ClipboardCheck className="w-4.5 h-4.5 text-[#0D9488] dark:text-teal-300" aria-hidden="true" />
                </span>
                <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-teal-600 text-white shadow-sm">
                  GDPT 2018 &gt;
                </span>
              </div>

              <div className="relative z-10">
                <p className="text-sm font-bold leading-[1.4]">ABCD · Đúng/Sai · Trả lời ngắn</p>
                <p className={`text-sm mt-0.5 ${MUTED}`}>Đề chuẩn Bộ GD&amp;ĐT</p>
                <div
                  className="mt-2.5 h-2 w-full rounded-full bg-teal-950/10 dark:bg-white/10 shadow-[0_0_12px_rgba(20,184,166,0.45)]"
                  aria-hidden="true"
                >
                  <div className="h-full w-full rounded-full bg-gradient-to-r from-[#0EA5E9] via-[#14B8A6] to-[#F59E0B]" />
                </div>
              </div>

              <span className="relative z-10 inline-flex items-center gap-1.5 font-display text-base sm:text-[17px] font-bold text-[#0F766E] dark:text-teal-300">
                Trung tâm Đề kiểm tra
                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </span>
            </button>

            {/* 3. Sổ tay Lỗi sai (SM-2) */}
            <button
              type="button"
              onClick={() => onNavigate('practice')}
              className={`${CARD_LINK_BASE} relative overflow-hidden p-5 flex flex-col justify-between gap-3 min-h-[176px] bg-gradient-to-br from-[#FEF0C7] via-[#FFF7E0] to-[#FFFFFF] border-[1.5px] border-amber-300/95 shadow-md shadow-amber-200/50 hover:border-amber-400 dark:from-amber-900/75 dark:via-amber-950/80 dark:to-slate-900/90 dark:border-amber-400/55 dark:shadow-none dark:hover:border-amber-300/85 ${FOCUS}`}
            >
              {/* Quầng sáng vàng ấm mềm góc dưới phải */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -right-8 -bottom-8 size-36 rounded-full bg-amber-300/45 dark:bg-amber-400/20 blur-2xl"
              />
              <div className="relative z-10 flex items-start justify-between gap-2">
                <span className="size-9 rounded-xl bg-white/90 border border-amber-200/80 dark:bg-amber-400/20 dark:border-amber-400/30 flex items-center justify-center shrink-0">
                  {dueTodayCount === 0 ? (
                    <CheckCircle2 className="w-4.5 h-4.5 text-[#0D9488] dark:text-teal-300" aria-hidden="true" />
                  ) : (
                    <Repeat className="w-4.5 h-4.5 text-[#D97706] dark:text-amber-300" aria-hidden="true" />
                  )}
                </span>
                <span className="px-2.5 py-1 rounded-full text-xs font-bold tabular-nums bg-white/90 text-[#B45309] border border-amber-300/80 dark:bg-amber-300/20 dark:text-amber-200 dark:border-amber-300/35">
                  1-3-7d
                </span>
              </div>

              <div className="relative z-10">
                <p className={`text-sm font-semibold ${MUTED}`}>Sổ tay Lỗi sai · SM-2</p>
                <p
                  className={`mt-1 font-display text-3xl font-extrabold tabular-nums leading-none ${
                    dueTodayCount === 0
                      ? 'text-[#0F766E] dark:text-teal-300'
                      : 'text-[#B45309] dark:text-amber-300'
                  }`}
                >
                  {dueTodayCount}
                  <span className={`text-sm font-semibold ${MUTED}`}> / {practiceItems.length}</span>
                </p>
                <p className={`text-sm mt-1 ${MUTED}`}>
                  {dueTodayCount === 0 ? 'Đã ôn xong hôm nay' : 'câu đến hạn ôn'} · {practiceItems.length} câu lưu
                </p>
              </div>

              <span className="relative z-10 inline-flex items-center gap-1.5 font-display text-base sm:text-[17px] font-bold text-[#B45309] dark:text-amber-300">
                Ngân hàng ôn tập
                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </span>
            </button>

            {/* 4. Tải tài liệu mới — 2-column gradient card with 3D stacked file halo */}
            <button
              type="button"
              onClick={() => onNavigate('upload')}
              className={`sm:col-span-2 xl:col-span-1 relative overflow-hidden p-5 min-h-[176px] rounded-3xl text-left cursor-pointer text-white bg-gradient-to-br from-[#0284C7] via-[#0EA5E9] to-[#0D9488] border-[1.5px] border-cyan-300/85 shadow-lg shadow-sky-500/25 transition-transform duration-200 hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${FOCUS}`}
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -right-10 -top-10 size-36 rounded-full bg-white/15 blur-2xl"
              />
              <div className="relative z-10 h-full grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                <div className="flex flex-col justify-between h-full gap-2.5 min-w-0">
                  <div className="space-y-1">
                    <span className="inline-flex size-8 rounded-xl bg-white/20 items-center justify-center">
                      <CloudUpload className="w-4.5 h-4.5 text-white" aria-hidden="true" />
                    </span>
                    <p className="font-display text-base sm:text-[17px] font-bold leading-snug">
                      Tải tài liệu mới
                    </p>
                    <p className="text-sm leading-[1.45] text-sky-50/95">
                      OCR tự động &amp; đối chiếu từng phần theo sách giáo khoa chuẩn.
                    </p>
                  </div>
                  <span className="self-start inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white text-[#0369A1] text-sm font-bold shadow-sm">
                    Tải tài liệu ngay
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                </div>
                <StackedFilesHalo />
              </div>
            </button>
          </div>
        )}
      </section>

      {/* Phần dưới: Phân tích gần đây + Lối tắt & Xếp hạng */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section aria-labelledby="dash-recent" className={`${CARD} lg:col-span-7 p-5 sm:p-6`}>
          <div className="flex items-center justify-between gap-3 mb-3">
            <h2 id="dash-recent" className={`font-display text-lg sm:text-xl font-extrabold ${INK}`}>
              Phân tích gần đây
            </h2>
            {analyses.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className={`inline-flex items-center gap-1 text-sm font-semibold text-[#0369A1] dark:text-cyan-300 hover:underline cursor-pointer rounded ${FOCUS}`}
              >
                Xem toàn bộ lịch sử
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {loading ? (
            <div className="space-y-3" aria-busy="true">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-14 rounded-xl bg-[#EAF3FB] dark:bg-cyan-300/10 animate-pulse" />
              ))}
            </div>
          ) : recent.length === 0 ? (
            <div className="relative overflow-hidden flex flex-col sm:flex-row sm:items-center gap-4 rounded-2xl border border-[#CFE3F5] bg-gradient-to-br from-[#F2F9FF] to-[#E8F6F4] dark:border-cyan-300/25 dark:from-[#0A2145]/75 dark:to-[#0A2D3F]/75 p-5">
              {/* Dải sóng mây SVG mờ ở đáy */}
              <svg
                viewBox="0 0 600 90"
                fill="none"
                preserveAspectRatio="none"
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 w-full h-14 opacity-60 dark:opacity-20"
              >
                <path
                  d="M0 58C75 34 150 68 235 46C325 22 410 62 505 38C545 28 575 34 600 42V90H0V58Z"
                  className="fill-[#BAE6FD]/65 dark:fill-cyan-400/25"
                />
                <path
                  d="M0 72C95 52 190 82 295 62C405 42 500 76 600 56V90H0V72Z"
                  className="fill-white/75 dark:fill-sky-300/15"
                />
              </svg>

              {/* Biểu tượng kính lúp soi tài liệu nhẹ ở góc phải */}
              <svg
                viewBox="0 0 88 88"
                fill="none"
                aria-hidden="true"
                className="pointer-events-none absolute -right-2 -top-2 size-24 opacity-15 dark:opacity-15 text-[#0284C7] dark:text-cyan-300"
              >
                <rect x="14" y="12" width="38" height="50" rx="6" stroke="currentColor" strokeWidth="3" />
                <path d="M23 26H43M23 36H39M23 46H34" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
                <circle cx="56" cy="54" r="14" stroke="currentColor" strokeWidth="3.5" fill="none" />
                <path d="M66.5 64.5L77 75" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
              </svg>

              <span className="relative z-10 size-12 rounded-2xl bg-white dark:bg-cyan-300/15 border border-[#D5E6F5] dark:border-cyan-300/25 flex items-center justify-center shrink-0">
                <BookOpen className="w-6 h-6 text-[#0284C7] dark:text-cyan-300" aria-hidden="true" />
              </span>
              <div className="relative z-10 flex-1 min-w-0">
                <p className="text-sm font-semibold">Chưa có tài liệu nào được kiểm định</p>
                <p className={`text-sm mt-1 leading-[1.6] ${MUTED}`}>
                  Tải tài liệu tự học đầu tiên để nhận kết quả đối chiếu với sách giáo khoa.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('upload')}
                className={`relative z-10 inline-flex items-center justify-center gap-2 min-h-[42px] px-5 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-sm font-semibold cursor-pointer shrink-0 ${FOCUS}`}
              >
                <CloudUpload className="w-4 h-4" aria-hidden="true" />
                Tải tài liệu đầu tiên
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-[#E3EEF8] dark:divide-cyan-300/10">
              {recent.map((item) => {
                const pct = item.analysisStatus === 'completed' ? getAnalysisScore(item) : null;
                return (
                  <li key={item.analysisId}>
                    <button
                      type="button"
                      onClick={() => onNavigate('history', item.analysisId)}
                      className={`w-full py-3 px-3 text-left flex items-center justify-between gap-4 rounded-xl hover:bg-[#F0F7FE] dark:hover:bg-cyan-300/10 transition-colors cursor-pointer ${FOCUS}`}
                    >
                      <div className="min-w-0">
                        <p className={`text-sm font-semibold truncate ${INK}`}>{item.documentTitle}</p>
                        <p className={`text-sm mt-0.5 tabular-nums ${MUTED}`}>
                          {SUBJECT_LABELS[item.subject]} ·{' '}
                          {new Date(item.createdAt).toLocaleDateString('vi-VN')}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 tabular-nums text-sm font-bold px-3 py-1 rounded-full ${
                          pct === null
                            ? 'bg-[#EAF3FB] dark:bg-cyan-300/10 text-[#475B78] dark:text-[#A9BCD6]'
                            : pct >= 80
                              ? 'bg-[#CCFBF1] dark:bg-teal-400/15 text-[#0F766E] dark:text-teal-300'
                              : 'bg-[#FEF3C7] dark:bg-amber-400/15 text-[#92400E] dark:text-amber-300'
                        }`}
                      >
                        {pct === null ? 'Đang xử lý' : `${pct}%`}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Lối tắt & Xếp hạng — 2 rows on left, glowing Golden Trophy on right */}
        <section
          aria-labelledby="dash-shortcuts"
          className={`${CARD} lg:col-span-5 p-5 sm:p-6 flex flex-col justify-between gap-3.5`}
        >
          <div className="flex items-center justify-between gap-2">
            <h2 id="dash-shortcuts" className={`font-display text-lg sm:text-xl font-extrabold flex items-center gap-2 ${INK}`}>
              <Sparkles className="w-4 h-4 text-[#D97706] dark:text-amber-300" aria-hidden="true" />
              Lối tắt &amp; Xếp hạng
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('leaderboard')}
              className={`inline-flex items-center gap-1 text-sm font-semibold text-[#0284C7] dark:text-cyan-300 hover:underline cursor-pointer rounded ${FOCUS}`}
            >
              Đua Top
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] items-center gap-3.5 flex-1">
            <div className="flex flex-col gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => onNavigate('leaderboard')}
                className={`group p-3.5 flex items-center gap-3 rounded-2xl text-left cursor-pointer bg-gradient-to-r from-[#FFF6DC] to-[#FFFBF0] border border-[#F5E0A6] hover:border-[#F59E0B]/70 dark:from-amber-300/10 dark:to-transparent dark:border-amber-300/25 dark:hover:border-amber-300/60 transition-colors ${FOCUS}`}
              >
                <span className="size-10 rounded-xl bg-[#FDE68A] dark:bg-amber-300/20 flex items-center justify-center shrink-0">
                  <Trophy className="w-5 h-5 text-[#B45309] dark:text-amber-300" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-sm font-semibold truncate ${INK}`}>
                    Đua Top Khối &amp; Trường
                  </span>
                  <span className={`block text-sm mt-0.5 truncate ${MUTED}`}>
                    Khối {studentGrade} · Xếp hạng trường
                  </span>
                </span>
                <ArrowRight
                  className="w-4 h-4 text-[#B45309] dark:text-amber-300 shrink-0 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </button>

              <button
                type="button"
                onClick={() => onNavigate('analytics')}
                className={`group p-3.5 flex items-center gap-3 rounded-2xl text-left cursor-pointer bg-gradient-to-r from-[#E4F7F4] to-[#F2FBFA] border border-[#BFE8E1] hover:border-[#0D9488]/60 dark:from-teal-300/10 dark:to-transparent dark:border-teal-300/25 dark:hover:border-teal-300/60 transition-colors ${FOCUS}`}
              >
                <span className="size-10 rounded-xl bg-[#B8F0E6] dark:bg-teal-300/20 flex items-center justify-center shrink-0">
                  <BarChart3 className="w-5 h-5 text-[#0D9488] dark:text-teal-300" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-sm font-semibold truncate ${INK}`}>
                    Thống kê kiến thức đã học
                  </span>
                  <span className={`block text-sm mt-0.5 truncate ${MUTED}`}>
                    Bản đồ chương học &amp; tiến bộ
                  </span>
                </span>
                <ArrowRight
                  className="w-4 h-4 text-[#0D9488] dark:text-teal-300 shrink-0 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </button>
            </div>

            <div className="hidden sm:flex items-center justify-center">
              <GoldenTrophyBadge />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
