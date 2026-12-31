import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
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
  Trash2,
  Trophy,
  UserMinus,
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
  type ExamCatalogItem,
  type GradeLevel,
  type SubjectId,
} from '../core/types';
import { getExamDocumentById, listExamCatalog } from '../services/firestoreService';
import {
  buildFiveMatchQuestions,
  cancelOrDeleteSoloMatch,
  cheerRoomMember,
  cleanGhostMemberSeats,
  computeMemberElapsedSeconds,
  createSoloMatch,
  createStudyRoom,
  deleteStudyRoom,
  getStudyRoomOnce,
  HEARTBEAT_INTERVAL_MS,
  heartbeatRoomMember,
  isMemberActive,
  joinStudyRoom,
  leaveStudyRoom,
  removeMemberSeat,
  seedDefaultStudyRoomsIfEmpty,
  sendRoomMessage,
  setMemberMuteStatus,
  setSoloMatchReady,
  startSoloMatchWithQuestions,
  subscribeRoomMatches,
  subscribeRoomMembers,
  subscribeRoomMessages,
  subscribeStudyRooms,
  updateRoomMemberFields,
  updateSoloMatchPlayerScore,
  updateSoloMatchSubject,
  type FlatMatchQuestion,
  type MuteRecord,
  type SquadActivityType,
  type StudyRoomDoc,
  type StudyRoomMatchDoc,
  type StudyRoomMemberDoc,
  type StudyRoomMessageDoc,
} from '../services/studyRoomService';
import { MathText } from './MathText';

export type { MuteRecord, SquadActivityType };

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
  isDemo?: boolean;
  isRunning?: boolean;
  muteInfo?: MuteRecord | null;
}

interface FeedEntry {
  id: string;
  time: string;
  text: string;
  tone?: 'normal' | 'warning';
  createdAt: number;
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

interface LocalDuelState {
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

const AVATAR_GRADIENTS = [
  'from-sky-400 to-indigo-500',
  'from-violet-400 to-purple-500',
  'from-emerald-400 to-teal-500',
  'from-rose-400 to-pink-500',
  'from-amber-400 to-orange-500',
  'from-cyan-400 to-blue-500',
];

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
    isDemo: true,
    isRunning: true,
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
    isDemo: true,
    isRunning: true,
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
    isDemo: true,
    isRunning: true,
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
    isDemo: true,
    isRunning: true,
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
    isDemo: true,
    isRunning: true,
  },
];

const MATCH_STALE_MS = 15 * 60 * 1000;

function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

function formatClockFromMs(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function getTimeLabel(): string {
  return formatClockFromMs(Date.now());
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'HS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function pickGradientForUid(uid: string): string {
  let hash = 0;
  for (let i = 0; i < uid.length; i += 1) {
    hash = (hash * 31 + uid.charCodeAt(i)) >>> 0;
  }
  return AVATAR_GRADIENTS[hash % AVATAR_GRADIENTS.length];
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'SC-';
  for (let i = 0; i < 4; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function flatToRealQuestion(q: FlatMatchQuestion): RealDuelQuestion {
  return {
    id: q.id,
    examTitle: q.examTitle,
    grade: q.grade,
    subjectLabel: q.subjectLabel,
    levelLabel: q.levelLabel,
    prompt: q.prompt,
    options: [q.optionA, q.optionB, q.optionC, q.optionD],
    correctIndex: q.correctIndex,
    explanation: q.explanation,
    sourceReference: q.sourceReference,
  };
}

export const StudySquadView: React.FC<StudySquadViewProps> = ({
  userDisplayName = 'Bạn',
  userGrade = '10',
  syncedActivity,
  syncedSubject,
  onSaveWrongQuestions,
}) => {
  const { user, isSuperAdmin } = useAuth();
  const isAdmin = Boolean(isSuperAdmin);
  const myUid = user?.uid ?? null;
  const isVerifiedAuth = Boolean(user && user.emailVerified);

  // Lobby Realtime Rooms
  const [rooms, setRooms] = useState<StudyRoomDoc[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(true);
  const [roomsError, setRoomsError] = useState<string | null>(null);
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);
  const [activeRoomFallback, setActiveRoomFallback] = useState<StudyRoomDoc | null>(null);
  const [joiningRoomCode, setJoiningRoomCode] = useState<string | null>(null);
  const [isSpectating, setIsSpectating] = useState(false);
  const [lobbyFilter, setLobbyFilter] = useState<'all' | 'open'>('all');
  const [joinCodeInput, setJoinCodeInput] = useState('');

  // Inside-Room Realtime Data
  const [rawRealMembers, setRawRealMembers] = useState<StudyRoomMemberDoc[]>([]);
  const [roomMessages, setRoomMessages] = useState<StudyRoomMessageDoc[]>([]);
  const [roomMatches, setRoomMatches] = useState<StudyRoomMatchDoc[]>([]);
  const [localFeedNotes, setLocalFeedNotes] = useState<FeedEntry[]>([]);

  // Local Demo Mode (1-device test bots & local 3v3)
  const [demoBots, setDemoBots] = useState<SquadMember[]>([]);

  // Client Clock Tick (local display only — NEVER writes Firestore every second)
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Admin Modals
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [newRoomTitle, setNewRoomTitle] = useState('');
  const [newRoomDesc, setNewRoomDesc] = useState('');
  const [muteTarget, setMuteTarget] = useState<SquadMember | null>(null);
  const [muteReasonInput, setMuteReasonInput] = useState(QUICK_MUTE_REASONS[0]);
  const [cleaningGhosts, setCleaningGhosts] = useState(false);

  // Inside-room UI state
  const [copiedCode, setCopiedCode] = useState(false);
  const [mobileTab, setMobileTab] = useState<'desk' | 'chat'>('desk');
  const [unreadChat, setUnreadChat] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const [burstMemberId, setBurstMemberId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [myGradePref, setMyGradePref] = useState<GradeLevel>(userGrade);

  // Exam Bank
  const [examBank, setExamBank] = useState<ExamCatalogItem[]>([]);
  const [examBankLoading, setExamBankLoading] = useState(true);
  const [duelSubjectFilter, setDuelSubjectFilter] = useState<SubjectId | 'all'>('all');

  // Local/Demo Duel State (for Demo Bots & Team 3v3)
  const [localDuel, setLocalDuel] = useState<LocalDuelState>({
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

  // Realtime Solo 1v1 Match Local Tracking
  const [openRealtimeMatchId, setOpenRealtimeMatchId] = useState<string | null>(null);
  const [dismissedMatchIds, setDismissedMatchIds] = useState<Record<string, boolean>>({});
  const [rtLocalQIndex, setRtLocalQIndex] = useState(0);
  const [rtSelectedOption, setRtSelectedOption] = useState<number | null>(null);
  const [rtLastFeedback, setRtLastFeedback] = useState<{ isRight: boolean; text: string } | null>(
    null
  );
  const [rtWrongList, setRtWrongList] = useState<FlatMatchQuestion[]>([]);
  const [rtSavedMistakes, setRtSavedMistakes] = useState(false);
  const [rtStartingQuestions, setRtStartingQuestions] = useState(false);

  const toastTimerRef = useRef<number | null>(null);
  const burstTimerRef = useRef<number | null>(null);
  const rtNextQTimerRef = useRef<number | null>(null);
  const seededDefaultRoomsRef = useRef(false);
  const startingMatchIdsRef = useRef<Set<string>>(new Set());
  const announcedFinishedMatchRef = useRef<Set<string>>(new Set());
  const prevMessageTopIdRef = useRef<string | null>(null);
  const mobileTabRef = useRef<'desk' | 'chat'>('desk');
  const sessionRef = useRef<{ roomCode: string | null; uid: string | null; isSpectating: boolean }>({
    roomCode: null,
    uid: null,
    isSpectating: false,
  });
  const leavingGuardRef = useRef<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2800);
  };

  const pushLocalNote = (text: string, tone: 'normal' | 'warning' = 'normal') => {
    setLocalFeedNotes((prev) => [
      {
        id: `local_${Date.now()}_${Math.random()}`,
        time: getTimeLabel(),
        text,
        tone,
        createdAt: Date.now(),
      },
      ...prev.slice(0, 14),
    ]);
  };

  // Sync ref for unload/unmount cleanup & mobile tab
  useEffect(() => {
    sessionRef.current = { roomCode: activeRoomCode, uid: myUid, isSpectating };
  }, [activeRoomCode, myUid, isSpectating]);

  useEffect(() => {
    mobileTabRef.current = mobileTab;
  }, [mobileTab]);

  // Keep grade pref aligned if prop updates while in Lobby
  useEffect(() => {
    if (!activeRoomCode) {
      setMyGradePref(userGrade);
    }
  }, [userGrade, activeRoomCode]);

  // 1. Load real exam bank
  useEffect(() => {
    let active = true;
    setExamBankLoading(true);
    Promise.all([listExamCatalog('exam'), listExamCatalog('practice')])
      .then((catalogs) => {
        if (active) setExamBank(catalogs.flat());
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

  const loadMatchExams = React.useCallback(async (grade: GradeLevel, subject: SubjectId): Promise<ExamDocument[]> => {
    const candidates = examBank.filter((exam) => exam.grade === grade && exam.subject === subject).slice(0, 2);
    const exams = await Promise.all(candidates.map((exam) => getExamDocumentById(exam.examId)));
    return exams.filter((exam): exam is ExamDocument => exam !== null && exam.published);
  }, [examBank]);

  // 2. Subscribe to Lobby studyRooms collection in realtime
  useEffect(() => {
    if (!isVerifiedAuth) {
      setRooms([]);
      setRoomsLoading(false);
      setRoomsError('Vui lòng đăng nhập tài khoản Google đã xác thực để sử dụng Phòng học Realtime.');
      return;
    }

    setRoomsLoading(true);
    setRoomsError(null);
    const unsub = subscribeStudyRooms(
      (list) => {
        setRooms(list);
        setRoomsLoading(false);
        setRoomsError(null);

        if (list.length === 0 && isAdmin && myUid && !seededDefaultRoomsRef.current) {
          seededDefaultRoomsRef.current = true;
          seedDefaultStudyRoomsIfEmpty(myUid, `${userDisplayName} (Admin)`).catch(() => {
            seededDefaultRoomsRef.current = false;
          });
        }
      },
      () => {
        setRoomsLoading(false);
        setRoomsError('Không thể kết nối danh sách phòng realtime. Vui lòng kiểm tra kết nối mạng.');
      }
    );

    return () => unsub();
  }, [isVerifiedAuth, isAdmin, myUid, userDisplayName]);

  // 3. Subscribe to active room members, messages (30), and matches
  useEffect(() => {
    if (!activeRoomCode || !isVerifiedAuth) {
      setRawRealMembers([]);
      setRoomMessages([]);
      setRoomMatches([]);
      return;
    }

    const unsubMembers = subscribeRoomMembers(activeRoomCode, (docs) => {
      setRawRealMembers(docs);
    });

    const unsubMessages = subscribeRoomMessages(activeRoomCode, (msgs) => {
      setRoomMessages(msgs);
      const newestId = msgs[0]?.id ?? null;
      if (newestId && prevMessageTopIdRef.current && newestId !== prevMessageTopIdRef.current) {
        if (mobileTabRef.current !== 'chat') setUnreadChat(true);
      }
      prevMessageTopIdRef.current = newestId;
    });

    const unsubMatches = subscribeRoomMatches(activeRoomCode, (matches) => {
      setRoomMatches(matches);
    });

    return () => {
      unsubMembers();
      unsubMessages();
      unsubMatches();
      prevMessageTopIdRef.current = null;
    };
  }, [activeRoomCode, isVerifiedAuth]);

  // 4. Local 1-second display clock tick (NO Firestore writes) + local demo bot tick
  useEffect(() => {
    if (!activeRoomCode) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
      setDemoBots((prev) =>
        prev.length === 0 ? prev : prev.map((b) => ({ ...b, seconds: b.seconds + 1 }))
      );
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeRoomCode]);

  // 5. Heartbeat lastActiveAt every 90 seconds while seated
  useEffect(() => {
    if (!activeRoomCode || isSpectating || !myUid) return;
    const id = window.setInterval(() => {
      heartbeatRoomMember(activeRoomCode, myUid).catch(() => undefined);
    }, HEARTBEAT_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [activeRoomCode, isSpectating, myUid]);

  // 6. Auto-leave on pagehide / beforeunload / unmount
  useEffect(() => {
    const fireSilentLeave = () => {
      const { roomCode, uid, isSpectating: spec } = sessionRef.current;
      if (!roomCode || !uid || spec) return;
      const guardKey = `${roomCode}:${uid}`;
      if (leavingGuardRef.current === guardKey) return;
      leavingGuardRef.current = guardKey;
      void leaveStudyRoom(roomCode, uid);
    };

    window.addEventListener('pagehide', fireSilentLeave);
    window.addEventListener('beforeunload', fireSilentLeave);
    return () => {
      window.removeEventListener('pagehide', fireSilentLeave);
      window.removeEventListener('beforeunload', fireSilentLeave);
      fireSilentLeave();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
      if (rtNextQTimerRef.current) window.clearTimeout(rtNextQTimerRef.current);
    };
  }, []);

  // Derived active room
  const activeRoom = useMemo(() => {
    if (!activeRoomCode) return null;
    return rooms.find((r) => r.code === activeRoomCode) ?? activeRoomFallback;
  }, [rooms, activeRoomCode, activeRoomFallback]);

  // Split raw Firestore members into active vs ghost (> 5 minutes stale)
  const { activeRealDocs, ghostRealDocs } = useMemo(() => {
    const active: StudyRoomMemberDoc[] = [];
    const ghosts: StudyRoomMemberDoc[] = [];
    for (const docItem of rawRealMembers) {
      if (docItem.uid === myUid || isMemberActive(docItem, nowMs)) {
        active.push(docItem);
      } else {
        ghosts.push(docItem);
      }
    }
    return { activeRealDocs: active, ghostRealDocs: ghosts };
  }, [rawRealMembers, myUid, nowMs]);

  const myRealDoc = useMemo(
    () => activeRealDocs.find((d) => d.uid === myUid) ?? null,
    [activeRealDocs, myUid]
  );

  // Merge active real members + optional local demo bots (capped at 6)
  const members: SquadMember[] = useMemo(() => {
    const realMapped: SquadMember[] = activeRealDocs.map((d) => ({
      id: d.uid,
      name: d.uid === myUid ? `${d.name} (Bạn)` : d.name,
      avatar: d.avatar,
      gradClass: d.gradClass,
      grade: d.grade,
      activity: d.activity,
      subject: d.subject,
      seconds: computeMemberElapsedSeconds(d, nowMs),
      cheers: d.cheers,
      isMe: d.uid === myUid,
      isDemo: false,
      isRunning: d.isRunning,
      muteInfo: d.muteInfo ?? null,
    }));

    const slotsLeft = Math.max(0, 6 - realMapped.length);
    return [...realMapped, ...demoBots.slice(0, slotsLeft)];
  }, [activeRealDocs, myUid, nowMs, demoBots]);

  const me = useMemo(() => members.find((m) => m.isMe) ?? null, [members]);
  const currentGrade: GradeLevel = me?.grade ?? myGradePref;
  const hasDemoBots = demoBots.length > 0;

  const sameGradeRealOthers = useMemo(
    () =>
      members.filter(
        (m) => !m.isMe && !m.isDemo && m.grade === currentGrade
      ),
    [members, currentGrade]
  );

  const canSolo = !isSpectating && Boolean(me) && members.length >= 2;
  const canTeam3v3 = !isSpectating && Boolean(me) && members.length === 6;

  const mutedMembers = useMemo(
    () => members.filter((m) => Boolean(m.muteInfo)),
    [members]
  );

  // Combined room feed (realtime Firestore messages + local demo notes)
  const feedEntries: FeedEntry[] = useMemo(() => {
    const remote: FeedEntry[] = roomMessages.map((msg) => ({
      id: msg.id,
      time: formatClockFromMs(msg.createdAt),
      text: msg.text,
      tone: msg.tone,
      createdAt: msg.createdAt,
    }));
    return [...remote, ...localFeedNotes]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 35);
  }, [roomMessages, localFeedNotes]);

  const bankStatsForMyGrade = useMemo(() => {
    const gradeExams = examBank.filter((e) => e.grade === currentGrade);
    return { totalExams: examBank.length, gradeExams: gradeExams.length };
  }, [examBank, currentGrade]);

  // Active Realtime Solo 1v1 Match involving me
  const activeRealtimeMatch: StudyRoomMatchDoc | null = useMemo(() => {
    if (!myUid || isSpectating) return null;
    for (const m of roomMatches) {
      if (m.hostUid !== myUid && m.guestUid !== myUid) continue;
      if (dismissedMatchIds[m.matchId]) continue;
      if (m.matchId === openRealtimeMatchId) return m;
      if (m.phase !== 'finished' && nowMs - m.createdAt <= MATCH_STALE_MS) {
        return m;
      }
    }
    return null;
  }, [roomMatches, myUid, isSpectating, dismissedMatchIds, openRealtimeMatchId, nowMs]);

  // Track currently open realtime match & reset local question states when switching match
  useEffect(() => {
    if (!activeRealtimeMatch) return;
    if (openRealtimeMatchId !== activeRealtimeMatch.matchId) {
      setOpenRealtimeMatchId(activeRealtimeMatch.matchId);
      const myProgress = myUid ? activeRealtimeMatch.scores[myUid] : undefined;
      setRtLocalQIndex(myProgress?.qIndex ?? 0);
      setRtSelectedOption(null);
      setRtLastFeedback(null);
      setRtWrongList([]);
      setRtSavedMistakes(false);
    }
  }, [activeRealtimeMatch, openRealtimeMatchId, myUid]);

  // Auto-start Solo 1v1 when BOTH players chose the same subject AND clicked Ready (executed by hostUid)
  useEffect(() => {
    if (!activeRealtimeMatch || !activeRoomCode || !myUid) return;
    if (activeRealtimeMatch.phase !== 'agree_subject') return;
    if (activeRealtimeMatch.hostUid !== myUid) return;
    if (
      activeRealtimeMatch.hostSubject !== activeRealtimeMatch.guestSubject ||
      !activeRealtimeMatch.hostReady ||
      !activeRealtimeMatch.guestReady
    ) {
      return;
    }
    if (startingMatchIdsRef.current.has(activeRealtimeMatch.matchId)) return;

    startingMatchIdsRef.current.add(activeRealtimeMatch.matchId);
    setRtStartingQuestions(true);

    const agreed = activeRealtimeMatch.hostSubject;
    loadMatchExams(activeRealtimeMatch.grade, agreed)
      .then((exams) => startSoloMatchWithQuestions(
        activeRoomCode,
        activeRealtimeMatch.matchId,
        agreed,
        buildFiveMatchQuestions(exams, activeRealtimeMatch.grade, agreed, 5)
      ))
      .catch(() => {
        startingMatchIdsRef.current.delete(activeRealtimeMatch.matchId);
        showToast('Không thể khởi tạo bộ đề thi đấu, vui lòng thử lại.');
      })
      .finally(() => {
        setRtStartingQuestions(false);
      });
  }, [activeRealtimeMatch, activeRoomCode, myUid, loadMatchExams]);

  // Host announces finished Solo 1v1 result in room chat once
  useEffect(() => {
    if (!activeRealtimeMatch || !activeRoomCode || !myUid) return;
    if (activeRealtimeMatch.hostUid !== myUid) return;
    const hostScore = activeRealtimeMatch.scores[activeRealtimeMatch.hostUid];
    const guestScore = activeRealtimeMatch.scores[activeRealtimeMatch.guestUid];
    const bothDone = Boolean(hostScore?.finished && guestScore?.finished);
    if (!bothDone && activeRealtimeMatch.phase !== 'finished') return;
    if (announcedFinishedMatchRef.current.has(activeRealtimeMatch.matchId)) return;

    announcedFinishedMatchRef.current.add(activeRealtimeMatch.matchId);
    if (!myRealDoc?.muteInfo) {
      const subName = activeRealtimeMatch.agreedSubject
        ? SUBJECT_LABELS[activeRealtimeMatch.agreedSubject]
        : 'Tổng hợp';
      void sendRoomMessage(activeRoomCode, {
        uid: myUid,
        senderName: userDisplayName,
        text: `Solo 1v1 (${subName} K${activeRealtimeMatch.grade}): ${activeRealtimeMatch.hostName} ${hostScore?.score ?? 0} — ${guestScore?.score ?? 0} ${activeRealtimeMatch.guestName}.`,
        tone: 'normal',
      }).catch(() => undefined);
    }
  }, [activeRealtimeMatch, activeRoomCode, myUid, myRealDoc, userDisplayName]);

  // ============================================================================
  // HANDLERS — LOBBY & ROOM ENTRY/EXIT
  // ============================================================================

  const handleEnterRoom = async (code: string, spectate = false) => {
    if (!isVerifiedAuth || !myUid) {
      showToast('Vui lòng đăng nhập tài khoản Google đã xác thực.');
      return;
    }

    const cleanedCode = code.trim().toUpperCase();
    let targetRoom = rooms.find((r) => r.code === cleanedCode) ?? null;
    if (!targetRoom) {
      try {
        targetRoom = await getStudyRoomOnce(cleanedCode);
      } catch {
        targetRoom = null;
      }
    }

    if (!targetRoom) {
      showToast(`Không tìm thấy phòng có mã ${cleanedCode}.`);
      return;
    }

    if (!spectate && targetRoom.memberCount >= 6) {
      showToast('Phòng này đã đủ 6/6 ghế.');
      return;
    }

    setJoiningRoomCode(cleanedCode);
    leavingGuardRef.current = null;

    try {
      if (!spectate) {
        const joinedDoc = await joinStudyRoom(cleanedCode, {
          uid: myUid,
          name: userDisplayName,
          avatar: getInitials(userDisplayName),
          gradClass: pickGradientForUid(myUid),
          grade: myGradePref,
          activity: syncedActivity ?? 'verifying_doc',
          subject: syncedSubject ?? 'toan',
        });

        if (!joinedDoc.muteInfo) {
          void sendRoomMessage(cleanedCode, {
            uid: myUid,
            senderName: userDisplayName,
            text: `${userDisplayName} đã vào bàn học.`,
            tone: 'normal',
          }).catch(() => undefined);
        }
      } else {
        showToast(`Đang xem phòng ${cleanedCode} ở chế độ Giám sát Admin`);
      }

      setActiveRoomFallback(targetRoom);
      setIsSpectating(spectate);
      setActiveRoomCode(cleanedCode);
      setDemoBots([]);
      setLocalFeedNotes([]);
      setOpenRealtimeMatchId(null);
      setMobileTab('desk');
      setUnreadChat(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể vào phòng lúc này.';
      showToast(msg);
    } finally {
      setJoiningRoomCode(null);
    }
  };

  const handleLeaveRoom = async () => {
    if (!activeRoomCode) return;
    const roomToLeave = activeRoomCode;
    const wasSpectating = isSpectating;

    if (!wasSpectating && myUid) {
      leavingGuardRef.current = `${roomToLeave}:${myUid}`;
      if (!myRealDoc?.muteInfo) {
        await sendRoomMessage(roomToLeave, {
          uid: myUid,
          senderName: userDisplayName,
          text: `${userDisplayName} đã rời phòng.`,
          tone: 'normal',
        }).catch(() => undefined);
      }
      await leaveStudyRoom(roomToLeave, myUid);
    }

    setActiveRoomCode(null);
    setActiveRoomFallback(null);
    setIsSpectating(false);
    setDemoBots([]);
    setLocalFeedNotes([]);
    setOpenRealtimeMatchId(null);
    setLocalDuel((prev) => ({ ...prev, open: false }));
    showToast('Đã rời phòng — quay về Sảnh danh sách phòng.');
  };

  const handleJoinByCode = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCodeInput.trim().toUpperCase();
    if (!cleaned) return;
    void handleEnterRoom(cleaned, false);
    setJoinCodeInput('');
  };

  const handleAdminCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !myUid) return;
    const title = newRoomTitle.trim();
    if (!title) {
      showToast('Vui lòng nhập tên phòng học.');
      return;
    }
    setCreatingRoom(true);
    try {
      const code = generateRoomCode();
      await createStudyRoom({
        code,
        title,
        description:
          newRoomDesc.trim() ||
          'Phòng học đa khối 10–11–12, bóc câu hỏi trực tiếp từ kho đề StudyCheck.',
        createdByUid: myUid,
        createdByName: `${userDisplayName} (Admin)`,
      });
      setNewRoomTitle('');
      setNewRoomDesc('');
      setCreateModalOpen(false);
      showToast(`Đã tạo phòng realtime mới: ${code}`);
    } catch {
      showToast('Không thể tạo phòng mới. Kiểm tra quyền Admin hoặc mạng.');
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleAdminDeleteRoom = async (room: StudyRoomDoc) => {
    if (!isAdmin) return;
    const ok = window.confirm(`Xóa phòng "${room.title}" (${room.code}) khỏi sảnh?`);
    if (!ok) return;
    try {
      await deleteStudyRoom(room.code);
      showToast(`Đã xóa phòng ${room.code}`);
    } catch {
      showToast('Không thể xóa phòng này.');
    }
  };

  // ============================================================================
  // HANDLERS — INSIDE ROOM CONTROLS
  // ============================================================================

  const handleToggleDemoBots = () => {
    if (!activeRoom) return;
    if (hasDemoBots) {
      setDemoBots([]);
      pushLocalNote('Đã tắt bạn mẫu cục bộ — phòng hiển thị sĩ số thật.');
      showToast('Đã tắt tổ mẫu');
    } else {
      const slotsLeft = Math.max(0, 6 - activeRealDocs.length);
      if (slotsLeft === 0) {
        showToast('Phòng đã đủ 6/6 thành viên thật.');
        return;
      }
      setDemoBots(DEMO_TEST_BOTS.slice(0, slotsLeft));
      pushLocalNote(
        'Đã bật bạn mẫu cục bộ (chỉ hiện trên máy bạn) để test giao diện đủ ghế, Solo/3-3 và Mute.'
      );
      showToast('Đã bật bạn mẫu cục bộ để test');
    }
  };

  const handleUpdateMyField = async (
    key: 'grade' | 'activity' | 'subject',
    value: GradeLevel | SquadActivityType | SubjectId
  ) => {
    if (!activeRoomCode || !myUid || isSpectating) return;
    if (key === 'grade') setMyGradePref(value as GradeLevel);

    try {
      await updateRoomMemberFields(activeRoomCode, myUid, {
        [key]: value,
      });

      if (key === 'grade') {
        showToast(`Đã chọn Khối ${value} — Solo 1v1 sẽ ghép cặp cùng Khối ${value}`);
      }
      if (key === 'activity' && !myRealDoc?.muteInfo) {
        const nextAct = value as SquadActivityType;
        const sub = myRealDoc?.subject ?? 'toan';
        void sendRoomMessage(activeRoomCode, {
          uid: myUid,
          senderName: userDisplayName,
          text: `${userDisplayName} chuyển sang: ${ACTIVITY_META[nextAct].label} (${SUBJECT_LABELS[sub]}).`,
          tone: 'normal',
        }).catch(() => undefined);
      }
    } catch {
      showToast('Không thể cập nhật trạng thái lên máy chủ.');
    }
  };

  const handleToggleTimerRunning = async () => {
    if (!activeRoomCode || !myUid || !myRealDoc || isSpectating) return;
    const now = Date.now();
    try {
      if (myRealDoc.isRunning) {
        const elapsed = computeMemberElapsedSeconds(myRealDoc, now);
        await updateRoomMemberFields(activeRoomCode, myUid, {
          isRunning: false,
          accumulatedSeconds: elapsed,
          lastActiveAt: now,
        });
      } else {
        await updateRoomMemberFields(activeRoomCode, myUid, {
          isRunning: true,
          sessionStartedAt: now,
          lastActiveAt: now,
        });
      }
    } catch {
      showToast('Không thể cập nhật trạng thái đồng hồ.');
    }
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

  const handleCheer = async (member: SquadMember) => {
    if (!activeRoomCode) return;
    setBurstMemberId(member.id);
    if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
    burstTimerRef.current = window.setTimeout(() => setBurstMemberId(null), 850);

    if (member.isDemo) {
      setDemoBots((prev) =>
        prev.map((b) => (b.id === member.id ? { ...b, cheers: b.cheers + 1 } : b))
      );
      showToast(`Đã gửi cổ vũ tới ${member.name}!`);
      return;
    }

    try {
      await cheerRoomMember(activeRoomCode, member.id);
      showToast(`Đã gửi cổ vũ tới ${member.name}!`);
    } catch {
      showToast('Không thể gửi cổ vũ lúc này.');
    }
  };

  // Admin Confirm Mute with Reason
  const handleConfirmMute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !muteTarget || !activeRoomCode || !myUid) return;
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

    if (muteTarget.isDemo) {
      setDemoBots((prev) =>
        prev.map((b) => (b.id === muteTarget.id ? { ...b, muteInfo: record } : b))
      );
      pushLocalNote(
        `Admin ${userDisplayName} đã Mute ${muteTarget.name} (mẫu). Lý do: "${reason}".`,
        'warning'
      );
      showToast(`Đã Mute ${muteTarget.name}`);
      setMuteTarget(null);
      return;
    }

    try {
      await setMemberMuteStatus(activeRoomCode, muteTarget.id, record);
      await sendRoomMessage(activeRoomCode, {
        uid: myUid,
        senderName: `${userDisplayName} (Admin)`,
        text: `Admin ${userDisplayName} đã Mute ${muteTarget.name.replace(' (Bạn)', '')}. Lý do: "${reason}".`,
        tone: 'warning',
      }).catch(() => undefined);
      showToast(`Đã Mute ${muteTarget.name}`);
      setMuteTarget(null);
    } catch {
      showToast('Không thể thực hiện Mute. Kiểm tra quyền Admin.');
    }
  };

  const handleUnmute = async (member: SquadMember) => {
    if (!isAdmin || !activeRoomCode || !myUid) return;
    if (member.isDemo) {
      setDemoBots((prev) =>
        prev.map((b) => (b.id === member.id ? { ...b, muteInfo: null } : b))
      );
      pushLocalNote(`Admin ${userDisplayName} đã gỡ Mute cho ${member.name} (mẫu).`);
      showToast(`Đã gỡ Mute cho ${member.name}`);
      return;
    }

    try {
      await setMemberMuteStatus(activeRoomCode, member.id, null);
      await sendRoomMessage(activeRoomCode, {
        uid: myUid,
        senderName: `${userDisplayName} (Admin)`,
        text: `Admin ${userDisplayName} đã gỡ Mute cho ${member.name.replace(' (Bạn)', '')}.`,
        tone: 'normal',
      }).catch(() => undefined);
      showToast(`Đã gỡ Mute cho ${member.name}`);
    } catch {
      showToast('Không thể gỡ Mute lúc này.');
    }
  };

  const handleAdminRemoveSeat = async (member: SquadMember) => {
    if (!isAdmin || !activeRoomCode || member.isDemo) return;
    try {
      await removeMemberSeat(activeRoomCode, member.id);
      if (myUid) {
        void sendRoomMessage(activeRoomCode, {
          uid: myUid,
          senderName: `${userDisplayName} (Admin)`,
          text: `Admin ${userDisplayName} đã dọn ghế của ${member.name.replace(' (Bạn)', '')}.`,
          tone: 'normal',
        }).catch(() => undefined);
      }
      showToast(`Đã dọn ghế của ${member.name}`);
    } catch {
      showToast('Không thể xóa ghế thành viên này.');
    }
  };

  const handleAdminCleanGhosts = async () => {
    if (!isAdmin || !activeRoomCode || ghostRealDocs.length === 0) return;
    setCleaningGhosts(true);
    try {
      await cleanGhostMemberSeats(
        activeRoomCode,
        ghostRealDocs.map((g) => g.uid)
      );
      showToast(`Đã dọn ${ghostRealDocs.length} ghế ma (không hoạt động > 5 phút).`);
    } catch {
      showToast('Không thể dọn ghế ma lúc này.');
    } finally {
      setCleaningGhosts(false);
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoomCode || !myUid) return;
    if (me?.muteInfo && !isAdmin) {
      showToast(`Bạn đang bị tắt chat: ${me.muteInfo.reason}`);
      return;
    }
    const txt = chatInput.trim();
    if (!txt || sendingChat) return;

    setSendingChat(true);
    try {
      const senderLabel = `${userDisplayName}${isSpectating ? ' (Admin)' : ''}`;
      await sendRoomMessage(activeRoomCode, {
        uid: myUid,
        senderName: senderLabel,
        text: `${senderLabel}: ${txt}`,
        tone: 'normal',
      });
      setChatInput('');
    } catch {
      showToast('Không thể gửi tin nhắn (có thể bạn đang bị Mute hoặc mất mạng).');
    } finally {
      setSendingChat(false);
    }
  };

  // ============================================================================
  // HANDLERS — REALTIME SOLO 1v1 & LOCAL/DEMO DUELS
  // ============================================================================

  const startLocalDemoDuel = async (mode: 'solo_1v1' | 'team_3v3', targetOpponent?: SquadMember) => {
    if (!me) return;
    const others = members.filter((m) => !m.isMe);
    const desiredSub: SubjectId =
      duelSubjectFilter === 'all' ? me.subject : duelSubjectFilter;
    let matchExams: ExamDocument[];
    try { matchExams = await loadMatchExams(me.grade, desiredSub); }
    catch {
      showToast('Không thể tải bộ đề thi đấu, vui lòng thử lại.');
      return;
    }
    const flatQuestions = buildFiveMatchQuestions(matchExams, me.grade, desiredSub, 5);
    const pickedQuestions = flatQuestions.map(flatToRealQuestion);

    if (mode === 'solo_1v1') {
      const opp = targetOpponent ?? others[0];
      if (!opp) return;
      setLocalDuel({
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
      if (members.length !== 6) {
        showToast('Chia phe 3-3 cần đủ 6 thành viên trong phòng.');
        return;
      }
      const teamA = [me, others[0], others[1]];
      const teamB = [others[2], others[3], others[4]];
      setLocalDuel({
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

  const handleOpenSolo = async (opponentId?: string) => {
    if (!me || !myUid || !activeRoomCode || isSpectating) return;
    const others = members.filter((m) => !m.isMe);
    if (others.length < 1) {
      showToast('Cần ít nhất 2 thành viên trong phòng để Solo 1v1.');
      return;
    }

    const explicitOpp = opponentId ? others.find((m) => m.id === opponentId) : undefined;
    const pickedOpp = explicitOpp ?? sameGradeRealOthers[0] ?? others[0];
    if (!pickedOpp) return;

    // Demo bot -> run local demo Solo 1v1
    if (pickedOpp.isDemo) {
      startLocalDemoDuel('solo_1v1', pickedOpp);
      return;
    }

    // Real user -> enforce same-grade Solo 1v1 Realtime
    if (pickedOpp.grade !== me.grade) {
      showToast(
        `Solo 1v1 thời gian thực chỉ ghép 2 bạn cùng khối (bạn Khối ${me.grade}, ${pickedOpp.name} Khối ${pickedOpp.grade}).`
      );
      return;
    }

    if (activeRealtimeMatch && activeRealtimeMatch.phase !== 'finished') {
      showToast('Bạn đang có một trận Solo 1v1 chưa hoàn tất.');
      return;
    }

    const initialSub: SubjectId =
      duelSubjectFilter === 'all' ? me.subject : duelSubjectFilter;

    try {
      const created = await createSoloMatch({
        roomCode: activeRoomCode,
        grade: me.grade,
        hostUid: myUid,
        hostName: userDisplayName,
        guestUid: pickedOpp.id,
        guestName: pickedOpp.name,
        initialSubject: initialSub,
      });
      setOpenRealtimeMatchId(created.matchId);
      showToast(`Đã gửi lời mời Solo 1v1 tới ${pickedOpp.name}!`);
    } catch {
      showToast('Không thể tạo trận Solo 1v1 lúc này.');
    }
  };

  const handleRealtimeSubjectChange = async (subject: SubjectId) => {
    if (!activeRealtimeMatch || !activeRoomCode || !myUid) return;
    const role = activeRealtimeMatch.hostUid === myUid ? 'host' : 'guest';
    try {
      await updateSoloMatchSubject(activeRoomCode, activeRealtimeMatch.matchId, role, subject);
    } catch {
      showToast('Không thể cập nhật môn thi đấu.');
    }
  };

  const handleRealtimeToggleReady = async () => {
    if (!activeRealtimeMatch || !activeRoomCode || !myUid) return;
    if (activeRealtimeMatch.hostSubject !== activeRealtimeMatch.guestSubject) {
      showToast('Hai bạn cần chọn cùng 1 môn trước khi bấm Sẵn sàng!');
      return;
    }
    const isHost = activeRealtimeMatch.hostUid === myUid;
    const nextReady = isHost ? !activeRealtimeMatch.hostReady : !activeRealtimeMatch.guestReady;
    try {
      await setSoloMatchReady(
        activeRoomCode,
        activeRealtimeMatch.matchId,
        isHost ? 'host' : 'guest',
        nextReady
      );
    } catch {
      showToast('Không thể cập nhật trạng thái Sẵn sàng.');
    }
  };

  const handleRealtimeCancelMatch = async () => {
    if (!activeRealtimeMatch || !activeRoomCode) return;
    const matchId = activeRealtimeMatch.matchId;
    setDismissedMatchIds((prev) => ({ ...prev, [matchId]: true }));
    setOpenRealtimeMatchId(null);
    if (activeRealtimeMatch.phase === 'agree_subject') {
      await cancelOrDeleteSoloMatch(activeRoomCode, matchId).catch(() => undefined);
    }
  };

  const handleRealtimeAnswer = async (optionIdx: number) => {
    if (!activeRealtimeMatch || !activeRoomCode || !myUid) return;
    if (activeRealtimeMatch.phase !== 'playing') return;
    if (rtSelectedOption !== null) return;

    const myScore = activeRealtimeMatch.scores[myUid] ?? {
      score: 0,
      correct: 0,
      qIndex: 0,
      finished: false,
    };
    if (myScore.finished) return;

    const q = activeRealtimeMatch.questions[rtLocalQIndex];
    if (!q) return;

    const isRight = optionIdx === q.correctIndex;
    const nextScore = myScore.score + (isRight ? 100 : 0);
    const nextCorrect = myScore.correct + (isRight ? 1 : 0);
    const totalQ = activeRealtimeMatch.questions.length;
    const isLast = rtLocalQIndex + 1 >= totalQ;

    const oppUid =
      activeRealtimeMatch.hostUid === myUid
        ? activeRealtimeMatch.guestUid
        : activeRealtimeMatch.hostUid;
    const oppFinished = Boolean(activeRealtimeMatch.scores[oppUid]?.finished);

    setRtSelectedOption(optionIdx);
    setRtLastFeedback({
      isRight,
      text: `${isRight ? 'Chính xác (+100đ)!' : 'Chưa đúng (+0đ).'} ${q.explanation}`,
    });
    if (!isRight) {
      setRtWrongList((prev) => [...prev, q]);
    }

    try {
      await updateSoloMatchPlayerScore(
        activeRoomCode,
        activeRealtimeMatch.matchId,
        myUid,
        {
          score: nextScore,
          correct: nextCorrect,
          qIndex: isLast ? totalQ : rtLocalQIndex + 1,
          finished: isLast,
        },
        isLast && oppFinished
      );
    } catch {
      showToast('Không thể đồng bộ điểm câu này.');
    }

    if (rtNextQTimerRef.current) window.clearTimeout(rtNextQTimerRef.current);
    rtNextQTimerRef.current = window.setTimeout(() => {
      if (!isLast) {
        setRtLocalQIndex((prev) => prev + 1);
      }
      setRtSelectedOption(null);
      setRtLastFeedback(null);
    }, 1250);
  };

  const handleSaveRealtimeMistakes = () => {
    if (rtSavedMistakes || rtWrongList.length === 0) return;
    onSaveWrongQuestions?.(
      rtWrongList.map((q) => ({
        subjectLabel: q.subjectLabel,
        prompt: q.prompt,
        explanation: q.explanation,
      }))
    );
    setRtSavedMistakes(true);
    showToast(`Đã lưu ${rtWrongList.length} câu sai vào Sổ tay Lỗi sai!`);
  };

  const handleDismissFinishedRealtimeMatch = () => {
    if (!activeRealtimeMatch) return;
    setDismissedMatchIds((prev) => ({
      ...prev,
      [activeRealtimeMatch.matchId]: true,
    }));
    setOpenRealtimeMatchId(null);
  };

  const handleRematchRealtime = async () => {
    if (!activeRealtimeMatch || !activeRoomCode || !myUid) return;
    const prevId = activeRealtimeMatch.matchId;
    const oppUid =
      activeRealtimeMatch.hostUid === myUid
        ? activeRealtimeMatch.guestUid
        : activeRealtimeMatch.hostUid;
    const oppName =
      activeRealtimeMatch.hostUid === myUid
        ? activeRealtimeMatch.guestName
        : activeRealtimeMatch.hostName;
    const nextSubject: SubjectId =
      activeRealtimeMatch.agreedSubject ?? activeRealtimeMatch.hostSubject;

    setDismissedMatchIds((prev) => ({ ...prev, [prevId]: true }));
    try {
      const created = await createSoloMatch({
        roomCode: activeRoomCode,
        grade: activeRealtimeMatch.grade,
        hostUid: myUid,
        hostName: userDisplayName,
        guestUid: oppUid,
        guestName: oppName,
        initialSubject: nextSubject,
      });
      setOpenRealtimeMatchId(created.matchId);
    } catch {
      showToast('Không thể tạo ván đấu mới.');
    }
  };

  // Local Demo Duel answer handler
  const handleLocalDuelAnswer = (optionIdx: number) => {
    if (localDuel.selectedOption !== null || localDuel.finished || !me) return;
    const q = localDuel.questions[localDuel.qIndex];
    const isRight = optionIdx === q.correctIndex;

    let addLeft = 0;
    let addRight = 0;
    let feedbackText = '';

    if (localDuel.mode === 'solo_1v1') {
      const oppRight = Math.random() < 0.62;
      addLeft = isRight ? 100 : 0;
      addRight = oppRight ? 100 : 0;
      feedbackText = `${isRight ? 'Chính xác (+100đ)!' : 'Chưa đúng (+0đ).'} Đối thủ mẫu ${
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

    const nextLeft = localDuel.leftScore + addLeft;
    const nextRight = localDuel.rightScore + addRight;
    const nextCorrect = localDuel.myCorrect + (isRight ? 1 : 0);
    const nextWrong = isRight ? localDuel.wrongList : [...localDuel.wrongList, q];

    setLocalDuel((prev) => ({
      ...prev,
      selectedOption: optionIdx,
      leftScore: nextLeft,
      rightScore: nextRight,
      myCorrect: nextCorrect,
      wrongList: nextWrong,
      lastFeedback: { isRight, text: feedbackText },
    }));

    window.setTimeout(() => {
      setLocalDuel((prev) => {
        if (!prev.open) return prev;
        if (prev.qIndex + 1 >= prev.questions.length) {
          pushLocalNote(
            prev.mode === 'solo_1v1' && prev.opponent
              ? `Solo 1v1 (Demo): Bạn (K${me.grade}) ${nextLeft} — ${nextRight} ${prev.opponent.name}.`
              : `Chia phe 3-3 (Demo): Đội Xanh ${nextLeft} — ${nextRight} Đội Đỏ.`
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
    }, 1400);
  };

  const handleSaveLocalMistakes = () => {
    if (localDuel.savedMistakesThisMatch || localDuel.wrongList.length === 0) return;
    onSaveWrongQuestions?.(
      localDuel.wrongList.map((q) => ({
        subjectLabel: q.subjectLabel,
        prompt: q.prompt,
        explanation: q.explanation,
      }))
    );
    setLocalDuel((prev) => ({ ...prev, savedMistakesThisMatch: true }));
    showToast(`Đã lưu ${localDuel.wrongList.length} câu sai vào Sổ tay Lỗi sai!`);
  };

  const filteredLobbyRooms = useMemo(() => {
    if (lobbyFilter === 'open') return rooms.filter((r) => r.memberCount < 6);
    return rooms;
  }, [rooms, lobbyFilter]);

  const totalLocalPts = localDuel.leftScore + localDuel.rightScore;
  const localTugLeftPct =
    totalLocalPts === 0
      ? 50
      : Math.max(12, Math.min(88, Math.round((localDuel.leftScore / totalLocalPts) * 100)));

  // Derived realtime match display helpers
  const rtView = useMemo(() => {
    if (!activeRealtimeMatch || !myUid) return null;
    const isHost = activeRealtimeMatch.hostUid === myUid;
    const oppUid = isHost ? activeRealtimeMatch.guestUid : activeRealtimeMatch.hostUid;
    const oppName = isHost ? activeRealtimeMatch.guestName : activeRealtimeMatch.hostName;
    const myName = isHost ? activeRealtimeMatch.hostName : activeRealtimeMatch.guestName;
    const mySubject = isHost ? activeRealtimeMatch.hostSubject : activeRealtimeMatch.guestSubject;
    const oppSubject = isHost ? activeRealtimeMatch.guestSubject : activeRealtimeMatch.hostSubject;
    const myReady = isHost ? activeRealtimeMatch.hostReady : activeRealtimeMatch.guestReady;
    const oppReady = isHost ? activeRealtimeMatch.guestReady : activeRealtimeMatch.hostReady;
    const subjectsMatch = activeRealtimeMatch.hostSubject === activeRealtimeMatch.guestSubject;

    const myScoreObj = activeRealtimeMatch.scores[myUid] ?? {
      score: 0,
      correct: 0,
      qIndex: 0,
      finished: false,
    };
    const oppScoreObj = activeRealtimeMatch.scores[oppUid] ?? {
      score: 0,
      correct: 0,
      qIndex: 0,
      finished: false,
    };

    const totalPts = myScoreObj.score + oppScoreObj.score;
    const leftPct =
      totalPts === 0
        ? 50
        : Math.max(12, Math.min(88, Math.round((myScoreObj.score / totalPts) * 100)));

    const bothFinished =
      activeRealtimeMatch.phase === 'finished' ||
      (myScoreObj.finished && oppScoreObj.finished);

    return {
      isHost,
      oppUid,
      oppName,
      myName,
      mySubject,
      oppSubject,
      myReady,
      oppReady,
      subjectsMatch,
      myScoreObj,
      oppScoreObj,
      totalPts,
      leftPct,
      bothFinished,
    };
  }, [activeRealtimeMatch, myUid]);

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
      {/* VIEW A: ROOM LOBBY (REALTIME FIRESTORE ROOMS)                     */}
      {/* ================================================================= */}
      {!activeRoom && (
        <>
          <section className="rounded-3xl border-2 border-sky-200/80 bg-gradient-to-br from-white/95 via-sky-50/70 to-violet-50/70 p-4 sm:p-6 shadow-sm backdrop-blur-md dark:border-sky-800/60 dark:from-slate-900/90 dark:via-slate-900/85 dark:to-indigo-950/60">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                    <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                    Realtime • {rooms.filter((r) => r.memberCount < 6).length}/{rooms.length} phòng còn ghế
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
                      Quyền Admin: Tạo · Giám sát · Mute · Dọn ghế
                    </span>
                  )}
                </div>

                <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                  Sảnh Phòng Học Nhóm — Study Squad Realtime
                </h2>
                <p className="max-w-2xl text-sm text-slate-600 dark:text-slate-300">
                  Chọn một phòng đang mở bên dưới hoặc nhập mã phòng để học cùng tối đa 6 tài khoản
                  Google theo thời gian thực (chat, cổ vũ, Solo 1v1 cùng khối thống nhất môn).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <form onSubmit={handleJoinByCode} className="inline-flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={12}
                    value={joinCodeInput}
                    onChange={(e) => setJoinCodeInput(e.target.value)}
                    placeholder="Nhập mã SC-..."
                    className="w-36 rounded-2xl border border-sky-200 bg-white px-3.5 py-2.5 font-mono text-xs sm:text-sm font-bold uppercase text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={!isVerifiedAuth || Boolean(joiningRoomCode)}
                    className="inline-flex items-center gap-1.5 rounded-2xl bg-sky-600 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-white hover:bg-sky-500 disabled:opacity-45 transition-colors"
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
                  Còn ghế trống ({rooms.filter((r) => r.memberCount < 6).length})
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

          {roomsError && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm font-semibold text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
              {roomsError}
            </div>
          )}

          {roomsLoading ? (
            <div className="flex items-center justify-center gap-2 rounded-3xl border border-sky-200/70 bg-white/80 py-12 text-sm font-bold text-slate-600 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300">
              <Loader2 className="h-5 w-5 animate-spin text-sky-500" />
              Đang đồng bộ danh sách phòng học realtime...
            </div>
          ) : filteredLobbyRooms.length === 0 ? (
            <div className="rounded-3xl border-2 border-dashed border-sky-200 bg-white/75 p-8 text-center text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300">
              <Users className="mx-auto mb-2 h-8 w-8 text-sky-400" />
              <p className="font-bold">Chưa có phòng học nào phù hợp bộ lọc hiện tại.</p>
              {isAdmin && (
                <p className="mt-1 text-xs">
                  Bạn có thể bấm &ldquo;Tạo phòng mới&rdquo; ở góc trên để mở phòng ngay.
                </p>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {filteredLobbyRooms.map((room) => {
                const occupied = Math.max(0, Math.min(6, room.memberCount || 0));
                const isFull = occupied >= 6;
                const isJoiningThis = joiningRoomCode === room.code;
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
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                              isFull
                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                                : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                            }`}
                          >
                            {occupied}/6 ghế {isFull ? '• Đã đầy' : '• Còn trống'}
                          </span>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => void handleAdminDeleteRoom(room)}
                              title="Xóa phòng (Admin)"
                              className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                        {room.title}
                      </h3>
                      <p className="text-sm text-slate-600 dark:text-slate-300">
                        {room.description}
                      </p>

                      {/* 6 Live Seat Dots */}
                      <div className="flex items-center gap-1.5 pt-1">
                        {Array.from({ length: 6 }).map((_, idx) => {
                          if (idx < occupied) {
                            return (
                              <span
                                key={`occ_${idx}`}
                                title="Ghế đang có người học"
                                className="flex h-6 w-6 items-center justify-center rounded-full border border-sky-300 bg-gradient-to-br from-sky-400 to-indigo-500 text-[10px] font-extrabold text-white shadow-sm"
                              >
                                {idx + 1}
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
                        disabled={isFull || Boolean(joiningRoomCode)}
                        onClick={() => void handleEnterRoom(room.code, false)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-600 px-3.5 py-2 text-xs sm:text-sm font-extrabold text-white hover:brightness-105 disabled:opacity-40 transition-all"
                      >
                        {isJoiningThis ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <LogIn className="h-4 w-4" />
                        )}
                        {isJoiningThis ? 'Đang vào...' : 'Vào phòng'}
                      </button>

                      {isAdmin && (
                        <button
                          type="button"
                          disabled={Boolean(joiningRoomCode)}
                          onClick={() => void handleEnterRoom(room.code, true)}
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
          )}
        </>
      )}

      {/* ================================================================= */}
      {/* VIEW B: INSIDE ACTIVE STUDY ROOM (REALTIME)                       */}
      {/* ================================================================= */}
      {activeRoom && (
        <>
          <section className="rounded-3xl border-2 border-sky-200/80 bg-gradient-to-br from-white/95 via-sky-50/70 to-violet-50/70 p-4 sm:p-6 shadow-sm backdrop-blur-md dark:border-sky-800/60 dark:from-slate-900/90 dark:via-slate-900/85 dark:to-indigo-950/60">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleLeaveRoom()}
                    className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-extrabold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300 transition-colors"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Rời phòng
                  </button>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                    <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                    {members.length}/6 ghế ({activeRealDocs.length} thật)
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyCode(activeRoom.code)}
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
                  {isAdmin && ghostRealDocs.length > 0 && (
                    <button
                      type="button"
                      disabled={cleaningGhosts}
                      onClick={() => void handleAdminCleanGhosts()}
                      className="inline-flex items-center gap-1 rounded-full border border-orange-300 bg-orange-100 px-3 py-1 text-xs font-extrabold text-orange-800 hover:bg-orange-200 disabled:opacity-50 dark:border-orange-700 dark:bg-orange-950/50 dark:text-orange-300 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {cleaningGhosts
                        ? 'Đang dọn...'
                        : `Dọn ${ghostRealDocs.length} ghế ma`}
                    </button>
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
                  onClick={() => startLocalDemoDuel('team_3v3')}
                  className="inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-sky-500 via-indigo-500 to-violet-500 px-5 py-3 text-sm font-extrabold text-white shadow-md hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40 transition-all"
                >
                  <Swords className="h-4 w-4" />
                  Chia phe 3-3
                </button>
                <button
                  type="button"
                  disabled={!canSolo || examBankLoading}
                  onClick={() => void handleOpenSolo()}
                  className="inline-flex items-center justify-center gap-2 rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-200 via-amber-300 to-orange-300 px-5 py-3 text-sm font-extrabold text-amber-950 shadow-sm hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40 transition-all"
                >
                  <Flame className="h-4 w-4" />
                  Solo 1v1 nhanh
                </button>
              </div>
            </div>

            {/* 6-Seat Bar + Duel Subject Selector + Local Demo Toggle */}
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
                  ) : sameGradeRealOthers.length > 0 ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-sky-500" />
                      Có {sameGradeRealOthers.length} bạn cùng Khối {currentGrade} sẵn sàng Solo 1v1
                      realtime!
                    </>
                  ) : (
                    <>
                      <Lock className="h-4 w-4 text-amber-500" />
                      Còn {Math.max(0, 6 - members.length)} ghế trống • Chia sẻ mã {activeRoom.code}{' '}
                      để mời bạn.
                    </>
                  )}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label className="inline-flex items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-2.5 py-1.5 font-bold text-violet-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
                  <span>Môn gợi ý:</span>
                  <select
                    value={duelSubjectFilter}
                    onChange={(e) => setDuelSubjectFilter(e.target.value as SubjectId | 'all')}
                    className="cursor-pointer rounded-lg bg-white px-2 py-0.5 font-extrabold text-slate-900 outline-none dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="all" className={OPTION_DARK_CLS}>
                      Theo môn đang học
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

          {/* Active Mute Notice Banner (Realtime) */}
          {mutedMembers.length > 0 && (
            <div className="space-y-2">
              {mutedMembers.map((m) => (
                <div
                  key={`mute_banner_${m.id}`}
                  className="flex flex-col gap-2 rounded-2xl border-2 border-rose-300 bg-rose-50/95 p-3.5 text-xs sm:text-sm text-rose-900 shadow-sm dark:border-rose-700/80 dark:bg-rose-950/50 dark:text-rose-200 sm:flex-row sm:items-center sm:justify-between"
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
                      onClick={() => void handleUnmute(m)}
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
              {/* Personal Focus Bar */}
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
                          {me.isRunning ? 'Đang tính giờ' : 'Đang tạm dừng'}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={me.grade}
                        onChange={(e) =>
                          void handleUpdateMyField('grade', e.target.value as GradeLevel)
                        }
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
                        onChange={(e) =>
                          void handleUpdateMyField(
                            'activity',
                            e.target.value as SquadActivityType
                          )
                        }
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
                        onChange={(e) =>
                          void handleUpdateMyField('subject', e.target.value as SubjectId)
                        }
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
                        onClick={() => void handleToggleTimerRunning()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs sm:text-sm font-extrabold text-white hover:opacity-90 dark:bg-sky-500 transition-opacity"
                      >
                        {me.isRunning ? (
                          <Pause className="h-3.5 w-3.5" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                        {me.isRunning ? 'Tạm dừng' : 'Tiếp tục'}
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
                  const isSameGradeAsMe = Boolean(me && m.grade === me.grade);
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
                          onClick={() => void handleCheer(m)}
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
                                  void handleUnmute(m);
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

                          {isAdmin && !m.isMe && !m.isDemo && (
                            <button
                              type="button"
                              onClick={() => void handleAdminRemoveSeat(m)}
                              title="Dọn ghế / Mời khỏi phòng (Admin)"
                              className="inline-flex items-center justify-center rounded-xl border border-slate-300 bg-slate-50 p-1.5 text-slate-600 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                            >
                              <UserMinus className="h-3.5 w-3.5" />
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
                              onClick={() => void handleOpenSolo(m.id)}
                              title={
                                !m.isDemo && !isSameGradeAsMe
                                  ? `Solo realtime yêu cầu cùng khối (Khối ${currentGrade})`
                                  : 'Thách đấu Solo 1v1'
                              }
                              className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-extrabold disabled:opacity-45 transition-colors ${
                                !m.isDemo && !isSameGradeAsMe
                                  ? 'border-slate-200 bg-slate-100 text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400'
                                  : 'border-amber-300 bg-amber-100 text-amber-900 hover:bg-amber-200 dark:border-amber-600/50 dark:bg-amber-500/20 dark:text-amber-300'
                              }`}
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
                      onClick={() => void handleCopyCode(activeRoom.code)}
                      className="text-[11px] font-bold text-sky-600 hover:underline dark:text-sky-400"
                    >
                      Sao chép mã {activeRoom.code} để mời bạn
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Right: Realtime Activity & Chat */}
            <aside className={`lg:col-span-4 ${mobileTab === 'desk' ? 'hidden lg:block' : ''}`}>
              <div className="flex h-[560px] flex-col rounded-3xl border border-pink-200/80 bg-white/90 p-4 shadow-sm backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/85">
                <div className="flex items-center justify-between border-b border-pink-100 pb-3 dark:border-slate-800">
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Hoạt động &amp; Chat tổ
                  </h3>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    Realtime
                  </span>
                </div>

                <div className="flex-1 space-y-2.5 overflow-y-auto py-3 pr-1">
                  {feedEntries.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                      Chưa có tin nhắn nào trong phòng {activeRoom.code}. Hãy gửi lời chào cả tổ!
                    </div>
                  ) : (
                    feedEntries.map((entry) => (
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
                    ))
                  )}
                </div>

                {me?.muteInfo && !isAdmin ? (
                  <div className="mt-2 rounded-2xl border-2 border-rose-300 bg-rose-50 p-3 text-xs font-bold text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
                    🔇 Bạn đang bị tắt quyền chat. Lý do: {me.muteInfo.reason}
                  </div>
                ) : (
                  <form
                    onSubmit={(e) => void handleSendChat(e)}
                    className="flex gap-2 border-t border-pink-100 pt-3 dark:border-slate-800"
                  >
                    <input
                      type="text"
                      maxLength={220}
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder="Nhắn cổ vũ cả tổ..."
                      className="flex-1 rounded-2xl border border-pink-200 bg-white/90 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-violet-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <button
                      type="submit"
                      disabled={sendingChat}
                      aria-label="Gửi tin nhắn"
                      className="inline-flex items-center justify-center rounded-2xl bg-gradient-to-r from-sky-500 to-violet-500 px-4 py-2.5 text-sm font-extrabold text-white hover:brightness-105 disabled:opacity-50 transition-all"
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
            onSubmit={(e) => void handleAdminCreateRoom(e)}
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
                  maxLength={200}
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
                disabled={creatingRoom}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {creatingRoom && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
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
            onSubmit={(e) => void handleConfirmMute(e)}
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
              báo đỏ kèm lý do sẽ lập tức xuất hiện trên màn hình của thành viên này.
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
                maxLength={160}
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
      {/* MODAL 3: REALTIME SOLO 1v1 (THỐNG NHẤT MÔN & THI ĐẤU CÙNG BỘ ĐỀ) */}
      {/* ================================================================= */}
      {activeRealtimeMatch && rtView && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 sm:p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-3xl border-2 border-violet-300 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            {/* Header */}
            <div className="flex items-center justify-between gap-2 border-b border-violet-100 bg-gradient-to-r from-sky-50 via-violet-50 to-amber-50 px-5 py-4 dark:border-slate-800 dark:from-slate-900 dark:via-indigo-950/60 dark:to-slate-900">
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-extrabold text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-200">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    Solo 1v1 Realtime
                  </span>
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-200">
                    Cùng Khối {activeRealtimeMatch.grade}
                  </span>
                  {activeRealtimeMatch.agreedSubject && (
                    <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                      Môn: {SUBJECT_LABELS[activeRealtimeMatch.agreedSubject]}
                    </span>
                  )}
                </div>
                <h3 className="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
                  {rtView.myName} vs {rtView.oppName}
                </h3>
              </div>

              <button
                type="button"
                onClick={() =>
                  activeRealtimeMatch.phase === 'agree_subject'
                    ? void handleRealtimeCancelMatch()
                    : handleDismissFinishedRealtimeMatch()
                }
                className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white/80 text-slate-500 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:hover:text-white"
                aria-label="Đóng"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* PHASE 1: AGREE SUBJECT */}
            {activeRealtimeMatch.phase === 'agree_subject' && (
              <div className="space-y-4 p-5">
                <div className="rounded-2xl border border-sky-200 bg-sky-50/80 p-3.5 text-xs sm:text-sm text-sky-900 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200">
                  Cả 2 bạn cùng <strong>Khối {activeRealtimeMatch.grade}</strong> hãy chọn{' '}
                  <strong>trùng 1 môn học</strong> rồi cùng bấm <strong>Sẵn sàng</strong> để hệ
                  thống bóc chung 5 câu trắc nghiệm từ kho đề thật.
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {/* My Choice */}
                  <div className="rounded-2xl border-2 border-sky-300 bg-sky-50/50 p-4 dark:border-sky-700 dark:bg-sky-950/30">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-sky-800 dark:text-sky-300">
                        {rtView.myName} (Bạn)
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                          rtView.myReady
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300'
                            : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {rtView.myReady ? '✓ Đã sẵn sàng' : 'Chưa sẵn sàng'}
                      </span>
                    </div>

                    <label className="mt-3 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      Môn bạn chọn:
                    </label>
                    <select
                      value={rtView.mySubject}
                      onChange={(e) =>
                        void handleRealtimeSubjectChange(e.target.value as SubjectId)
                      }
                      className="mt-1 w-full rounded-xl border border-sky-300 bg-white px-3 py-2 text-sm font-extrabold text-slate-900 outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      {SELECTABLE_SUBJECTS.map((subId) => (
                        <option key={subId} value={subId} className={OPTION_DARK_CLS}>
                          {SUBJECT_LABELS[subId]}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Opponent Choice */}
                  <div className="rounded-2xl border-2 border-rose-200 bg-rose-50/50 p-4 dark:border-rose-800/70 dark:bg-rose-950/30">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-rose-800 dark:text-rose-300">
                        {rtView.oppName}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                          rtView.oppReady
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300'
                            : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {rtView.oppReady ? '✓ Đã sẵn sàng' : 'Đang chọn...'}
                      </span>
                    </div>

                    <div className="mt-3 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      Môn đối thủ chọn:
                    </div>
                    <div className="mt-1 rounded-xl border border-rose-200 bg-white px-3 py-2 text-sm font-extrabold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
                      {SUBJECT_LABELS[rtView.oppSubject]}
                    </div>
                  </div>
                </div>

                {/* Status Banner */}
                <div
                  className={`rounded-2xl border p-3 text-center text-xs sm:text-sm font-bold ${
                    rtView.subjectsMatch
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200'
                      : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200'
                  }`}
                >
                  {rtStartingQuestions ? (
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Đang bóc 5 câu trắc nghiệm chung từ kho đề StudyCheck...
                    </span>
                  ) : rtView.subjectsMatch ? (
                    <>
                      ✓ Đã thống nhất môn <strong>{SUBJECT_LABELS[rtView.mySubject]}</strong>! Bấm
                      Sẵn sàng để bắt đầu ngay.
                    </>
                  ) : (
                    <>
                      Hai bạn đang chọn khác môn ({SUBJECT_LABELS[rtView.mySubject]} vs{' '}
                      {SUBJECT_LABELS[rtView.oppSubject]}). Hãy thống nhất cùng 1 môn nhé!
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleRealtimeCancelMatch()}
                    className="rounded-2xl bg-slate-100 px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                  >
                    Hủy lời mời
                  </button>
                  <button
                    type="button"
                    disabled={!rtView.subjectsMatch || rtStartingQuestions}
                    onClick={() => void handleRealtimeToggleReady()}
                    className={`rounded-2xl px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white transition-all disabled:opacity-45 ${
                      rtView.myReady
                        ? 'bg-amber-600 hover:bg-amber-500'
                        : 'bg-gradient-to-r from-emerald-500 to-teal-600 hover:brightness-105'
                    }`}
                  >
                    {rtView.myReady ? 'Hủy sẵn sàng' : 'Sẵn sàng thi đấu!'}
                  </button>
                </div>
              </div>
            )}

            {/* PHASE 2 & 3: PLAYING / FINISHED */}
            {activeRealtimeMatch.phase !== 'agree_subject' && (
              <>
                {/* Live Scoreboard + Tug-of-War */}
                <div className="space-y-3 border-b border-slate-200/80 bg-slate-50/70 px-5 py-4 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-2xl border border-sky-200 bg-sky-100/70 p-3 dark:border-sky-800 dark:bg-sky-950/40">
                      <div className="flex items-center justify-between gap-1 text-xs font-extrabold text-sky-800 dark:text-sky-300">
                        <span className="truncate">{rtView.myName} (Bạn)</span>
                        <span className="shrink-0 text-[10px]">
                          {rtView.myScoreObj.finished
                            ? '✓ Xong'
                            : `Câu ${Math.min(
                                rtView.myScoreObj.qIndex + 1,
                                activeRealtimeMatch.questions.length
                              )}/${activeRealtimeMatch.questions.length}`}
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-sky-700 dark:text-sky-300">
                        {rtView.myScoreObj.score}
                      </div>
                    </div>

                    <div className="rounded-2xl border border-rose-200 bg-rose-100/70 p-3 text-right dark:border-rose-800 dark:bg-rose-950/40">
                      <div className="flex items-center justify-between gap-1 text-xs font-extrabold text-rose-800 dark:text-rose-300">
                        <span className="shrink-0 text-[10px]">
                          {rtView.oppScoreObj.finished
                            ? '✓ Xong'
                            : `Câu ${Math.min(
                                rtView.oppScoreObj.qIndex + 1,
                                activeRealtimeMatch.questions.length
                              )}/${activeRealtimeMatch.questions.length}`}
                        </span>
                        <span className="truncate">{rtView.oppName}</span>
                      </div>
                      <div className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-rose-700 dark:text-rose-300">
                        {rtView.oppScoreObj.score}
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="mb-1 flex justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      <span>Thanh kéo co tỉ số realtime</span>
                      <span>
                        {rtView.totalPts === 0
                          ? 'Cân bằng 50% — 50%'
                          : `Bạn ${rtView.leftPct}% — ${100 - rtView.leftPct}% Đối thủ`}
                      </span>
                    </div>
                    <div className="flex h-3 overflow-hidden rounded-full bg-rose-300 shadow-inner dark:bg-rose-700">
                      <div
                        className="h-full bg-gradient-to-r from-sky-400 to-indigo-500 transition-all duration-500"
                        style={{ width: `${rtView.leftPct}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Question Area vs Waiting vs Final Verdict */}
                {!rtView.myScoreObj.finished &&
                activeRealtimeMatch.questions[rtLocalQIndex] ? (
                  <div className="space-y-4 p-5">
                    {(() => {
                      const q = activeRealtimeMatch.questions[rtLocalQIndex];
                      const opts = [q.optionA, q.optionB, q.optionC, q.optionD];
                      return (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-500 dark:text-slate-400">
                            <span>
                              Câu {rtLocalQIndex + 1} / {activeRealtimeMatch.questions.length}
                            </span>
                            <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300">
                              {q.subjectLabel} • {q.levelLabel}
                            </span>
                          </div>

                          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            Nguồn đề:{' '}
                            <span className="text-sky-700 dark:text-sky-300">{q.examTitle}</span>
                          </div>

                          <div className="text-base font-extrabold leading-snug text-slate-900 dark:text-white">
                            <MathText text={q.prompt} />
                          </div>

                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                            {opts.map((opt, idx) => {
                              const labels = ['A', 'B', 'C', 'D'];
                              const isPicked = rtSelectedOption === idx;
                              const isCorrectOpt = idx === q.correctIndex;
                              let cls =
                                'border-slate-200 bg-white hover:border-sky-400 hover:bg-sky-50/70 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-sky-950/40';
                              if (rtSelectedOption !== null) {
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
                                  disabled={rtSelectedOption !== null}
                                  onClick={() => void handleRealtimeAnswer(idx)}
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

                          {rtLastFeedback && (
                            <div
                              className={`rounded-2xl border p-3.5 text-xs sm:text-sm font-semibold ${
                                rtLastFeedback.isRight
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                                  : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200'
                              }`}
                            >
                              <MathText text={rtLastFeedback.text} />
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </div>
                ) : !rtView.bothFinished ? (
                  <div className="space-y-3 p-6 text-center">
                    <Loader2 className="mx-auto h-9 w-9 animate-spin text-sky-500" />
                    <h4 className="text-lg font-extrabold text-slate-900 dark:text-white">
                      Bạn đã hoàn tất {activeRealtimeMatch.questions.length}/
                      {activeRealtimeMatch.questions.length} câu!
                    </h4>
                    <p className="text-sm text-slate-600 dark:text-slate-300">
                      Điểm của bạn: <strong>{rtView.myScoreObj.score}</strong> (đúng{' '}
                      {rtView.myScoreObj.correct}/{activeRealtimeMatch.questions.length} câu). Đang
                      chờ <strong>{rtView.oppName}</strong> hoàn tất câu cuối...
                    </p>
                    {rtWrongList.length > 0 && (
                      <button
                        type="button"
                        disabled={rtSavedMistakes}
                        onClick={handleSaveRealtimeMistakes}
                        className="rounded-2xl border border-amber-300 bg-amber-100 px-4 py-2 text-xs font-extrabold text-amber-900 hover:bg-amber-200 disabled:opacity-60 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200"
                      >
                        {rtSavedMistakes
                          ? 'Đã lưu vào Sổ tay Lỗi sai'
                          : `Lưu ${rtWrongList.length} câu sai vào Sổ tay`}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3 p-6 text-center">
                    <Trophy className="mx-auto h-10 w-10 text-amber-500" />
                    <div className="inline-flex items-center rounded-full border border-amber-200 bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                      {rtView.myScoreObj.correct === activeRealtimeMatch.questions.length
                        ? 'Độ chính xác 100%'
                        : rtView.myScoreObj.score > rtView.oppScoreObj.score
                          ? 'Chiến thắng Realtime'
                          : 'Tinh thần bền bỉ'}
                    </div>
                    <h4 className="text-xl font-extrabold text-slate-900 dark:text-white">
                      {rtView.myScoreObj.score > rtView.oppScoreObj.score
                        ? 'Bạn thắng Solo 1v1!'
                        : rtView.myScoreObj.score === rtView.oppScoreObj.score
                          ? 'Hòa điểm kịch tính!'
                          : `${rtView.oppName} nhỉnh hơn lần này!`}
                    </h4>
                    <p className="text-sm text-slate-600 dark:text-slate-300">
                      Tỉ số <strong>{rtView.myScoreObj.score}</strong> —{' '}
                      <strong>{rtView.oppScoreObj.score}</strong> · Bạn đúng{' '}
                      {rtView.myScoreObj.correct}/{activeRealtimeMatch.questions.length} câu.
                    </p>

                    <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                      {rtWrongList.length > 0 && (
                        <button
                          type="button"
                          disabled={rtSavedMistakes}
                          onClick={handleSaveRealtimeMistakes}
                          className="rounded-2xl border border-amber-300 bg-amber-100 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-amber-900 hover:bg-amber-200 disabled:opacity-60 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200"
                        >
                          {rtSavedMistakes
                            ? 'Đã lưu vào Sổ tay Lỗi sai'
                            : `Lưu ${rtWrongList.length} câu sai vào Sổ tay`}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleRematchRealtime()}
                        className="rounded-2xl bg-gradient-to-r from-sky-500 to-violet-500 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-white hover:brightness-105"
                      >
                        Đấu lại ván mới
                      </button>
                      <button
                        type="button"
                        onClick={handleDismissFinishedRealtimeMatch}
                        className="rounded-2xl bg-slate-100 px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        Đóng
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL 4: LOCAL / DEMO VERSUS ARENA (CHIA PHE 3-3 & BẠN MẪU)       */}
      {/* ================================================================= */}
      {localDuel.open && localDuel.questions.length > 0 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 sm:p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-3xl border-2 border-violet-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2 border-b border-violet-100 bg-gradient-to-r from-sky-50 via-violet-50 to-pink-50 px-5 py-4 dark:border-slate-800 dark:from-slate-900 dark:via-indigo-950/60 dark:to-slate-900">
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-extrabold text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-200">
                    {localDuel.mode === 'solo_1v1' ? 'Solo 1v1 (Demo)' : 'Chia phe 3-3 (Demo)'}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-200">
                    <Sparkles className="h-3 w-3" />
                    Kho đề Khối {currentGrade}
                  </span>
                </div>
                <h3 className="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
                  {localDuel.mode === 'solo_1v1' && localDuel.opponent
                    ? `${userDisplayName} vs ${localDuel.opponent.name}`
                    : 'Đội Xanh (3) vs Đội Đỏ (3)'}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setLocalDuel((prev) => ({ ...prev, open: false }))}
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
                    {localDuel.mode === 'solo_1v1' ? userDisplayName : 'Đội Xanh (Phe bạn)'}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-slate-600 dark:text-slate-400">
                    {localDuel.leftNames.join(', ')}
                  </div>
                  <div className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-sky-700 dark:text-sky-300">
                    {localDuel.leftScore}
                  </div>
                </div>

                <div className="rounded-2xl border border-rose-200 bg-rose-100/70 p-3 text-right dark:border-rose-800 dark:bg-rose-950/40">
                  <div className="text-xs font-extrabold text-rose-800 dark:text-rose-300">
                    {localDuel.mode === 'solo_1v1' && localDuel.opponent
                      ? localDuel.opponent.name
                      : 'Đội Đỏ'}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-slate-600 dark:text-slate-400">
                    {localDuel.rightNames.join(', ')}
                  </div>
                  <div className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-rose-700 dark:text-rose-300">
                    {localDuel.rightScore}
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-1 flex justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  <span>Thanh kéo co tỉ số</span>
                  <span>
                    {totalLocalPts === 0
                      ? 'Cân bằng 50% — 50%'
                      : `Phe bạn ${localTugLeftPct}% — ${100 - localTugLeftPct}% Đối thủ`}
                  </span>
                </div>
                <div className="flex h-3 overflow-hidden rounded-full bg-rose-300 shadow-inner dark:bg-rose-700">
                  <div
                    className="h-full bg-gradient-to-r from-sky-400 to-indigo-500 transition-all duration-500"
                    style={{ width: `${localTugLeftPct}%` }}
                  />
                </div>
              </div>
            </div>

            {!localDuel.finished ? (
              <div className="space-y-4 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-500 dark:text-slate-400">
                  <span>
                    Câu {localDuel.qIndex + 1} / {localDuel.questions.length}
                  </span>
                  <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300">
                    {localDuel.questions[localDuel.qIndex].subjectLabel} •{' '}
                    {localDuel.questions[localDuel.qIndex].levelLabel}
                  </span>
                </div>

                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Nguồn đề:{' '}
                  <span className="text-sky-700 dark:text-sky-300">
                    {localDuel.questions[localDuel.qIndex].examTitle}
                  </span>
                </div>

                <div className="text-base font-extrabold leading-snug text-slate-900 dark:text-white">
                  <MathText text={localDuel.questions[localDuel.qIndex].prompt} />
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {localDuel.questions[localDuel.qIndex].options.map((opt, idx) => {
                    const labels = ['A', 'B', 'C', 'D'];
                    const isPicked = localDuel.selectedOption === idx;
                    const isCorrectOpt =
                      idx === localDuel.questions[localDuel.qIndex].correctIndex;
                    let cls =
                      'border-slate-200 bg-white hover:border-sky-400 hover:bg-sky-50/70 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-sky-950/40';
                    if (localDuel.selectedOption !== null) {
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
                        disabled={localDuel.selectedOption !== null}
                        onClick={() => handleLocalDuelAnswer(idx)}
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

                {localDuel.lastFeedback && (
                  <div
                    className={`rounded-2xl border p-3.5 text-xs sm:text-sm font-semibold ${
                      localDuel.lastFeedback.isRight
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                        : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200'
                    }`}
                  >
                    <MathText text={localDuel.lastFeedback.text} />
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3 p-6 text-center">
                <Trophy className="mx-auto h-10 w-10 text-amber-500" />
                <div className="inline-flex items-center rounded-full border border-amber-200 bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                  {localDuel.myCorrect === localDuel.questions.length
                    ? 'Độ chính xác 100%'
                    : localDuel.leftScore > localDuel.rightScore
                      ? 'MVP Gánh Đội'
                      : 'Tinh thần bền bỉ'}
                </div>
                <h4 className="text-xl font-extrabold text-slate-900 dark:text-white">
                  {localDuel.leftScore > localDuel.rightScore
                    ? localDuel.mode === 'solo_1v1'
                      ? 'Bạn thắng Solo 1v1!'
                      : 'Đội Xanh chiến thắng 3-3!'
                    : localDuel.leftScore === localDuel.rightScore
                      ? 'Hòa điểm kịch tính!'
                      : 'Đối thủ nhỉnh hơn lần này!'}
                </h4>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Tỉ số <strong>{localDuel.leftScore}</strong> —{' '}
                  <strong>{localDuel.rightScore}</strong> · Bạn đúng {localDuel.myCorrect}/
                  {localDuel.questions.length} câu (kho đề Khối {currentGrade}).
                </p>

                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                  {localDuel.wrongList.length > 0 && (
                    <button
                      type="button"
                      disabled={localDuel.savedMistakesThisMatch}
                      onClick={handleSaveLocalMistakes}
                      className="rounded-2xl border border-amber-300 bg-amber-100 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-amber-900 hover:bg-amber-200 disabled:opacity-60 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200"
                    >
                      {localDuel.savedMistakesThisMatch
                        ? 'Đã lưu vào Sổ tay Lỗi sai'
                        : `Lưu ${localDuel.wrongList.length} câu sai vào Sổ tay`}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      startLocalDemoDuel(localDuel.mode, localDuel.opponent ?? undefined)
                    }
                    className="rounded-2xl bg-gradient-to-r from-sky-500 to-violet-500 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-white hover:brightness-105"
                  >
                    Đấu bộ đề khác
                  </button>
                  <button
                    type="button"
                    onClick={() => setLocalDuel((prev) => ({ ...prev, open: false }))}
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
