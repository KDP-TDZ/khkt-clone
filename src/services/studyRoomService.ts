import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  SUBJECT_LABELS,
  type ExamDocument,
  type ExamQuestion,
  type GradeLevel,
  type SubjectId,
} from '../core/types';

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

export interface StudyRoomDoc {
  code: string;
  title: string;
  description: string;
  createdByUid: string;
  createdByName: string;
  createdAt: number;
  memberCount: number;
}

export interface StudyRoomMemberDoc {
  uid: string;
  name: string;
  avatar: string;
  gradClass: string;
  grade: GradeLevel;
  activity: SquadActivityType;
  subject: SubjectId;
  isRunning: boolean;
  sessionStartedAt: number;
  accumulatedSeconds: number;
  cheers: number;
  muteInfo: MuteRecord | null;
  lastActiveAt: number;
}

export interface StudyRoomMessageDoc {
  id: string;
  uid: string;
  senderName: string;
  text: string;
  tone: 'normal' | 'warning';
  createdAt: number;
}

export interface FlatMatchQuestion {
  id: string;
  examTitle: string;
  grade: GradeLevel;
  subjectLabel: string;
  levelLabel: string;
  prompt: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctIndex: number;
  explanation: string;
  sourceReference: string;
}

export interface MatchPlayerScore {
  score: number;
  correct: number;
  qIndex: number;
  finished: boolean;
}

export interface StudyRoomMatchDoc {
  matchId: string;
  roomCode: string;
  grade: GradeLevel;
  hostUid: string;
  hostName: string;
  guestUid: string;
  guestName: string;
  hostSubject: SubjectId;
  guestSubject: SubjectId;
  hostReady: boolean;
  guestReady: boolean;
  agreedSubject: SubjectId | null;
  phase: 'agree_subject' | 'playing' | 'finished';
  questions: FlatMatchQuestion[];
  scores: Record<string, MatchPlayerScore>;
  createdAt: number;
}

export const GHOST_MEMBER_TTL_MS = 5 * 60 * 1000;
export const HEARTBEAT_INTERVAL_MS = 90 * 1000;
export const MAX_ROOM_MEMBERS = 6;

const COGNITIVE_LABELS: Record<string, string> = {
  nhan_biet: 'Nhận biết',
  thong_hieu: 'Thông hiểu',
  van_dung: 'Vận dụng',
  van_dung_cao: 'Vận dụng cao',
};

const DEFAULT_SEED_ROOMS: Array<{ code: string; title: string; description: string }> = [
  {
    code: 'SC-10A1',
    title: 'Phòng Tự Học Tự Nhiên (Toán – Lý – Hóa)',
    description: 'Mở cho cả 3 khối 10–11–12 vào ôn đề cương và đấu trắc nghiệm.',
  },
  {
    code: 'SC-XH02',
    title: 'Phòng Ôn Tập Xã Hội & Ngoại Ngữ',
    description: 'Ngữ văn, Lịch sử, Địa lý, Tiếng Anh, GDKT & PL — tối đa 6 thành viên.',
  },
  {
    code: 'SC-TIN3',
    title: 'Phòng Luyện Đề Tổng Hợp GDPT 2018',
    description: 'Phòng chung cho mọi môn học, tự động bóc đề từ kho StudyCheck theo khối.',
  },
];

const FALLBACK_SAMPLE_POOL: Array<{
  subject: SubjectId;
  prompt: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctIndex: number;
  explanation: string;
  sourceReference: string;
}> = [
  {
    subject: 'toan',
    prompt: 'Nghiệm của phương trình $2x - 6 = 0$ là:',
    optionA: '$x = 2$',
    optionB: '$x = 3$',
    optionC: '$x = -3$',
    optionD: '$x = 6$',
    correctIndex: 1,
    explanation: 'Ta có $2x = 6 \\Rightarrow x = 3$.',
    sourceReference: 'Bộ câu dự phòng GDPT 2018 — Toán',
  },
  {
    subject: 'toan',
    prompt: 'Tập xác định của hàm số $y = \\frac{1}{x - 2}$ là:',
    optionA: '$\\mathbb{R}$',
    optionB: '$\\mathbb{R} \\setminus \\{0\\}$',
    optionC: '$\\mathbb{R} \\setminus \\{2\\}$',
    optionD: '$(2; +\\infty)$',
    correctIndex: 2,
    explanation: 'Mẫu số phải khác 0 nên $x - 2 \\neq 0 \\Leftrightarrow x \\neq 2$.',
    sourceReference: 'Bộ câu dự phòng GDPT 2018 — Toán',
  },
  {
    subject: 'vat_ly',
    prompt: 'Đơn vị đo lực trong hệ đo lường quốc tế SI là:',
    optionA: 'Joule (J)',
    optionB: 'Watt (W)',
    optionC: 'Newton (N)',
    optionD: 'Pascal (Pa)',
    correctIndex: 2,
    explanation: 'Trong hệ SI, lực có đơn vị là Newton (kí hiệu N).',
    sourceReference: 'Bộ câu dự phòng GDPT 2018 — Vật lí',
  },
  {
    subject: 'vat_ly',
    prompt: 'Biểu thức định luật II Newton theo độ lớn (với khối lượng không đổi) là:',
    optionA: '$F = m \\cdot a$',
    optionB: '$F = \\frac{m}{a}$',
    optionC: '$F = m \\cdot v$',
    optionD: '$F = \\frac{a}{m}$',
    correctIndex: 0,
    explanation: 'Gia tốc của vật cùng hướng với hợp lực và có độ lớn $a = F/m \\Rightarrow F = m \\cdot a$.',
    sourceReference: 'Bộ câu dự phòng GDPT 2018 — Vật lí',
  },
  {
    subject: 'hoa_hoc',
    prompt: 'Số proton trong hạt nhân nguyên tử bằng đại lượng nào sau đây?',
    optionA: 'Số khối $A$',
    optionB: 'Số hiệu nguyên tử $Z$',
    optionC: 'Số neutron $N$',
    optionD: 'Nguyên tử khối trung bình',
    correctIndex: 1,
    explanation: 'Số hiệu nguyên tử $Z$ bằng số đơn vị điện tích hạt nhân và bằng số proton.',
    sourceReference: 'Bộ câu dự phòng GDPT 2018 — Hóa học',
  },
  {
    subject: 'hoa_hoc',
    prompt: 'Dung dịch có môi trường trung tính ở $25^\\circ\\text{C}$ có giá trị pH bằng:',
    optionA: '$\\text{pH} = 1$',
    optionB: '$\\text{pH} = 5$',
    optionC: '$\\text{pH} = 7$',
    optionD: '$\\text{pH} = 14$',
    correctIndex: 2,
    explanation: 'Ở $25^\\circ\\text{C}$, dung dịch trung tính có $\\text{pH} = 7$.',
    sourceReference: 'Bộ câu dự phòng GDPT 2018 — Hóa học',
  },
  {
    subject: 'sinh_hoc',
    prompt: 'Bào quan được xem là "nhà máy năng lượng" tổng hợp phần lớn ATP ở tế bào nhân thực là:',
    optionA: 'Ribosome',
    optionB: 'Ti thể',
    optionC: 'Bộ máy Golgi',
    optionD: 'Lysosome',
    correctIndex: 1,
    explanation: 'Ti thể thực hiện hô hấp hiếu khí tạo ra phần lớn ATP cho tế bào.',
    sourceReference: 'Bộ câu dự phòng GDPT 2018 — Sinh học',
  },
  {
    subject: 'tieng_anh',
    prompt: 'Choose the correct form: "She _____ to the library every afternoon."',
    optionA: 'go',
    optionB: 'goes',
    optionC: 'going',
    optionD: 'gone',
    correctIndex: 1,
    explanation: 'Thì hiện tại đơn với chủ ngữ ngôi thứ ba số ít "She" chia động từ "goes".',
    sourceReference: 'Bộ câu dự phòng GDPT 2018 — Tiếng Anh',
  },
  {
    subject: 'tin_hoc',
    prompt: 'Đơn vị cơ bản nhỏ nhất biểu diễn thông tin trong máy tính là:',
    optionA: 'Byte',
    optionB: 'Bit',
    optionC: 'Kilobyte',
    optionD: 'Megabyte',
    correctIndex: 1,
    explanation: 'Bit (Binary Digit) nhận giá trị 0 hoặc 1 là đơn vị nhỏ nhất của thông tin.',
    sourceReference: 'Bộ câu dự phòng GDPT 2018 — Tin học',
  },
  {
    subject: 'ngu_van',
    prompt: 'Biện pháp tu từ so sánh thường sử dụng các từ ngữ nào sau đây?',
    optionA: 'như, tựa, giống như',
    optionB: 'vì, nên, do đó',
    optionC: 'tuy, nhưng, mặc dù',
    optionD: 'nếu, thì, giá như',
    correctIndex: 0,
    explanation: 'Phép so sánh đối chiếu hai sự vật có nét tương đồng qua các từ so sánh như "như", "tựa", "giống như".',
    sourceReference: 'Bộ câu dự phòng GDPT 2018 — Ngữ văn',
  },
  {
    subject: 'lich_su',
    prompt: 'Cách mạng tháng Tám năm 1945 ở Việt Nam thắng lợi đã dẫn đến sự ra đời của:',
    optionA: 'Nước Việt Nam Dân chủ Cộng hòa',
    optionB: 'Liên bang Đông Dương',
    optionC: 'Triều đại nhà Nguyễn',
    optionD: 'Chính phủ Lâm thời Miền Nam',
    correctIndex: 0,
    explanation: 'Ngày 2/9/1945, Chủ tịch Hồ Chí Minh đọc Tuyên ngôn Độc lập khai sinh nước Việt Nam Dân chủ Cộng hòa.',
    sourceReference: 'Bộ câu dự phòng GDPT 2018 — Lịch sử',
  },
  {
    subject: 'dia_ly',
    prompt: 'Việt Nam nằm ở múi giờ số mấy theo giờ quốc tế GMT/UTC?',
    optionA: 'UTC+5',
    optionB: 'UTC+6',
    optionC: 'UTC+7',
    optionD: 'UTC+8',
    correctIndex: 2,
    explanation: 'Lãnh thổ Việt Nam thuộc múi giờ số 7 (UTC+7).',
    sourceReference: 'Bộ câu dự phòng GDPT 2018 — Địa lí',
  },
  {
    subject: 'gdkt_pl',
    prompt: 'Trong nền kinh tế thị trường, chủ thể trực tiếp tạo ra hàng hóa và dịch vụ là:',
    optionA: 'Chủ thể sản xuất',
    optionB: 'Chủ thể tiêu dùng',
    optionC: 'Chủ thể trung gian',
    optionD: 'Chủ thể nhà nước',
    correctIndex: 0,
    explanation: 'Chủ thể sản xuất sử dụng các yếu tố sản xuất để tạo ra hàng hóa, dịch vụ cung cấp cho thị trường.',
    sourceReference: 'Bộ câu dự phòng GDPT 2018 — GDKT & PL',
  },
];

function makeSafeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}

function clampMemberCount(n: number): number {
  return Math.max(0, Math.min(MAX_ROOM_MEMBERS, Math.floor(n)));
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

export function isMemberActive(
  member: Pick<StudyRoomMemberDoc, 'lastActiveAt'>,
  nowMs = Date.now()
): boolean {
  return nowMs - member.lastActiveAt <= GHOST_MEMBER_TTL_MS;
}

export function computeMemberElapsedSeconds(
  member: Pick<StudyRoomMemberDoc, 'accumulatedSeconds' | 'isRunning' | 'sessionStartedAt'>,
  nowMs = Date.now()
): number {
  const base = Math.max(0, Math.floor(member.accumulatedSeconds || 0));
  if (!member.isRunning) return base;
  const delta = Math.max(0, Math.floor((nowMs - (member.sessionStartedAt || nowMs)) / 1000));
  return base + delta;
}

export function buildFiveMatchQuestions(
  exams: ExamDocument[],
  grade: GradeLevel,
  subject: SubjectId,
  desiredCount = 5
): FlatMatchQuestion[] {
  const extract = (subset: ExamDocument[]): FlatMatchQuestion[] => {
    const pool: FlatMatchQuestion[] = [];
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
          id: `${exam.examId}_${q.questionId}`.slice(0, 120),
          examTitle: (exam.title || 'Đề trong kho StudyCheck').slice(0, 180),
          grade: exam.grade,
          subjectLabel: `${SUBJECT_LABELS[exam.subject] || exam.subject} ${exam.grade}`,
          levelLabel: COGNITIVE_LABELS[q.cognitiveLevel] || 'Tổng hợp',
          prompt: q.questionText.trim().slice(0, 1500),
          optionA: q.optionA.trim().slice(0, 450),
          optionB: q.optionB.trim().slice(0, 450),
          optionC: q.optionC.trim().slice(0, 450),
          optionD: q.optionD.trim().slice(0, 450),
          correctIndex: ansIdx,
          explanation: (
            q.explanation?.trim() || 'Đối chiếu đáp án chuẩn theo SGK GDPT 2018.'
          ).slice(0, 1200),
          sourceReference: (
            q.sourceReference?.trim() ||
            exam.textbookSeries ||
            'GDPT 2018'
          ).slice(0, 200),
        });
      }
    }
    return pool;
  };

  const chosen: FlatMatchQuestion[] = [];
  const usedIds = new Set<string>();

  const pickFromPool = (pool: FlatMatchQuestion[]) => {
    if (chosen.length >= desiredCount) return;
    const nb = shuffleArray(pool.filter((c) => c.levelLabel === 'Nhận biết'));
    const th = shuffleArray(pool.filter((c) => c.levelLabel === 'Thông hiểu'));
    const vd = shuffleArray(
      pool.filter((c) => c.levelLabel === 'Vận dụng' || c.levelLabel === 'Vận dụng cao')
    );
    const ordered = [...nb.slice(0, 2), ...th.slice(0, 2), ...vd.slice(0, 1), ...shuffleArray(pool)];
    for (const item of ordered) {
      if (chosen.length >= desiredCount) break;
      if (usedIds.has(item.id)) continue;
      usedIds.add(item.id);
      chosen.push(item);
    }
  };

  // Tier 1: Same grade + same subject from real exam bank
  pickFromPool(extract(exams.filter((e) => e.grade === grade && e.subject === subject)));

  // Tier 2: Fallback same subject, other grades from real exam bank
  if (chosen.length < desiredCount) {
    pickFromPool(extract(exams.filter((e) => e.subject === subject && e.grade !== grade)));
  }

  // Tier 3: Fallback same grade, any subject from real exam bank
  if (chosen.length < desiredCount) {
    pickFromPool(extract(exams.filter((e) => e.grade === grade)));
  }

  // Tier 4: Fallback built-in GDPT 2018 sample questions (same subject first, then general)
  if (chosen.length < desiredCount) {
    const sameSubjectSamples = FALLBACK_SAMPLE_POOL.filter((s) => s.subject === subject);
    const otherSamples = shuffleArray(FALLBACK_SAMPLE_POOL.filter((s) => s.subject !== subject));
    const orderedSamples = [...sameSubjectSamples, ...otherSamples];
    for (let i = 0; i < orderedSamples.length && chosen.length < desiredCount; i += 1) {
      const sample = orderedSamples[i];
      const fid = `fallback_${sample.subject}_${i}`;
      if (usedIds.has(fid)) continue;
      usedIds.add(fid);
      chosen.push({
        id: fid,
        examTitle: 'Bộ câu mẫu dự phòng StudyCheck',
        grade,
        subjectLabel: `${SUBJECT_LABELS[sample.subject] || sample.subject} ${grade}`,
        levelLabel: 'Thông hiểu',
        prompt: sample.prompt,
        optionA: sample.optionA,
        optionB: sample.optionB,
        optionC: sample.optionC,
        optionD: sample.optionD,
        correctIndex: sample.correctIndex,
        explanation: sample.explanation,
        sourceReference: sample.sourceReference,
      });
    }
  }

  return chosen.slice(0, desiredCount);
}

// ============================================================================
// 1. STUDY ROOMS (LOBBY)
// ============================================================================

export function subscribeStudyRooms(
  onChange: (rooms: StudyRoomDoc[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'studyRooms'), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as StudyRoomDoc);
      onChange(list);
    },
    (err) => onError?.(err)
  );
}

export async function seedDefaultStudyRoomsIfEmpty(
  adminUid: string,
  adminName: string
): Promise<boolean> {
  const existingSnap = await getDocs(query(collection(db, 'studyRooms'), limit(1)));
  if (!existingSnap.empty) return false;

  const baseTime = Date.now();
  await Promise.all(
    DEFAULT_SEED_ROOMS.map((room, idx) => {
      const payload: StudyRoomDoc = {
        code: room.code,
        title: room.title,
        description: room.description,
        createdByUid: adminUid,
        createdByName: adminName.slice(0, 100),
        createdAt: baseTime - idx * 1000,
        memberCount: 0,
      };
      return setDoc(doc(db, 'studyRooms', room.code), payload);
    })
  );
  return true;
}

export async function createStudyRoom(params: {
  code: string;
  title: string;
  description: string;
  createdByUid: string;
  createdByName: string;
}): Promise<StudyRoomDoc> {
  const code = params.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  const payload: StudyRoomDoc = {
    code,
    title: params.title.trim().slice(0, 100),
    description: params.description.trim().slice(0, 300),
    createdByUid: params.createdByUid,
    createdByName: params.createdByName.trim().slice(0, 100) || 'Admin StudyCheck',
    createdAt: Date.now(),
    memberCount: 0,
  };
  await setDoc(doc(db, 'studyRooms', code), payload);
  return payload;
}

export async function deleteStudyRoom(roomCode: string): Promise<void> {
  await deleteDoc(doc(db, 'studyRooms', roomCode));
}

export async function syncRoomMemberCount(
  roomCode: string,
  explicitCount?: number
): Promise<number> {
  let count = explicitCount;
  if (typeof count !== 'number') {
    const membersSnap = await getDocs(collection(db, 'studyRooms', roomCode, 'members'));
    const now = Date.now();
    count = membersSnap.docs.filter((d) =>
      isMemberActive(d.data() as StudyRoomMemberDoc, now)
    ).length;
  }
  const safeCount = clampMemberCount(count);
  await updateDoc(doc(db, 'studyRooms', roomCode), {
    memberCount: safeCount,
  });
  return safeCount;
}

// ============================================================================
// 2. ROOM MEMBERS & PRESENCE
// ============================================================================

export function subscribeRoomMembers(
  roomCode: string,
  onChange: (members: StudyRoomMemberDoc[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'studyRooms', roomCode, 'members'),
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as StudyRoomMemberDoc)
        .sort((a, b) => a.sessionStartedAt - b.sessionStartedAt);
      onChange(list);
    },
    (err) => onError?.(err)
  );
}

export async function joinStudyRoom(
  roomCode: string,
  input: {
    uid: string;
    name: string;
    avatar: string;
    gradClass: string;
    grade: GradeLevel;
    activity: SquadActivityType;
    subject: SubjectId;
  }
): Promise<StudyRoomMemberDoc> {
  const membersCol = collection(db, 'studyRooms', roomCode, 'members');
  const membersSnap = await getDocs(membersCol);
  const now = Date.now();

  const existingMeDoc = membersSnap.docs.find((d) => d.id === input.uid);
  const activeOthers = membersSnap.docs.filter((d) => {
    if (d.id === input.uid) return false;
    return isMemberActive(d.data() as StudyRoomMemberDoc, now);
  });

  if (!existingMeDoc && activeOthers.length >= MAX_ROOM_MEMBERS) {
    throw new Error('Phòng này đã đủ 6/6 ghế.');
  }

  const memberRef = doc(db, 'studyRooms', roomCode, 'members', input.uid);
  if (existingMeDoc) {
    const prev = existingMeDoc.data() as StudyRoomMemberDoc;
    const elapsed = computeMemberElapsedSeconds(prev, now);
    const updatedFields = {
      name: input.name.trim().slice(0, 100) || 'Học sinh',
      avatar: input.avatar.trim().slice(0, 8) || 'HS',
      gradClass: input.gradClass.slice(0, 80),
      grade: input.grade,
      activity: input.activity,
      subject: input.subject,
      isRunning: true,
      sessionStartedAt: now,
      accumulatedSeconds: Math.max(0, Math.floor(elapsed)),
      lastActiveAt: now,
    };
    await updateDoc(memberRef, updatedFields);
    await syncRoomMemberCount(roomCode, activeOthers.length + 1);
    return { ...prev, ...updatedFields };
  }

  const freshDoc: StudyRoomMemberDoc = {
    uid: input.uid,
    name: input.name.trim().slice(0, 100) || 'Học sinh',
    avatar: input.avatar.trim().slice(0, 8) || 'HS',
    gradClass: input.gradClass.slice(0, 80),
    grade: input.grade,
    activity: input.activity,
    subject: input.subject,
    isRunning: true,
    sessionStartedAt: now,
    accumulatedSeconds: 0,
    cheers: 0,
    muteInfo: null,
    lastActiveAt: now,
  };
  await setDoc(memberRef, freshDoc);
  await syncRoomMemberCount(roomCode, activeOthers.length + 1);
  return freshDoc;
}

export async function leaveStudyRoom(roomCode: string, uid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'studyRooms', roomCode, 'members', uid));
  } catch {
    // Ignore if already deleted
  }
  try {
    await syncRoomMemberCount(roomCode);
  } catch {
    // Ignore if room was deleted
  }
}

export async function updateRoomMemberFields(
  roomCode: string,
  uid: string,
  patch: Partial<
    Pick<
      StudyRoomMemberDoc,
      | 'name'
      | 'avatar'
      | 'gradClass'
      | 'grade'
      | 'activity'
      | 'subject'
      | 'isRunning'
      | 'sessionStartedAt'
      | 'accumulatedSeconds'
      | 'lastActiveAt'
    >
  >
): Promise<void> {
  const safePatch: Record<string, unknown> = {
    ...patch,
    lastActiveAt: patch.lastActiveAt ?? Date.now(),
  };
  if (typeof patch.accumulatedSeconds === 'number') {
    safePatch.accumulatedSeconds = Math.max(0, Math.floor(patch.accumulatedSeconds));
  }
  await updateDoc(doc(db, 'studyRooms', roomCode, 'members', uid), safePatch);
}

export async function heartbeatRoomMember(roomCode: string, uid: string): Promise<void> {
  await updateDoc(doc(db, 'studyRooms', roomCode, 'members', uid), {
    lastActiveAt: Date.now(),
  });
}

export async function cheerRoomMember(roomCode: string, targetUid: string): Promise<void> {
  await updateDoc(doc(db, 'studyRooms', roomCode, 'members', targetUid), {
    cheers: increment(1),
  });
}

export async function setMemberMuteStatus(
  roomCode: string,
  targetUid: string,
  muteInfo: MuteRecord | null
): Promise<void> {
  const safeMute: MuteRecord | null = muteInfo
    ? {
        reason: muteInfo.reason.trim().slice(0, 200),
        mutedBy: muteInfo.mutedBy.trim().slice(0, 100),
        mutedAt: muteInfo.mutedAt.trim().slice(0, 64),
      }
    : null;
  await updateDoc(doc(db, 'studyRooms', roomCode, 'members', targetUid), {
    muteInfo: safeMute,
  });
}

export async function removeMemberSeat(roomCode: string, targetUid: string): Promise<number> {
  await deleteDoc(doc(db, 'studyRooms', roomCode, 'members', targetUid));
  return syncRoomMemberCount(roomCode);
}

export async function cleanGhostMemberSeats(
  roomCode: string,
  ghostUids: string[]
): Promise<number> {
  await Promise.all(
    ghostUids.map((uid) =>
      deleteDoc(doc(db, 'studyRooms', roomCode, 'members', uid)).catch(() => undefined)
    )
  );
  return syncRoomMemberCount(roomCode);
}

// ============================================================================
// 3. ROOM MESSAGES (30 LATEST)
// ============================================================================

export function subscribeRoomMessages(
  roomCode: string,
  onChange: (messages: StudyRoomMessageDoc[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'studyRooms', roomCode, 'messages'),
    orderBy('createdAt', 'desc'),
    limit(30)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as StudyRoomMessageDoc);
      onChange(list);
    },
    (err) => onError?.(err)
  );
}

export async function sendRoomMessage(
  roomCode: string,
  params: {
    uid: string;
    senderName: string;
    text: string;
    tone?: 'normal' | 'warning';
  }
): Promise<StudyRoomMessageDoc> {
  const id = makeSafeDocId('msg');
  const payload: StudyRoomMessageDoc = {
    id,
    uid: params.uid,
    senderName: params.senderName.trim().slice(0, 100) || 'Học sinh',
    text: params.text.trim().slice(0, 300),
    tone: params.tone ?? 'normal',
    createdAt: Date.now(),
  };
  await setDoc(doc(db, 'studyRooms', roomCode, 'messages', id), payload);
  return payload;
}

// ============================================================================
// 4. SOLO 1v1 REALTIME MATCHES
// ============================================================================

export function subscribeRoomMatches(
  roomCode: string,
  onChange: (matches: StudyRoomMatchDoc[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'studyRooms', roomCode, 'matches'),
    orderBy('createdAt', 'desc'),
    limit(10)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as StudyRoomMatchDoc);
      onChange(list);
    },
    (err) => onError?.(err)
  );
}

export async function createSoloMatch(params: {
  roomCode: string;
  grade: GradeLevel;
  hostUid: string;
  hostName: string;
  guestUid: string;
  guestName: string;
  initialSubject: SubjectId;
}): Promise<StudyRoomMatchDoc> {
  const matchId = makeSafeDocId('match');
  const payload: StudyRoomMatchDoc = {
    matchId,
    roomCode: params.roomCode,
    grade: params.grade,
    hostUid: params.hostUid,
    hostName: params.hostName.trim().slice(0, 100) || 'Học sinh',
    guestUid: params.guestUid,
    guestName: params.guestName.trim().slice(0, 100) || 'Đối thủ',
    hostSubject: params.initialSubject,
    guestSubject: params.initialSubject,
    hostReady: false,
    guestReady: false,
    agreedSubject: null,
    phase: 'agree_subject',
    questions: [],
    scores: {
      [params.hostUid]: { score: 0, correct: 0, qIndex: 0, finished: false },
      [params.guestUid]: { score: 0, correct: 0, qIndex: 0, finished: false },
    },
    createdAt: Date.now(),
  };
  await setDoc(doc(db, 'studyRooms', params.roomCode, 'matches', matchId), payload);
  return payload;
}

export async function updateSoloMatchSubject(
  roomCode: string,
  matchId: string,
  role: 'host' | 'guest',
  subject: SubjectId
): Promise<void> {
  const patch =
    role === 'host'
      ? { hostSubject: subject, hostReady: false, guestReady: false }
      : { guestSubject: subject, hostReady: false, guestReady: false };
  await updateDoc(doc(db, 'studyRooms', roomCode, 'matches', matchId), patch);
}

export async function setSoloMatchReady(
  roomCode: string,
  matchId: string,
  role: 'host' | 'guest',
  ready: boolean
): Promise<void> {
  const patch = role === 'host' ? { hostReady: ready } : { guestReady: ready };
  await updateDoc(doc(db, 'studyRooms', roomCode, 'matches', matchId), patch);
}

export async function startSoloMatchWithQuestions(
  roomCode: string,
  matchId: string,
  agreedSubject: SubjectId,
  questions: FlatMatchQuestion[]
): Promise<void> {
  await updateDoc(doc(db, 'studyRooms', roomCode, 'matches', matchId), {
    agreedSubject,
    questions,
    phase: 'playing',
  });
}

export async function updateSoloMatchPlayerScore(
  roomCode: string,
  matchId: string,
  uid: string,
  playerScore: MatchPlayerScore,
  markMatchFinished = false
): Promise<void> {
  const patch: Record<string, unknown> = {
    [`scores.${uid}`]: {
      score: Math.max(0, Math.floor(playerScore.score)),
      correct: Math.max(0, Math.floor(playerScore.correct)),
      qIndex: Math.max(0, Math.floor(playerScore.qIndex)),
      finished: Boolean(playerScore.finished),
    },
  };
  if (markMatchFinished) {
    patch.phase = 'finished';
  }
  await updateDoc(doc(db, 'studyRooms', roomCode, 'matches', matchId), patch);
}

export async function cancelOrDeleteSoloMatch(
  roomCode: string,
  matchId: string
): Promise<void> {
  await deleteDoc(doc(db, 'studyRooms', roomCode, 'matches', matchId));
}

export async function getStudyRoomOnce(roomCode: string): Promise<StudyRoomDoc | null> {
  const snap = await getDoc(doc(db, 'studyRooms', roomCode));
  return snap.exists() ? (snap.data() as StudyRoomDoc) : null;
}
