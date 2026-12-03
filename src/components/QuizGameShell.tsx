import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock,
  Crosshair,
  Flame,
  Layers,
  RotateCcw,
  Scale,
  ShieldCheck,
  Trophy,
  Volume2,
  VolumeX,
  XCircle,
  Zap,
} from 'lucide-react';
import { isEditableKeyboardTarget, mapKeyToAbcdChoice } from '../core/answerKeyboard';
import type { QuizQuestion } from '../core/types';
import { MathText } from './MathText';

export interface QuizGameShellProps {
  questions: QuizQuestion[];
  answers: Record<string, 'A' | 'B' | 'C' | 'D'>;
  onAnswer: (question: QuizQuestion, choice: 'A' | 'B' | 'C' | 'D') => Promise<void> | void;
  onExitArcade: () => void;
}

type MiniGameId = 'conveyor' | 'courtroom' | 'defuse' | 'hunter';
type ArcadeModeSelection = 'random' | MiniGameId;
type ChoiceKey = 'A' | 'B' | 'C' | 'D';

const CHOICE_KEYS: readonly ChoiceKey[] = ['A', 'B', 'C', 'D'];
const MINI_GAME_ORDER: readonly MiniGameId[] = ['conveyor', 'courtroom', 'defuse', 'hunter'];
const DEFUSE_SECONDS = 15;

interface QuestionScenario {
  /** Game assigned when mode === 'random' */
  assignedGame: MiniGameId;
  /** 50% correctAnswer, 50% distractor */
  conveyorCandidate: ChoiceKey;
  /** Fallback distractor if conveyorCandidate === correctAnswer and player judges wrong */
  conveyorFallbackDistractor: ChoiceKey;
  /** 50% correctAnswer, 50% trap distractor */
  courtroomClaimChoice: ChoiceKey;
  /** Legal-scientific framing sentence */
  courtroomLeadText: string;
  /** Fallback distractor for defuse timeout */
  timeoutDistractor: ChoiceKey;
}

interface TurnResult {
  isCorrect: boolean;
  timedOut?: boolean;
  recordedChoice: ChoiceKey;
  pointsEarned: number;
  comboMultiplier: number;
  verdictTitle: string;
  verdictDetail?: string;
}

const GAME_META: Record<
  MiniGameId,
  {
    label: string;
    shortLabel: string;
    subtitle: string;
    icon: React.FC<{ className?: string }>;
    accentClass: string;
  }
> = {
  conveyor: {
    label: 'Băng Chuyền Thẩm Định',
    shortLabel: 'Băng chuyền',
    subtitle: 'Kiểm định nhanh mệnh đề ghép ngẫu nhiên: Đúng chuẩn hay Sai lệch',
    icon: ShieldCheck,
    accentClass: 'text-[#0284C7] dark:text-sky-400',
  },
  courtroom: {
    label: 'Tòa Án Kiến Thức',
    shortLabel: 'Tòa án',
    subtitle: 'Thẩm tra lập luận giả định: Đồng tình hoặc Phản đối bằng chứng cứ chuẩn',
    icon: Scale,
    accentClass: 'text-[#0284C7] dark:text-sky-400',
  },
  defuse: {
    label: 'Gỡ Bom 15 Giây',
    shortLabel: 'Gỡ bom 15s',
    subtitle: 'Cắt đúng dây đáp án trước khi hết 15 giây để nhân hệ số Combo ×2 / ×3',
    icon: Clock,
    accentClass: 'text-[#F59E0B] dark:text-amber-400',
  },
  hunter: {
    label: 'Thợ Săn Kiến Thức',
    shortLabel: 'Thợ săn',
    subtitle: 'Khóa mục tiêu tốc độ cao, đối chiếu giải thích và trích dẫn nguồn ngay lập tức',
    icon: Crosshair,
    accentClass: 'text-[#0D9488] dark:text-teal-400',
  },
};

const COURTROOM_LEADS = [
  'Hồ sơ lập luận sơ bộ đề xuất phương án sau là kết luận chuẩn xác:',
  'Đại diện bên lập luận đưa ra nhận định chuyên môn cho câu hỏi này:',
  'Biên bản thẩm định tạm thời ghi nhận phương án cần bảo vệ là:',
  'Giả thuyết đang được trình trước hội đồng xét duyệt khẳng định:',
];

function getOptionText(question: QuizQuestion, choice: ChoiceKey): string {
  switch (choice) {
    case 'A':
      return question.optionA;
    case 'B':
      return question.optionB;
    case 'C':
      return question.optionC;
    case 'D':
      return question.optionD;
  }
}

function pickRandomItem<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function buildScenarios(questions: QuizQuestion[]): Record<string, QuestionScenario> {
  const map: Record<string, QuestionScenario> = {};
  const offset = Math.floor(Math.random() * MINI_GAME_ORDER.length);

  questions.forEach((q, idx) => {
    const distractors = CHOICE_KEYS.filter((k) => k !== q.correctAnswer);
    const fallbackDistractor = pickRandomItem(distractors);
    const conveyorIsCorrect = Math.random() < 0.5;
    const courtroomIsCorrect = Math.random() < 0.5;

    map[q.questionId] = {
      assignedGame: MINI_GAME_ORDER[(idx + offset) % MINI_GAME_ORDER.length],
      conveyorCandidate: conveyorIsCorrect ? q.correctAnswer : pickRandomItem(distractors),
      conveyorFallbackDistractor: fallbackDistractor,
      courtroomClaimChoice: courtroomIsCorrect ? q.correctAnswer : pickRandomItem(distractors),
      courtroomLeadText: COURTROOM_LEADS[idx % COURTROOM_LEADS.length],
      timeoutDistractor: pickRandomItem(distractors),
    };
  });

  return map;
}

type SfxKind = 'correct' | 'combo' | 'wrong' | 'tick' | 'timeout' | 'objection' | 'finish';

function useArcadeAudio(enabled: boolean) {
  const ctxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    return () => {
      if (ctxRef.current && ctxRef.current.state !== 'closed') {
        void ctxRef.current.close().catch(() => {});
      }
      ctxRef.current = null;
    };
  }, []);

  const playSfx = useCallback(
    (kind: SfxKind) => {
      if (!enabled || typeof window === 'undefined') return;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      try {
        if (!ctxRef.current || ctxRef.current.state === 'closed') {
          ctxRef.current = new AudioCtx();
        }
        const ctx = ctxRef.current;
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }

        const now = ctx.currentTime;
        const scheduleTone = (
          freq: number,
          startOffset: number,
          duration: number,
          type: OscillatorType = 'triangle',
          peakGain = 0.08
        ) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = type;
          osc.frequency.setValueAtTime(freq, now + startOffset);
          gain.gain.setValueAtTime(0.0001, now + startOffset);
          gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + startOffset);
          osc.stop(now + startOffset + duration + 0.02);
        };

        switch (kind) {
          case 'correct':
            scheduleTone(523.25, 0, 0.11, 'triangle', 0.08);
            scheduleTone(659.25, 0.07, 0.14, 'triangle', 0.09);
            break;
          case 'combo':
            scheduleTone(523.25, 0, 0.09, 'triangle', 0.08);
            scheduleTone(659.25, 0.06, 0.1, 'triangle', 0.09);
            scheduleTone(783.99, 0.12, 0.16, 'sine', 0.1);
            break;
          case 'wrong':
            scheduleTone(220, 0, 0.13, 'sawtooth', 0.05);
            scheduleTone(174.61, 0.09, 0.18, 'triangle', 0.06);
            break;
          case 'tick':
            scheduleTone(880, 0, 0.035, 'sine', 0.03);
            break;
          case 'timeout':
            scheduleTone(311.13, 0, 0.14, 'sawtooth', 0.06);
            scheduleTone(233.08, 0.12, 0.22, 'sawtooth', 0.06);
            break;
          case 'objection':
            scheduleTone(392, 0, 0.06, 'triangle', 0.07);
            scheduleTone(493.88, 0.065, 0.09, 'triangle', 0.07);
            break;
          case 'finish':
            scheduleTone(523.25, 0, 0.1, 'triangle', 0.08);
            scheduleTone(659.25, 0.08, 0.1, 'triangle', 0.08);
            scheduleTone(783.99, 0.16, 0.12, 'triangle', 0.09);
            scheduleTone(1046.5, 0.25, 0.24, 'sine', 0.1);
            break;
        }
      } catch {
        // Ignore Web Audio autoplay restrictions silently
      }
    },
    [enabled]
  );

  return playSfx;
}

export const QuizGameShell: React.FC<QuizGameShellProps> = ({
  questions,
  answers,
  onAnswer,
  onExitArcade,
}) => {
  const [selectedMode, setSelectedMode] = useState<ArcadeModeSelection>('random');
  const [sfxEnabled, setSfxEnabled] = useState(true);
  const [runSeed, setRunSeed] = useState(0);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [streak, setStreak] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [isFinished, setIsFinished] = useState(false);

  // Per-question interactive state
  const [turnResult, setTurnResult] = useState<TurnResult | null>(null);
  const [rebuttalOpen, setRebuttalOpen] = useState(false);
  const [timeLeft, setTimeLeft] = useState(DEFUSE_SECONDS);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const playSfx = useArcadeAudio(sfxEnabled);

  const scenarios = useMemo(
    () => buildScenarios(questions),
    // Regenerate fresh 50/50 specimens and courtroom claims on replay or new question list
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [questions, runSeed]
  );

  const clearDefuseTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const currentQuestion: QuizQuestion | undefined = questions[currentIndex];
  const currentScenario: QuestionScenario | undefined = currentQuestion
    ? scenarios[currentQuestion.questionId]
    : undefined;

  const activeGame: MiniGameId =
    selectedMode === 'random'
      ? currentScenario?.assignedGame ?? MINI_GAME_ORDER[currentIndex % MINI_GAME_ORDER.length]
      : selectedMode;

  const resetTurnState = useCallback(() => {
    clearDefuseTimer();
    setTurnResult(null);
    setRebuttalOpen(false);
    setTimeLeft(DEFUSE_SECONDS);
  }, [clearDefuseTimer]);

  // Reset run if question set changes
  useEffect(() => {
    clearDefuseTimer();
    setCurrentIndex(0);
    setScore(0);
    setCorrectCount(0);
    setStreak(0);
    setMaxCombo(0);
    setIsFinished(false);
    setTurnResult(null);
    setRebuttalOpen(false);
    setTimeLeft(DEFUSE_SECONDS);
  }, [questions, clearDefuseTimer]);

  const commitTurnEvaluation = useCallback(
    (
      question: QuizQuestion,
      params: {
        isCorrect: boolean;
        recordedChoice: ChoiceKey;
        verdictTitle: string;
        verdictDetail?: string;
        timedOut?: boolean;
        useComboMultiplier?: boolean;
      }
    ) => {
      clearDefuseTimer();

      const nextStreak = params.isCorrect ? streak + 1 : 0;
      const multiplier =
        params.isCorrect && params.useComboMultiplier
          ? nextStreak >= 3
            ? 3
            : nextStreak === 2
              ? 2
              : 1
          : params.isCorrect && nextStreak >= 3
            ? 2
            : 1;

      const basePoints = activeGame === 'defuse' ? 120 + timeLeft * 4 : 100;
      const pointsEarned = params.isCorrect ? basePoints * multiplier : 0;

      setStreak(nextStreak);
      setMaxCombo((prev) => Math.max(prev, nextStreak));
      if (params.isCorrect) {
        setCorrectCount((c) => c + 1);
        setScore((s) => s + pointsEarned);
        playSfx(multiplier >= 2 ? 'combo' : 'correct');
      } else {
        playSfx(params.timedOut ? 'timeout' : 'wrong');
      }

      setTurnResult({
        isCorrect: params.isCorrect,
        timedOut: params.timedOut,
        recordedChoice: params.recordedChoice,
        pointsEarned,
        comboMultiplier: multiplier,
        verdictTitle: params.verdictTitle,
        verdictDetail: params.verdictDetail,
      });

      void onAnswer(question, params.recordedChoice);
    },
    [activeGame, clearDefuseTimer, onAnswer, playSfx, streak, timeLeft]
  );

  // 15-second Defuse timer management
  useEffect(() => {
    clearDefuseTimer();
    if (isFinished || !currentQuestion || !currentScenario || activeGame !== 'defuse' || turnResult) {
      return;
    }

    setTimeLeft(DEFUSE_SECONDS);
    timerRef.current = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          if (timerRef.current !== null) {
            clearInterval(timerRef.current);
            timerRef.current = null;
          }
          return 0;
        }
        if (prev <= 6) {
          playSfx('tick');
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      clearDefuseTimer();
    };
  }, [
    activeGame,
    clearDefuseTimer,
    currentIndex,
    currentQuestion,
    currentScenario,
    isFinished,
    playSfx,
    turnResult,
  ]);

  // Trigger timeout evaluation cleanly when timeLeft hits 0 in Defuse mode
  useEffect(() => {
    if (
      activeGame === 'defuse' &&
      timeLeft === 0 &&
      !turnResult &&
      !isFinished &&
      currentQuestion &&
      currentScenario
    ) {
      commitTurnEvaluation(currentQuestion, {
        isCorrect: false,
        timedOut: true,
        recordedChoice: currentScenario.timeoutDistractor,
        verdictTitle: `Hết 15 giây! Dây an toàn là phương án ${currentQuestion.correctAnswer}.`,
        verdictDetail: 'Câu hỏi đã được ghi nhận để bạn ôn lại trong Sổ tay Lỗi sai.',
      });
    }
  }, [activeGame, commitTurnEvaluation, currentQuestion, currentScenario, isFinished, timeLeft, turnResult]);

  // Handlers for each mini-game
  const handleConveyorJudge = useCallback(
    (judgedValid: boolean) => {
      if (!currentQuestion || !currentScenario || turnResult) return;
      const candidate = currentScenario.conveyorCandidate;
      const candidateIsActuallyValid = candidate === currentQuestion.correctAnswer;
      const playerRight = judgedValid === candidateIsActuallyValid;

      if (playerRight) {
        commitTurnEvaluation(currentQuestion, {
          isCorrect: true,
          recordedChoice: currentQuestion.correctAnswer,
          verdictTitle: candidateIsActuallyValid
            ? `Thẩm định chuẩn! Mệnh đề ${candidate} chính là đáp án đúng.`
            : `Phát hiện lỗi chuẩn xác! Mệnh đề ${candidate} là phương án nhiễu (đáp án đúng: ${currentQuestion.correctAnswer}).`,
        });
      } else {
        const wrongChoiceToSave = candidateIsActuallyValid
          ? currentScenario.conveyorFallbackDistractor
          : candidate;
        commitTurnEvaluation(currentQuestion, {
          isCorrect: false,
          recordedChoice: wrongChoiceToSave,
          verdictTitle: candidateIsActuallyValid
            ? `Nhầm lẫn! Mệnh đề ${candidate} thực chất là đáp án đúng.`
            : `Bỏ lọt mệnh đề nhiễu! Phương án ${candidate} không đúng (đáp án chuẩn: ${currentQuestion.correctAnswer}).`,
          verdictDetail: 'Đã lưu câu hỏi vào Sổ tay Lỗi sai để luyện lại.',
        });
      }
    },
    [commitTurnEvaluation, currentQuestion, currentScenario, turnResult]
  );

  const handleCourtroomAgree = useCallback(() => {
    if (!currentQuestion || !currentScenario || turnResult) return;
    const proposed = currentScenario.courtroomClaimChoice;
    const isProposedCorrect = proposed === currentQuestion.correctAnswer;

    if (isProposedCorrect) {
      commitTurnEvaluation(currentQuestion, {
        isCorrect: true,
        recordedChoice: currentQuestion.correctAnswer,
        verdictTitle: `Đồng tình đúng đắn! Lập luận phương án ${proposed} hoàn toàn chính xác.`,
      });
    } else {
      commitTurnEvaluation(currentQuestion, {
        isCorrect: false,
        recordedChoice: proposed,
        verdictTitle: `Sập bẫy lập luận! Phương án ${proposed} là lập luận ngụy biện (đáp án đúng: ${currentQuestion.correctAnswer}).`,
        verdictDetail: 'Đã ghi nhận vào Sổ tay Lỗi sai.',
      });
    }
  }, [commitTurnEvaluation, currentQuestion, currentScenario, turnResult]);

  const handleCourtroomObject = useCallback(() => {
    if (!currentQuestion || turnResult || rebuttalOpen) return;
    playSfx('objection');
    setRebuttalOpen(true);
  }, [currentQuestion, playSfx, rebuttalOpen, turnResult]);

  const handleCourtroomRebuttalPick = useCallback(
    (choice: ChoiceKey) => {
      if (!currentQuestion || !currentScenario || turnResult) return;
      const proposed = currentScenario.courtroomClaimChoice;
      if (choice === proposed) return;

      const isRight = choice === currentQuestion.correctAnswer;
      if (isRight) {
        commitTurnEvaluation(currentQuestion, {
          isCorrect: true,
          recordedChoice: choice,
          verdictTitle: `Phản biện thành công! Bác bỏ phương án ${proposed}, chứng minh ${choice} là đáp án đúng.`,
        });
      } else {
        const wasOriginalActuallyRight = proposed === currentQuestion.correctAnswer;
        commitTurnEvaluation(currentQuestion, {
          isCorrect: false,
          recordedChoice: choice,
          verdictTitle: wasOriginalActuallyRight
            ? `Phản đối sai lầm! Lập luận ban đầu (${proposed}) vốn đã chính xác.`
            : `Phản biện chưa trúng đích! Bạn đã bác bỏ ${proposed} nhưng đáp án đúng phải là ${currentQuestion.correctAnswer}.`,
          verdictDetail: 'Đã ghi nhận vào Sổ tay Lỗi sai.',
        });
      }
    },
    [commitTurnEvaluation, currentQuestion, currentScenario, turnResult]
  );

  const handleDirectChoice = useCallback(
    (choice: ChoiceKey) => {
      if (!currentQuestion || turnResult) return;
      const isRight = choice === currentQuestion.correctAnswer;

      if (activeGame === 'defuse') {
        commitTurnEvaluation(currentQuestion, {
          isCorrect: isRight,
          recordedChoice: choice,
          useComboMultiplier: true,
          verdictTitle: isRight
            ? `Gỡ bom thành công với dây ${choice}! Còn dư ${timeLeft} giây.`
            : `Cắt nhầm dây ${choice}! Dây chuẩn phải là ${currentQuestion.correctAnswer}.`,
          verdictDetail: isRight ? undefined : 'Combo đã đặt lại về 0 · Đã lưu vào Sổ tay Lỗi sai.',
        });
      } else {
        commitTurnEvaluation(currentQuestion, {
          isCorrect: isRight,
          recordedChoice: choice,
          verdictTitle: isRight
            ? `Khóa mục tiêu chính xác (${choice})!`
            : `Trượt mục tiêu! Đáp án chuẩn là ${currentQuestion.correctAnswer}.`,
          verdictDetail: isRight ? undefined : 'Đã lưu vào Sổ tay Lỗi sai.',
        });
      }
    },
    [activeGame, commitTurnEvaluation, currentQuestion, timeLeft, turnResult]
  );

  const handleNextQuestion = useCallback(() => {
    clearDefuseTimer();
    if (currentIndex + 1 >= questions.length) {
      setIsFinished(true);
      playSfx('finish');
      return;
    }
    setCurrentIndex((idx) => idx + 1);
    setTurnResult(null);
    setRebuttalOpen(false);
    setTimeLeft(DEFUSE_SECONDS);
  }, [clearDefuseTimer, currentIndex, playSfx, questions.length]);

  const handleReplay = useCallback(() => {
    clearDefuseTimer();
    setRunSeed((s) => s + 1);
    setCurrentIndex(0);
    setScore(0);
    setCorrectCount(0);
    setStreak(0);
    setMaxCombo(0);
    setIsFinished(false);
    setTurnResult(null);
    setRebuttalOpen(false);
    setTimeLeft(DEFUSE_SECONDS);
  }, [clearDefuseTimer]);

  const handleSwitchMode = useCallback(
    (nextMode: ArcadeModeSelection) => {
      if (nextMode === selectedMode) return;
      setSelectedMode(nextMode);
      if (!turnResult) {
        resetTurnState();
      }
    },
    [resetTurnState, selectedMode, turnResult]
  );

  // Keyboard controls tailored to each mini-game
  useEffect(() => {
    if (isFinished || !currentQuestion) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditableKeyboardTarget(document.activeElement as HTMLElement | null)) return;

      if (turnResult) {
        if (
          (e.key === 'Enter' || e.key === ' ') &&
          !(document.activeElement instanceof HTMLButtonElement)
        ) {
          e.preventDefault();
          handleNextQuestion();
        }
        return;
      }

      if (activeGame === 'conveyor') {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          handleConveyorJudge(false);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          handleConveyorJudge(true);
        }
        return;
      }

      if (activeGame === 'courtroom' && rebuttalOpen) {
        const choice = mapKeyToAbcdChoice(e.key);
        if (choice && choice !== currentScenario?.courtroomClaimChoice) {
          e.preventDefault();
          handleCourtroomRebuttalPick(choice);
        }
        return;
      }

      if (activeGame === 'defuse' || activeGame === 'hunter') {
        const choice = mapKeyToAbcdChoice(e.key);
        if (choice) {
          e.preventDefault();
          handleDirectChoice(choice);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeGame,
    currentQuestion,
    currentScenario,
    handleConveyorJudge,
    handleCourtroomRebuttalPick,
    handleDirectChoice,
    handleNextQuestion,
    isFinished,
    rebuttalOpen,
    turnResult,
  ]);

  if (questions.length === 0) {
    return (
      <div className="rounded-3xl border border-[#E2ECF4] dark:border-slate-800 bg-[#FCFDFE] dark:bg-slate-900 p-6 text-center space-y-3">
        <p className="text-sm font-medium text-[#16243E] dark:text-[#E6EFFC]">
          Bộ đề này hiện chưa có câu hỏi để khởi chạy Mini-Game.
        </p>
        <button
          type="button"
          onClick={onExitArcade}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#E2ECF4] dark:border-slate-700 bg-[#FFFFFF] dark:bg-slate-800 text-xs font-semibold text-[#16243E] dark:text-[#E6EFFC] hover:border-[#0284C7] cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Về chế độ Tiêu chuẩn
        </button>
      </div>
    );
  }

  const ActiveGameIcon = GAME_META[activeGame].icon;
  const progressPercent = Math.round(
    ((currentIndex + (turnResult ? 1 : 0)) / questions.length) * 100
  );
  const activeDefuseComboPreview = streak >= 2 ? 3 : streak === 1 ? 2 : 1;
  const previouslyAnsweredChoice = currentQuestion ? answers[currentQuestion.questionId] : undefined;

  return (
    <section
      aria-label="Khu vực Mini-Game ôn tập tương tác"
      className="rounded-3xl border border-[#E2ECF4] dark:border-slate-800 bg-[#FCFDFE] dark:bg-slate-950/90 p-4 sm:p-6 space-y-5 shadow-[0_8px_30px_rgba(2,132,199,0.06)]"
    >
      {/* Top Mode & Utility Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-[#E2ECF4] dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Chọn chế độ Mini-Game">
          <button
            type="button"
            role="tab"
            aria-selected={selectedMode === 'random'}
            onClick={() => handleSwitchMode('random')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] ${
              selectedMode === 'random'
                ? 'bg-[#0284C7] border-[#0284C7] text-white shadow-sm'
                : 'bg-[#FFFFFF] dark:bg-slate-900 border-[#E2ECF4] dark:border-slate-800 text-[#16243E] dark:text-slate-200 hover:border-[#0284C7]/50'
            }`}
          >
            <span aria-hidden="true">🎲</span>
            <span>Chơi ngẫu nhiên</span>
          </button>

          {MINI_GAME_ORDER.map((gameId) => {
            const meta = GAME_META[gameId];
            const Icon = meta.icon;
            const isSelected = selectedMode === gameId;
            return (
              <button
                key={gameId}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => handleSwitchMode(gameId)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] ${
                  isSelected
                    ? 'bg-[#0D9488] border-[#0D9488] text-white shadow-sm'
                    : 'bg-[#FFFFFF] dark:bg-slate-900 border-[#E2ECF4] dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-[#0D9488]/50'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{meta.shortLabel}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 self-start lg:self-auto shrink-0">
          <button
            type="button"
            onClick={() => setSfxEnabled((v) => !v)}
            aria-pressed={sfxEnabled}
            aria-label={sfxEnabled ? 'Tắt âm thanh hiệu ứng' : 'Bật âm thanh hiệu ứng'}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] ${
              sfxEnabled
                ? 'bg-[#FFFFFF] dark:bg-slate-900 border-[#E2ECF4] dark:border-slate-700 text-[#0284C7] dark:text-sky-400'
                : 'bg-slate-100/80 dark:bg-slate-900/60 border-[#E2ECF4] dark:border-slate-800 text-slate-500 dark:text-slate-400'
            }`}
          >
            {sfxEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{sfxEnabled ? 'SFX Bật' : 'SFX Tắt'}</span>
          </button>

          <button
            type="button"
            onClick={onExitArcade}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-[#E2ECF4] dark:border-slate-700 bg-[#FFFFFF] dark:bg-slate-900 text-[#16243E] dark:text-[#E6EFFC] hover:border-[#0284C7] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Về chế độ Tiêu chuẩn</span>
          </button>
        </div>
      </div>

      {/* End-of-Quiz Summary Screen */}
      {isFinished ? (
        <div className="rounded-2xl border border-[#E2ECF4] dark:border-slate-800 bg-[#FFFFFF] dark:bg-slate-900 p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#E2ECF4] dark:border-slate-800">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#0D9488] dark:text-teal-400">
                <Trophy className="w-4 h-4" />
                <span>Hoàn thành lượt ôn tập tương tác</span>
              </div>
              <h3 className="font-display text-xl sm:text-2xl font-bold text-[#16243E] dark:text-[#E6EFFC]">
                Bảng tổng kết phiên luyện tập
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                Các câu trả lời chưa chính xác trong lượt đầu đã được đồng bộ tự động vào Ngân hàng luyện tập.
              </p>
            </div>
            <div className="px-4 py-2.5 rounded-2xl bg-[#FCFDFE] dark:bg-slate-950 border border-[#E2ECF4] dark:border-slate-800 text-right">
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">Tỷ lệ chính xác</span>
              <span className="font-mono text-2xl font-bold text-[#0284C7] dark:text-sky-400 tabular-nums">
                {Math.round((correctCount / questions.length) * 100)}%
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="rounded-2xl border border-[#E2ECF4] dark:border-slate-800 bg-[#FCFDFE] dark:bg-slate-950/70 p-4">
              <span className="text-xs text-slate-500 dark:text-slate-400">Tổng điểm đạt được</span>
              <p className="mt-1 font-mono text-2xl font-bold text-[#0284C7] dark:text-sky-400 tabular-nums">
                {score.toLocaleString('vi-VN')}
              </p>
            </div>

            <div className="rounded-2xl border border-[#E2ECF4] dark:border-slate-800 bg-[#FCFDFE] dark:bg-slate-950/70 p-4">
              <span className="text-xs text-slate-500 dark:text-slate-400">Số câu đúng</span>
              <p className="mt-1 font-mono text-2xl font-bold text-[#0D9488] dark:text-teal-400 tabular-nums">
                {correctCount} / {questions.length}
              </p>
            </div>

            <div className="rounded-2xl border border-[#E2ECF4] dark:border-slate-800 bg-[#FCFDFE] dark:bg-slate-950/70 p-4">
              <span className="text-xs text-slate-500 dark:text-slate-400">Chuỗi combo cao nhất</span>
              <p className="mt-1 font-mono text-2xl font-bold text-[#F59E0B] dark:text-amber-400 tabular-nums">
                {maxCombo} liên tiếp
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={handleReplay}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-sm font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] focus-visible:ring-offset-2"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Chơi lại</span>
            </button>

            <button
              type="button"
              onClick={onExitArcade}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-[#E2ECF4] dark:border-slate-700 bg-[#FFFFFF] dark:bg-slate-800 hover:border-[#0284C7] text-sm font-semibold text-[#16243E] dark:text-[#E6EFFC] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7]"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Về chế độ Tiêu chuẩn</span>
            </button>
          </div>
        </div>
      ) : (
        currentQuestion &&
        currentScenario && (
          <div className="space-y-4">
            {/* Telemetry & Progress Strip */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold text-[#16243E] dark:text-[#E6EFFC] tabular-nums">
                    Câu {currentIndex + 1}/{questions.length}
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FFFFFF] dark:bg-slate-900 border border-[#E2ECF4] dark:border-slate-800 font-semibold text-[#16243E] dark:text-slate-200">
                    <ActiveGameIcon className={`w-3.5 h-3.5 ${GAME_META[activeGame].accentClass}`} />
                    <span>{GAME_META[activeGame].label}</span>
                    {selectedMode === 'random' && (
                      <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                        (Xoay vòng)
                      </span>
                    )}
                  </span>
                  {previouslyAnsweredChoice && !turnResult && (
                    <span className="px-2 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/50 border border-sky-200/80 dark:border-sky-800/70 text-[11px] text-[#0284C7] dark:text-sky-300">
                      Đã lưu KQ gốc ({previouslyAnsweredChoice})
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-3 font-mono tabular-nums">
                  <span className="px-2.5 py-1 rounded-lg bg-[#FFFFFF] dark:bg-slate-900 border border-[#E2ECF4] dark:border-slate-800 text-[#0284C7] dark:text-sky-400 font-semibold">
                    Điểm: {score.toLocaleString('vi-VN')}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-semibold ${
                      streak >= 2
                        ? 'bg-amber-50 dark:bg-amber-950/40 border-[#F59E0B]/50 text-amber-800 dark:text-amber-300'
                        : 'bg-[#FFFFFF] dark:bg-slate-900 border-[#E2ECF4] dark:border-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Flame className="w-3.5 h-3.5 text-[#F59E0B]" />
                    <span>Chuỗi: {streak}</span>
                  </span>
                </div>
              </div>

              <div className="h-1.5 w-full rounded-full bg-[#E2ECF4] dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#0284C7] transition-[width] duration-300 motion-reduce:transition-none"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>

            {/* Active Game Stage Card */}
            <div className="rounded-2xl border border-[#E2ECF4] dark:border-slate-800 bg-[#FFFFFF] dark:bg-slate-900 p-5 sm:p-6 space-y-5">
              {/* Metadata & Question Stem */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-medium text-[#0D9488] dark:text-teal-400 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {currentQuestion.chapter} · {currentQuestion.concept}
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {GAME_META[activeGame].subtitle}
                  </p>
                </div>

                <h3 className="text-base sm:text-lg font-semibold text-[#16243E] dark:text-[#E6EFFC] leading-[1.65] max-w-[78ch]">
                  <MathText text={currentQuestion.questionText} />
                </h3>
              </div>

              {/* 1. CONVEYOR BELT VERIFIER */}
              {activeGame === 'conveyor' && (
                <div className="space-y-4">
                  <div className="rounded-2xl border-2 border-dashed border-[#0284C7]/35 dark:border-sky-500/40 bg-[#FCFDFE] dark:bg-slate-950/70 p-4 sm:p-5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-medium text-[#0284C7] dark:text-sky-400">
                        Mẫu mệnh đề trên băng chuyền (Phương án {currentScenario.conveyorCandidate})
                      </span>
                      <span className="font-mono text-[11px]">Phím tắt: ← / →</span>
                    </div>
                    <div className="text-sm sm:text-base font-medium text-[#16243E] dark:text-[#E6EFFC] leading-[1.6]">
                      <MathText
                        text={getOptionText(currentQuestion, currentScenario.conveyorCandidate)}
                      />
                    </div>
                  </div>

                  {!turnResult && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => handleConveyorJudge(false)}
                        className="flex items-center justify-between px-4 py-3.5 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/60 dark:bg-rose-950/30 hover:bg-rose-100/80 dark:hover:bg-rose-950/50 text-rose-900 dark:text-rose-200 font-semibold text-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                      >
                        <span className="inline-flex items-center gap-2">
                          <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                          <span>Sai lệch (Loại bỏ)</span>
                        </span>
                        <kbd className="font-mono text-xs px-2 py-0.5 rounded bg-white/90 dark:bg-slate-900 border border-rose-200 dark:border-rose-800">
                          ←
                        </kbd>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleConveyorJudge(true)}
                        className="flex items-center justify-between px-4 py-3.5 rounded-xl border border-teal-200 dark:border-teal-800/70 bg-teal-50/60 dark:bg-teal-950/30 hover:bg-teal-100/80 dark:hover:bg-teal-950/50 text-teal-950 dark:text-teal-200 font-semibold text-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]"
                      >
                        <span className="inline-flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-[#0D9488] dark:text-teal-400" />
                          <span>Đúng chuẩn (Xác nhận)</span>
                        </span>
                        <kbd className="font-mono text-xs px-2 py-0.5 rounded bg-white/90 dark:bg-slate-900 border border-teal-200 dark:border-teal-800">
                          →
                        </kbd>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* 2. KNOWLEDGE COURTROOM */}
              {activeGame === 'courtroom' && (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-[#E2ECF4] dark:border-slate-700 bg-[#FCFDFE] dark:bg-slate-950/75 p-4 sm:p-5 space-y-2.5">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#0284C7] dark:text-sky-400">
                      <Scale className="w-4 h-4 shrink-0" />
                      <span>{currentScenario.courtroomLeadText}</span>
                    </div>
                    <blockquote className="pl-3.5 border-l-2 border-[#0284C7] text-sm sm:text-base font-medium text-[#16243E] dark:text-[#E6EFFC] leading-[1.6]">
                      <span className="font-mono font-bold text-[#0284C7] dark:text-sky-400 mr-2">
                        [{currentScenario.courtroomClaimChoice}]
                      </span>
                      <MathText
                        text={getOptionText(currentQuestion, currentScenario.courtroomClaimChoice)}
                      />
                    </blockquote>
                  </div>

                  {!turnResult && !rebuttalOpen && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={handleCourtroomAgree}
                        className="flex items-center justify-center gap-2 px-4 py-3.5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white font-semibold text-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] focus-visible:ring-offset-2"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Đồng tình với lập luận này</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleCourtroomObject}
                        className="flex items-center justify-center gap-2 px-4 py-3.5 rounded-xl bg-[#F59E0B] hover:bg-[#D97706] text-slate-950 font-semibold text-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B] focus-visible:ring-offset-2"
                      >
                        <Scale className="w-4 h-4" />
                        <span>Phản đối! Chọn chứng cứ phản biện</span>
                      </button>
                    </div>
                  )}

                  {!turnResult && rebuttalOpen && (
                    <div className="space-y-3 pt-1">
                      <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                        Bạn đã bác bỏ phương án {currentScenario.courtroomClaimChoice}. Hãy chọn đáp án đúng (A/B/C/D) để hoàn tất phản biện:
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {CHOICE_KEYS.map((key) => {
                          const isRejectedClaim = key === currentScenario.courtroomClaimChoice;
                          return (
                            <button
                              key={key}
                              type="button"
                              disabled={isRejectedClaim}
                              onClick={() => handleCourtroomRebuttalPick(key)}
                              className={`text-left p-3.5 rounded-xl border text-sm transition-colors flex items-start gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] ${
                                isRejectedClaim
                                  ? 'border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/40 text-slate-400 dark:text-slate-600 line-through cursor-not-allowed'
                                  : 'border-[#E2ECF4] dark:border-slate-700 bg-[#FCFDFE] dark:bg-slate-950 hover:border-[#0284C7] text-[#16243E] dark:text-[#E6EFFC] cursor-pointer'
                              }`}
                            >
                              <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-sky-50 dark:bg-slate-800 text-[#0284C7] dark:text-sky-400 shrink-0 mt-0.5">
                                {key}
                              </span>
                              <span className="leading-[1.55]">
                                <MathText text={getOptionText(currentQuestion, key)} />
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 3. 15-SECOND BOMB DEFUSAL */}
              {activeGame === 'defuse' && (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-[#E2ECF4] dark:border-slate-800 bg-[#FCFDFE] dark:bg-slate-950 p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span
                        className={`inline-flex items-center gap-1.5 font-mono font-bold tabular-nums ${
                          timeLeft <= 5 && !turnResult
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-[#F59E0B] dark:text-amber-400'
                        }`}
                      >
                        <Clock className="w-4 h-4" />
                        <span>Đồng hồ kíp nổ: {timeLeft}s / 15s</span>
                      </span>

                      <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/50 border border-[#F59E0B]/40 text-amber-800 dark:text-amber-300">
                        <Zap className="w-3.5 h-3.5 text-[#F59E0B]" />
                        <span>
                          Hệ số kế tiếp: ×{turnResult ? turnResult.comboMultiplier : activeDefuseComboPreview}
                        </span>
                      </span>
                    </div>

                    <div className="h-2 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-[width] duration-700 ease-linear motion-reduce:transition-none ${
                          timeLeft <= 5 ? 'bg-rose-500' : 'bg-[#F59E0B]'
                        }`}
                        style={{ width: `${(timeLeft / DEFUSE_SECONDS) * 100}%` }}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {CHOICE_KEYS.map((wireKey) => {
                      const isCorrectWire = wireKey === currentQuestion.correctAnswer;
                      const isChosenWire = turnResult?.recordedChoice === wireKey && !turnResult.timedOut;

                      let wireStyle =
                        'border-[#E2ECF4] dark:border-slate-700 bg-[#FCFDFE] dark:bg-slate-950 hover:border-[#F59E0B] text-[#16243E] dark:text-[#E6EFFC]';
                      if (turnResult) {
                        if (isCorrectWire) {
                          wireStyle =
                            'border-[#0D9488] bg-teal-50/80 dark:bg-teal-950/40 text-teal-950 dark:text-teal-100';
                        } else if (isChosenWire) {
                          wireStyle =
                            'border-rose-400 bg-rose-50/80 dark:bg-rose-950/40 text-rose-950 dark:text-rose-200';
                        } else {
                          wireStyle =
                            'border-[#E2ECF4] dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 text-slate-400 dark:text-slate-500';
                        }
                      }

                      const wireBadgeColors: Record<ChoiceKey, string> = {
                        A: 'bg-[#0284C7] text-white',
                        B: 'bg-[#0D9488] text-white',
                        C: 'bg-[#F59E0B] text-slate-950',
                        D: 'bg-rose-600 text-white',
                      };

                      return (
                        <button
                          key={wireKey}
                          type="button"
                          disabled={Boolean(turnResult)}
                          onClick={() => handleDirectChoice(wireKey)}
                          className={`text-left p-3.5 rounded-xl border transition-colors flex items-start gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B] ${wireStyle} ${
                            turnResult ? 'cursor-default' : 'cursor-pointer'
                          }`}
                        >
                          <span
                            className={`font-mono text-xs font-bold px-2.5 py-1 rounded-lg shrink-0 ${wireBadgeColors[wireKey]}`}
                          >
                            Dây {wireKey}
                          </span>
                          <span className="text-sm leading-[1.55] pt-0.5">
                            <MathText text={getOptionText(currentQuestion, wireKey)} />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 4. KNOWLEDGE HUNTER */}
              {activeGame === 'hunter' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#0D9488] dark:text-teal-400">
                      <Crosshair className="w-3.5 h-3.5" />
                      <span>Chọn nhanh thẻ kiến thức chuẩn · Chuỗi săn hiện tại: {streak}</span>
                    </span>
                    <span className="font-mono text-[11px] hidden sm:inline">Phím tắt: 1–4 / A–D</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {CHOICE_KEYS.map((key) => {
                      const isCorrectCard = key === currentQuestion.correctAnswer;
                      const isChosenCard = turnResult?.recordedChoice === key;

                      let cardStyle =
                        'border-[#E2ECF4] dark:border-slate-700 bg-[#FCFDFE] dark:bg-slate-950 hover:border-[#0D9488] text-[#16243E] dark:text-[#E6EFFC]';
                      if (turnResult) {
                        if (isCorrectCard) {
                          cardStyle =
                            'border-[#0D9488] bg-teal-50/80 dark:bg-teal-950/45 text-teal-950 dark:text-teal-100';
                        } else if (isChosenCard) {
                          cardStyle =
                            'border-rose-400 bg-rose-50/80 dark:bg-rose-950/40 text-rose-950 dark:text-rose-200';
                        } else {
                          cardStyle =
                            'border-[#E2ECF4] dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 text-slate-400 dark:text-slate-500';
                        }
                      }

                      return (
                        <button
                          key={key}
                          type="button"
                          disabled={Boolean(turnResult)}
                          onClick={() => handleDirectChoice(key)}
                          className={`text-left p-4 rounded-xl border transition-colors flex items-start gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${cardStyle} ${
                            turnResult ? 'cursor-default' : 'cursor-pointer'
                          }`}
                        >
                          <span className="font-mono text-xs font-bold w-7 h-7 rounded-lg border border-[#E2ECF4] dark:border-slate-700 bg-[#FFFFFF] dark:bg-slate-900 text-[#0D9488] dark:text-teal-400 inline-flex items-center justify-center shrink-0">
                            {key}
                          </span>
                          <span className="text-sm leading-[1.55] pt-0.5">
                            <MathText text={getOptionText(currentQuestion, key)} />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Post-Action Feedback, Explanation, Source Citation & Next Button */}
              {turnResult && (
                <div
                  role="status"
                  className={`rounded-2xl border p-4 sm:p-5 space-y-3 ${
                    turnResult.isCorrect
                      ? 'bg-teal-50/75 dark:bg-teal-950/35 border-teal-200 dark:border-teal-800/80'
                      : 'bg-rose-50/75 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800/80'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-bold">
                      {turnResult.isCorrect ? (
                        <CheckCircle2 className="w-4 h-4 text-[#0D9488] dark:text-teal-400 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                      )}
                      <span
                        className={
                          turnResult.isCorrect
                            ? 'text-teal-950 dark:text-teal-100'
                            : 'text-rose-950 dark:text-rose-100'
                        }
                      >
                        {turnResult.verdictTitle}
                      </span>
                    </div>

                    {turnResult.isCorrect && (
                      <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-[#FFFFFF] dark:bg-slate-900 border border-teal-200 dark:border-teal-800 text-[#0D9488] dark:text-teal-300 tabular-nums">
                        +{turnResult.pointsEarned} điểm
                        {turnResult.comboMultiplier > 1 ? ` (Combo ×${turnResult.comboMultiplier})` : ''}
                      </span>
                    )}
                  </div>

                  {turnResult.verdictDetail && (
                    <p className="text-xs font-medium text-rose-800 dark:text-rose-300">
                      {turnResult.verdictDetail}
                    </p>
                  )}

                  <div className="text-xs sm:text-sm text-slate-800 dark:text-slate-200 leading-[1.6] pt-1 border-t border-slate-200/70 dark:border-slate-700/60">
                    <span className="font-semibold text-[#16243E] dark:text-white mr-1.5">
                      Đáp án chuẩn ({currentQuestion.correctAnswer}):
                    </span>
                    <MathText
                      text={getOptionText(currentQuestion, currentQuestion.correctAnswer)}
                    />
                    <div className="mt-1.5 text-slate-700 dark:text-slate-300">
                      <MathText text={currentQuestion.explanation} />
                    </div>
                  </div>

                  {(currentQuestion.sourceReference || activeGame === 'hunter') && (
                    <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FFFFFF]/90 dark:bg-slate-900/80 border border-[#E2ECF4] dark:border-slate-800 text-[11px] font-mono text-slate-600 dark:text-slate-300">
                      <BookOpen className="w-3.5 h-3.5 text-[#0284C7] dark:text-sky-400 shrink-0" />
                      <span>
                        Nguồn tham chiếu:{' '}
                        {currentQuestion.sourceReference ||
                          `${currentQuestion.chapter} · ${currentQuestion.concept}`}
                      </span>
                    </div>
                  )}

                  <div className="pt-1 flex items-center justify-end">
                    <button
                      type="button"
                      onClick={handleNextQuestion}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] focus-visible:ring-offset-2"
                    >
                      <span>
                        {currentIndex + 1 >= questions.length
                          ? 'Xem bảng tổng kết'
                          : 'Câu tiếp theo'}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )
      )}
    </section>
  );
};
