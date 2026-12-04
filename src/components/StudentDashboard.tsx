import React, { useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  FileText,
  Repeat,
  Settings2,
  Trophy,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { SUBJECT_LABELS, type AnalysisRecord, type GradeLevel, type PracticeItem, type SubjectId } from '../core/types';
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
  'rounded-2xl bg-[#FFFFFF] border border-[#DCE8F4] dark:bg-[#0B1E3B]/85 dark:border-sky-400/25';
const CARD_LINK = `${CARD} text-left cursor-pointer transition-[transform,border-color] duration-150 hover:-translate-y-0.5 hover:border-[#0284C7]/50 dark:hover:border-sky-300/55`;
const FOCUS =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] focus-visible:ring-offset-2 dark:focus-visible:ring-sky-300 dark:focus-visible:ring-offset-[#061326]';
const INK = 'text-[#0F1F38] dark:text-[#EAF2FF]';
const MUTED = 'text-[#475B78] dark:text-[#A9BCD6]';

/** Điểm chính xác của một bài: ưu tiên accuracyScore, nếu null thì tính từ mệnh đề đúng. */
function getAnalysisScore(a: AnalysisRecord): number | null {
  if (typeof a.accuracyScore === 'number') return Math.round(a.accuracyScore);
  const total = a.claims?.length || 0;
  if (total === 0) return null;
  const correct = a.claims.filter((c) => c.evaluationStatus === 'CORRECT').length;
  return Math.round((correct / total) * 100);
}

const Sparkline: React.FC<{ values: number[] }> = ({ values }) => {
  if (values.length < 2) {
    return <div className="h-9 rounded-lg border border-dashed border-[#DCE8F4] dark:border-sky-400/20" aria-hidden="true" />;
  }
  const w = 120;
  const h = 36;
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1)) * w;
    const y = h - 3 - (Math.max(0, Math.min(100, v)) / 100) * (h - 6);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-9 text-[#0284C7] dark:text-sky-300" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={pts.join(' ')} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
};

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
  const [heroImgFailed, setHeroImgFailed] = useState(false);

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

  const studentName = profile?.displayName || user?.displayName || 'Học sinh';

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
    'w-full px-3.5 py-2.5 rounded-xl text-sm bg-[#F4F8FC] dark:bg-[#061326] border border-[#DCE8F4] dark:border-sky-400/25 text-[#0F1F38] dark:text-[#EAF2FF] ' +
    FOCUS;

  const recent = analyses.slice(0, 5);

  return (
    <div className={`space-y-5 ${INK}`}>
      {/* Tầng 1 — Hero */}
      <section
        aria-labelledby="dash-greeting"
        className="relative overflow-hidden rounded-2xl min-h-[190px] max-h-[210px] bg-[#0A2342] dark:bg-[#0B1E3B] border border-[#0A2342] dark:border-sky-400/25"
      >
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-br from-[#0A2342] via-[#0B3B63] to-[#0D9488]/80"
        />
        {!heroImgFailed && (
          <img
            src="/assets/hero/dashboard-robot.png"
            alt=""
            onError={() => setHeroImgFailed(true)}
            className="absolute right-0 top-0 h-full w-2/3 object-cover object-right opacity-90"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#0A2342] via-[#0A2342]/85 to-transparent"
        />
        <div className="relative z-10 flex h-full min-h-[190px] items-center justify-between gap-6 p-6 sm:p-8">
          <div className="min-w-0 max-w-xl">
            <div className="flex items-start gap-3">
              <h1
                id="dash-greeting"
                className="font-display text-[clamp(1.4rem,3.2vw,2rem)] font-bold leading-[1.15] text-white"
              >
                Xin chào, {studentName}
              </h1>
              <button
                type="button"
                onClick={openProfileEditor}
                aria-expanded={editingProfile}
                className={`mt-0.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium text-sky-100 border border-white/25 hover:bg-white/10 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${FOCUS}`}
              >
                <Settings2 className="w-3.5 h-3.5" aria-hidden="true" />
                Hồ sơ học tập
              </button>
            </div>
            <p className="mt-2 text-sm leading-[1.55] text-sky-100/90">
              Tải tài liệu tự học để đối chiếu với sách giáo khoa, rồi ôn lại đúng chỗ còn yếu.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('upload')}
                className={`inline-flex items-center gap-2 min-h-[42px] px-5 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-sm font-semibold cursor-pointer transition-colors ${FOCUS}`}
              >
                Kiểm định nội dung mới
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('exams')}
                className={`inline-flex items-center min-h-[42px] px-5 rounded-xl border border-white/35 text-white hover:bg-white/10 text-sm font-semibold cursor-pointer transition-colors ${FOCUS}`}
              >
                Luyện đề 2025
              </button>
            </div>
          </div>
          <p
            className="hidden md:block shrink-0 text-right text-[clamp(1.4rem,2.6vw,2rem)] leading-tight text-white/95"
            style={{ fontFamily: "'Dancing Script', cursive" }}
          >
            Học thông minh
            <br />
            Vươn tới tương lai
          </p>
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
                          : 'border border-[#DCE8F4] dark:border-sky-400/25 hover:bg-[#F4F8FC] dark:hover:bg-sky-400/10'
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

      {/* Tầng 2 — Không gian học tập của tôi */}
      <section aria-labelledby="dash-space" className="space-y-3">
        <h2 id="dash-space" className={`font-display text-lg font-bold ${INK}`}>
          Không gian học tập của tôi
        </h2>
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-12 gap-4" aria-busy="true">
            {['xl:col-span-3', 'xl:col-span-3', 'xl:col-span-2', 'xl:col-span-4'].map((c, i) => (
              <div key={i} className={`${CARD} h-36 animate-pulse ${c}`} />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-12 gap-4">
            {/* 1. Tài liệu kiểm định */}
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className={`${CARD_LINK} xl:col-span-3 p-5 flex flex-col justify-between gap-3 ${FOCUS}`}
            >
              <div className="flex items-start justify-between gap-2">
                <p className={`text-xs font-semibold ${MUTED}`}>Tài liệu kiểm định</p>
                <FileCheck2 className="w-5 h-5 text-[#0284C7] dark:text-sky-300 shrink-0" aria-hidden="true" />
              </div>
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className="font-display text-3xl font-bold tabular-nums leading-none">{completed.length}</p>
                  <p className={`text-xs mt-1.5 tabular-nums ${MUTED}`}>
                    {avgAccuracy === null ? 'Chưa có bài hoàn tất' : `Chính xác TB ${avgAccuracy}%`}
                  </p>
                </div>
                <div className="w-24 shrink-0">
                  <Sparkline values={sparkValues} />
                </div>
              </div>
            </button>

            {/* 2. Đề kiểm tra GDPT 2018 */}
            <button
              type="button"
              onClick={() => onNavigate('exams')}
              className={`${CARD_LINK} xl:col-span-3 p-5 flex flex-col justify-between gap-3 ${FOCUS}`}
            >
              <div className="flex items-start justify-between gap-2">
                <p className={`text-xs font-semibold ${MUTED}`}>Đề kiểm tra GDPT 2018</p>
                <ClipboardCheck className="w-5 h-5 text-[#0D9488] dark:text-teal-300 shrink-0" aria-hidden="true" />
              </div>
              <div>
                <p className="text-sm font-semibold leading-[1.4]">ABCD · Đúng/Sai · Trả lời ngắn</p>
                <div className="mt-3 h-1.5 rounded-full bg-[#E3EEF8] dark:bg-sky-400/15 overflow-hidden" aria-hidden="true">
                  <div className="h-full w-2/3 rounded-full bg-[#0D9488] dark:bg-teal-300" />
                </div>
                <p className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#0369A1] dark:text-sky-300">
                  Vào trung tâm đề
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </p>
              </div>
            </button>

            {/* 3. Sổ tay Lỗi sai */}
            <button
              type="button"
              onClick={() => onNavigate('practice')}
              className={`${CARD_LINK} xl:col-span-2 p-5 flex flex-col justify-between gap-3 ${FOCUS} ${
                dueTodayCount === 0 ? '' : 'border-[#D97706]/50 dark:border-amber-400/40'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <p className={`text-xs font-semibold ${MUTED}`}>Sổ tay Lỗi sai (SM-2)</p>
                {dueTodayCount === 0 ? (
                  <CheckCircle2 className="w-5 h-5 text-[#0D9488] dark:text-teal-300 shrink-0" aria-hidden="true" />
                ) : (
                  <Repeat className="w-5 h-5 text-[#D97706] dark:text-amber-300 shrink-0" aria-hidden="true" />
                )}
              </div>
              <div>
                <p
                  className={`font-display text-3xl font-bold tabular-nums leading-none ${
                    dueTodayCount === 0 ? 'text-[#0F766E] dark:text-teal-300' : 'text-[#B45309] dark:text-amber-300'
                  }`}
                >
                  {dueTodayCount}
                  <span className={`text-base font-semibold ${MUTED}`}> / {practiceItems.length}</span>
                </p>
                <p className={`text-xs mt-1.5 ${MUTED}`}>
                  {dueTodayCount === 0 ? 'Đã ôn xong hôm nay' : 'câu đến hạn'} ·{' '}
                  <span className="tabular-nums">1-3-7d</span>
                </p>
              </div>
            </button>

            {/* 4. Tải tài liệu tự học */}
            <button
              type="button"
              onClick={() => onNavigate('upload')}
              className={`xl:col-span-4 sm:col-span-2 xl:col-start-auto p-5 flex flex-col justify-between gap-3 rounded-2xl text-left cursor-pointer text-white bg-gradient-to-br from-[#0369A1] to-[#0A2342] border border-[#0284C7]/60 dark:border-sky-300/40 transition-transform duration-150 hover:-translate-y-0.5 ${FOCUS}`}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-semibold text-sky-100">Tải tài liệu tự học (PDF / DOCX / Ảnh)</p>
                <Upload className="w-5 h-5 text-sky-100 shrink-0" aria-hidden="true" />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {['PDF', 'DOCX', 'Ảnh'].map((f) => (
                  <span key={f} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/15 text-[11px] font-semibold">
                    <FileText className="w-3 h-3" aria-hidden="true" />
                    {f}
                  </span>
                ))}
              </div>
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                Tải tài liệu ngay
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </span>
            </button>
          </div>
        )}
      </section>

      {/* Tầng 3 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section aria-labelledby="dash-recent" className={`${CARD} lg:col-span-7 p-5 sm:p-6`}>
          <div className="flex items-center justify-between gap-3 mb-3">
            <h2 id="dash-recent" className={`font-display text-lg font-bold ${INK}`}>
              Phân tích gần đây
            </h2>
            {analyses.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className={`inline-flex items-center gap-1 text-xs font-medium text-[#0369A1] dark:text-sky-300 hover:underline cursor-pointer rounded ${FOCUS}`}
              >
                Xem toàn bộ lịch sử
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {loading ? (
            <div className="space-y-3" aria-busy="true">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-14 rounded-xl bg-[#EEF4FA] dark:bg-sky-400/10 animate-pulse" />
              ))}
            </div>
          ) : recent.length === 0 ? (
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 rounded-xl border border-dashed border-[#DCE8F4] dark:border-sky-400/25 p-5">
              <BookOpen className="w-6 h-6 text-[#0284C7] dark:text-sky-300 shrink-0" aria-hidden="true" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold">Chưa có bài phân tích nào</p>
                <p className={`text-xs mt-1 leading-[1.6] ${MUTED}`}>
                  Tải tài liệu tự học đầu tiên để nhận kết quả đối chiếu với sách giáo khoa.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('upload')}
                className={`inline-flex items-center justify-center gap-2 min-h-[42px] px-5 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-sm font-semibold cursor-pointer shrink-0 ${FOCUS}`}
              >
                <Upload className="w-4 h-4" aria-hidden="true" />
                Tải tài liệu đầu tiên
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-[#E3EEF8] dark:divide-sky-400/15">
              {recent.map((item) => {
                const pct = getAnalysisScore(item);
                return (
                  <li key={item.analysisId}>
                    <button
                      type="button"
                      onClick={() => onNavigate('history', item.analysisId)}
                      className={`w-full py-3 px-3 text-left flex items-center justify-between gap-4 rounded-xl hover:bg-[#F4F8FC] dark:hover:bg-sky-400/10 transition-colors cursor-pointer ${FOCUS}`}
                    >
                      <div className="min-w-0">
                        <p className={`text-sm font-semibold truncate ${INK}`}>{item.documentTitle}</p>
                        <p className={`text-xs mt-0.5 tabular-nums ${MUTED}`}>
                          {SUBJECT_LABELS[item.subject]} · {new Date(item.createdAt).toLocaleDateString('vi-VN')}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 tabular-nums text-sm font-bold px-3 py-1 rounded-full ${
                          pct === null
                            ? 'bg-[#EEF4FA] dark:bg-sky-400/10 text-[#475B78] dark:text-[#A9BCD6]'
                            : pct >= 80
                              ? 'bg-[#CCFBF1] dark:bg-teal-400/15 text-[#0F766E] dark:text-teal-300'
                              : 'bg-[#FEF3C7] dark:bg-amber-400/15 text-[#92400E] dark:text-amber-300'
                        }`}
                      >
                        {pct === null ? '–' : `${pct}%`}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section aria-labelledby="dash-shortcuts" className="lg:col-span-5 flex flex-col gap-3">
          <h2 id="dash-shortcuts" className="sr-only">
            Lối tắt và xếp hạng
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('leaderboard')}
            className={`${CARD_LINK} flex-1 p-5 flex items-center gap-4 ${FOCUS}`}
          >
            <span className="size-11 rounded-xl bg-[#FEF3C7] dark:bg-amber-400/15 flex items-center justify-center shrink-0">
              <Trophy className="w-5 h-5 text-[#D97706] dark:text-amber-300" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className={`block text-sm font-semibold ${INK}`}>Đua Top Khối &amp; Trường</span>
              <span className={`block text-xs mt-0.5 ${MUTED}`}>Xem thứ hạng của bạn theo khối và toàn trường</span>
            </span>
            <ArrowRight className="w-4 h-4 text-[#0369A1] dark:text-sky-300 shrink-0" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('analytics')}
            className={`${CARD_LINK} flex-1 p-5 flex items-center gap-4 ${FOCUS}`}
          >
            <span className="size-11 rounded-xl bg-[#CCFBF1] dark:bg-teal-400/15 flex items-center justify-center shrink-0">
              <BarChart3 className="w-5 h-5 text-[#0D9488] dark:text-teal-300" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className={`block text-sm font-semibold ${INK}`}>Thống kê kiến thức đã học</span>
              <span className={`block text-xs mt-0.5 ${MUTED}`}>Bản đồ chương và tiến bộ theo thời gian</span>
            </span>
            <ArrowRight className="w-4 h-4 text-[#0369A1] dark:text-sky-300 shrink-0" aria-hidden="true" />
          </button>
        </section>
      </div>
    </div>
  );
};
