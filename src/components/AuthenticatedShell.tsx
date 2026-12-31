import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  ClipboardCheck,
  FilePlus2,
  HelpCircle,
  History,
  LayoutDashboard,
  LogOut,
  MailCheck,
  Repeat,
  Search,
  Shield,
  Trophy,
  Users,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { sendEmailVerification } from 'firebase/auth';
import type { QueryDocumentSnapshot } from 'firebase/firestore';
import '../styles/authenticated-polish.css';
import { BRAND_CONFIG } from '../config/brand';
import { useAuth } from '../context/AuthContext';
import { gsap, MOTION_ALLOWED_MEDIA, REDUCED_MOTION_MEDIA, useGSAP } from '../lib/gsapSetup';
import type {
  AnalysisRecord,
  KnowledgeProgress,
  PracticeItem,
  QuizAttempt,
  SystemAnnouncement,
} from '../core/types';
import {
  listPracticeItems,
  listUserAnalyses,
  listUserKnowledgeProgress,
  listUserQuizAttempts,
} from '../services/firestoreService';
import { authorizedFetch } from '../services/apiClient';
import { AccountMenu } from './LiquidGlass/AccountMenu';
import { CommandPalette } from './LiquidGlass/CommandPalette';
import { GlassSurface } from './LiquidGlass/GlassSurface';
import { MaintenanceBanner } from './LiquidGlass/MaintenanceBanner';
import { SystemAnnouncementBanner } from './LiquidGlass/SystemAnnouncementBanner';
import { MobileBottomNav } from './LiquidGlass/MobileBottomNav';
import { HamburgerButton, NavigationDrawer } from './LiquidGlass/NavigationDrawer';
import { TabContentFade } from './LiquidGlass/SlidingTabs';
import { WaterRippleButton } from './LiquidGlass/WaterRippleButton';
import { ThemeToggle } from './LiquidGlass/ThemeToggle';
import { CalmDots, CalmProgressBar } from './CalmLoadingIndicator';

function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return React.lazy(async () => {
    try {
      return await factory();
    } catch {
      await new Promise((r) => setTimeout(r, 600));
      return await factory();
    }
  });
}

const StudentDashboard = lazyWithRetry(() =>
  import('./StudentDashboard').then((m) => ({ default: m.StudentDashboard }))
);
const UploadWorkspace = lazyWithRetry(() =>
  import('./UploadWorkspace').then((m) => ({ default: m.UploadWorkspace }))
);
const AnalysisReportView = lazyWithRetry(() =>
  import('./AnalysisReportView').then((m) => ({ default: m.AnalysisReportView }))
);
const QuizWorkspace = lazyWithRetry(() =>
  import('./QuizWorkspace').then((m) => ({ default: m.QuizWorkspace }))
);
const PracticeBankView = lazyWithRetry(() =>
  import('./PracticeBankView').then((m) => ({ default: m.PracticeBankView }))
);
const LearningAnalyticsView = lazyWithRetry(() =>
  import('./LearningAnalyticsView').then((m) => ({ default: m.LearningAnalyticsView }))
);
const HistoryView = lazyWithRetry(() =>
  import('./HistoryView').then((m) => ({ default: m.HistoryView }))
);
const ExamCenterView = lazyWithRetry(() =>
  import('./ExamCenterView').then((m) => ({ default: m.ExamCenterView }))
);
const LeaderboardView = lazyWithRetry(() =>
  import('./LeaderboardView').then((m) => ({ default: m.LeaderboardView }))
);
const AdminControlCenter = lazyWithRetry(() =>
  import('./AdminControlCenter').then((m) => ({ default: m.AdminControlCenter }))
);
const StudySquadView = lazyWithRetry(() =>
  import('./StudySquadView').then((m) => ({ default: m.StudySquadView }))
);

type AppView =
  | 'dashboard'
  | 'upload'
  | 'report'
  | 'quiz'
  | 'practice'
  | 'exams'
  | 'practice-exams'
  | 'leaderboard'
  | 'squad'
  | 'analytics'
  | 'history'
  | 'admin';

const ALL_VIEWS: AppView[] = [
  'dashboard',
  'upload',
  'report',
  'quiz',
  'practice',
  'exams',
  'practice-exams',
  'leaderboard',
  'analytics',
  'history',
  'admin',
];

function readTabFromUrl(allowAdmin: boolean, allowReport: boolean): AppView {
  if (typeof window === 'undefined') return 'dashboard';
  const tab = new URLSearchParams(window.location.search).get('tab');
  const view = ALL_VIEWS.find((v) => v === tab);
  if (!view) return 'dashboard';
  if (view === 'report' && !allowReport) return 'dashboard';
  if (view === 'admin' && !allowAdmin) return 'dashboard';
  return view;
}

export const AuthenticatedShell: React.FC = () => {
  const { user, profile, isSuperAdmin, systemStatus, logout, refreshProfile } = useAuth();
  const prefersReduced = useReducedMotion();

  const [activeView, setActiveView] = useState<AppView>(() => readTabFromUrl(isSuperAdmin, false));
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);

  const navRef = useRef<HTMLElement>(null);
  const hamburgerBtnRef = useRef<HTMLButtonElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const motionAllowedRef = useRef(true);
  const mobileNavDrawerId = 'studycheck-navigation-drawer';

  // Global Ctrl+K / Cmd+K shortcut for Command Palette
  useEffect(() => {
    if (!user?.emailVerified) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user?.emailVerified]);

  // Close desktop "Thêm" overflow menu on outside click or Escape
  useEffect(() => {
    if (!moreMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [moreMenuOpen]);

  // Student Workspace Data
  const [dataLoading, setDataLoading] = useState(false);
  const [analyses, setAnalyses] = useState<AnalysisRecord[]>([]);
  const [analysesCursor, setAnalysesCursor] = useState<QueryDocumentSnapshot | null>(null);
  const [analysesHasMore, setAnalysesHasMore] = useState(false);
  const [loadingMoreHistory, setLoadingMoreHistory] = useState(false);

  const [practiceItems, setPracticeItems] = useState<PracticeItem[]>([]);
  const [knowledgeProgress, setKnowledgeProgress] = useState<KnowledgeProgress[]>([]);
  const [quizAttempts, setQuizAttempts] = useState<QuizAttempt[]>([]);

  const [activeReport, setActiveReport] = useState<{
    record: AnalysisRecord;
    localFile: File | null;
  } | null>(null);
  const [selectedHistoryId, setSelectedHistoryId] = useState<string | null>(null);
  const [quizSourceAnalysis, setQuizSourceAnalysis] = useState<AnalysisRecord | null>(null);
  const [systemAnnouncement, setSystemAnnouncement] = useState<SystemAnnouncement | null>(null);
  const [dismissedAnnouncementId, setDismissedAnnouncementId] = useState<string | null>(() => localStorage.getItem('studycheck:dismissed-announcement'));
  const [practiceInitialTab, setPracticeInitialTab] = useState<'bank' | 'sprint10' | 'flashcards'>('bank');
  const [verificationMsg, setVerificationMsg] = useState<string | null>(null);

  const loadStudentData = useCallback(async (uid: string) => {
    setDataLoading(true);
    try {
      const [anRes, prac, prog, attempts] = await Promise.all([
        listUserAnalyses(uid, 15),
        listPracticeItems(uid),
        listUserKnowledgeProgress(uid),
        listUserQuizAttempts(uid),
      ]);
      setAnalyses(anRes.items);
      setAnalysesCursor(anRes.lastDoc);
      setAnalysesHasMore(anRes.hasMore);
      setPracticeItems(prac);
      setKnowledgeProgress(prog);
      setQuizAttempts(attempts);
    } catch (err) {
      console.error('Failed to load student data:', err);
    } finally {
      setDataLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user && user.emailVerified) {
      loadStudentData(user.uid);
    } else {
      setAnalyses([]);
      setPracticeItems([]);
      setKnowledgeProgress([]);
      setQuizAttempts([]);
    }
  }, [user, loadStudentData]);

  useEffect(() => {
    if (!user?.emailVerified) return;
    let cancelled = false;
    authorizedFetch('/api/system/announcement', { timeoutMs: 8000 })
      .then((res) => res.ok ? res.json() : null)
      .then((data) => { if (!cancelled) setSystemAnnouncement(data?.announcement || null); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [user?.emailVerified]);

  const visibleAnnouncement = systemAnnouncement && dismissedAnnouncementId !== systemAnnouncement.id ? systemAnnouncement : null;
  const dismissAnnouncement = () => {
    if (!systemAnnouncement) return;
    localStorage.setItem('studycheck:dismissed-announcement', systemAnnouncement.id);
    setDismissedAnnouncementId(systemAnnouncement.id);
  };

  const { contextSafe } = useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_ALLOWED_MEDIA, () => {
        motionAllowedRef.current = true;
        if (mobileMenuOpen && user?.emailVerified && navRef.current) {
          gsap.from('.nav-item', {
            y: 10,
            autoAlpha: 0,
            duration: 0.25,
            stagger: 0.025,
            ease: 'power2.out',
            clearProps: 'transform,opacity,visibility',
          });
        }
        return () => {
          motionAllowedRef.current = false;
        };
      });
      mm.add(REDUCED_MOTION_MEDIA, () => {
        motionAllowedRef.current = false;
      });
    },
    { scope: navRef, dependencies: [mobileMenuOpen, user?.uid, Boolean(user?.emailVerified)] }
  );

  // Keep ?tab= in sync with the active view (push on change)
  useEffect(() => {
    const url = new URL(window.location.href);
    const current = url.searchParams.get('tab') || 'dashboard';
    if (current === activeView) return;
    if (activeView === 'dashboard') url.searchParams.delete('tab');
    else url.searchParams.set('tab', activeView);
    window.history.pushState({}, '', `${url.pathname}${url.search}${url.hash}`);
  }, [activeView]);

  // Browser Back/Forward switches tabs
  useEffect(() => {
    const onPopState = () => {
      setActiveView(readTabFromUrl(isSuperAdmin, Boolean(activeReport)));
      setMobileMenuOpen(false);
      setMoreMenuOpen(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [isSuperAdmin, activeReport]);

  const handleNavItemClick = contextSafe((target: HTMLButtonElement, view: AppView) => {
    gsap.set(target, { clearProps: 'transform,backgroundColor' });
    handleNavigate(view);
  });

  const handleLoadMoreHistory = async () => {
    if (!user || !analysesCursor || !analysesHasMore) return;
    setLoadingMoreHistory(true);
    try {
      const next = await listUserAnalyses(user.uid, 15, analysesCursor);
      setAnalyses((prev) => [...prev, ...next.items]);
      setAnalysesCursor(next.lastDoc);
      setAnalysesHasMore(next.hasMore);
    } finally {
      setLoadingMoreHistory(false);
    }
  };

  const handleNavigate = (
    view: AppView,
    analysisId?: string,
    subTab?: 'bank' | 'sprint10' | 'flashcards'
  ) => {
    setMobileMenuOpen(false);
    setMoreMenuOpen(false);
    if (view === 'history') {
      setSelectedHistoryId(analysisId || null);
    }
    if (view === 'practice') {
      setPracticeInitialTab(subTab || 'bank');
    }
    if (view === 'analytics' && user?.emailVerified) {
      Promise.all([
        listUserKnowledgeProgress(user.uid),
        listUserQuizAttempts(user.uid),
      ])
        .then(([prog, att]) => {
          setKnowledgeProgress(prog);
          setQuizAttempts(att);
        })
        .catch(() => undefined);
    }
    if ((view === 'practice' || view === 'dashboard') && user?.emailVerified) {
      listPracticeItems(user.uid)
        .then((p) => setPracticeItems(p))
        .catch(() => undefined);
    }
    setActiveView(view);
  };

  if (!user) return null;

  // Email Verification Gate (matches Firestore Rules email_verified == true requirement)
  if (!user.emailVerified) {
    return (
      <div className="sc-auth-shell min-h-dvh flex items-center justify-center p-6">
        <GlassSurface className="max-w-md w-full rounded-2xl p-8 text-center space-y-4">
          <div className="mx-auto size-12 rounded-2xl bg-[#EAF2FF] dark:bg-[#2563EB]/15 border border-[#BFDBFE] dark:border-[#3B82F6]/30 flex items-center justify-center">
            <MailCheck className="w-6 h-6 text-[#2563EB] dark:text-[#60A5FA]" />
          </div>
          <h1 className="font-display text-[clamp(1.25rem,3.2vw,1.5rem)] font-bold text-[#172033] dark:text-[#E6EFFC]">
            Xác minh địa chỉ email của bạn
          </h1>
          <p className="text-xs sm:text-sm text-[#525E75] dark:text-[#94A3B8] leading-[1.6] prose-measure mx-auto">
            Tài khoản <strong className="text-[#172033] dark:text-[#E6EFFC]">{user.email}</strong> cần được xác minh email để bảo vệ dữ liệu học tập
            và tuân thủ quy tắc bảo mật hệ thống. Nếu đây là địa chỉ Gmail, bạn có thể bấm liên kết trong
            hộp thư hoặc đăng xuất rồi chọn <strong>Tiếp tục với Google</strong> để xác minh tự động.
          </p>
          {verificationMsg && (
            <p className="text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50/90 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl p-3">
              {verificationMsg}
            </p>
          )}
          <div className="flex flex-col gap-2.5 pt-2">
            <WaterRippleButton
              onClick={async () => {
                await user.reload();
                await refreshProfile(user);
                if (!user.emailVerified) {
                  setVerificationMsg('Email vẫn chưa được xác minh. Vui lòng bấm vào liên kết trong hộp thư.');
                }
              }}
            >
              Tôi đã xác minh — Kiểm tra lại
            </WaterRippleButton>
            <WaterRippleButton
              variant="secondary"
              onClick={async () => {
                await sendEmailVerification(user);
                setVerificationMsg('Đã gửi lại email xác minh. Vui lòng kiểm tra hộp thư hoặc thư rác.');
              }}
            >
              Gửi lại email xác minh
            </WaterRippleButton>
            <button
              type="button"
              onClick={logout}
              className="text-xs text-[#525E75] dark:text-[#94A3B8] hover:text-[#172033] dark:hover:text-[#E6EFFC] mt-1 cursor-pointer"
            >
              Đăng xuất
            </button>
          </div>
        </GlassSurface>
      </div>
    );
  }

  const navItems: Array<{
    id: AppView;
    label: string;
    shortLabel: string;
    hint: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    { id: 'dashboard', label: 'Tổng quan', shortLabel: 'Tổng quan', hint: 'Bảng điều khiển học tập', icon: LayoutDashboard },
    { id: 'upload', label: 'Kiểm định mới', shortLabel: 'Kiểm định', hint: 'Tải tài liệu tự học, PDF hoặc DOCX', icon: FilePlus2 },
    { id: 'exams', label: 'Trung tâm Đề kiểm tra', shortLabel: 'Đề kiểm tra', hint: 'Thi thử chuẩn GDPT 2018', icon: ClipboardCheck },
    { id: 'practice-exams', label: 'Đề ôn tập', shortLabel: 'Đề ôn tập', hint: 'Củng cố kiến thức theo chương', icon: BookOpen },
    { id: 'practice', label: 'Ngân hàng luyện tập', shortLabel: 'Luyện tập', hint: 'Ôn câu sai & Flashcard', icon: Repeat },
    { id: 'quiz', label: 'Bài trắc nghiệm', shortLabel: 'Trắc nghiệm', hint: 'Đề thích ứng & nâng cao', icon: HelpCircle },
    { id: 'leaderboard', label: 'Đua Top Khối & Trường', shortLabel: 'Đua Top', hint: 'Bảng xếp hạng theo khối', icon: Trophy },
    { id: 'squad', label: 'Phòng học nhóm', shortLabel: 'Phòng học nhóm', hint: 'Học chung & thi đấu cùng bạn bè', icon: Users },
    { id: 'analytics', label: 'Thống kê kiến thức đã học', shortLabel: 'Thống kê', hint: 'Bản đồ chương & tiến bộ', icon: BarChart3 },
    { id: 'history', label: 'Lịch sử phân tích', shortLabel: 'Lịch sử', hint: 'Xem lại bài đã chấm', icon: History },
    ...(isSuperAdmin
      ? [{ id: 'admin' as AppView, label: 'Quản trị hệ thống', shortLabel: 'Quản trị', hint: 'Model Router, đề thi & nguồn', icon: Shield }]
      : []),
  ];

  const nowIso = new Date().toISOString();
  const duePracticeCount = practiceItems.filter(
    (p) => !p.nextReviewAt || p.nextReviewAt <= nowIso
  ).length;

  const renderActiveWorkspaceView = () => (
    <React.Suspense
      fallback={
        <div className="py-12 flex flex-col items-center justify-center gap-3">
          <div className="w-56">
            <CalmProgressBar className="h-1 w-full" label="Đang tải không gian học tập" />
          </div>
          <div className="inline-flex items-center gap-2 text-xs font-medium text-[#525E75] dark:text-[#94A3B8]">
            <span>Đang mở không gian học tập</span>
            <CalmDots className="text-[#2563EB] dark:text-[#60A5FA]" />
          </div>
        </div>
      }
    >
      <TabContentFade activeKey={activeView}>
        {activeView === 'dashboard' && (
          <StudentDashboard
            analyses={analyses}
            practiceItems={practiceItems}
            loading={dataLoading}
            onNavigate={(view, id) => handleNavigate(view, id)}
          />
        )}

        {activeView === 'upload' && (
          <UploadWorkspace
            onAnalysisCompleted={(record, localFile) => {
              setAnalyses((prev) => [record, ...prev]);
              setActiveReport({ record, localFile });
              setActiveView('report');
            }}
          />
        )}

        {activeView === 'report' && activeReport && (
          <AnalysisReportView
            analysis={activeReport.record}
            allAnalyses={analyses}
            localFile={activeReport.localFile}
            onStartQuiz={(an) => {
              setQuizSourceAnalysis(an);
              setActiveView('quiz');
            }}
            onOpenFlashcards={() => handleNavigate('practice', undefined, 'flashcards')}
            onBack={() => handleNavigate('history')}
            onStartNewUpload={() => handleNavigate('upload')}
          />
        )}

        {activeView === 'exams' && (
          <ExamCenterView key="exam-center" onOpenLeaderboard={() => handleNavigate('leaderboard')} />
        )}

        {activeView === 'practice-exams' && (
          <ExamCenterView key="practice-center" mode="practice" onOpenLeaderboard={() => handleNavigate('leaderboard')} />
        )}

        {activeView === 'leaderboard' && (
          <LeaderboardView onOpenExams={() => handleNavigate('exams')} />
        )}

        {activeView === 'squad' && (
          <StudySquadView
            userDisplayName={profile?.displayName || user.displayName || user.email || undefined}
            userGrade={profile?.grade}
          />
        )}

        {activeView === 'quiz' && (
          <QuizWorkspace
            sourceAnalysis={quizSourceAnalysis}
            onOpenPracticeBank={() => handleNavigate('practice')}
          />
        )}

        {activeView === 'practice' && (
          <PracticeBankView
            items={practiceItems}
            onItemsChange={setPracticeItems}
            initialSubTab={practiceInitialTab}
          />
        )}

        {activeView === 'analytics' && (
          <LearningAnalyticsView
            progressList={knowledgeProgress}
            quizAttempts={quizAttempts}
            analyses={analyses}
            onJumpToPractice={() => handleNavigate('practice')}
            onStartUpload={() => handleNavigate('upload')}
          />
        )}

        {activeView === 'history' && (
          <HistoryView
            analyses={analyses}
            selectedAnalysisId={selectedHistoryId}
            hasMore={analysesHasMore}
            loadingMore={loadingMoreHistory}
            onSelectAnalysis={setSelectedHistoryId}
            onLoadMore={handleLoadMoreHistory}
            onDeleted={(id) => {
              setAnalyses((prev) => prev.filter((a) => a.analysisId !== id));
              if (selectedHistoryId === id) setSelectedHistoryId(null);
            }}
            onStartQuiz={(an) => {
              setQuizSourceAnalysis(an);
              setActiveView('quiz');
            }}
            onOpenFlashcards={() => handleNavigate('practice', undefined, 'flashcards')}
          />
        )}

        {activeView === 'admin' && <AdminControlCenter />}
      </TabContentFade>
    </React.Suspense>
  );

  const SIDEBAR_LABELS: Record<string, string> = {
    dashboard: 'Tổng quan',
    upload: 'Kiểm định',
    exams: 'Đề kiểm tra',
    'practice-exams': 'Đề ôn tập',
    practice: 'Luyện tập',
    quiz: 'Trắc nghiệm',
    squad: 'Phòng học nhóm',
    analytics: 'Thống kê',
    leaderboard: 'Xếp hạng',
    history: 'Lịch sử',
    admin: 'Admin',
  };
  const SIDEBAR_MAIN: AppView[] = ['dashboard', 'upload', 'exams', 'practice-exams', 'practice', 'quiz'];
  const SIDEBAR_EXTRA: AppView[] = ['squad', 'analytics', 'leaderboard', 'history', 'admin'];
  const sidebarMain = SIDEBAR_MAIN.map((id) => navItems.find((n) => n.id === id)).filter(
    (n): n is (typeof navItems)[number] => Boolean(n)
  );
  const sidebarExtra = SIDEBAR_EXTRA.map((id) => navItems.find((n) => n.id === id)).filter(
    (n): n is (typeof navItems)[number] => Boolean(n)
  );

  const renderSidebarItem = (item: (typeof navItems)[number], layoutKey: string) => {
    const Icon = item.icon;
    const active = activeView === item.id || (activeView === 'report' && item.id === 'upload');
    const showBadge = item.id === 'practice' && duePracticeCount > 0;
    return (
      <button
        key={item.id}
        type="button"
        aria-current={active ? 'page' : undefined}
        onClick={(e) => handleNavItemClick(e.currentTarget, item.id)}
        className={`nav-item relative w-full min-h-[42px] flex items-center justify-between gap-3 px-3 py-2 rounded-2xl text-[13px] text-left transition-colors duration-150 motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] dark:focus-visible:ring-cyan-300 ${
          active
            ? 'text-white font-semibold'
            : 'text-[#3D5578] dark:text-[#A9BCD6] hover:text-[#0F1F38] dark:hover:text-white hover:bg-[#E6F2FD] dark:hover:bg-cyan-300/10 font-medium'
        }`}
      >
        {active && (
          <motion.span
            layoutId={layoutKey}
            aria-hidden="true"
            transition={
              prefersReduced
                ? { duration: 0 }
                : { type: 'spring', stiffness: 520, damping: 38, mass: 0.65 }
            }
            className="absolute inset-0 rounded-2xl bg-gradient-to-r from-[#0284C7] to-[#38BDF8] shadow-[0_8px_18px_-8px_rgba(2,132,199,0.8)] dark:from-[#0891B2] dark:to-[#2563EB] dark:shadow-[0_0_18px_-4px_rgba(34,211,238,0.6)]"
          />
        )}
        <span className="relative z-10 flex items-center gap-3 min-w-0">
          <Icon className="w-4 h-4 shrink-0" />
          <span className="truncate">{SIDEBAR_LABELS[item.id] ?? item.shortLabel}</span>
        </span>
        {showBadge && (
          <span
            aria-label={`${duePracticeCount} câu cần ôn`}
            className="relative z-10 min-w-[20px] h-5 px-1.5 rounded-full bg-[#D97706] text-white text-[10px] font-bold tabular-nums inline-flex items-center justify-center shrink-0"
          >
            {duePracticeCount > 99 ? '99+' : duePracticeCount}
          </span>
        )}
      </button>
    );
  };

  const renderSidebarBody = (layoutKey: string) => (
    <div className="flex flex-col h-full">
      <p className="px-3 pb-1.5 text-[11px] font-semibold text-[#6B83A3] dark:text-[#7F96B8]">Học tập</p>
      <div className="space-y-1">{sidebarMain.map((i) => renderSidebarItem(i, layoutKey))}</div>
      <div className="my-3 h-px bg-[#DCE8F4] dark:bg-cyan-300/10" aria-hidden="true" />
      <p className="px-3 pb-1.5 text-[11px] font-semibold text-[#6B83A3] dark:text-[#7F96B8]">Mở rộng</p>
      <div className="space-y-1">{sidebarExtra.map((i) => renderSidebarItem(i, layoutKey))}</div>
      <div className="mt-auto pt-4">
        <button
          type="button"
          onClick={() => handleNavigate('upload')}
          className="group w-full text-left rounded-2xl px-3.5 py-3 bg-gradient-to-br from-[#0EA5E9] via-[#0284C7] to-[#0D9488] dark:from-[#0891B2] dark:via-[#0E6E9E] dark:to-[#1E3A8A] text-white shadow-[0_10px_22px_-10px_rgba(2,132,199,0.75)] dark:shadow-[0_0_24px_-6px_rgba(34,211,238,0.45)] flex items-center justify-between gap-2 cursor-pointer transition-transform duration-150 motion-reduce:transition-none hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] dark:focus-visible:ring-cyan-300"
        >
          <span
            className="min-w-0 leading-[1.2] font-bold"
            style={{ fontFamily: "'Dancing Script', cursive" }}
          >
            <span className="block text-[16px] whitespace-nowrap">Học thông minh</span>
            <span className="block text-[15px] whitespace-nowrap text-sky-100">Vươn tới tương lai</span>
          </span>
          <span
            aria-hidden="true"
            className="size-8 rounded-full bg-white/20 group-hover:bg-white/30 border border-white/30 flex items-center justify-center shrink-0 text-sm font-bold transition-colors"
          >
            →
          </span>
        </button>
      </div>
    </div>
  );

  const brandButton = (
    <button
      type="button"
      onClick={() => handleNavigate('dashboard')}
      className="inline-flex items-center gap-2.5 cursor-pointer text-left rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] dark:focus-visible:ring-sky-300"
    >
      <span
        aria-hidden="true"
        className="size-9 rounded-xl bg-gradient-to-br from-[#0EA5E9] to-[#0D9488] text-white flex items-center justify-center shrink-0 shadow-[0_6px_14px_-6px_rgba(2,132,199,0.8)]"
      >
        <svg viewBox="0 0 24 24" fill="none" className="size-[18px]" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
          <path d="m9 10 2 2 4-4" />
        </svg>
      </span>
      <span className="min-w-0">
        <span className="block font-display text-[15px] font-bold tracking-tight text-[#0F1F38] dark:text-[#EAF2FF] whitespace-nowrap">
          {BRAND_CONFIG.name}
        </span>
        <span className="block text-[10px] font-medium text-[#475B78] dark:text-[#A9BCD6] whitespace-nowrap">
          GDPT 2018 · 10 môn
        </span>
      </span>
    </button>
  );

  return (
    <div className="sc-auth-shell min-h-dvh flex flex-col lg:pl-60 bg-gradient-to-b from-[#EAF4FF] via-[#F5FAFF] to-[#EDF6FF] dark:from-[#051226] dark:via-[#051226] dark:to-[#051226]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:px-4 focus:py-2.5 focus:rounded-xl focus:bg-[#0284C7] focus:text-white focus:font-bold focus:text-xs focus:shadow-lg"
      >
        Chuyển đến nội dung chính
      </a>

      {/* Fixed left sidebar (desktop) */}
      <aside
        aria-label="Thanh điều hướng"
        className="hidden lg:flex fixed inset-y-0 left-0 z-40 w-60 flex-col gap-5 px-3.5 py-4 no-print bg-gradient-to-b from-white via-[#F7FBFF] to-[#ECF6FF] border-r border-[#D5E6F5] dark:from-[#07152C] dark:via-[#061328] dark:to-[#051226] dark:border-cyan-300/15"
      >
        <div className="px-1">{brandButton}</div>
        <nav aria-label="Điều hướng chính" className="flex-1 min-h-0 overflow-y-auto">
          {renderSidebarBody('sc-sidebar-active')}
        </nav>
      </aside>

      {/* Main canvas wrapper ensures Light sky gradient & Dark #051226 always take precedence */}
      <div className="flex-1 flex flex-col min-w-0 bg-gradient-to-b from-[#EAF4FF] via-[#F5FAFF] to-[#EDF6FF] dark:from-[#051226] dark:via-[#051226] dark:to-[#051226]">
        {/* Slim top bar */}
        <header className="sticky top-0 z-[45] no-print glass-nav bg-[#EAF4FF]/85 dark:bg-[#051226]/85 backdrop-blur-md border-b border-[#CFE3F5]/75 dark:border-cyan-300/15">
          <div className="w-full px-3.5 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 shrink-0 lg:hidden">
            <HamburgerButton
              buttonRef={hamburgerBtnRef}
              open={mobileMenuOpen}
              controlsId={mobileNavDrawerId}
              onToggle={() => setMobileMenuOpen((v) => !v)}
            />
            <span className="hidden sm:inline font-display text-[15px] font-bold tracking-tight text-[#0F1F38] dark:text-[#EAF2FF] whitespace-nowrap">
              {BRAND_CONFIG.name}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            aria-label="Tìm kiếm nhanh (Ctrl+K)"
            title="Tìm kiếm nhanh (Ctrl+K)"
            className="hidden sm:flex flex-1 min-w-0 items-center gap-2 h-10 w-full max-w-md px-4 rounded-full text-xs text-[#475B78] dark:text-[#A9BCD6] bg-white/90 dark:bg-[#0B1E3B]/85 hover:bg-white dark:hover:bg-cyan-300/10 border border-[#CFE3F5] dark:border-cyan-300/25 shadow-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] dark:focus-visible:ring-sky-300"
          >
            <Search className="size-3.5 shrink-0" />
            <span className="flex-1 text-left truncate">Tìm kiếm nhanh... (Ctrl + K)</span>
            <kbd className="hidden md:inline-flex px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-[#E6F2FD] dark:bg-cyan-300/10 text-[#0369A1] dark:text-cyan-200">Ctrl K</kbd>
          </button>

          <div className="flex items-center gap-2 shrink-0 ml-auto">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              aria-label="Tìm kiếm nhanh (Ctrl+K)"
              className="sm:hidden inline-flex items-center justify-center size-10 rounded-xl text-[#475B78] dark:text-[#A9BCD6] hover:bg-[#EEF4FA] dark:hover:bg-sky-400/10 cursor-pointer"
            >
              <Search className="size-4" />
            </button>
            <ThemeToggle />
            <AccountMenu showIdentityText />
          </div>
        </div>
      </header>

      <MaintenanceBanner config={systemStatus} />
      <SystemAnnouncementBanner announcement={visibleAnnouncement} onDismiss={dismissAnnouncement} />

      {/* Mobile & tablet drawer */}
      <NavigationDrawer
        id={mobileNavDrawerId}
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        triggerRef={hamburgerBtnRef}
        panelRef={navRef}
        ariaLabel="Điều hướng chính"
        footer={
          <div className="space-y-2.5">
            <div className="px-2">
              <p className="text-xs font-semibold text-[#0F1F38] dark:text-[#EAF2FF] truncate">
                {profile?.displayName || user.displayName || user.email}
              </p>
              <p className="text-[11px] text-[#475B78] dark:text-[#A9BCD6]">
                {isSuperAdmin ? 'Super Admin' : `Học sinh · Lớp ${profile?.grade || '10'}`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                logout();
              }}
              className="w-full min-h-[42px] flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-[#E11D48] dark:text-rose-400 bg-rose-50 dark:bg-rose-950/35 hover:bg-rose-100 dark:hover:bg-rose-950/55 border border-rose-200/70 dark:border-rose-900/60 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Đăng xuất</span>
            </button>
            <p className="px-2 pt-2 border-t border-[#DCE8F4] dark:border-sky-400/15 text-[11px] text-[#475B78] dark:text-[#A9BCD6]">
              Phát triển bởi <strong className="font-bold text-[#0F1F38] dark:text-[#EAF2FF]">{BRAND_CONFIG.authorName}</strong>
            </p>
          </div>
        }
      >
        <div className="px-1 pb-3">{brandButton}</div>
        {renderSidebarBody('sc-drawer-active')}
      </NavigationDrawer>

      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        navItems={navItems.map((n) => ({
          id: n.id,
          label: n.label,
          hint: n.hint,
          icon: n.icon,
        }))}
        analyses={analyses}
        onSelectNav={(id) => handleNavigate(id as AppView)}
        onSelectAnalysis={(analysisId) => handleNavigate('history', analysisId)}
      />

      <main id="main-content" tabIndex={-1} className="relative z-0 focus:outline-none flex-1 min-w-0 w-full mx-auto max-w-[1560px] px-4 sm:px-6 pt-6 sm:pt-8 pb-24 md:pb-12">
        {renderActiveWorkspaceView()}
      </main>
      </div>

      {/* Mobile Fixed Bottom Bar (< 768px) */}
      <MobileBottomNav
        activeId={activeView}
        duePracticeCount={duePracticeCount}
        onSelect={(id) => handleNavigate(id)}
      />
    </div>
  );
};
