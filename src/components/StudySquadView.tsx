import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  Flame,
  Heart,
  Lock,
  MessageSquare,
  Pause,
  Play,
  Send,
  Sparkles,
  Swords,
  Trophy,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { SUBJECT_LABELS, type GradeLevel, type SubjectId } from '../core/types';

export type SquadActivityType =
  | 'verifying_doc'
  | 'taking_quiz'
  | 'reviewing_mistakes'
  | 'idle';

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
}

export interface StudySquadViewProps {
  userDisplayName?: string;
  userGrade?: GradeLevel;
  syncedActivity?: SquadActivityType;
  syncedSubject?: SubjectId;
  /** Optional callback to persist wrong duel questions into Sổ tay Lỗi sai */
  onSaveWrongQuestions?: (
    items: Array<{ subjectLabel: string; prompt: string; explanation: string }>
  ) => void;
}

interface SquadQuestion {
  id: string;
  grade: GradeLevel;
  subjectLabel: string;
  level: 'Nhận biết' | 'Thông hiểu' | 'Vận dụng';
  prompt: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
}

interface FeedEntry {
  id: string;
  time: string;
  text: string;
}

interface DuelState {
  open: boolean;
  mode: 'solo_1v1' | 'team_3v3';
  opponent: SquadMember | null;
  leftNames: string[];
  rightNames: string[];
  isCrossGrade: boolean;
  questions: SquadQuestion[];
  qIndex: number;
  leftScore: number;
  rightScore: number;
  myCorrect: number;
  wrongList: SquadQuestion[];
  selectedOption: number | null;
  lastFeedback: { isRight: boolean; text: string } | null;
  finished: boolean;
  savedMistakesThisMatch: boolean;
}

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

/** Grade-aligned GDPT 2018 sets: 2 Nhận biết · 2 Thông hiểu · 1 Vận dụng */
const GRADE_QUESTION_BANK: Record<GradeLevel, SquadQuestion[]> = {
  '10': [
    {
      id: 'g10_1',
      grade: '10',
      subjectLabel: 'Vật lý 10',
      level: 'Nhận biết',
      prompt: 'Đại lượng nào đặc trưng cho mức quán tính của một vật?',
      options: ['Vận tốc', 'Khối lượng', 'Gia tốc', 'Trọng lượng'],
      correctIndex: 1,
      explanation:
        'Khối lượng (kg) đặc trưng cho mức quán tính: vật có khối lượng càng lớn càng khó thay đổi vận tốc.',
    },
    {
      id: 'g10_2',
      grade: '10',
      subjectLabel: 'Hóa học 10',
      level: 'Nhận biết',
      prompt: 'Số electron tối đa có thể chứa trong phân lớp p là bao nhiêu?',
      options: ['2 electron', '6 electron', '10 electron', '14 electron'],
      correctIndex: 1,
      explanation: 'Phân lớp p có 3 orbital, mỗi orbital tối đa 2 electron nên tổng cộng là 6 electron.',
    },
    {
      id: 'g10_3',
      grade: '10',
      subjectLabel: 'Toán học 10',
      level: 'Thông hiểu',
      prompt: 'Trong tam giác ABC có BC = a, CA = b, AB = c, định lí côsin cho cạnh a là:',
      options: [
        'a² = b² + c² + 2bc·cosA',
        'a² = b² + c² - 2bc·cosA',
        'a² = b² + c² - bc·cosA',
        'a = b·cosC + c·cosB',
      ],
      correctIndex: 1,
      explanation: 'Theo định lí côsin trong tam giác: a² = b² + c² - 2bc·cosA.',
    },
    {
      id: 'g10_4',
      grade: '10',
      subjectLabel: 'Sinh học 10',
      level: 'Thông hiểu',
      prompt: 'Bào quan nào chỉ có ở tế bào thực vật mà không có ở tế bào động vật?',
      options: ['Ti thể', 'Lục lạp', 'Ribosome', 'Màng sinh chất'],
      correctIndex: 1,
      explanation: 'Lục lạp chứa diệp lục thực hiện quang hợp, là bào quan đặc trưng của tế bào thực vật.',
    },
    {
      id: 'g10_5',
      grade: '10',
      subjectLabel: 'Vật lý 10',
      level: 'Vận dụng',
      prompt: 'Một vật khối lượng 2 kg chuyển động với tốc độ 4 m/s có động năng bằng:',
      options: ['8 J', '16 J', '32 J', '4 J'],
      correctIndex: 1,
      explanation: 'Wđ = ½·m·v² = ½ · 2 · 4² = 16 J.',
    },
  ],
  '11': [
    {
      id: 'g11_1',
      grade: '11',
      subjectLabel: 'Vật lý 11',
      level: 'Nhận biết',
      prompt: 'Trong dao động điều hòa x = A·cos(ωt + φ), đại lượng A được gọi là gì?',
      options: ['Tần số góc', 'Biên độ dao động', 'Pha ban đầu', 'Chu kì dao động'],
      correctIndex: 1,
      explanation: 'A (> 0) là biên độ dao động — độ lệch cực đại của vật so với vị trí cân bằng.',
    },
    {
      id: 'g11_2',
      grade: '11',
      subjectLabel: 'Hóa học 11',
      level: 'Nhận biết',
      prompt: 'Dung dịch có môi trường trung tính ở 25°C có giá trị pH bằng:',
      options: ['pH < 7', 'pH = 7', 'pH > 7', 'pH = 14'],
      correctIndex: 1,
      explanation: 'Ở 25°C, dung dịch trung tính có [H⁺] = [OH⁻] = 10⁻⁷ M nên pH = 7.',
    },
    {
      id: 'g11_3',
      grade: '11',
      subjectLabel: 'Toán học 11',
      level: 'Thông hiểu',
      prompt: 'Đạo hàm của hàm số y = sin(x) là:',
      options: ['-cos(x)', 'cos(x)', '-sin(x)', 'tan(x)'],
      correctIndex: 1,
      explanation: 'Theo công thức đạo hàm cơ bản: (sin x)′ = cos x.',
    },
    {
      id: 'g11_4',
      grade: '11',
      subjectLabel: 'Sinh học 11',
      level: 'Thông hiểu',
      prompt: 'Quá trình thoát hơi nước ở thực vật diễn ra chủ yếu qua con đường nào?',
      options: ['Qua lớp cutin', 'Qua khí khổng ở lá', 'Qua vỏ thân gỗ', 'Qua chóp rễ'],
      correctIndex: 1,
      explanation: 'Thoát hơi nước qua khí khổng chiếm khoảng 90% tổng lượng nước thoát ra.',
    },
    {
      id: 'g11_5',
      grade: '11',
      subjectLabel: 'Toán học 11',
      level: 'Vận dụng',
      prompt: 'Cho cấp số cộng (uₙ) có u₁ = 3 và công sai d = 4. Giá trị của u₅ là:',
      options: ['15', '19', '23', '16'],
      correctIndex: 1,
      explanation: 'u₅ = u₁ + 4d = 3 + 4·4 = 19.',
    },
  ],
  '12': [
    {
      id: 'g12_1',
      grade: '12',
      subjectLabel: 'Toán học 12',
      level: 'Nhận biết',
      prompt: 'Nguyên hàm của hàm số f(x) = x² trên ℝ là:',
      options: ['2x + C', 'x³/3 + C', 'x³ + C', 'x²/2 + C'],
      correctIndex: 1,
      explanation: 'Theo công thức nguyên hàm cơ bản: ∫xⁿ dx = xⁿ⁺¹/(n+1) + C, với n = 2 được x³/3 + C.',
    },
    {
      id: 'g12_2',
      grade: '12',
      subjectLabel: 'Hóa học 12',
      level: 'Nhận biết',
      prompt: 'Phản ứng giữa axit cacboxylic và ancol (H₂SO₄ đặc, đun nóng) tạo ra chất nào?',
      options: ['Amin', 'Ester', 'Anđehit', 'Anken'],
      correctIndex: 1,
      explanation: 'Phản ứng este hóa giữa axit cacboxylic và ancol tạo thành ester và nước.',
    },
    {
      id: 'g12_3',
      grade: '12',
      subjectLabel: 'Vật lý 12',
      level: 'Thông hiểu',
      prompt: 'Nhiệt lượng cần cung cấp để làm nóng chảy hoàn toàn khối lượng m chất rắn là:',
      options: ['Q = m·c·ΔT', 'Q = λ·m', 'Q = L·m', 'Q = P·t'],
      correctIndex: 1,
      explanation: 'Q = λ·m với λ là nhiệt nóng chảy riêng của chất rắn (J/kg).',
    },
    {
      id: 'g12_4',
      grade: '12',
      subjectLabel: 'Sinh học 12',
      level: 'Thông hiểu',
      prompt: 'Trong quá trình dịch mã, phân tử nào vận chuyển axit amin tới ribosome?',
      options: ['mRNA', 'tRNA', 'rRNA', 'DNA'],
      correctIndex: 1,
      explanation: 'tRNA mang anticodon khớp bổ sung với codon trên mRNA và vận chuyển axit amin tương ứng.',
    },
    {
      id: 'g12_5',
      grade: '12',
      subjectLabel: 'Toán học 12',
      level: 'Vận dụng',
      prompt: 'Giá trị của tích phân ∫₀² 3x² dx bằng:',
      options: ['4', '8', '12', '6'],
      correctIndex: 1,
      explanation: 'Nguyên hàm của 3x² là x³, thay cận từ 0 đến 2 ta được 2³ - 0³ = 8.',
    },
  ],
};

const SIXTH_MEMBER_TEMPLATE: SquadMember = {
  id: 'demo_6',
  name: 'Trần Gia Bảo',
  avatar: 'GB',
  gradClass: 'from-amber-300 to-orange-400',
  grade: '12',
  activity: 'taking_quiz',
  subject: 'sinh_hoc',
  seconds: 1320,
  cheers: 3,
};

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

export const StudySquadView: React.FC<StudySquadViewProps> = ({
  userDisplayName = 'Bạn',
  userGrade = '10',
  syncedActivity,
  syncedSubject,
  onSaveWrongQuestions,
}) => {
  const [roomCode] = useState('SC-2026');
  const [copiedCode, setCopiedCode] = useState(false);
  const [timerRunning, setTimerRunning] = useState(true);
  const [tabVisible, setTabVisible] = useState(true);
  const [mobileTab, setMobileTab] = useState<'desk' | 'chat'>('desk');
  const [unreadChat, setUnreadChat] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [burstMemberId, setBurstMemberId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const burstTimerRef = useRef<number | null>(null);

  const [members, setMembers] = useState<SquadMember[]>(() => [
    {
      id: 'me',
      name: `${userDisplayName} (Bạn)`,
      avatar: getInitials(userDisplayName),
      gradClass: 'from-sky-400 to-indigo-400',
      grade: userGrade,
      activity: syncedActivity ?? 'verifying_doc',
      subject: syncedSubject ?? 'toan',
      seconds: 1455,
      cheers: 5,
      isMe: true,
    },
    {
      id: 'demo_2',
      name: 'Phan Nguyên Lộc',
      avatar: 'NL',
      gradClass: 'from-violet-400 to-purple-400',
      grade: '10',
      activity: 'taking_quiz',
      subject: 'hoa_hoc',
      seconds: 1120,
      cheers: 4,
    },
    {
      id: 'demo_3',
      name: 'Lê Thảo Vy',
      avatar: 'TV',
      gradClass: 'from-pink-300 to-rose-400',
      grade: '11',
      activity: 'verifying_doc',
      subject: 'toan',
      seconds: 1410,
      cheers: 7,
    },
    {
      id: 'demo_4',
      name: 'Nguyễn Quốc Khánh',
      avatar: 'QK',
      gradClass: 'from-emerald-300 to-teal-400',
      grade: '10',
      activity: 'reviewing_mistakes',
      subject: 'vat_ly',
      seconds: 840,
      cheers: 2,
    },
    {
      id: 'demo_5',
      name: 'Phạm Ngọc Hân',
      avatar: 'NH',
      gradClass: 'from-cyan-300 to-sky-400',
      grade: '12',
      activity: 'verifying_doc',
      subject: 'ngu_van',
      seconds: 1260,
      cheers: 6,
    },
    { ...SIXTH_MEMBER_TEMPLATE },
  ]);

  const [feed, setFeed] = useState<FeedEntry[]>([
    {
      id: 'f1',
      time: getTimeLabel(),
      text: 'Lê Thảo Vy (K11) vừa hoàn tất kiểm định đề cương Toán 11.',
    },
    {
      id: 'f2',
      time: getTimeLabel(),
      text: 'Phan Nguyên Lộc (K10) đang làm đề trắc nghiệm Hóa học 10.',
    },
    {
      id: 'f3',
      time: getTimeLabel(),
      text: 'Tổ SC-2026 đã đủ 6/6 ghế đa khối — sẵn sàng Solo 1v1 & Chia phe 3-3!',
    },
  ]);

  const [duel, setDuel] = useState<DuelState>({
    open: false,
    mode: 'team_3v3',
    opponent: null,
    leftNames: [],
    rightNames: [],
    isCrossGrade: false,
    questions: GRADE_QUESTION_BANK['10'],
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

  const me = useMemo(() => members.find((m) => m.isMe) ?? members[0], [members]);
  const canSolo = members.length >= 2;
  const canTeam3v3 = members.length === 6;

  const showToast = (msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2300);
  };

  const pushFeed = (text: string) => {
    setFeed((prev) => [
      { id: `feed_${Date.now()}_${Math.random()}`, time: getTimeLabel(), text },
      ...prev.slice(0, 24),
    ]);
    if (mobileTab !== 'chat') setUnreadChat(true);
  };

  useEffect(() => {
    if (!syncedActivity && !syncedSubject) return;
    setMembers((prev) =>
      prev.map((m) =>
        m.isMe
          ? {
              ...m,
              activity: syncedActivity ?? m.activity,
              subject: syncedSubject ?? m.subject,
            }
          : m
      )
    );
  }, [syncedActivity, syncedSubject]);

  useEffect(() => {
    const onVisChange = () => setTabVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', onVisChange);
    return () => document.removeEventListener('visibilitychange', onVisChange);
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      setMembers((prev) =>
        prev.map((m) => {
          if (m.isMe && !timerRunning) return m;
          return { ...m, seconds: m.seconds + 1 };
        })
      );
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
    };
  }, []);

  const updateMyField = <K extends keyof SquadMember>(key: K, value: SquadMember[K]) => {
    setMembers((prev) => prev.map((m) => (m.isMe ? { ...m, [key]: value } : m)));
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopiedCode(true);
      showToast(`Đã sao chép mã phòng ${roomCode}`);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      showToast(`Mã phòng: ${roomCode}`);
    }
  };

  const handleCheer = (memberId: string) => {
    const target = members.find((m) => m.id === memberId);
    if (!target) return;
    setMembers((prev) =>
      prev.map((m) => (m.id === memberId ? { ...m, cheers: m.cheers + 1 } : m))
    );
    setBurstMemberId(memberId);
    if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
    burstTimerRef.current = window.setTimeout(() => setBurstMemberId(null), 850);
    showToast(`Đã gửi cổ vũ tới ${target.name}!`);
  };

  const handleToggleSixth = () => {
    if (members.length >= 6) {
      setMembers((prev) => prev.filter((m) => m.id !== SIXTH_MEMBER_TEMPLATE.id));
      showToast('Đã thử 5/6 ghế: Chia phe 3-3 tạm khóa, Solo 1v1 vẫn mở!');
    } else {
      setMembers((prev) => [...prev, { ...SIXTH_MEMBER_TEMPLATE }]);
      showToast('Đã đủ 6/6 ghế — Chia phe 3-3 sẵn sàng!');
    }
  };

  const openDuel = (mode: 'solo_1v1' | 'team_3v3', opponentId?: string) => {
    const others = members.filter((m) => !m.isMe);
    if (mode === 'solo_1v1' && others.length < 1) return;
    if (mode === 'team_3v3' && members.length !== 6) return;

    const myQuestions = GRADE_QUESTION_BANK[me.grade];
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
        questions: myQuestions,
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
        questions: myQuestions,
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
    if (duel.selectedOption !== null || duel.finished) return;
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
          pushFeed(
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
    }, 1450);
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
    const txt = chatInput.trim();
    if (!txt) return;
    pushFeed(`${userDisplayName}: ${txt}`);
    setChatInput('');
  };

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

      {/* 1. Pastel Room Command Header + 6-Seat Visual Bar */}
      <section className="rounded-3xl border-2 border-sky-200/80 bg-gradient-to-br from-white/95 via-sky-50/70 to-violet-50/70 p-4 sm:p-6 shadow-sm backdrop-blur-md dark:border-sky-800/60 dark:from-slate-900/90 dark:via-slate-900/85 dark:to-indigo-950/60">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                {members.length}/6 đang tập trung
              </span>
              <button
                type="button"
                onClick={handleCopyCode}
                className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-100 px-3 py-1 font-mono text-xs font-bold text-sky-700 hover:bg-sky-200/70 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300 transition-colors"
              >
                <Copy className="h-3.5 w-3.5" />
                {copiedCode ? 'Đã chép mã!' : `Mã phòng: ${roomCode}`}
              </button>
              <span className="rounded-full border border-fuchsia-200 bg-fuchsia-100 px-3 py-1 text-xs font-bold text-fuchsia-700 dark:border-fuchsia-800 dark:bg-fuchsia-950/40 dark:text-fuchsia-300">
                Đa khối 10 · 11 · 12
              </span>
            </div>

            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Phòng Học Nhóm — Study Squad
            </h2>
            <p className="max-w-2xl text-sm text-slate-600 dark:text-slate-300">
              Học sinh cả 3 khối 10, 11, 12 đều vào học chung được. Khi đấu{' '}
              <strong>Solo 1v1</strong> hoặc <strong>Chia phe 3-3</strong>, hệ thống tự giao bộ đề
              đúng khối của từng bạn với cùng cơ cấu độ khó.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 shrink-0">
            <button
              type="button"
              disabled={!canTeam3v3}
              onClick={() => openDuel('team_3v3')}
              className="inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-sky-500 via-indigo-500 to-violet-500 px-5 py-3 text-sm font-extrabold text-white shadow-md shadow-indigo-300/40 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40 dark:shadow-indigo-950/50 transition-all"
            >
              <Swords className="h-4 w-4" />
              Chia phe 3-3
            </button>
            <button
              type="button"
              disabled={!canSolo}
              onClick={() => openDuel('solo_1v1')}
              className="inline-flex items-center justify-center gap-2 rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-200 via-amber-300 to-orange-300 px-5 py-3 text-sm font-extrabold text-amber-950 shadow-sm hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40 transition-all"
            >
              <Flame className="h-4 w-4" />
              Solo 1v1 nhanh
            </button>
          </div>
        </div>

        {/* 6-Seat Visual Progress Strip */}
        <div className="mt-5 flex flex-col gap-3 border-t border-sky-200/70 pt-4 dark:border-slate-800 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5" aria-label="6 ghế trong phòng học">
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
                    title="Ghế trống"
                    className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-dashed border-slate-300 text-[10px] font-bold text-slate-400 dark:border-slate-600"
                  >
                    +
                  </span>
                );
              })}
            </div>
            <span
              className={`inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold ${
                canTeam3v3
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : 'text-amber-700 dark:text-amber-300'
              }`}
            >
              {canTeam3v3 ? (
                <>
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  Đủ 6/6 ghế — Đã mở cả Solo 1v1 &amp; Chia phe 3-3!
                </>
              ) : (
                <>
                  <Lock className="h-4 w-4 shrink-0" />
                  Thiếu {6 - members.length} ghế để mở Chia phe 3-3 (Solo 1v1 vẫn mở).
                </>
              )}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="inline-flex items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-3 py-1.5 font-bold text-violet-800 dark:border-slate-700 dark:bg-slate-800 dark:text-violet-200">
              <span>Khối của bạn:</span>
              <select
                value={me.grade}
                onChange={(e) => {
                  const nextGrade = e.target.value as GradeLevel;
                  updateMyField('grade', nextGrade);
                  showToast(`Bộ đề của bạn đã chuyển sang Khối ${nextGrade}`);
                }}
                className="cursor-pointer bg-transparent font-extrabold outline-none"
              >
                <option value="10">Khối 10</option>
                <option value="11">Khối 11</option>
                <option value="12">Khối 12</option>
              </select>
            </label>

            <button
              type="button"
              onClick={handleToggleSixth}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300 transition-colors"
            >
              {members.length >= 6 ? (
                <>
                  <UserMinus className="h-3.5 w-3.5" />
                  Thử 5/6 ghế
                </>
              ) : (
                <>
                  <UserPlus className="h-3.5 w-3.5" />
                  Khôi phục 6/6 ghế
                </>
              )}
            </button>
          </div>
        </div>
      </section>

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
          Bàn học ({members.length})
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

      {/* 2. Main Workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className={`space-y-5 lg:col-span-8 ${mobileTab === 'chat' ? 'hidden lg:block' : ''}`}>
          {/* Personal Focus Bar */}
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
                  value={me.activity}
                  onChange={(e) => {
                    const nextAct = e.target.value as SquadActivityType;
                    updateMyField('activity', nextAct);
                    pushFeed(
                      `${userDisplayName} chuyển sang: ${ACTIVITY_META[nextAct].label} (${SUBJECT_LABELS[me.subject]}).`
                    );
                  }}
                  className="rounded-xl border border-sky-200 bg-sky-50/70 px-3 py-2 text-xs sm:text-sm font-bold text-sky-900 outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="verifying_doc">🔍 Kiểm định tài liệu SGK</option>
                  <option value="taking_quiz">⚡ Làm đề trắc nghiệm</option>
                  <option value="reviewing_mistakes">📘 Ôn Sổ tay Lỗi sai</option>
                  <option value="idle">☕ Nghỉ ngắn</option>
                </select>

                <select
                  value={me.subject}
                  onChange={(e) => updateMyField('subject', e.target.value as SubjectId)}
                  className="rounded-xl border border-violet-200 bg-violet-50/70 px-3 py-2 text-xs sm:text-sm font-bold text-violet-900 outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {SELECTABLE_SUBJECTS.map((subId) => (
                    <option key={subId} value={subId}>
                      {SUBJECT_LABELS[subId]}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setTimerRunning((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs sm:text-sm font-extrabold text-white hover:opacity-90 dark:bg-sky-500 transition-opacity"
                >
                  {timerRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {timerRunning ? 'Tạm dừng' : 'Tiếp tục'}
                </button>
              </div>
            </div>
          </div>

          {/* Status Legend */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
              Bàn học trực tiếp ({members.length}/6)
            </h3>
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-sky-400" />
                Kiểm định SGK
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-violet-400" />
                Làm đề
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                Ôn lỗi sai
              </span>
            </div>
          </div>

          {/* 6 Live Presence Cards */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            {members.map((m) => {
              const act = ACTIVITY_META[m.activity];
              const gs = GRADE_STYLE[m.grade];
              const pomoPct = Math.min(100, Math.round(((m.seconds % 1500) / 1500) * 100));
              const isBursting = burstMemberId === m.id;
              return (
                <article
                  key={m.id}
                  className={`relative overflow-hidden rounded-3xl border-2 bg-white/90 p-4 shadow-sm backdrop-blur-md transition-transform hover:-translate-y-0.5 dark:bg-slate-900/85 ${
                    m.isMe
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

                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => handleCheer(m.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-pink-200/80 bg-pink-50 px-3 py-1.5 text-xs font-bold text-rose-600 hover:bg-pink-100 dark:border-rose-800/60 dark:bg-rose-950/30 dark:text-rose-300 transition-colors"
                    >
                      <Heart className="h-3.5 w-3.5 fill-current" />
                      Cổ vũ ({m.cheers})
                    </button>

                    {m.isMe ? (
                      <span className="text-xs font-extrabold text-sky-600 dark:text-sky-400">
                        Chính bạn
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openDuel('solo_1v1', m.id)}
                        className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-100 px-3.5 py-1.5 text-xs font-extrabold text-amber-900 hover:bg-amber-200 dark:border-amber-600/50 dark:bg-amber-500/20 dark:text-amber-300 transition-colors"
                      >
                        <Swords className="h-3.5 w-3.5" />
                        Solo
                      </button>
                    )}
                  </div>

                  {/* Mini Pomodoro 25m Pastel Bar */}
                  <div className="absolute bottom-0 left-0 right-0 h-1 bg-slate-100 dark:bg-slate-800">
                    <div
                      className={`h-full bg-gradient-to-r ${act.bar} transition-all duration-700`}
                      style={{ width: `${pomoPct}%` }}
                    />
                  </div>
                </article>
              );
            })}
          </div>
        </div>

        {/* Right: Pastel Activity & Chat */}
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
              {feed.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-2xl border border-sky-100 bg-gradient-to-r from-sky-50/80 to-violet-50/80 p-3 text-xs sm:text-sm dark:border-slate-700/60 dark:from-slate-800/80 dark:to-slate-800/60"
                >
                  <span className="mr-1.5 font-mono text-[11px] font-bold text-violet-600 dark:text-violet-400">
                    [{entry.time}]
                  </span>
                  <span className="text-slate-700 dark:text-slate-200">{entry.text}</span>
                </div>
              ))}
            </div>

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
                className="flex-1 rounded-2xl border border-pink-200 bg-white/90 px-3.5 py-2.5 text-sm outline-none focus:border-violet-400 dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="submit"
                aria-label="Gửi tin nhắn"
                className="inline-flex items-center justify-center rounded-2xl bg-gradient-to-r from-sky-500 to-violet-500 px-4 py-2.5 text-sm font-extrabold text-white hover:brightness-105 transition-all"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        </aside>
      </div>

      {/* 3. Versus Arena Modal with Tug-of-War Score Bar */}
      {duel.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 sm:p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl overflow-hidden rounded-3xl border-2 border-violet-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2 border-b border-violet-100 bg-gradient-to-r from-sky-50 via-violet-50 to-pink-50 px-5 py-4 dark:border-slate-800 dark:from-slate-900 dark:via-indigo-950/60 dark:to-slate-900">
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-extrabold text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-200">
                    {duel.mode === 'solo_1v1' ? 'Solo 1v1' : 'Chia phe 3-3'}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-200">
                    <Sparkles className="h-3 w-3" />
                    {duel.isCrossGrade
                      ? `Đề cá nhân hóa Khối ${me.grade} · 2 NB · 2 TH · 1 VD`
                      : `Cùng Khối ${me.grade} · Chung 1 bộ đề`}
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
                <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
                  <span>
                    Câu {duel.qIndex + 1} / {duel.questions.length}
                  </span>
                  <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300">
                    {duel.questions[duel.qIndex].subjectLabel} •{' '}
                    {duel.questions[duel.qIndex].level}
                  </span>
                </div>

                <p className="text-base font-extrabold leading-snug text-slate-900 dark:text-white">
                  {duel.questions[duel.qIndex].prompt}
                </p>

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
                        className={`flex items-center gap-2.5 rounded-2xl border-2 p-3.5 text-left text-sm font-bold transition-all ${cls}`}
                      >
                        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-violet-100 font-mono text-xs font-extrabold text-violet-700 dark:bg-slate-700 dark:text-violet-300">
                          {labels[idx]}
                        </span>
                        <span>{opt}</span>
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
                    {duel.lastFeedback.text}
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
                  Bạn đúng {duel.myCorrect}/{duel.questions.length} câu (Bộ đề Khối {me.grade}).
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
                    Đấu lại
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
    </div>
  );
};