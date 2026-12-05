import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  Flame,
  Heart,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  MessageSquare,
  Pause,
  Play,
  Plus,
  Send,
  Shield,
  ShieldAlert,
  Sparkles,
  Swords,
  Trophy,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  SUBJECT_LABELS,
  type ExamDocument,
  type ExamQuestion,
  type GradeLevel,
  type SubjectId,
} from '../core/types';
import { listExams } from '../services/firestoreService';
import { MathText } from './MathText';

export type SquadActivityType =
  | 'verifying_doc'
  | 'taking_quiz'
  | 'reviewing_mistakes'
  | 'idle';

export interface MuteRecord {
  reason: string;
  mutedBy: string;
  mutedAt: string;
}

export interface SquadMember {
  id: string;
  name: string;
  avatar: string;
  gradClass: string;
  grade: GradeLevel;
  activity: SquadActivityType;
  subject: SubjectId;
  seconds: number;
  cheers: number;
  isMe?: boolean;
  muteInfo?: MuteRecord | null;
}

interface FeedEntry {
  id: string;
  time: string;
  text: string;
  tone?: 'normal' | 'warning';
}

interface StudyRoom {
  code: string;
  title: string;
  description: string;
  createdBy: string;
  createdAt: string;
  members: SquadMember[];
  feed: FeedEntry[];
}

export interface StudySquadViewProps {
  userDisplayName?: string;
  userGrade?: GradeLevel;
  syncedActivity?: SquadActivityType;
  syncedSubject?: SubjectId;
  onSaveWrongQuestions?: (
    items: Array<{ subjectLabel: string; prompt: string; explanation: string }>
  ) => void;
}

interface RealDuelQuestion {
  id: string;
  examTitle: string;
  grade: GradeLevel;
  subjectLabel: string;
  levelLabel: string;
  prompt: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  sourceReference: string;
}

interface DuelState {
  open: boolean;
  mode: 'solo_1v1' | 'team_3v3';
  opponent: SquadMember | null;
  leftNames: string[];
  rightNames: string[];
  isCrossGrade: boolean;
  questions: RealDuelQuestion[];
  qIndex: number;
  leftScore: number;
  rightScore: number;
  myCorrect: number;
  wrongList: RealDuelQuestion[];
  selectedOption: number | null;
  lastFeedback: { isRight: boolean; text: string } | null;
  finished: boolean;
  savedMistakesThisMatch: boolean;
}

const OPTION_DARK_CLS =
  'bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100';

const ACTIVITY_META: Record<
  SquadActivityType,
  { label: string; ring: string; dot: string; bar: string }
> = {
  verifying_doc: {
    label: 'Kiểm định tài liệu SGK',
    ring: 'ring-sky-400 dark:ring-sky-500',
    dot: 'bg-sky-400',
    bar: 'from-sky-300 to-sky-500',
  },
  taking_quiz: {
    label: 'Làm đề trắc nghiệm',
    ring: 'ring-violet-400 dark:ring-violet-500',
    dot: 'bg-violet-400',
    bar: 'from-violet-300 to-indigo-500',
  },
  reviewing_mistakes: {
    label: 'Ôn Sổ tay Lỗi sai',
    ring: 'ring-amber-400 dark:ring-amber-500',
    dot: 'bg-amber-400',
    bar: 'from-amber-300 to-orange-400',
  },
  idle: {
    label: 'Nghỉ ngắn',
    ring: 'ring-slate-300 dark:ring-slate-600',
    dot: 'bg-slate-400',
    bar: 'from-slate-300 to-slate-400',
  },
};

const GRADE_STYLE: Record<GradeLevel, { badge: string; seat: string }> = {
  '10': {
    badge:
      'bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
    seat: 'bg-emerald-400 border-emerald-300 dark:bg-emerald-500 dark:border-emerald-400',
  },
  '11': {
    badge:
      'bg-sky-100 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
    seat: 'bg-sky-400 border-sky-300 dark:bg-sky-500 dark:border-sky-400',
  },
  '12': {
    badge:
      'bg-fuchsia-100 text-fuchsia-700 border-fuchsia-200 dark:bg-fuchsia-950/50 dark:text-fuchsia-300 dark:border-fuchsia-800',
    seat: 'bg-fuchsia-400 border-fuchsia-300 dark:bg-fuchsia-500 dark:border-fuchsia-400',
  },
};

const SELECTABLE_SUBJECTS: SubjectId[] = [
  'toan',
  'vat_ly',
  'hoa_hoc',
  'sinh_hoc',
  'ngu_van',
  'lich_su',
  'dia_ly',
  'tieng_anh',
  'tin_hoc',
  'gdkt_pl',
];

const COGNITIVE_LABELS: Record<string, string> = {
  nhan_biet: 'Nhận biết',
  thong_hieu: 'Thông hiểu',
  van_dung: 'Vận dụng',
  van_dung_cao: 'Vận dụng cao',
};

const QUICK_MUTE_REASONS = [
  'Spam khung chat liên tục',
  'Ngôn từ chưa phù hợp môi trường học đường',
  'Gây mất tập trung cho thành viên khác',
  'Gửi nội dung ngoài chủ đề ôn tập',
];

const DEMO_TEST_BOTS: SquadMember[] = [
  {
    id: 'demo_2',
    name: 'Bạn mẫu 1 (Test)',
    avatar: 'B1',
    gradClass: 'from-violet-400 to-purple-400',
    grade: '10',
    activity: 'taking_quiz',
    subject: 'hoa_hoc',
    seconds: 620,
    cheers: 0,
  },
  {
    id: 'demo_3',
    name: 'Bạn mẫu 2 (Test)',
    avatar: 'B2',
    gradClass: 'from-pink-300 to-rose-400',
    grade: '11',
    activity: 'verifying_doc',
    subject: 'toan',
    seconds: 810,
    cheers: 0,
  },
  {
    id: 'demo_4',
    name: 'Bạn mẫu 3 (Test)',
    avatar: 'B3',
    gradClass: 'from-emerald-300 to-teal-400',
    grade: '10',
    activity: 'reviewing_mistakes',
    subject: 'vat_ly',
    seconds: 440,
    cheers: 0,
  },
  {
    id: 'demo_5',
    name: 'Bạn mẫu 4 (Test)',
    avatar: 'B4',
    gradClass: 'from-cyan-300 to-sky-400',
    grade: '12',
    activity: 'verifying_doc',
    subject: 'ngu_van',
    seconds: 960,
    cheers: 0,
  },
  {
    id: 'demo_6',
    name: 'Bạn mẫu 5 (Test)',
    avatar: 'B5',
    gradClass: 'from-amber-300 to-orange-400',
    grade: '12',
    activity: 'taking_quiz',
    subject: 'sinh_hoc',
    seconds: 530,
    cheers: 0,
  },
];

function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

function getTimeLabel(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'HS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'SC-';
  for (let i = 0; i < 4; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function mapAnswerLetterToIndex(letter?: string): number {
  const norm = (letter || '').trim().toUpperCase();
  if (norm === 'A') return 0;
  if (norm === 'B') return 1;
  if (norm === 'C') return 2;
  if (norm === 'D') return 3;
  return -1;
}

function pickRealQuestionsFromExamBank(
  exams: ExamDocument[],
  grade: GradeLevel,
  subject: SubjectId | 'all',
  desiredCount = 5
): RealDuelQuestion[] {
  const extractFromExams = (subset: ExamDocument[]): RealDuelQuestion[] => {
    const pool: RealDuelQuestion[] = [];
    for (const exam of subset) {
      if (!Array.isArray(exam.questions)) continue;
      for (const q of exam.questions as ExamQuestion[]) {
        const ansIdx = mapAnswerLetterToIndex(q.correctAnswer);
        if (
          ansIdx < 0 ||
          !q.questionText?.trim() ||
          !q.optionA?.trim() ||
          !q.optionB?.trim() ||
          !q.optionC?.trim() ||
          !q.optionD?.trim()
        ) {
          continue;
        }
        pool.push({
          id: `${exam.examId}_${q.questionId}`,
          examTitle: exam.title || 'Đề trong kho StudyCheck',
          grade: exam.grade,
          subjectLabel: `${SUBJECT_LABELS[exam.subject] || exam.subject} ${exam.grade}`,
          levelLabel: COGNITIVE_LABELS[q.cognitiveLevel] || 'Tổng hợp',
          prompt: q.questionText.trim(),
          options: [
            q.optionA.trim(),
            q.optionB.trim(),
            q.optionC.trim(),
            q.optionD.trim(),
          ],
          correctIndex: ansIdx,
          explanation:
            q.explanation?.trim() || 'Đối chiếu đáp án chuẩn theo SGK GDPT 2018.',
          sourceReference: q.sourceReference?.trim() || exam.textbookSeries || 'GDPT 2018',
        });
      }
    }
    return pool;
  };

  let candidates =
    subject === 'all'
      ? extractFromExams(exams.filter((e) => e.grade === grade))
      : extractFromExams(exams.filter((e) => e.grade === grade && e.subject === subject));

  if (candidates.length < desiredCount && subject !== 'all') {
    const sameGradeAll = extractFromExams(exams.filter((e) => e.grade === grade));
    const existingIds = new Set(candidates.map((c) => c.id));
    for (const item of sameGradeAll) {
      if (!existingIds.has(item.id)) candidates.push(item);
    }
  }

  if (candidates.length < desiredCount) {
    const allPool = extractFromExams(exams);
    const existingIds = new Set(candidates.map((c) => c.id));
    for (const item of allPool) {
      if (!existingIds.has(item.id)) candidates.push(item);
    }
  }

  if (candidates.length === 0) return [];

  const nb = shuffleArray(candidates.filter((c) => c.levelLabel === 'Nhận biết'));
  const th = shuffleArray(candidates.filter((c) => c.levelLabel === 'Thông hiểu'));
  const vd = shuffleArray(
    candidates.filter(
      (c) => c.levelLabel === 'Vận dụng' || c.levelLabel === 'Vận dụng cao'
    )
  );
  const rest = shuffleArray(candidates);

  const chosen: RealDuelQuestion[] = [];
  const used = new Set<string>();
  const addItems = (list: RealDuelQuestion[], maxAdd: number) => {
    let added = 0;
    for (const item of list) {
      if (added >= maxAdd || chosen.length >= desiredCount) break;
      if (used.has(item.id)) continue;
      used.add(item.id);
      chosen.push(item);
      added += 1;
    }
  };

  addItems(nb, 2);
  addItems(th, 2);
  addItems(vd, 1);
  addItems(rest, desiredCount);

  return chosen;
}

const INITIAL_ROOMS: StudyRoom[] = [
  {
    code: 'SC-10A1',
    title: 'Phòng Tự Học Tự Nhiên (Toán – Lý – Hóa)',
    description: 'Mở cho cả 3 khối 10–11–12 vào ôn đề cương và đấu trắc nghiệm.',
    createdBy: 'Admin StudyCheck',
    createdAt: getTimeLabel(),
    members: [],
    feed: [
      {
        id: 'init_r1',
        time: getTimeLabel(),
        text: 'Phòng SC-10A1 đã mở. Hiện chưa có thành viên nào (0/6 ghế trống).',
      },
    ],
  },
  {
    code: 'SC-XH02',
    title: 'Phòng Ôn Tập Xã Hội & Ngoại Ngữ',
    description: 'Ngữ văn, Lịch sử, Địa lý, Tiếng Anh, GDKT & PL — tối đa 6 thành viên.',
    createdBy: 'Admin StudyCheck',
    createdAt: getTimeLabel(),
    members: [],
    feed: [
      {
        id: 'init_r2',
        time: getTimeLabel(),
        text: 'Phòng SC-XH02 đã mở. Hiện chưa có thành viên nào (0/6 ghế trống).',
      },
    ],
  },
  {
    code: 'SC-TIN3',
    title: 'Phòng Luyện Đề Tổng Hợp GDPT 2018',
    description: 'Phòng chung cho mọi môn học, tự động bóc đề từ kho StudyCheck theo khối.',
    createdBy: 'Admin StudyCheck',
    createdAt: getTimeLabel(),
    members: [],
    feed: [
      {
        id: 'init_r3',
        time: getTimeLabel(),
        text: 'Phòng SC-TIN3 đã mở. Hiện chưa có thành viên nào (0/6 ghế trống).',
      },
    ],
  },
];

export const StudySquadView: React.FC<StudySquadViewProps> = ({
  userDisplayName = 'Bạn',
  userGrade = '10',
  syncedActivity,
  syncedSubject,
  onSaveWrongQuestions,
}) => {
  const { isSuperAdmin } = useAuth();
  const isAdmin = Boolean(isSuperAdmin);

  // Lobby vs Inside Room state (starts at Lobby so user sees empty rooms immediately, or after leaving a room)
  const [rooms, setRooms] = useState<StudyRoom[]>(INITIAL_ROOMS);
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);
  const [isSpectating, setIsSpectating] = useState(false);
  const [lobbyFilter, setLobbyFilter] = useState<'all' | 'open'>('all');
  const [joinCodeInput, setJoinCodeInput] = useState('');

  // Admin Create Room Modal
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [newRoomTitle, setNewRoomTitle] = useState('');
  const [newRoomDesc, setNewRoomDesc] = useState('');

  // Admin Mute Modal
  const [muteTarget, setMuteTarget] = useState<SquadMember | null>(null);
  const [muteReasonInput, setMuteReasonInput] = useState(QUICK_MUTE_REASONS[0]);

  // Inside-room controls
  const [copiedCode, setCopiedCode] = useState(false);
  const [timerRunning, setTimerRunning] = useState(true);
  const [tabVisible, setTabVisible] = useState(true);
  const [mobileTab, setMobileTab] = useState<'desk' | 'chat'>('desk');
  const [unreadChat, setUnreadChat] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [burstMemberId, setBurstMemberId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [myGradePref, setMyGradePref] = useState<GradeLevel>(userGrade);

  // Real Exam Bank (Firestore 600+ exams)
  const [examBank, setExamBank] = useState<ExamDocument[]>([]);
  const [examBankLoading, setExamBankLoading] = useState(true);
  const [duelSubjectFilter, setDuelSubjectFilter] = useState<SubjectId | 'all'>('all');

  const toastTimerRef = useRef<number | null>(null);
  const burstTimerRef = useRef<number | null>(null);

  const [duel, setDuel] = useState<DuelState>({
    open: false,
    mode: 'team_3v3',
    opponent: null,
    leftNames: [],
    rightNames: [],
    isCrossGrade: false,
    questions: [],
    qIndex: 0,
    leftScore: 0,
    rightScore: 0,
    myCorrect: 0,
    wrongList: [],
    selectedOption: null,
    lastFeedback: null,
    finished: false,
    savedMistakesThisMatch: false,
  });

  const activeRoom = useMemo(
    () => rooms.find((r) => r.code === activeRoomCode) ?? null,
    [rooms, activeRoomCode]
  );

  const members = activeRoom?.members ?? [];
  const me = useMemo(() => members.find((m) => m.isMe) ?? null, [members]);
  const currentGrade: GradeLevel = me?.grade ?? myGradePref;
  const hasDemoBots = useMemo(
    () => members.some((m) => m.id.startsWith('demo_')),
    [members]
  );

  const canSolo = !isSpectating && Boolean(me) && members.length >= 2;
  const canTeam3v3 = !isSpectating && Boolean(me) && members.length === 6;

  const mutedMembers = useMemo(
    () => members.filter((m) => Boolean(m.muteInfo)),
    [members]
  );

  // Load real exams from Firestore exam bank
  useEffect(() => {
    let active = true;
    setExamBankLoading(true);
    listExams(true)
      .then((docs) => {
        if (active) setExamBank(docs);
      })
      .catch(() => {
        if (active) setExamBank([]);
      })
      .finally(() => {
        if (active) setExamBankLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const bankStatsForMyGrade = useMemo(() => {
    const gradeExams = examBank.filter((e) => e.grade === currentGrade);
    return { totalExams: examBank.length, gradeExams: gradeExams.length };
  }, [examBank, currentGrade]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2500);
  };

  const updateActiveRoom = (updater: (room: StudyRoom) => StudyRoom) => {
    if (!activeRoomCode) return;
    setRooms((prev) =>
      prev.map((r) => (r.code === activeRoomCode ? updater(r) : r))
    );
  };

  const pushRoomFeed = (text: string, tone: 'normal' | 'warning' = 'normal') => {
    updateActiveRoom((r) => ({
      ...r,
      feed: [
        { id: `f_${Date.now()}_${Math.random()}`, time: getTimeLabel(), text, tone },
        ...r.feed.slice(0, 29),
      ],
    }));
    if (mobileTab !== 'chat') setUnreadChat(true);
  };

  useEffect(() => {
    const onVisChange = () => setTabVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', onVisChange);
    return () => document.removeEventListener('visibilitychange', onVisChange);
  }, []);

  // Tick study timer only for active room members when tab is visible
  useEffect(() => {
    if (!activeRoomCode) return;
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      setRooms((prev) =>
        prev.map((r) => {
          if (r.code !== activeRoomCode) return r;
          return {
            ...r,
            members: r.members.map((m) => {
              if (m.isMe && !timerRunning) return m;
              return { ...m, seconds: m.seconds + 1 };
            }),
          };
        })
      );
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeRoomCode, timerRunning]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
    };
  }, []);

  // Enter room as student OR spectate as Admin
  const handleEnterRoom = (code: string, spectate = false) => {
    const target = rooms.find((r) => r.code === code);
    if (!target) {
      showToast(`Không tìm thấy phòng có mã ${code}.`);
      return;
    }
    if (!spectate && target.members.length >= 6 && !target.members.some((m) => m.isMe)) {
      showToast('Phòng này đã đủ 6/6 ghế.');
      return;
    }

    setIsSpectating(spectate);
    setActiveRoomCode(code);
    setMobileTab('desk');
    setUnreadChat(false);

    if (!spectate) {
      setRooms((prev) =>
        prev.map((r) => {
          if (r.code !== code) return r;
          const alreadyIn = r.members.some((m) => m.isMe);
          const nextMembers = alreadyIn
            ? r.members
            : [
                {
                  id: 'me',
                  name: `${userDisplayName} (Bạn)`,
                  avatar: getInitials(userDisplayName),
                  gradClass: 'from-sky-400 to-indigo-400',
                  grade: myGradePref,
                  activity: syncedActivity ?? 'verifying_doc',
                  subject: syncedSubject ?? 'toan',
                  seconds: 0,
                  cheers: 0,
                  isMe: true,
                  muteInfo: null,
                },
                ...r.members,
              ];
          return {
            ...r,
            members: nextMembers,
            feed: [
              {
                id: `join_${Date.now()}`,
                time: getTimeLabel(),
                text: `${userDisplayName} đã vào bàn học.`,
              },
              ...r.feed,
            ],
          };
        })
      );
    } else {
      showToast(`Đang xem phòng ${code} ở chế độ Giám sát Admin`);
    }
  };

  // Leave room -> return to Lobby showing all rooms & empty seats
  const handleLeaveRoom = () => {
    if (!activeRoomCode) return;
    if (!isSpectating) {
      setRooms((prev) =>
        prev.map((r) => {
          if (r.code !== activeRoomCode) return r;
          return {
            ...r,
            members: r.members.filter((m) => !m.isMe),
            feed: [
              {
                id: `leave_${Date.now()}`,
                time: getTimeLabel(),
                text: `${userDisplayName} đã rời phòng.`,
              },
              ...r.feed,
            ],
          };
        })
      );
    }
    setActiveRoomCode(null);
    setIsSpectating(false);
    setDuel((prev) => ({ ...prev, open: false }));
    showToast('Đã rời phòng — quay về Sảnh danh sách phòng.');
  };

  const handleJoinByCode = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCodeInput.trim().toUpperCase();
    if (!cleaned) return;
    handleEnterRoom(cleaned, false);
    setJoinCodeInput('');
  };

  const handleAdminCreateRoom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    const title = newRoomTitle.trim();
    if (!title) {
      showToast('Vui lòng nhập tên phòng học.');
      return;
    }
    const code = generateRoomCode();
    const created: StudyRoom = {
      code,
      title,
      description:
        newRoomDesc.trim() ||
        'Phòng học đa khối 10–11–12, bóc câu hỏi trực tiếp từ kho đề StudyCheck.',
      createdBy: `${userDisplayName} (Admin)`,
      createdAt: getTimeLabel(),
      members: [],
      feed: [
        {
          id: `create_${Date.now()}`,
          time: getTimeLabel(),
          text: `Admin ${userDisplayName} vừa tạo phòng ${code}. Hiện có 0/6 thành viên.`,
        },
      ],
    };
    setRooms((prev) => [created, ...prev]);
    setNewRoomTitle('');
    setNewRoomDesc('');
    setCreateModalOpen(false);
    showToast(`Đã tạo phòng mới: ${code}`);
  };

  const handleToggleDemoBots = () => {
    if (!activeRoom) return;
    if (hasDemoBots) {
      updateActiveRoom((r) => ({
        ...r,
        members: r.members.filter((m) => !m.id.startsWith('demo_')),
      }));
      pushRoomFeed('Đã tắt 5 bạn mẫu — phòng trở về sĩ số thật.');
      showToast('Đã tắt tổ mẫu');
    } else {
      updateActiveRoom((r) => {
        const realMembers = r.members.filter((m) => !m.id.startsWith('demo_'));
        const slotsLeft = Math.max(0, 6 - realMembers.length);
        return {
          ...r,
          members: [...realMembers, ...DEMO_TEST_BOTS.slice(0, slotsLeft)],
        };
      });
      pushRoomFeed('Đã thêm bạn mẫu để test giao diện đủ ghế, Solo/3-3 và tính năng Mute.');
      showToast('Đã bật bạn mẫu để test');
    }
  };

  const updateMyField = <K extends keyof SquadMember>(key: K, value: SquadMember[K]) => {
    if (key === 'grade') setMyGradePref(value as GradeLevel);
    updateActiveRoom((r) => ({
      ...r,
      members: r.members.map((m) => (m.isMe ? { ...m, [key]: value } : m)),
    }));
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      showToast(`Đã sao chép mã phòng ${code}`);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      showToast(`Mã phòng: ${code}`);
    }
  };

  const handleCheer = (memberId: string) => {
    const target = members.find((m) => m.id === memberId);
    if (!target) return;
    updateActiveRoom((r) => ({
      ...r,
      members: r.members.map((m) =>
        m.id === memberId ? { ...m, cheers: m.cheers + 1 } : m
      ),
    }));
    setBurstMemberId(memberId);
    if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
    burstTimerRef.current = window.setTimeout(() => setBurstMemberId(null), 850);
    showToast(`Đã gửi cổ vũ tới ${target.name}!`);
  };

  // Admin Confirm Mute with Reason
  const handleConfirmMute = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !muteTarget) return;
    const reason = muteReasonInput.trim();
    if (!reason) {
      showToast('Vui lòng nhập lý do tắt chat (Mute).');
      return;
    }
    const record: MuteRecord = {
      reason,
      mutedBy: `${userDisplayName} (Admin)`,
      mutedAt: getTimeLabel(),
    };
    updateActiveRoom((r) => ({
      ...r,
      members: r.members.map((m) =>
        m.id === muteTarget.id ? { ...m, muteInfo: record } : m
      ),
    }));
    pushRoomFeed(
      `Admin ${userDisplayName} đã Mute ${muteTarget.name}. Lý do: "${reason}".`,
      'warning'
    );
    showToast(`Đã Mute ${muteTarget.name}`);
    setMuteTarget(null);
  };

  const handleUnmute = (member: SquadMember) => {
    if (!isAdmin) return;
    updateActiveRoom((r) => ({
      ...r,
      members: r.members.map((m) =>
        m.id === member.id ? { ...m, muteInfo: null } : m
      ),
    }));
    pushRoomFeed(`Admin ${userDisplayName} đã gỡ Mute cho ${member.name}.`);
    showToast(`Đã gỡ Mute cho ${member.name}`);
  };

  const openDuel = (mode: 'solo_1v1' | 'team_3v3', opponentId?: string) => {
    if (!me) return;
    const others = members.filter((m) => !m.isMe);
    if (mode === 'solo_1v1' && others.length < 1) {
      showToast('Cần ít nhất 2 thành viên trong phòng để Solo 1v1.');
      return;
    }
    if (mode === 'team_3v3' && members.length !== 6) {
      showToast('Chia phe 3-3 cần đủ 6 thành viên trong phòng.');
      return;
    }
    if (examBankLoading) {
      showToast('Đang tải câu hỏi từ kho đề StudyCheck...');
      return;
    }

    const pickedQuestions = pickRealQuestionsFromExamBank(
      examBank,
      me.grade,
      duelSubjectFilter,
      5
    );
    if (pickedQuestions.length === 0) {
      showToast('Kho đề chưa có câu trắc nghiệm ABCD nào được xuất bản.');
      return;
    }

    if (mode === 'solo_1v1') {
      const opp =
        others.find((m) => m.id === opponentId) ??
        others[Math.floor(Math.random() * others.length)];
      setDuel({
        open: true,
        mode: 'solo_1v1',
        opponent: opp,
        leftNames: [`${me.name} (K${me.grade})`],
        rightNames: [`${opp.name} (K${opp.grade})`],
        isCrossGrade: opp.grade !== me.grade,
        questions: pickedQuestions,
        qIndex: 0,
        leftScore: 0,
        rightScore: 0,
        myCorrect: 0,
        wrongList: [],
        selectedOption: null,
        lastFeedback: null,
        finished: false,
        savedMistakesThisMatch: false,
      });
    } else {
      const teamA = [me, others[0], others[1]];
      const teamB = [others[2], others[3], others[4]];
      setDuel({
        open: true,
        mode: 'team_3v3',
        opponent: null,
        leftNames: teamA.map((m) => `${m.name.replace(' (Bạn)', '')} (K${m.grade})`),
        rightNames: teamB.map((m) => `${m.name} (K${m.grade})`),
        isCrossGrade: new Set(members.map((m) => m.grade)).size > 1,
        questions: pickedQuestions,
        qIndex: 0,
        leftScore: 0,
        rightScore: 0,
        myCorrect: 0,
        wrongList: [],
        selectedOption: null,
        lastFeedback: null,
        finished: false,
        savedMistakesThisMatch: false,
      });
    }
  };

  const handleDuelAnswer = (optionIdx: number) => {
    if (duel.selectedOption !== null || duel.finished || !me) return;
    const q = duel.questions[duel.qIndex];
    const isRight = optionIdx === q.correctIndex;

    let addLeft = 0;
    let addRight = 0;
    let feedbackText = '';

    if (duel.mode === 'solo_1v1') {
      const oppRight = Math.random() < 0.62;
      addLeft = isRight ? 100 : 0;
      addRight = oppRight ? 100 : 0;
      feedbackText = `${isRight ? 'Chính xác (+100đ)!' : 'Chưa đúng (+0đ).'} Đối thủ ${
        oppRight ? 'đúng (+100đ)' : 'sai (+0đ)'
      }. ${q.explanation}`;
    } else {
      const myPts = isRight ? 100 : 0;
      const alliesPts = (Math.random() < 0.6 ? 50 : 0) + (Math.random() < 0.6 ? 50 : 0);
      const enemyPts =
        (Math.random() < 0.65 ? 70 : 0) +
        (Math.random() < 0.6 ? 60 : 0) +
        (Math.random() < 0.55 ? 50 : 0);
      addLeft = myPts + alliesPts;
      addRight = enemyPts;
      feedbackText = `${isRight ? 'Bạn ghi +100đ cho Đội Xanh!' : 'Bạn trả lời sai (+0đ).'} Đồng đội +${alliesPts}đ • Đội Đỏ +${enemyPts}đ. ${q.explanation}`;
    }

    const nextLeft = duel.leftScore + addLeft;
    const nextRight = duel.rightScore + addRight;
    const nextCorrect = duel.myCorrect + (isRight ? 1 : 0);
    const nextWrong = isRight ? duel.wrongList : [...duel.wrongList, q];

    setDuel((prev) => ({
      ...prev,
      selectedOption: optionIdx,
      leftScore: nextLeft,
      rightScore: nextRight,
      myCorrect: nextCorrect,
      wrongList: nextWrong,
      lastFeedback: { isRight, text: feedbackText },
    }));

    window.setTimeout(() => {
      setDuel((prev) => {
        if (!prev.open) return prev;
        if (prev.qIndex + 1 >= prev.questions.length) {
          pushRoomFeed(
            prev.mode === 'solo_1v1' && prev.opponent
              ? `Solo 1v1: Bạn (K${me.grade}) ${nextLeft} — ${nextRight} ${prev.opponent.name} (K${prev.opponent.grade}).`
              : `Chia phe 3-3: Đội Xanh ${nextLeft} — ${nextRight} Đội Đỏ.`
          );
          return { ...prev, finished: true };
        }
        return {
          ...prev,
          qIndex: prev.qIndex + 1,
          selectedOption: null,
          lastFeedback: null,
        };
      });
    }, 1500);
  };

  const handleSaveMistakes = () => {
    if (duel.savedMistakesThisMatch || duel.wrongList.length === 0) return;
    onSaveWrongQuestions?.(
      duel.wrongList.map((q) => ({
        subjectLabel: q.subjectLabel,
        prompt: q.prompt,
        explanation: q.explanation,
      }))
    );
    setDuel((prev) => ({ ...prev, savedMistakesThisMatch: true }));
    showToast(`Đã lưu ${duel.wrongList.length} câu sai vào Sổ tay Lỗi sai!`);
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (me?.muteInfo) {
      showToast(`Bạn đang bị tắt chat: ${me.muteInfo.reason}`);
      return;
    }
    const txt = chatInput.trim();
    if (!txt) return;
    pushRoomFeed(`${userDisplayName}${isSpectating ? ' (Admin)' : ''}: ${txt}`);
    setChatInput('');
  };

  const filteredLobbyRooms = useMemo(() => {
    if (lobbyFilter === 'open') return rooms.filter((r) => r.members.length < 6);
    return rooms;
  }, [rooms, lobbyFilter]);

  const totalDuelPts = duel.leftScore + duel.rightScore;
  const tugLeftPct =
    totalDuelPts === 0
      ? 50
      : Math.max(12, Math.min(88, Math.round((duel.leftScore / totalDuelPts) * 100)));

  return (
    <div className="space-y-5 pb-8">
      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 rounded-2xl bg-slate-900/95 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-xl dark:bg-sky-500"
        >
          {toastMsg}
        </div>
      )}

      {/* ================================================================= */}
      {/* VIEW A: ROOM LOBBY (DANH SÁCH PHÒNG TRỐNG & QUẢN TRỊ ADMIN)       */}
      {/* ================================================================= */}
      {!activeRoom && (
        <>
          <section className="rounded-3xl border-2 border-sky-200/80 bg-gradient-to-br from-white/95 via-sky-50/70 to-violet-50/70 p-4 sm:p-6 shadow-sm backdrop-blur-md dark:border-sky-800/60 dark:from-slate-900/90 dark:via-slate-900/85 dark:to-indigo-950/60">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                    <Users className="h-3.5 w-3.5" />
                    {rooms.filter((r) => r.members.length < 6).length}/{rooms.length} phòng còn ghế trống
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-100 px-3 py-1 text-xs font-bold text-violet-700 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-300">
                    <BookOpen className="h-3.5 w-3.5" />
                    {examBankLoading
                      ? 'Đang nối kho đề...'
                      : `Kho đề thật: ${bankStatsForMyGrade.totalExams} đề`}
                  </span>
                  {isAdmin && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                      <Shield className="h-3.5 w-3.5" />
                      Quyền Admin: Tạo · Giám sát · Mute
                    </span>
                  )}
                </div>

                <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                  Sảnh Phòng Học Nhóm — Study Squad
                </h2>
                <p className="max-w-2xl text-sm text-slate-600 dark:text-slate-300">
                  Chọn một phòng đang mở bên dưới hoặc nhập mã phòng để vào bàn học cùng bạn bè
                  (tối đa 6 ghế, đa khối 10–11–12).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <form onSubmit={handleJoinByCode} className="inline-flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={10}
                    value={joinCodeInput}
                    onChange={(e) => setJoinCodeInput(e.target.value)}
                    placeholder="Nhập mã SC-..."
                    className="w-36 rounded-2xl border border-sky-200 bg-white px-3.5 py-2.5 font-mono text-xs sm:text-sm font-bold uppercase text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-2xl bg-sky-600 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-white hover:bg-sky-500 transition-colors"
                  >
                    <LogIn className="h-4 w-4" />
                    Vào mã
                  </button>
                </form>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setCreateModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-white shadow-md hover:brightness-105 transition-all"
                  >
                    <Plus className="h-4 w-4" />
                    Tạo phòng mới
                  </button>
                )}
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-sky-200/70 pt-3.5 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLobbyFilter('all')}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-colors ${
                    lobbyFilter === 'all'
                      ? 'bg-sky-600 text-white'
                      : 'bg-white text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                  }`}
                >
                  Tất cả phòng ({rooms.length})
                </button>
                <button
                  type="button"
                  onClick={() => setLobbyFilter('open')}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-colors ${
                    lobbyFilter === 'open'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                  }`}
                >
                  Còn ghế trống ({rooms.filter((r) => r.members.length < 6).length})
                </button>
              </div>

              <label className="inline-flex items-center gap-2 rounded-xl border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-bold text-violet-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
                <span>Khối của bạn:</span>
                <select
                  value={myGradePref}
                  onChange={(e) => setMyGradePref(e.target.value as GradeLevel)}
                  className="cursor-pointer rounded-lg bg-white px-2 py-0.5 font-extrabold text-slate-900 outline-none dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="10" className={OPTION_DARK_CLS}>
                    Khối 10
                  </option>
                  <option value="11" className={OPTION_DARK_CLS}>
                    Khối 11
                  </option>
                  <option value="12" className={OPTION_DARK_CLS}>
                    Khối 12
                  </option>
                </select>
              </label>
            </div>
          </section>

          {/* Lobby Room Cards Grid */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredLobbyRooms.map((room) => {
              const occupied = room.members.length;
              const isFull = occupied >= 6;
              return (
                <article
                  key={room.code}
                  className="flex flex-col justify-between gap-4 rounded-3xl border-2 border-sky-200/70 bg-white/90 p-5 shadow-sm backdrop-blur-md transition-transform hover:-translate-y-0.5 dark:border-slate-800 dark:bg-slate-900/85"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-full border border-sky-200 bg-sky-100 px-2.5 py-0.5 font-mono text-xs font-extrabold text-sky-700 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300">
                        {room.code}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                          isFull
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                            : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                        }`}
                      >
                        {occupied}/6 ghế {isFull ? '• Đã đầy' : '• Còn trống'}
                      </span>
                    </div>

                    <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                      {room.title}
                    </h3>
                    <p className="text-sm text-slate-600 dark:text-slate-300">
                      {room.description}
                    </p>

                    {/* 6 Seat Dots */}
                    <div className="flex items-center gap-1.5 pt-1">
                      {Array.from({ length: 6 }).map((_, idx) => {
                        const m = room.members[idx];
                        if (m) {
                          return (
                            <span
                              key={m.id}
                              title={`${m.name} (Khối ${m.grade})`}
                              className={`flex h-6 w-6 items-center justify-center rounded-full border text-[10px] font-extrabold text-white ${GRADE_STYLE[m.grade].seat}`}
                            >
                              {m.avatar}
                            </span>
                          );
                        }
                        return (
                          <span
                            key={`e_${idx}`}
                            className="flex h-6 w-6 items-center justify-center rounded-full border border-dashed border-slate-300 text-[10px] text-slate-400 dark:border-slate-600"
                          >
                            +
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <button
                      type="button"
                      disabled={isFull}
                      onClick={() => handleEnterRoom(room.code, false)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-600 px-3.5 py-2 text-xs sm:text-sm font-extrabold text-white hover:brightness-105 disabled:opacity-40 transition-all"
                    >
                      <LogIn className="h-4 w-4" />
                      Vào phòng
                    </button>

                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => handleEnterRoom(room.code, true)}
                        className="inline-flex items-center justify-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-extrabold text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300 transition-colors"
                        title="Xem phòng & quản trị thành viên không chiếm ghế"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Xem phòng
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      {/* ================================================================= */}
      {/* VIEW B: INSIDE ACTIVE STUDY ROOM                                  */}
      {/* ================================================================= */}
      {activeRoom && (
        <>
          <section className="rounded-3xl border-2 border-sky-200/80 bg-gradient-to-br from-white/95 via-sky-50/70 to-violet-50/70 p-4 sm:p-6 shadow-sm backdrop-blur-md dark:border-sky-800/60 dark:from-slate-900/90 dark:via-slate-900/85 dark:to-indigo-950/60">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleLeaveRoom}
                    className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-extrabold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300 transition-colors"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Rời phòng
                  </button>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                    <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                    {members.length}/6 ghế đã có người
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyCode(activeRoom.code)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-100 px-3 py-1 font-mono text-xs font-bold text-sky-700 hover:bg-sky-200/70 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300 transition-colors"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    {copiedCode ? 'Đã chép mã!' : `Mã: ${activeRoom.code}`}
                  </button>
                  {isSpectating && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                      <Eye className="h-3.5 w-3.5" />
                      Admin đang giám sát
                    </span>
                  )}
                </div>

                <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                  {activeRoom.title}
                </h2>
                <p className="max-w-2xl text-sm text-slate-600 dark:text-slate-300">
                  {activeRoom.description} • Kho đề thật:{' '}
                  <strong>
                    {examBankLoading
                      ? 'đang tải...'
                      : `${bankStatsForMyGrade.totalExams} đề (${bankStatsForMyGrade.gradeExams} đề Khối ${currentGrade})`}
                  </strong>
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={!canTeam3v3 || examBankLoading}
                  onClick={() => openDuel('team_3v3')}
                  className="inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-sky-500 via-indigo-500 to-violet-500 px-5 py-3 text-sm font-extrabold text-white shadow-md hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40 transition-all"
                >
                  <Swords className="h-4 w-4" />
                  Chia phe 3-3
                </button>
                <button
                  type="button"
                  disabled={!canSolo || examBankLoading}
                  onClick={() => openDuel('solo_1v1')}
                  className="inline-flex items-center justify-center gap-2 rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-200 via-amber-300 to-orange-300 px-5 py-3 text-sm font-extrabold text-amber-950 shadow-sm hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40 transition-all"
                >
                  <Flame className="h-4 w-4" />
                  Solo 1v1 nhanh
                </button>
              </div>
            </div>

            {/* 6-Seat Bar + Duel Subject Selector + Optional Demo Toggle */}
            <div className="mt-5 flex flex-col gap-3 border-t border-sky-200/70 pt-4 dark:border-slate-800 xl:flex-row xl:items-center xl:justify-between">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1.5">
                  {Array.from({ length: 6 }).map((_, idx) => {
                    const m = members[idx];
                    if (m) {
                      return (
                        <span
                          key={m.id}
                          title={`${m.name} (Khối ${m.grade})`}
                          className={`flex h-7 w-7 items-center justify-center rounded-full border-2 text-[10px] font-extrabold text-white shadow-sm ${GRADE_STYLE[m.grade].seat}`}
                        >
                          {m.avatar}
                        </span>
                      );
                    }
                    return (
                      <span
                        key={`empty_${idx}`}
                        className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-dashed border-slate-300 text-[10px] font-bold text-slate-400 dark:border-slate-600"
                      >
                        +
                      </span>
                    );
                  })}
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200">
                  {canTeam3v3 ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                      Đủ 6/6 ghế — Đã mở Solo 1v1 &amp; Chia phe 3-3!
                    </>
                  ) : (
                    <>
                      <Lock className="h-4 w-4 text-amber-500" />
                      Còn {6 - members.length} ghế trống • Chia sẻ mã {activeRoom.code} để mời bạn.
                    </>
                  )}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label className="inline-flex items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-2.5 py-1.5 font-bold text-violet-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
                  <span>Đề đấu:</span>
                  <select
                    value={duelSubjectFilter}
                    onChange={(e) => setDuelSubjectFilter(e.target.value as SubjectId | 'all')}
                    className="cursor-pointer rounded-lg bg-white px-2 py-0.5 font-extrabold text-slate-900 outline-none dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="all" className={OPTION_DARK_CLS}>
                      Tổng hợp Khối {currentGrade}
                    </option>
                    {SELECTABLE_SUBJECTS.map((subId) => (
                      <option key={subId} value={subId} className={OPTION_DARK_CLS}>
                        {SUBJECT_LABELS[subId]}
                      </option>
                    ))}
                  </select>
                </label>

                <button
                  type="button"
                  onClick={handleToggleDemoBots}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 font-bold transition-colors ${
                    hasDemoBots
                      ? 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  {hasDemoBots ? 'Tắt bạn mẫu' : 'Test 1 mình (+bạn mẫu)'}
                </button>
              </div>
            </div>
          </section>

          {/* Active Mute Notice Banner (Visible whenever any member in room is muted) */}
          {mutedMembers.length > 0 && (
            <div className="space-y-2">
              {mutedMembers.map((m) => (
                <div
                  key={`mute_banner_${m.id}`}
                  className="flex flex-col gap-2 rounded-2xl border-2 border-rose-300 bg-rose-50/90 p-3.5 text-xs sm:text-sm text-rose-900 shadow-sm dark:border-rose-700/80 dark:bg-rose-950/50 dark:text-rose-200 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-2.5">
                    <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
                    <div>
                      <div className="font-extrabold">
                        🔇 Thông báo tắt chat (Mute): {m.name}
                      </div>
                      <div className="mt-0.5">
                        <strong>Lý do:</strong> {m.muteInfo?.reason} •{' '}
                        <span className="opacity-80">
                          Bởi {m.muteInfo?.mutedBy} lúc {m.muteInfo?.mutedAt}
                        </span>
                      </div>
                    </div>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => handleUnmute(m)}
                      className="inline-flex items-center gap-1 self-start rounded-xl bg-white px-3 py-1.5 text-xs font-extrabold text-rose-700 border border-rose-300 hover:bg-rose-100 dark:bg-slate-900 dark:text-rose-300 dark:border-rose-700 sm:self-center shrink-0"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      Gỡ Mute
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Mobile Sub-Tab Switcher (< lg) */}
          <div className="grid grid-cols-2 gap-2 rounded-2xl border border-sky-200/80 bg-white/85 p-1.5 shadow-sm dark:border-slate-800 dark:bg-slate-900/85 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileTab('desk')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-extrabold transition-colors ${
                mobileTab === 'desk'
                  ? 'bg-sky-100 text-sky-800 dark:bg-sky-900/60 dark:text-sky-200'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              Bàn học ({members.length}/6)
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileTab('chat');
                setUnreadChat(false);
              }}
              className={`relative inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-extrabold transition-colors ${
                mobileTab === 'chat'
                  ? 'bg-pink-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Chat &amp; Hoạt động
              {unreadChat && (
                <span className="absolute right-3 top-1.5 h-2 w-2 rounded-full bg-rose-500" />
              )}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div
              className={`space-y-5 lg:col-span-8 ${mobileTab === 'chat' ? 'hidden lg:block' : ''}`}
            >
              {/* Personal Focus Bar (only when seated in room, not spectating) */}
              {me && !isSpectating && (
                <div className="rounded-3xl border border-violet-200/90 bg-white/90 p-4 shadow-sm backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/85">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-violet-600 dark:text-violet-400">
                        <Clock className="h-3.5 w-3.5" />
                        Phiên tập trung của bạn (Pomodoro 25 phút)
                      </div>
                      <div className="mt-1 flex items-center gap-2.5">
                        <span className="font-mono text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
                          {formatDuration(me.seconds)}
                        </span>
                        <span className="whitespace-nowrap rounded-full border border-emerald-200 bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                          {timerRunning && tabVisible ? 'Đang tính giờ' : 'Đang tạm dừng'}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={me.grade}
                        onChange={(e) => {
                          const g = e.target.value as GradeLevel;
                          updateMyField('grade', g);
                          showToast(`Đã chọn Khối ${g} — đề đấu sẽ bóc từ kho đề Khối ${g}`);
                        }}
                        className="rounded-xl border border-emerald-200 bg-white px-2.5 py-2 text-xs sm:text-sm font-bold text-slate-900 outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        <option value="10" className={OPTION_DARK_CLS}>
                          Khối 10
                        </option>
                        <option value="11" className={OPTION_DARK_CLS}>
                          Khối 11
                        </option>
                        <option value="12" className={OPTION_DARK_CLS}>
                          Khối 12
                        </option>
                      </select>

                      <select
                        value={me.activity}
                        onChange={(e) => {
                          const nextAct = e.target.value as SquadActivityType;
                          updateMyField('activity', nextAct);
                          pushRoomFeed(
                            `${userDisplayName} chuyển sang: ${ACTIVITY_META[nextAct].label} (${SUBJECT_LABELS[me.subject]}).`
                          );
                        }}
                        className="rounded-xl border border-sky-200 bg-white px-3 py-2 text-xs sm:text-sm font-bold text-slate-900 outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        <option value="verifying_doc" className={OPTION_DARK_CLS}>
                          🔍 Kiểm định tài liệu SGK
                        </option>
                        <option value="taking_quiz" className={OPTION_DARK_CLS}>
                          ⚡ Làm đề trắc nghiệm
                        </option>
                        <option value="reviewing_mistakes" className={OPTION_DARK_CLS}>
                          📘 Ôn Sổ tay Lỗi sai
                        </option>
                        <option value="idle" className={OPTION_DARK_CLS}>
                          ☕ Nghỉ ngắn
                        </option>
                      </select>

                      <select
                        value={me.subject}
                        onChange={(e) => updateMyField('subject', e.target.value as SubjectId)}
                        className="rounded-xl border border-violet-200 bg-white px-3 py-2 text-xs sm:text-sm font-bold text-slate-900 outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        {SELECTABLE_SUBJECTS.map((subId) => (
                          <option key={subId} value={subId} className={OPTION_DARK_CLS}>
                            {SUBJECT_LABELS[subId]}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => setTimerRunning((v) => !v)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs sm:text-sm font-extrabold text-white hover:opacity-90 dark:bg-sky-500 transition-opacity"
                      >
                        {timerRunning ? (
                          <Pause className="h-3.5 w-3.5" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                        {timerRunning ? 'Tạm dừng' : 'Tiếp tục'}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* 6 Seats Grid */}
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                {members.map((m) => {
                  const act = ACTIVITY_META[m.activity];
                  const gs = GRADE_STYLE[m.grade];
                  const pomoPct = Math.min(100, Math.round(((m.seconds % 1500) / 1500) * 100));
                  const isBursting = burstMemberId === m.id;
                  const isMuted = Boolean(m.muteInfo);
                  return (
                    <article
                      key={m.id}
                      className={`relative overflow-hidden rounded-3xl border-2 bg-white/90 p-4 shadow-sm backdrop-blur-md transition-transform hover:-translate-y-0.5 dark:bg-slate-900/85 ${
                        isMuted
                          ? 'border-rose-300 dark:border-rose-700'
                          : m.isMe
                            ? 'border-sky-300 dark:border-sky-600'
                            : 'border-sky-100/90 dark:border-slate-800'
                      }`}
                    >
                      {isBursting && (
                        <div className="pointer-events-none absolute bottom-10 left-10 z-20 flex gap-2 text-lg animate-bounce">
                          <span>💖</span>
                          <span>✨</span>
                        </div>
                      )}

                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="relative shrink-0">
                            <div
                              className={`flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br ${m.gradClass} text-sm font-extrabold text-white ring-2 ring-offset-2 ring-offset-white shadow-sm dark:ring-offset-slate-900 ${act.ring}`}
                            >
                              {m.avatar}
                            </div>
                            <span
                              className={`absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-white dark:border-slate-900 ${act.dot}`}
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h4 className="truncate text-sm font-extrabold text-slate-900 dark:text-white">
                                {m.name}
                              </h4>
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${gs.badge}`}
                              >
                                Khối {m.grade}
                              </span>
                              {isMuted && (
                                <span
                                  title={`Lý do: ${m.muteInfo?.reason}`}
                                  className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-extrabold text-rose-700 dark:bg-rose-950/70 dark:text-rose-300"
                                >
                                  <VolumeX className="h-3 w-3" />
                                  Muted
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 truncate text-xs text-slate-600 dark:text-slate-300">
                              {act.label} • <strong>{SUBJECT_LABELS[m.subject]}</strong>
                            </p>
                          </div>
                        </div>

                        <span className="shrink-0 rounded-xl border border-sky-100 bg-sky-50 px-2.5 py-1 font-mono text-xs font-bold tabular-nums text-sky-800 dark:border-slate-700 dark:bg-slate-800 dark:text-sky-300">
                          {formatDuration(m.seconds)}
                        </span>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => handleCheer(m.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-pink-200/80 bg-pink-50 px-3 py-1.5 text-xs font-bold text-rose-600 hover:bg-pink-100 dark:border-rose-800/60 dark:bg-rose-950/30 dark:text-rose-300 transition-colors"
                        >
                          <Heart className="h-3.5 w-3.5 fill-current" />
                          Cổ vũ ({m.cheers})
                        </button>

                        <div className="flex items-center gap-1.5">
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => {
                                if (isMuted) {
                                  handleUnmute(m);
                                } else {
                                  setMuteTarget(m);
                                  setMuteReasonInput(QUICK_MUTE_REASONS[0]);
                                }
                              }}
                              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition-colors ${
                                isMuted
                                  ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                                  : 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                              }`}
                            >
                              {isMuted ? (
                                <>
                                  <Volume2 className="h-3.5 w-3.5" />
                                  Gỡ Mute
                                </>
                              ) : (
                                <>
                                  <VolumeX className="h-3.5 w-3.5" />
                                  Mute
                                </>
                              )}
                            </button>
                          )}

                          {m.isMe ? (
                            <span className="text-xs font-extrabold text-sky-600 dark:text-sky-400">
                              Chính bạn
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={!canSolo || examBankLoading}
                              onClick={() => openDuel('solo_1v1', m.id)}
                              className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-100 px-3 py-1.5 text-xs font-extrabold text-amber-900 hover:bg-amber-200 disabled:opacity-45 dark:border-amber-600/50 dark:bg-amber-500/20 dark:text-amber-300 transition-colors"
                            >
                              <Swords className="h-3.5 w-3.5" />
                              Solo
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="absolute bottom-0 left-0 right-0 h-1 bg-slate-100 dark:bg-slate-800">
                        <div
                          className={`h-full bg-gradient-to-r ${act.bar} transition-all duration-700`}
                          style={{ width: `${pomoPct}%` }}
                        />
                      </div>
                    </article>
                  );
                })}

                {/* Empty Waiting Seats */}
                {Array.from({ length: Math.max(0, 6 - members.length) }).map((_, idx) => (
                  <div
                    key={`wait_${idx}`}
                    className="flex min-h-[126px] flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-sky-200/80 bg-white/50 p-4 text-center dark:border-slate-700/80 dark:bg-slate-900/40"
                  >
                    <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-sky-100/80 text-sky-600 dark:bg-slate-800 dark:text-sky-400">
                      <UserPlus className="h-5 w-5" />
                    </div>
                    <div className="text-xs font-bold text-slate-600 dark:text-slate-300">
                      Ghế trống #{members.length + idx + 1}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyCode(activeRoom.code)}
                      className="text-[11px] font-bold text-sky-600 hover:underline dark:text-sky-400"
                    >
                      Sao chép mã {activeRoom.code} để mời bạn
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Right: Activity & Chat */}
            <aside className={`lg:col-span-4 ${mobileTab === 'desk' ? 'hidden lg:block' : ''}`}>
              <div className="flex h-[560px] flex-col rounded-3xl border border-pink-200/80 bg-white/90 p-4 shadow-sm backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/85">
                <div className="flex items-center justify-between border-b border-pink-100 pb-3 dark:border-slate-800">
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Hoạt động &amp; Chat tổ
                  </h3>
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                    Trực tuyến
                  </span>
                </div>

                <div className="flex-1 space-y-2.5 overflow-y-auto py-3 pr-1">
                  {activeRoom.feed.map((entry) => (
                    <div
                      key={entry.id}
                      className={`rounded-2xl border p-3 text-xs sm:text-sm ${
                        entry.tone === 'warning'
                          ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200'
                          : 'border-sky-100 bg-gradient-to-r from-sky-50/80 to-violet-50/80 text-slate-700 dark:border-slate-700/60 dark:from-slate-800/80 dark:to-slate-800/60 dark:text-slate-200'
                      }`}
                    >
                      <span className="mr-1.5 font-mono text-[11px] font-bold text-violet-600 dark:text-violet-400">
                        [{entry.time}]
                      </span>
                      <span>{entry.text}</span>
                    </div>
                  ))}
                </div>

                {me?.muteInfo ? (
                  <div className="mt-2 rounded-2xl border border-rose-300 bg-rose-50 p-3 text-xs font-bold text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
                    🔇 Bạn đang bị tắt quyền chat. Lý do: {me.muteInfo.reason}
                  </div>
                ) : (
                  <form
                    onSubmit={handleSendChat}
                    className="flex gap-2 border-t border-pink-100 pt-3 dark:border-slate-800"
                  >
                    <input
                      type="text"
                      maxLength={140}
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder="Nhắn cổ vũ cả tổ..."
                      className="flex-1 rounded-2xl border border-pink-200 bg-white/90 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-violet-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <button
                      type="submit"
                      aria-label="Gửi tin nhắn"
                      className="inline-flex items-center justify-center rounded-2xl bg-gradient-to-r from-sky-500 to-violet-500 px-4 py-2.5 text-sm font-extrabold text-white hover:brightness-105 transition-all"
                    >
                      <Send className="h-4 w-4" />
                    </button>
                  </form>
                )}
              </div>
            </aside>
          </div>
        </>
      )}

      {/* ================================================================= */}
      {/* MODAL 1: ADMIN CREATE ROOM                                        */}
      {/* ================================================================= */}
      {createModalOpen && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleAdminCreateRoom}
            className="w-full max-w-md space-y-4 rounded-3xl border-2 border-indigo-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                Tạo phòng học nhóm mới
              </h3>
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                  Tên phòng học
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={newRoomTitle}
                  onChange={(e) => setNewRoomTitle(e.target.value)}
                  placeholder="Ví dụ: Phòng Ôn Thi Giữa Kì Toán 10–12"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                  Mô tả ngắn
                </label>
                <textarea
                  rows={2}
                  maxLength={160}
                  value={newRoomDesc}
                  onChange={(e) => setNewRoomDesc(e.target.value)}
                  placeholder="Chủ đề ôn tập, quy định chung của phòng..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                className="rounded-xl bg-slate-100 px-4 py-2 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-indigo-500"
              >
                Tạo phòng
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL 2: ADMIN MUTE MEMBER (WITH REASON)                          */}
      {/* ================================================================= */}
      {muteTarget && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleConfirmMute}
            className="w-full max-w-md space-y-4 rounded-3xl border-2 border-rose-300 bg-white p-5 shadow-2xl dark:border-rose-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-lg font-extrabold text-rose-700 dark:text-rose-300">
                <VolumeX className="h-5 w-5" />
                Tắt chat thành viên (Mute)
              </h3>
              <button
                type="button"
                onClick={() => setMuteTarget(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-sm text-slate-600 dark:text-slate-300">
              Chọn hoặc nhập lý do tắt chat đối với <strong>{muteTarget.name}</strong>. Khung thông
              báo lý do sẽ hiển thị công khai trong phòng.
            </p>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_MUTE_REASONS.map((reason) => (
                <button
                  key={reason}
                  type="button"
                  onClick={() => setMuteReasonInput(reason)}
                  className={`rounded-xl border px-2.5 py-1 text-xs font-semibold transition-colors ${
                    muteReasonInput === reason
                      ? 'border-rose-500 bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-200'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {reason}
                </button>
              ))}
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                Lý do Mute (bắt buộc)
              </label>
              <input
                type="text"
                required
                maxLength={140}
                value={muteReasonInput}
                onChange={(e) => setMuteReasonInput(e.target.value)}
                className="w-full rounded-xl border border-rose-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-rose-500 dark:border-rose-800 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setMuteTarget(null)}
                className="rounded-xl bg-slate-100 px-4 py-2 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-rose-500"
              >
                Xác nhận Mute
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL 3: VERSUS ARENA (100% REAL EXAM BANK QUESTIONS)             */}
      {/* ================================================================= */}
      {duel.open && duel.questions.length > 0 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 sm:p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-3xl border-2 border-violet-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2 border-b border-violet-100 bg-gradient-to-r from-sky-50 via-violet-50 to-pink-50 px-5 py-4 dark:border-slate-800 dark:from-slate-900 dark:via-indigo-950/60 dark:to-slate-900">
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-extrabold text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-200">
                    {duel.mode === 'solo_1v1' ? 'Solo 1v1' : 'Chia phe 3-3'}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-200">
                    <Sparkles className="h-3 w-3" />
                    Bóc từ kho đề Khối {currentGrade}
                  </span>
                </div>
                <h3 className="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
                  {duel.mode === 'solo_1v1' && duel.opponent
                    ? `${userDisplayName} vs ${duel.opponent.name}`
                    : 'Đội Xanh (3) vs Đội Đỏ (3)'}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setDuel((prev) => ({ ...prev, open: false }))}
                className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white/80 text-slate-500 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:hover:text-white"
                aria-label="Đóng"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Scoreboard + Tug-of-War Bar */}
            <div className="space-y-3 border-b border-slate-200/80 bg-slate-50/70 px-5 py-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl border border-sky-200 bg-sky-100/70 p-3 dark:border-sky-800 dark:bg-sky-950/40">
                  <div className="text-xs font-extrabold text-sky-800 dark:text-sky-300">
                    {duel.mode === 'solo_1v1' ? userDisplayName : 'Đội Xanh (Phe bạn)'}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-slate-600 dark:text-slate-400">
                    {duel.leftNames.join(', ')}
                  </div>
                  <div className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-sky-700 dark:text-sky-300">
                    {duel.leftScore}
                  </div>
                </div>

                <div className="rounded-2xl border border-rose-200 bg-rose-100/70 p-3 text-right dark:border-rose-800 dark:bg-rose-950/40">
                  <div className="text-xs font-extrabold text-rose-800 dark:text-rose-300">
                    {duel.mode === 'solo_1v1' && duel.opponent ? duel.opponent.name : 'Đội Đỏ'}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-slate-600 dark:text-slate-400">
                    {duel.rightNames.join(', ')}
                  </div>
                  <div className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-rose-700 dark:text-rose-300">
                    {duel.rightScore}
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-1 flex justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  <span>Thanh kéo co tỉ số</span>
                  <span>
                    {totalDuelPts === 0
                      ? 'Cân bằng 50% — 50%'
                      : `Phe bạn ${tugLeftPct}% — ${100 - tugLeftPct}% Đối thủ`}
                  </span>
                </div>
                <div className="flex h-3 overflow-hidden rounded-full bg-rose-300 shadow-inner dark:bg-rose-700">
                  <div
                    className="h-full bg-gradient-to-r from-sky-400 to-indigo-500 transition-all duration-500"
                    style={{ width: `${tugLeftPct}%` }}
                  />
                </div>
              </div>
            </div>

            {!duel.finished ? (
              <div className="space-y-4 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-500 dark:text-slate-400">
                  <span>
                    Câu {duel.qIndex + 1} / {duel.questions.length}
                  </span>
                  <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300">
                    {duel.questions[duel.qIndex].subjectLabel} •{' '}
                    {duel.questions[duel.qIndex].levelLabel}
                  </span>
                </div>

                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Nguồn đề:{' '}
                  <span className="text-sky-700 dark:text-sky-300">
                    {duel.questions[duel.qIndex].examTitle}
                  </span>
                </div>

                <div className="text-base font-extrabold leading-snug text-slate-900 dark:text-white">
                  <MathText text={duel.questions[duel.qIndex].prompt} />
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {duel.questions[duel.qIndex].options.map((opt, idx) => {
                    const labels = ['A', 'B', 'C', 'D'];
                    const isPicked = duel.selectedOption === idx;
                    const isCorrectOpt = idx === duel.questions[duel.qIndex].correctIndex;
                    let cls =
                      'border-slate-200 bg-white hover:border-sky-400 hover:bg-sky-50/70 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-sky-950/40';
                    if (duel.selectedOption !== null) {
                      if (isCorrectOpt) {
                        cls =
                          'border-emerald-400 bg-emerald-50 dark:border-emerald-500 dark:bg-emerald-950/50';
                      } else if (isPicked) {
                        cls =
                          'border-rose-400 bg-rose-50 dark:border-rose-500 dark:bg-rose-950/50';
                      }
                    }

                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={duel.selectedOption !== null}
                        onClick={() => handleDuelAnswer(idx)}
                        className={`flex items-start gap-2.5 rounded-2xl border-2 p-3.5 text-left text-sm font-bold transition-all ${cls}`}
                      >
                        <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-violet-100 font-mono text-xs font-extrabold text-violet-700 dark:bg-slate-700 dark:text-violet-300">
                          {labels[idx]}
                        </span>
                        <span className="min-w-0 flex-1">
                          <MathText text={opt} />
                        </span>
                      </button>
                    );
                  })}
                </div>

                {duel.lastFeedback && (
                  <div
                    className={`rounded-2xl border p-3.5 text-xs sm:text-sm font-semibold ${
                      duel.lastFeedback.isRight
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                        : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200'
                    }`}
                  >
                    <MathText text={duel.lastFeedback.text} />
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3 p-6 text-center">
                <Trophy className="mx-auto h-10 w-10 text-amber-500" />
                <div className="inline-flex items-center rounded-full border border-amber-200 bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                  {duel.myCorrect === duel.questions.length
                    ? 'Độ chính xác 100%'
                    : duel.leftScore > duel.rightScore
                      ? 'MVP Gánh Đội'
                      : 'Tinh thần bền bỉ'}
                </div>
                <h4 className="text-xl font-extrabold text-slate-900 dark:text-white">
                  {duel.leftScore > duel.rightScore
                    ? duel.mode === 'solo_1v1'
                      ? 'Bạn thắng Solo 1v1!'
                      : 'Đội Xanh chiến thắng 3-3!'
                    : duel.leftScore === duel.rightScore
                      ? 'Hòa điểm kịch tính!'
                      : 'Đối thủ nhỉnh hơn lần này!'}
                </h4>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Tỉ số <strong>{duel.leftScore}</strong> — <strong>{duel.rightScore}</strong> ·
                  Bạn đúng {duel.myCorrect}/{duel.questions.length} câu (kho đề Khối{' '}
                  {currentGrade}).
                </p>

                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                  {duel.wrongList.length > 0 && (
                    <button
                      type="button"
                      disabled={duel.savedMistakesThisMatch}
                      onClick={handleSaveMistakes}
                      className="rounded-2xl border border-amber-300 bg-amber-100 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-amber-900 hover:bg-amber-200 disabled:opacity-60 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200"
                    >
                      {duel.savedMistakesThisMatch
                        ? 'Đã lưu vào Sổ tay Lỗi sai'
                        : `Lưu ${duel.wrongList.length} câu sai vào Sổ tay`}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openDuel(duel.mode, duel.opponent?.id)}
                    className="rounded-2xl bg-gradient-to-r from-sky-500 to-violet-500 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-white hover:brightness-105"
                  >
                    Đấu bộ đề khác
                  </button>
                  <button
                    type="button"
                    onClick={() => setDuel((prev) => ({ ...prev, open: false }))}
                    className="rounded-2xl bg-slate-100 px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    Đóng
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {examBankLoading && (
        <div className="flex items-center justify-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Đang đồng bộ ngân hàng câu hỏi từ kho đề StudyCheck...
        </div>
      )}
    </div>
  );
};