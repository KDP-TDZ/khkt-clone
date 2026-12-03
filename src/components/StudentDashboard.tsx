import React, { useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  FileCheck2,
  Repeat,
  Settings2,
  Trophy,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { SUBJECT_LABELS, type AnalysisRecord, type GradeLevel, type PracticeItem, type SubjectId } from '../core/types';
import { updateUserPreferences } from '../services/firestoreService';
import { useIsMobileViewport } from '../hooks/useIsMobileViewport';
import { ScoreRing } from './LiquidGlass/ScoreRing';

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
  'rounded-3xl bg-[#FFFFFF] dark:bg-[#1C1B19] border border-[#E2ECF4] dark:border-white/10';
const FOCUS =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#141413]';
const INK = 'text-[#16243E] dark:text-[#F2F0EB]';
const MUTED = 'text-[#475B78] dark:text-[#B9B5AC]';

export const StudentDashboard: React.FC<StudentDashboardProps> = ({
  analyses,
  practiceItems,
  loading,
  onNavigate,
}) => {
  const { user, profile, refreshProfile } = useAuth();
  const isMobile = useIsMobileViewport();
  const [editingProfile, setEditingProfile] = useState(false);
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [grade, setGrade] = useState<GradeLevel>(profile?.grade || '10');
  const [preferredSubjects, setPreferredSubjects] = useState<SubjectId[]>(
    profile?.preferredSubjects || ['toan', 'hoa_hoc']
  );
  const [savingProfile, setSavingProfile] = useState(false);

  const completed = analyses.filter((a) => a.analysisStatus === 'completed');
  const compValues = completed.map((a) => a.completenessScore).filter((v): v is number => typeof v === 'number');

  const totalVerifiedClaims = completed.reduce((sum, a) => sum + (a.claims?.length || 0), 0);
  const totalCorrectClaims = completed.reduce(
    (sum, a) => sum + (a.claims?.filter((c) => c.evaluationStatus === 'CORRECT').length || 0),
    0
  );
  const avgCompleteness =
    compValues.length > 0 ? Math.round((compValues.reduce((s, v) => s + v, 0) / compValues.length) * 10) / 10 : null;
  const coveredSubjects = new Set(completed.map((a) => a.subject)).size;

  const nowIso = new Date().toISOString();
  const dueTodayCount = practiceItems.filter((p) => !p.nextReviewAt || p.nextReviewAt <= nowIso).length;

  const studentName = profile?.displayName || user?.displayName || 'Học sinh';
  const subjectsText =
    (profile?.preferredSubjects || [])
      .map((s) => SUBJECT_LABELS[s])
      .filter(Boolean)
      .join(', ') || 'Chưa chọn môn quan tâm';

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
    'w-full px-3.5 py-2.5 rounded-xl text-sm bg-[#FCFDFE] dark:bg-[#141413] border border-[#E2ECF4] dark:border-white/10 text-[#16243E] dark:text-[#F2F0EB] ' +
    FOCUS;

  return (
    <div className="space-y-4 sm:space-y-5 text-[#16243E] dark:text-[#F2F0EB]">
      {/* Row 1: primary action + today's review */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
        <section
          aria-labelledby="dash-greeting"
          className={`${CARD} lg:col-span-8 p-6 sm:p-8 flex flex-col justify-between gap-8`}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h1
                id="dash-greeting"
                className={`font-display text-[clamp(1.5rem,3.6vw,2.25rem)] font-bold leading-[1.15] ${INK}`}
              >
                Xin chào, {studentName}
              </h1>
              <p className={`mt-2 text-sm leading-[1.6] ${MUTED}`}>
                Lớp {profile?.grade || '10'} · {subjectsText}
              </p>
            </div>
            <button
              type="button"
              onClick={openProfileEditor}
              aria-expanded={editingProfile}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border border-[#E2ECF4] dark:border-white/10 hover:bg-[#F1F7FB] dark:hover:bg-white/5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${FOCUS}`}
            >
              <Settings2 className="w-3.5 h-3.5 text-[#0284C7] dark:text-sky-400" aria-hidden="true" />
              Hồ sơ học tập
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('upload')}
              className={`inline-flex items-center gap-2 min-h-[46px] px-6 rounded-2xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-sm font-semibold cursor-pointer transition-colors ${FOCUS}`}
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              Kiểm định nội dung mới
            </button>
            <button
              type="button"
              onClick={() => onNavigate('exams')}
              className={`inline-flex items-center gap-2 min-h-[46px] px-6 rounded-2xl border border-[#0284C7]/40 text-[#0369A1] dark:text-sky-300 hover:bg-[#F0F9FF] dark:hover:bg-sky-400/10 text-sm font-semibold cursor-pointer transition-colors ${FOCUS}`}
            >
              Luyện đề thi 2025
            </button>
          </div>
        </section>

        <section
          aria-labelledby="dash-review"
          className="lg:col-span-4 rounded-3xl p-6 sm:p-8 flex flex-col justify-between gap-6 bg-[#FFFBEB] dark:bg-[#1C1B19] border border-[#F59E0B]/40 dark:border-[#F59E0B]/30"
        >
          <div>
            <h2 id="dash-review" className={`text-sm font-semibold ${INK}`}>
              Ôn tập hôm nay
            </h2>
            <p className="mt-3 font-display text-6xl font-bold tabular-nums leading-none text-[#B45309] dark:text-[#FBBF24]">
              {loading ? '–' : dueTodayCount}
            </p>
            <p className={`mt-2 text-sm leading-[1.5] ${MUTED}`}>
              {dueTodayCount > 0 ? 'câu đã đến hạn ôn' : 'Bạn đã ôn xong, chưa có câu nào đến hạn.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('practice')}
            className={`inline-flex items-center justify-center gap-2 min-h-[46px] px-6 rounded-2xl bg-[#F59E0B] hover:bg-[#D97706] text-[#2A1A00] text-sm font-semibold cursor-pointer transition-colors ${FOCUS}`}
          >
            <Repeat className="w-4 h-4" aria-hidden="true" />
            Ôn tập ngay
          </button>
        </section>
      </div>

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
                          : 'border border-[#E2ECF4] dark:border-white/10 hover:bg-[#F1F7FB] dark:hover:bg-white/5'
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

      {/* Row 2: KPIs */}
      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5" aria-busy="true">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className={`${CARD} h-32 animate-pulse`} />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
          <div className={`${CARD} p-5`}>
            <ScoreRing
              label="Điểm chính xác trung bình"
              value={avgCompleteness}
              subtitle={
                compValues.length > 0
                  ? `Từ ${compValues.length} bài đã hoàn tất`
                  : 'Chưa có bài hoàn tất'
              }
              color="sky"
              size={isMobile ? 56 : 68}
            />
          </div>

          <div className={`${CARD} p-5 flex flex-col justify-between gap-3`}>
            <div className="flex items-start justify-between gap-2">
              <p className={`text-xs font-medium ${MUTED}`}>Tài liệu đã kiểm định</p>
              <FileCheck2 className="w-5 h-5 text-[#0284C7] dark:text-sky-400 shrink-0" aria-hidden="true" />
            </div>
            <div>
              <p className="font-display text-3xl font-bold tabular-nums">{analyses.length}</p>
              <p className={`text-xs mt-1 ${MUTED}`}>{completed.length} bài đã hoàn tất</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('analytics')}
            className={`${CARD} p-5 flex flex-col justify-between gap-3 text-left cursor-pointer hover:border-[#0D9488]/60 transition-colors ${FOCUS}`}
          >
            <div className="flex items-start justify-between gap-2">
              <p className={`text-xs font-medium ${MUTED}`}>Tiến độ chuyên đề</p>
              <BarChart3 className="w-5 h-5 text-[#0D9488] dark:text-teal-400 shrink-0" aria-hidden="true" />
            </div>
            <div>
              <p className="font-display text-3xl font-bold tabular-nums">
                {totalVerifiedClaims > 0 ? Math.round((totalCorrectClaims / totalVerifiedClaims) * 100) : 0}%
              </p>
              <p className={`text-xs mt-1 ${MUTED}`}>
                {totalCorrectClaims}/{totalVerifiedClaims} mệnh đề đúng · {coveredSubjects} môn
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('leaderboard')}
            className={`${CARD} p-5 flex flex-col justify-between gap-3 text-left cursor-pointer hover:border-[#F59E0B]/60 transition-colors ${FOCUS}`}
          >
            <div className="flex items-start justify-between gap-2">
              <p className={`text-xs font-medium ${MUTED}`}>Bảng xếp hạng</p>
              <Trophy className="w-5 h-5 text-[#F59E0B] shrink-0" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-semibold leading-[1.4]">Xem thứ hạng của bạn theo khối và toàn trường</p>
              <p className="inline-flex items-center gap-1 text-xs mt-1 text-[#0369A1] dark:text-sky-300 font-medium">
                Mở bảng xếp hạng
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </p>
            </div>
          </button>
        </div>
      )}

      {/* Row 3: recent analyses */}
      <section aria-labelledby="dash-recent" className={`${CARD} p-5 sm:p-7`}>
        <div className="flex items-center justify-between gap-3 mb-4">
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
              <div key={i} className="h-14 rounded-2xl bg-[#F1F7FB] dark:bg-white/5 animate-pulse" />
            ))}
          </div>
        ) : analyses.length === 0 ? (
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 rounded-2xl border border-dashed border-[#E2ECF4] dark:border-white/15 p-6">
            <BookOpen className="w-7 h-7 text-[#0284C7] dark:text-sky-400 shrink-0" aria-hidden="true" />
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
          <ul className="divide-y divide-[#E2ECF4] dark:divide-white/10">
            {analyses.slice(0, 5).map((item) => {
              const total = item.claims?.length || 0;
              const correct = item.claims?.filter((c) => c.evaluationStatus === 'CORRECT').length || 0;
              const pct = total > 0 ? Math.round((correct / total) * 100) : null;
              return (
                <li key={item.analysisId}>
                  <button
                    type="button"
                    onClick={() => onNavigate('history', item.analysisId)}
                    className={`w-full py-3.5 px-3 text-left flex items-center justify-between gap-4 rounded-2xl hover:bg-[#F1F7FB] dark:hover:bg-white/5 transition-colors cursor-pointer ${FOCUS}`}
                  >
                    <div className="min-w-0">
                      <p className={`text-sm font-semibold truncate ${INK}`}>{item.documentTitle}</p>
                      <p className={`text-xs mt-0.5 ${MUTED}`}>
                        {SUBJECT_LABELS[item.subject]} · {new Date(item.createdAt).toLocaleDateString('vi-VN')}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 tabular-nums text-sm font-bold px-3 py-1 rounded-full ${
                        pct === null
                          ? 'bg-[#F1F7FB] dark:bg-white/5 text-[#475B78] dark:text-[#B9B5AC]'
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
    </div>
  );
};
