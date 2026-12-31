import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  BookOpenCheck,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  FileUp,
  RefreshCw,
  ScanText,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { CalmDots, CalmProgressBar } from './CalmLoadingIndicator';
import {
  SUBJECT_LABELS,
  type AiJobRecord,
  type AnalysisRecord,
  type AnalysisStage,
  type ExtractedPage,
  type GradeLevel,
  type ReferenceBook,
  type ReferenceChunk,
  type SubjectId,
} from '../core/types';
import { computeStableTextDigest } from '../core/cache';
import { documentHeadings, scopeSample } from '../core/documentSections';
import { retrieveRelevantChunks } from '../core/retrieval';
import {
  buildFileNameSuggestionCacheKey,
  getEffectiveUploadLimits,
  inferGradeAndSubjectFromFileNames,
  inferScopeFromContentHeuristic,
  isGenericCameraFileNames,
  splitFilesIntoByteBudgetBatches,
  validateUploadFileSize,
} from '../core/uploadBatching';
import { repairUtf8Mojibake } from '../core/textEncoding';
import { authorizedFetch, parseApiResponse } from '../services/apiClient';
import { extractClientStudentPdfForGrading } from '../services/clientPdfIngest';
import { compressImageFilesForUpload } from '../services/imageCompression';
import {
  listReferenceBooks,
  listReferenceChunksForBook,
  listUserAiJobs,
  saveAiJobRecord,
  saveAnalysisRecord,
  syncEncounteredConceptsFromAnalysis,
} from '../services/firestoreService';
import { GlassSurface } from './LiquidGlass/GlassSurface';
import { WaterRippleButton } from './LiquidGlass/WaterRippleButton';
import { OcrReviewPanel } from './OcrReviewPanel';
import { computeLivePipelineProgressPct } from '../core/verificationStepper';

interface UploadWorkspaceProps {
  onAnalysisCompleted: (analysis: AnalysisRecord, localFile: File | null) => void;
}

type WizardStep = 'select' | 'review_ocr' | 'processing';

interface OcrDraftCache {
  documentId: string;
  documentTitle: string;
  originalFileName: string;
  mimeType: string;
  grade: GradeLevel;
  subject: SubjectId;
  selectedChapters: string[];
  scopeNote: string;
  pages: ExtractedPage[];
  ocrConfirmed?: boolean;
  ocrTextHash?: string;
  ocrDurationMs?: number;
  savedAt: string;
}

const PIPELINE_STAGES: Array<{ id: AnalysisStage; label: string }> = [
  { id: 'uploading', label: 'Chuẩn bị & kiểm tra tài liệu tải lên' },
  { id: 'extracting', label: 'Trích xuất OCR văn bản & công thức' },
  { id: 'retrieving_references', label: 'Truy xuất SGK chuẩn GDPT 2018' },
  { id: 'verifying', label: 'Đối chiếu từng mệnh đề & công thức' },
  { id: 'calculating', label: 'Tổng hợp mức độ chính xác & bao phủ' },
  { id: 'generating_report', label: 'Tạo & lưu phiếu kết quả kiểm định' },
];

const FOUR_STAGE_STEPS = [
  { id: 1, title: 'Chọn tài liệu (≤ 4 trang)', shortDesc: 'Tải ảnh, PDF hoặc DOCX' },
  { id: 2, title: 'Duyệt OCR', shortDesc: 'Trích xuất & rà soát văn bản' },
  { id: 3, title: 'Đối chiếu SGK GDPT 2018', shortDesc: 'Kiểm định mệnh đề & công thức' },
  { id: 4, title: 'Phiếu kết quả', shortDesc: 'Điểm số & gợi ý sửa chi tiết' },
] as const;

const GRADE_OPTIONS: GradeLevel[] = ['10', '11', '12'];

const ALLOWED_EXTENSIONS = ['.pdf', '.docx', '.jpg', '.jpeg', '.png', '.webp'];

export const UploadWorkspace: React.FC<UploadWorkspaceProps> = ({ onAnalysisCompleted }) => {
  const workspaceRef = useRef<HTMLDivElement>(null);
  const progressFillRef = useRef<HTMLDivElement>(null);
  const { user, profile, systemStatus } = useAuth();
  const [step, setStep] = useState<WizardStep>('select');
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [activeStage, setActiveStage] = useState<AnalysisStage>('uploading');
  const [statusLabel, setStatusLabel] = useState<string>('');
  const [progressDetail, setProgressDetail] = useState<{ current: number; total: number } | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [lastFailedAction, setLastFailedAction] = useState<'full' | 'verify_draft' | null>(null);

  const [referenceBooks, setReferenceBooks] = useState<ReferenceBook[]>([]);
  const [recentJobs, setRecentJobs] = useState<AiJobRecord[]>([]);
  const [ocrDraft, setOcrDraft] = useState<OcrDraftCache | null>(null);
  const [selectedGrade, setSelectedGrade] = useState<GradeLevel>(profile?.grade || '10');
  const [gradeTouched, setGradeTouched] = useState(false);
  const [selectedSubject, setSelectedSubject] = useState<'auto' | SubjectId>('auto');
  const [suggestingFromFileName, setSuggestingFromFileName] = useState(false);
  const [suggestProgressPct, setSuggestProgressPct] = useState(0);
  const [autoSuggestNote, setAutoSuggestNote] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [sgkPrefetchStatus, setSgkPrefetchStatus] = useState<'idle' | 'loading' | 'ready'>('idle');
  const [reviewOcrBeforeGrading, setReviewOcrBeforeGrading] = useState(false);
  const [previewUrls, setPreviewUrls] = useState<Array<string | null>>([]);

  const suggestAbortRef = useRef<AbortController | null>(null);
  const filenameSuggestionCacheRef = useRef<
    Map<string, { grade: GradeLevel; subject: 'auto' | SubjectId; note: string }>
  >(new Map());
  const sgkPrefetchCacheRef = useRef<
    Map<string, Promise<{ book: ReferenceBook | null; chunks: ReferenceChunk[] }>>
  >(new Map());

  const aiEnabled = systemStatus ? systemStatus.enabled : true;
  const maxFileMb = systemStatus?.rateLimitConfig?.maximumFileSizeMb || 20;
  const uploadLimits = getEffectiveUploadLimits(maxFileMb);
  const maxPages = systemStatus?.rateLimitConfig?.maximumPagesPerAnalysis || 4;
  const hasManualScope = selectedSubject !== 'auto';

  useEffect(() => {
    if (!gradeTouched && profile?.grade) {
      setSelectedGrade(profile.grade);
    }
  }, [profile?.grade, gradeTouched]);

  useEffect(() => {
    listReferenceBooks(true)
      .then((books) => setReferenceBooks(books))
      .catch(() => setReferenceBooks([]));
    return () => {
      suggestAbortRef.current?.abort();
    };
  }, []);

  const getOrPrefetchSgkReference = (
    grade: GradeLevel,
    subject: SubjectId
  ): Promise<{ book: ReferenceBook | null; chunks: ReferenceChunk[] }> => {
    const key = `${grade}_${subject}`;
    const existing = sgkPrefetchCacheRef.current.get(key);
    if (existing) return existing;

    const promise = (async () => {
      let activeBooks = referenceBooks;
      if (activeBooks.length === 0) {
        activeBooks = await listReferenceBooks(true).catch(() => []);
        if (activeBooks.length > 0) setReferenceBooks(activeBooks);
      }
      const book =
        activeBooks.find(
          (b) => b.status === 'active' && b.grade === grade && b.subject === subject
        ) || null;
      if (!book) return { book: null, chunks: [] };
      const chunks = await listReferenceChunksForBook(book.referenceId).catch(() => []);
      return { book, chunks };
    })();

    sgkPrefetchCacheRef.current.set(key, promise);
    return promise;
  };

  // Proactively warm SGK ReferenceChunks in background whenever Grade + specific Subject are selected
  useEffect(() => {
    if (selectedSubject === 'auto') {
      setSgkPrefetchStatus('idle');
      return;
    }
    let cancelled = false;
    setSgkPrefetchStatus('loading');
    getOrPrefetchSgkReference(selectedGrade, selectedSubject)
      .then(() => {
        if (!cancelled) setSgkPrefetchStatus('ready');
      })
      .catch(() => {
        if (!cancelled) setSgkPrefetchStatus('idle');
      });
    return () => {
      cancelled = true;
    };
  }, [selectedGrade, selectedSubject, referenceBooks.length]);

  useEffect(() => {
    if (!user) return;
    listUserAiJobs(user.uid)
      .then((jobs) => setRecentJobs(jobs.slice(0, 3)))
      .catch(() => setRecentJobs([]));

    try {
      const raw = localStorage.getItem(`studycheck_ocr_draft_${user.uid}`);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<OcrDraftCache>;
        if (Array.isArray(parsed.pages) && parsed.pages.length > 0) {
          setOcrDraft({
            documentId: parsed.documentId || `doc_${Date.now()}`,
            documentTitle: repairUtf8Mojibake(parsed.documentTitle || 'Tài liệu kiểm định'),
            originalFileName: repairUtf8Mojibake(parsed.originalFileName || 'tai_lieu.txt'),
            mimeType: parsed.mimeType || 'text/plain',
            grade: parsed.grade || profile?.grade || '10',
            subject: parsed.subject || 'khac',
            selectedChapters: Array.isArray(parsed.selectedChapters) ? parsed.selectedChapters : [],
            scopeNote: parsed.scopeNote || '',
            pages: parsed.pages,
            ocrConfirmed: Boolean(parsed.ocrConfirmed),
            ocrTextHash:
              parsed.ocrTextHash ||
              computeStableTextDigest(parsed.pages.map((p) => p.rawText).join('\n')),
            savedAt: parsed.savedAt || new Date().toISOString(),
          });
        }
      }
    } catch {
      // Ignore malformed draft
    }
  }, [user, profile?.grade]);

  useEffect(() => {
    if (step !== 'processing') {
      setElapsedSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [step]);

  useEffect(() => {
    const urls = files.map((f) => (f.type.startsWith('image/') ? URL.createObjectURL(f) : null));
    setPreviewUrls(urls);
    return () => {
      urls.forEach((u) => {
        if (u) URL.revokeObjectURL(u);
      });
    };
  }, [files]);

  const persistOcrDraft = (draft: OcrDraftCache | null) => {
    if (!user) return;
    try {
      if (draft) {
        localStorage.setItem(`studycheck_ocr_draft_${user.uid}`, JSON.stringify(draft));
        setOcrDraft(draft);
      } else {
        localStorage.removeItem(`studycheck_ocr_draft_${user.uid}`);
        setOcrDraft(null);
      }
    } catch {
      // Ignore quota errors
    }
  };

  const validateAndSetFiles = (incoming: FileList | File[]) => {
    const extractStartMs = Date.now();
    setError(null);
    setWarning(null);
    setLastFailedAction(null);
    const list = Array.from(incoming);
    if (list.length === 0) return;

    for (const f of list) {
      const lower = f.name.toLowerCase();
      if (lower.endsWith('.heic') || lower.endsWith('.heif')) {
        setError(
          `File "${f.name}" có định dạng HEIC chưa được trình duyệt xử lý trực tiếp. Vui lòng chuyển sang JPG hoặc PNG trước khi tải lên.`
        );
        return;
      }
      const hasValidExt = ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
      if (!hasValidExt) {
        setError(
          `Định dạng file "${f.name}" không được hỗ trợ. Chỉ chấp nhận PDF, DOCX, JPG, PNG, WEBP.`
        );
        return;
      }
      const sizeCheck = validateUploadFileSize(f, maxFileMb);
      if (!sizeCheck.ok) {
        setError(sizeCheck.error);
        return;
      }
    }

    const firstIsDoc =
      list[0].type === 'application/pdf' ||
      list[0].name.toLowerCase().endsWith('.pdf') ||
      list[0].name.toLowerCase().endsWith('.docx');

    let acceptedFiles: File[] = [];
    if (firstIsDoc && list.length > 1) {
      acceptedFiles = [list[0]];
      setFiles(acceptedFiles);
      setWarning('Chỉ xử lý 1 file PDF hoặc DOCX cho mỗi lần kiểm định; các ảnh nhiều trang có thể chọn cùng lúc.');
    } else if (!firstIsDoc) {
      const imagesOnly = list.filter(
        (f) => !f.name.toLowerCase().endsWith('.pdf') && !f.name.toLowerCase().endsWith('.docx')
      );
      if (imagesOnly.length > maxPages) {
        setError(`Số trang ảnh (${imagesOnly.length}) vượt quá giới hạn ${maxPages} trang.`);
        return;
      }
      const existingAreImages = files.length > 0 && files.every((p) => p.type.startsWith('image/'));
      const merged = existingAreImages ? [...files, ...imagesOnly] : imagesOnly;
      if (merged.length > maxPages) {
        setWarning(
          `Đã gộp tối đa ${maxPages} trang ảnh đầu tiên (vượt giới hạn ${maxPages} trang/lần).`
        );
      }
      acceptedFiles = merged.slice(0, maxPages);
      setFiles(acceptedFiles);
    } else {
      acceptedFiles = [list[0]];
      setFiles(acceptedFiles);
    }

    // Automatically suggest Grade & Subject from filename when in Auto mode
    const namesForInference = (acceptedFiles.length > 0 ? acceptedFiles : list).map((f) => f.name);
    if (selectedSubject === 'auto' && namesForInference.length > 0) {
      void runSmartFilenameSuggestion(namesForInference, { triggeredByButton: false });
    }
  };

  const runSmartFilenameSuggestion = async (
    fileNames: string[],
    opts: { triggeredByButton: boolean }
  ) => {
    if (fileNames.length === 0) return;

    suggestAbortRef.current?.abort();
    const fallbackGrade: GradeLevel = profile?.grade || selectedGrade || '10';
    const cacheKey = buildFileNameSuggestionCacheKey(fileNames, fallbackGrade);

    // 1. Check in-memory cache first (0ms, 0 API calls)
    const cached = filenameSuggestionCacheRef.current.get(cacheKey);
    if (cached) {
      setSelectedGrade(cached.grade);
      setGradeTouched(true);
      setSelectedSubject(cached.subject);
      setAutoSuggestNote(cached.note);
      return;
    }

    // 2. Run instant client-side Vietnamese keyword & grade heuristic
    const localInference = inferGradeAndSubjectFromFileNames(fileNames);
    if (localInference.confidence === 'high' && localInference.grade && localInference.subject) {
      const note = `AI gợi ý từ tên tệp "${fileNames[0]}": Lớp ${localInference.grade} · ${SUBJECT_LABELS[localInference.subject]}`;
      filenameSuggestionCacheRef.current.set(cacheKey, {
        grade: localInference.grade,
        subject: localInference.subject,
        note,
      });
      setSelectedGrade(localInference.grade);
      setGradeTouched(true);
      setSelectedSubject(localInference.subject);
      setAutoSuggestNote(note);
      return;
    }

    if (localInference.subject) {
      const effectiveGrade = localInference.grade || selectedGrade;
      const note = `AI gợi ý từ tên tệp "${fileNames[0]}": Lớp ${effectiveGrade} · ${SUBJECT_LABELS[localInference.subject]}`;
      filenameSuggestionCacheRef.current.set(cacheKey, {
        grade: effectiveGrade,
        subject: localInference.subject,
        note,
      });
      if (localInference.grade) {
        setSelectedGrade(localInference.grade);
        setGradeTouched(true);
      }
      setSelectedSubject(localInference.subject);
      setAutoSuggestNote(note);
      return;
    }

    // 3. Skip network request completely if filenames are generic camera/scanner numbers (IMG_001.jpg, etc.)
    if (isGenericCameraFileNames(fileNames)) {
      const effectiveGrade = localInference.grade || fallbackGrade;
      if (localInference.grade) {
        setSelectedGrade(localInference.grade);
        setGradeTouched(true);
      }
      setSelectedSubject('auto');
      if (opts.triggeredByButton) {
        setAutoSuggestNote(
          `Tên tệp "${fileNames[0]}" là ảnh chụp không chứa tên môn — đã đặt Lớp ${effectiveGrade} & để AI tự nhận diện từ nội dung tài liệu.`
        );
      }
      return;
    }

    // 4. Meaningful filename without obvious subject keyword -> call lightweight AI route with smooth progress bar
    const controller = new AbortController();
    suggestAbortRef.current = controller;
    setSuggestingFromFileName(true);
    setSuggestProgressPct(22);
    setAutoSuggestNote(`Đang phân tích tên tệp "${fileNames[0]}" để gợi ý Khối lớp & Môn học...`);

    const stepTimer1 = window.setTimeout(() => setSuggestProgressPct(58), 220);
    const stepTimer2 = window.setTimeout(() => setSuggestProgressPct(84), 650);
    const timeoutId = window.setTimeout(() => controller.abort(), 7000);

    try {
      const res = await authorizedFetch('/api/ai/suggest-from-filename', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileNames,
          defaultGrade: fallbackGrade,
        }),
        signal: controller.signal,
        retryTransient: false,
      });
      const data = await parseApiResponse<{
        suggestedGrade?: GradeLevel;
        suggestedSubject?: 'auto' | SubjectId;
      }>(res, 'Không thể gợi ý môn học từ tên tệp.');

      if (controller.signal.aborted) return;

      const nextGrade: GradeLevel =
        data.suggestedGrade === '10' || data.suggestedGrade === '11' || data.suggestedGrade === '12'
          ? data.suggestedGrade
          : localInference.grade || fallbackGrade;
      const nextSubj: 'auto' | SubjectId =
        data.suggestedSubject &&
        data.suggestedSubject !== 'auto' &&
        data.suggestedSubject in SUBJECT_LABELS
          ? (data.suggestedSubject as SubjectId)
          : 'auto';

      setSuggestProgressPct(100);
      setSelectedGrade(nextGrade);
      setGradeTouched(true);
      setSelectedSubject(nextSubj);

      const note =
        nextSubj !== 'auto'
          ? `AI gợi ý từ tên tệp "${fileNames[0]}": Lớp ${nextGrade} · ${SUBJECT_LABELS[nextSubj]}`
          : `Tên tệp "${fileNames[0]}" chưa nêu rõ môn học — đã đặt Lớp ${nextGrade} & để AI tự nhận diện môn từ nội dung tài liệu.`;

      filenameSuggestionCacheRef.current.set(cacheKey, {
        grade: nextGrade,
        subject: nextSubj,
        note,
      });
      setAutoSuggestNote(note);
    } catch {
      if (controller.signal.aborted) return;
      if (localInference.grade) {
        setSelectedGrade(localInference.grade);
        setGradeTouched(true);
      }
      setSelectedSubject('auto');
      setAutoSuggestNote(
        'Đã đặt chế độ AI tự động nhận diện Khối lớp & Môn học từ nội dung tài liệu.'
      );
    } finally {
      window.clearTimeout(stepTimer1);
      window.clearTimeout(stepTimer2);
      window.clearTimeout(timeoutId);
      if (suggestAbortRef.current === controller) {
        setSuggestingFromFileName(false);
        setSuggestProgressPct(0);
      }
    }
  };

  const handleAutoSuggestFromFileName = async () => {
    setError(null);
    if (files.length === 0) {
      suggestAbortRef.current?.abort();
      setSuggestingFromFileName(false);
      setSuggestProgressPct(0);
      const defaultG: GradeLevel = profile?.grade || '10';
      setSelectedGrade(defaultG);
      setGradeTouched(false);
      setSelectedSubject('auto');
      setAutoSuggestNote(
        'Chế độ Tự động: Hệ thống sẽ tự gợi ý Khối lớp & Môn học ngay khi bạn kéo thả hoặc chọn tệp.'
      );
      return;
    }

    await runSmartFilenameSuggestion(
      files.map((f) => f.name),
      { triggeredByButton: true }
    );
  };

  const moveFile = (idx: number, dir: -1 | 1) => {
    setFiles((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const removeFile = (idx: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const runVerificationOnDraft = async (
    draft: OcrDraftCache,
    primaryLocalFile: File | null,
    prefetchedRefPromise?: Promise<{ book: ReferenceBook | null; chunks: ReferenceChunk[] }> | null
  ) => {
    if (!user || draft.pages.length === 0) return;

    // OCR edits and restored drafts may have a different outline from the last batch.
    const fullText = draft.pages.map((p) => p.rawText).join('\n');
    const headings = documentHeadings(fullText);
    if (headings.length) {
      draft = { ...draft, selectedChapters: headings, scopeNote: headings.join(', ') };
    }

    const verifyWallStartMs = Date.now();
    setActiveStage('retrieving_references');
    setProgressDetail({ current: 1, total: 3 });
    setStatusLabel(
      prefetchedRefPromise
        ? `Đang đối chiếu kho SGK Lớp ${draft.grade} · ${SUBJECT_LABELS[draft.subject]}...`
        : 'Đang tự động tìm sách giáo khoa & chuẩn chương trình phù hợp...'
    );

    const jobId = `job_an_${draft.documentId || Date.now()}`;
    const nowStart = new Date().toISOString();
    const baseJob: AiJobRecord = {
      jobId,
      ownerUid: user.uid,
      jobType: 'analysis_verify',
      status: 'processing',
      currentStage: 'retrieving_references',
      stagesCompleted: ['uploading', 'extracting'],
      configVersion: systemStatus?.configVersion || 1,
      createdAt: nowStart,
      updatedAt: nowStart,
    };
    saveAiJobRecord(baseJob).catch(() => {});

    try {
      let matchedBook: ReferenceBook | null = null;
      let allChunks: ReferenceChunk[] = [];

      if (prefetchedRefPromise) {
        const prefetched = await prefetchedRefPromise.catch(() => ({
          book: null as ReferenceBook | null,
          chunks: [] as ReferenceChunk[],
        }));
        matchedBook = prefetched.book;
        allChunks = prefetched.chunks;
      }

      if (!matchedBook) {
        let activeBooks = referenceBooks;
        if (activeBooks.length === 0) {
          activeBooks = await listReferenceBooks(true).catch(() => []);
          if (activeBooks.length > 0) setReferenceBooks(activeBooks);
        }

        matchedBook =
          activeBooks.find(
            (b) => b.status === 'active' && b.grade === draft.grade && b.subject === draft.subject
          ) || null;

        if (matchedBook && allChunks.length === 0) {
          allChunks = await listReferenceChunksForBook(matchedBook.referenceId).catch(() => []);
        }
      }

      let relevantChunks: ReferenceChunk[] = [];
      if (matchedBook && allChunks.length > 0) {
        const queryText = fullText.length > 16000 ? scopeSample(fullText, headings) : fullText;
        const retrieved = retrieveRelevantChunks(queryText, allChunks, {
          referenceId: matchedBook.referenceId,
          selectedChapters: draft.selectedChapters.length > 0 ? draft.selectedChapters : undefined,
          topK: 16,
        });
        relevantChunks =
          retrieved.length > 0
            ? retrieved.map((r) => r.chunk)
            : allChunks
                .filter(
                  (c) =>
                    draft.selectedChapters.length === 0 ||
                    draft.selectedChapters.some((ch) => c.chapter.includes(ch))
                )
                .sort((a, b) => a.pageNumber - b.pageNumber || a.chunkId.localeCompare(b.chunkId))
                .slice(0, 16);
      }

      const referenceLookupMs = Math.max(0, Date.now() - verifyWallStartMs);

      setActiveStage('verifying');
      setProgressDetail({ current: 2, total: 3 });
      setStatusLabel(
        `Đang kiểm định từng câu, công thức & chú thích trên ${draft.pages.length} trang tài liệu...`
      );

      const ocrTextHash = computeStableTextDigest(fullText);
      const scopeSignature = computeStableTextDigest(
        `${matchedBook?.referenceId || 'none'}|${draft.selectedChapters.join(',')}|${draft.scopeNote || ''}`
      ).slice(0, 10);
      const idempotencyKey = `${draft.grade}_${draft.subject}_${scopeSignature}_${ocrTextHash.slice(0, 16)}`;
      const res = await authorizedFetch('/api/ai/analyze', {
        method: 'POST',
        // Keep the browser from aborting long grading calls before the server timeout.
        timeoutMs: 270_000,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey,
          pages: draft.pages,
          grade: draft.grade,
          subject: draft.subject,
          textbookReferenceId: matchedBook?.referenceId || '',
          textbookTitle: matchedBook?.title || '',
          selectedChapters: draft.selectedChapters,
          scope: draft.scopeNote,
          referenceChunks: relevantChunks,
          enableWebGrounding: false,
          strictModelLock: false,
          ocrConfirmed: Boolean(draft.ocrConfirmed),
          ocrTextHash,
        }),
      });

      const data = await parseApiResponse<any>(res, 'Quá trình phân tích kiến thức thất bại.');

      setActiveStage('calculating');
      setProgressDetail({ current: 3, total: 3 });
      setStatusLabel('Đang chấm điểm độc lập & lưu báo cáo kết quả...');

      const now = new Date().toISOString();
      const serverTimings = data.accuracyBreakdown?.gradingAudit?.processingTimingsMs as
        | { prepMs?: number; gradeMs?: number; verifyMs?: number; totalServerMs?: number }
        | undefined;
      const verificationWallMs = Math.max(0, Date.now() - verifyWallStartMs);
      const ocrMs = typeof draft.ocrDurationMs === 'number' ? draft.ocrDurationMs : undefined;
      const processingTimings = {
        ...(typeof ocrMs === 'number' ? { ocrMs } : {}),
        referenceLookupMs,
        ...(typeof serverTimings?.gradeMs === 'number' ? { gradeMs: serverTimings.gradeMs } : {}),
        ...(typeof serverTimings?.verifyMs === 'number' ? { verifyMs: serverTimings.verifyMs } : {}),
        ...(typeof serverTimings?.totalServerMs === 'number'
          ? { serverTotalMs: serverTimings.totalServerMs }
          : {}),
        clientTotalMs: (ocrMs ?? 0) + verificationWallMs,
      };

      const record: AnalysisRecord = {
        analysisId: draft.documentId || `an_${Date.now()}`,
        ownerUid: user.uid,
        documentTitle: draft.documentTitle.trim() || 'Tài liệu kiểm định',
        originalFileName: draft.originalFileName || `${draft.documentTitle || 'tai_lieu'}.txt`,
        mimeType: draft.mimeType || 'text/plain',
        storagePath: '',
        storageDownloadUrl: '',
        grade: draft.grade,
        subject: draft.subject,
        textbookReferenceId: matchedBook?.referenceId || '',
        textbookTitle: matchedBook?.title || 'Chuẩn chương trình GDPT 2018',
        textbookVersion: matchedBook?.editionYear || '',
        selectedChapters: draft.selectedChapters,
        scope:
          draft.scopeNote.trim() ||
          draft.selectedChapters.join(', ') ||
          'Toàn bộ nội dung tài liệu',
        analysisStatus: 'completed',
        extractedPages: draft.pages,
        claims: data.claims || [],
        coverageItems: data.coverageItems || [],
        annotations: data.annotations || [],
        accuracyScore: data.accuracyBreakdown?.accuracyScore ?? null,
        completenessScore: data.completenessBreakdown?.completenessScore ?? null,
        evidenceCoverage: data.accuracyBreakdown?.evidenceCoverage ?? null,
        confidenceLevel: data.accuracyBreakdown?.confidenceLevel || 'Chưa đủ dữ liệu đánh giá',
        confidenceReason: data.accuracyBreakdown?.confidenceReason || '',
        accuracyBreakdown: data.accuracyBreakdown,
        completenessBreakdown: data.completenessBreakdown,
        strengths: data.strengths || [],
        weaknesses: data.weaknesses || [],
        suggestions: data.suggestions || [],
        webSources: data.webSources || [],
        usedWebGrounding: Boolean(data.usedWebGrounding),
        ...(data.webGroundingNotice ? { webGroundingNotice: data.webGroundingNotice } : {}),
        jobId,
        ...(data.modelUsed ? { modelUsed: data.modelUsed } : {}),
        processingTimings,
        createdAt: now,
        updatedAt: now,
      };

      setActiveStage('generating_report');
      await saveAnalysisRecord(record);
      syncEncounteredConceptsFromAnalysis(user.uid, record).catch(() => {});
      persistOcrDraft(null);
      setProgressDetail(null);

      saveAiJobRecord({
        ...baseJob,
        status: 'completed',
        currentStage: 'completed',
        stagesCompleted: PIPELINE_STAGES.map((s) => s.id),
        resultSummary: `Đã đối chiếu ${record.claims.length} mệnh đề · ${record.weaknesses.length} điểm cần lưu ý`,
        updatedAt: new Date().toISOString(),
      }).catch(() => {});

      onAnalysisCompleted(record, primaryLocalFile);
    } catch {
      const msg = 'Chưa thể hoàn tất phân tích. Vui lòng thử lại.';
      setProgressDetail(null);
      setError(msg);
      setLastFailedAction('verify_draft');
      setStep('select');
      saveAiJobRecord({
        ...baseJob,
        status: 'failed',
        currentStage: 'verifying',
        error: msg.slice(0, 300),
        updatedAt: new Date().toISOString(),
      }).catch(() => {});
    }
  };

  const handleStartOneClickGrading = async () => {
    if (!user || files.length === 0) return;
    if (!aiEnabled) {
      setError(
        systemStatus?.maintenanceMessage ||
          'Dịch vụ AI đang tạm ngừng. Vui lòng quay lại sau khi quản trị viên kích hoạt lại.'
      );
      return;
    }

    const extractStartMs = Date.now();
    setError(null);
    setWarning(null);
    setLastFailedAction(null);
    setStep('processing');
    setActiveStage('uploading');
    const newDocId = `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const jobId = `job_ocr_${newDocId}`;
    const now = new Date().toISOString();

    const baseJob: AiJobRecord = {
      jobId,
      ownerUid: user.uid,
      jobType: 'ocr_extract',
      status: 'processing',
      currentStage: 'uploading',
      stagesCompleted: [],
      configVersion: systemStatus?.configVersion || 1,
      createdAt: now,
      updatedAt: now,
    };
    saveAiJobRecord(baseJob).catch(() => {});

    try {
      // Cancel any in-flight filename suggestion so it never conflicts with active grading
      suggestAbortRef.current?.abort();
      setSuggestingFromFileName(false);

      const manualSubject: SubjectId | null = selectedSubject !== 'auto' ? selectedSubject : null;
      const manualGrade: GradeLevel = selectedGrade;

      // Fast Path: reuse proactively prefetched SGK chunks (or start prefetching in parallel with compression & OCR)
      const prefetchedRefPromise: Promise<{
        book: ReferenceBook | null;
        chunks: ReferenceChunk[];
      }> | null = manualSubject ? getOrPrefetchSgkReference(manualGrade, manualSubject) : null;

      const isImageUpload = files.every((f) => f.type.startsWith('image/'));
      setProgressDetail(
        isImageUpload ? { current: 0, total: files.length } : { current: 1, total: 2 }
      );

      let preparedFiles = files;
      if (isImageUpload) {
        preparedFiles = await compressImageFilesForUpload(files, (curr, total) => {
          setProgressDetail({ current: curr, total });
          setStatusLabel(
            total > 1
              ? `Đang nén thích ứng ảnh trang ${curr}/${total} để tải lên nhanh & ổn định...`
              : 'Đang nén thích ứng ảnh để tải lên nhanh & ổn định...'
          );
        });
      } else {
        setStatusLabel(`Đang chuẩn bị tệp ${files[0].name}...`);
      }

      setActiveStage('extracting');

      let pages: ExtractedPage[] = [];
      let suggestion: Record<string, any> = {};

      const appendPreviousText = (form: FormData, previous = pages) => {
        if (!manualSubject && previous.length) {
          form.append('previousText', previous.map((page) => page.rawText).join('\n'));
        }
      };
      if (!isImageUpload) {
        const hasPdf = preparedFiles.some(
          (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
        );
        const nonPdfFiles = preparedFiles.filter(
          (f) => !(f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'))
        );
        const pdfFiles = preparedFiles.filter(
          (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
        );

        let pageOffsetCursor = 0;

        for (const pdfFile of pdfFiles) {
          let clientPdfSucceeded = false;
          let requiresOcr = false;
          try {
            setStatusLabel(`Đang đọc từng trang PDF (${pdfFile.name}) ngay trên trình duyệt...`);
            const clientPdfResult = await extractClientStudentPdfForGrading(pdfFile, {
              maxPages,
              pageOffset: pageOffsetCursor,
              onProgress: (curr, total) => {
                setProgressDetail({ current: curr, total });
                setStatusLabel(
                  manualSubject
                    ? `Đang trích xuất trang ${curr}/${total} PDF (${SUBJECT_LABELS[manualSubject]} · Lớp ${manualGrade})...`
                    : `Đang trích xuất trang ${curr}/${total} tệp PDF (${pdfFile.name})...`
                );
              },
            });

            const fileDirectPages = clientPdfResult.directPages;
            const scannedItems = clientPdfResult.scannedPageImages;
            let fileOcrPages: ExtractedPage[] = [];

            if (scannedItems.length > 0) {
              requiresOcr = true;
              const scannedFiles = scannedItems.map((it) => it.file);
              const batches = splitFilesIntoByteBudgetBatches(scannedFiles);
              let batchItemCursor = 0;

              for (let bIdx = 0; bIdx < batches.length; bIdx += 1) {
                const batch = batches[bIdx];
                const batchScannedMeta = scannedItems.slice(
                  batchItemCursor,
                  batchItemCursor + batch.length
                );
                const isLastBatch = bIdx === batches.length - 1;

                setProgressDetail({
                  current: batchItemCursor + 1,
                  total: scannedItems.length,
                });
                setStatusLabel(
                  `Trang ${batchScannedMeta.map((m) => m.pageNumber).join(', ')} là bản scan ảnh — đang đọc OCR đa mô hình...`
                );

                const formData = new FormData();
                batch.forEach((f) => formData.append('files', f));
                formData.append('pageOffset', String(pageOffsetCursor));
                formData.append('skipScope', Boolean(manualSubject) || !isLastBatch ? 'true' : 'false');
                if (isLastBatch) {
                  appendPreviousText(formData, [...pages, ...fileDirectPages, ...fileOcrPages].sort((a, b) => a.pageNumber - b.pageNumber));
                }
                if (manualSubject) {
                  formData.append('presetGrade', manualGrade);
                  formData.append('presetSubject', manualSubject);
                }

                const res = await authorizedFetch('/api/ai/extract', {
                  method: 'POST',
                  timeoutMs: 55_000,
                  body: formData,
                });
                const data = await parseApiResponse<any>(
                  res,
                  'Không thể đọc OCR các trang PDF scan.'
                );
                const rawBatchPages: ExtractedPage[] = data.pages || [];
                if (rawBatchPages.length !== batch.length) {
                  throw new Error('OCR chưa trả về đủ các trang PDF. Vui lòng thử lại.');
                }
                const remapped = rawBatchPages.map((p, idx) => {
                  const targetPageNum =
                    batchScannedMeta[idx]?.pageNumber ?? p.pageNumber;
                  return {
                    ...p,
                    pageNumber: targetPageNum,
                    blocks: (p.blocks || []).map((b, bIdx) => ({
                      ...b,
                      blockId: `p${targetPageNum}_b${bIdx + 1}`,
                      pageNumber: targetPageNum,
                    })),
                  };
                });
                fileOcrPages = [...fileOcrPages, ...remapped];
                if (isLastBatch && data.scopeSuggestion) {
                  suggestion = data.scopeSuggestion;
                }
                batchItemCursor += batch.length;
              }
            }

            const combinedPdfPages = [...fileDirectPages, ...fileOcrPages].sort(
              (a, b) => a.pageNumber - b.pageNumber
            );
            pages = [...pages, ...combinedPdfPages];
            pageOffsetCursor += clientPdfResult.totalPages;
            clientPdfSucceeded = combinedPdfPages.length > 0;
          } catch (clientPdfErr) {
            if (
              requiresOcr ||
              (clientPdfErr instanceof Error && clientPdfErr.message.includes('vượt quá giới hạn tối đa'))
            ) {
              throw clientPdfErr;
            }
            console.warn('Client PDF extraction fallback to server /api/ai/extract:', clientPdfErr);
          }

          if (!clientPdfSucceeded) {
            const formData = new FormData();
            formData.append('files', pdfFile);
            appendPreviousText(formData);
            formData.append('pageOffset', String(pageOffsetCursor));
            if (manualSubject) {
              formData.append('skipScope', 'true');
              formData.append('presetGrade', manualGrade);
              formData.append('presetSubject', manualSubject);
            }
            const res = await authorizedFetch('/api/ai/extract', {
              method: 'POST',
              timeoutMs: 45_000,
              body: formData,
            });
            const data = await parseApiResponse<any>(
              res,
              'Không thể trích xuất nội dung tài liệu PDF.'
            );
            const serverPages: ExtractedPage[] = data.pages || [];
            pages = [...pages, ...serverPages];
            pageOffsetCursor += serverPages.length;
            if (data.scopeSuggestion) {
              suggestion = data.scopeSuggestion;
            }
          }
        }

        if (nonPdfFiles.length > 0) {
          setProgressDetail({ current: 1, total: 2 });
          setStatusLabel(
            manualSubject
              ? `Đang đọc tệp Word (${SUBJECT_LABELS[manualSubject]} · Lớp ${manualGrade})...`
              : hasPdf
              ? 'Đang đọc các tệp tài liệu đính kèm...'
              : 'Đang đọc nội dung tệp Word (DOCX) & nhận diện môn học...'
          );
          const formData = new FormData();
          nonPdfFiles.forEach((f) => formData.append('files', f));
          appendPreviousText(formData);
          formData.append('pageOffset', String(pageOffsetCursor));
          if (manualSubject) {
            formData.append('skipScope', 'true');
            formData.append('presetGrade', manualGrade);
            formData.append('presetSubject', manualSubject);
          }
          const res = await authorizedFetch('/api/ai/extract', {
            method: 'POST',
            timeoutMs: 45_000,
            body: formData,
          });
          const data = await parseApiResponse<any>(res, 'Không thể trích xuất nội dung tài liệu.');
          const docPages: ExtractedPage[] = data.pages || [];
          pages = [...pages, ...docPages];
          if (data.scopeSuggestion) {
            suggestion = data.scopeSuggestion;
          }
          setProgressDetail({ current: 2, total: 2 });
        }

        if (!suggestion.suggestedSubject && pages.length > 0) {
          const combinedText = pages.map((p) => p.rawText).join('\n');
          const fileGuess = inferGradeAndSubjectFromFileNames([files[0]?.name || '']);
          const contentGuess = inferScopeFromContentHeuristic(
            combinedText,
            files[0]?.name || ''
          );
          suggestion = {
            suggestedGrade:
              (manualSubject || gradeTouched ? manualGrade : undefined) ||
              fileGuess.grade ||
              contentGuess.suggestedGrade ||
              '10',
            suggestedSubject:
              manualSubject ||
              fileGuess.subject ||
              contentGuess.suggestedSubject ||
              'khac',
            suggestedChapters: contentGuess.suggestedChapters,
            suggestedTitle:
              (files[0]?.name || '').replace(/\.[^.]+$/, '') ||
              contentGuess.suggestedTitle,
          };
        }
      } else {
        const totalPages = preparedFiles.length;
        const batches = splitFilesIntoByteBudgetBatches(preparedFiles);
        let pageCursor = 0;

        for (let bIdx = 0; bIdx < batches.length; bIdx += 1) {
          const batch = batches[bIdx];
          const offset = pageCursor;
          const endIdx = offset + batch.length;
          const isLastBatch = bIdx === batches.length - 1;

          setProgressDetail({ current: offset + 1, total: totalPages });
          setStatusLabel(
            batch.length === 1
              ? manualSubject
                ? `Đang đọc OCR trang ${offset + 1}/${totalPages} (${SUBJECT_LABELS[manualSubject]} ${manualGrade})...`
                : `Đang đọc OCR trang ${offset + 1}/${totalPages}...`
              : manualSubject
              ? `Đang đọc OCR trang ${offset + 1}–${endIdx}/${totalPages} (${SUBJECT_LABELS[manualSubject]} ${manualGrade})...`
              : `Đang đọc OCR trang ${offset + 1}–${endIdx}/${totalPages}...`
          );

          const formData = new FormData();
          batch.forEach((f) => formData.append('files', f));
          formData.append('pageOffset', String(offset));
          const shouldSkipScope = Boolean(manualSubject) || !isLastBatch;
          formData.append('skipScope', shouldSkipScope ? 'true' : 'false');
          if (manualSubject) {
            formData.append('presetGrade', manualGrade);
            formData.append('presetSubject', manualSubject);
          } else if (isLastBatch) {
            appendPreviousText(formData);
          }

          const res = await authorizedFetch('/api/ai/extract', {
            method: 'POST',
            timeoutMs: 55_000,
            body: formData,
          });
          const data = await parseApiResponse<any>(res, 'Không thể trích xuất nội dung tài liệu.');
          const batchPages: ExtractedPage[] = data.pages || [];
          pages = [...pages, ...batchPages];
          if (isLastBatch) {
            suggestion = data.scopeSuggestion || {};
          }
          pageCursor = endIdx;
          setProgressDetail({ current: endIdx, total: totalPages });
        }
      }

      if (pages.length === 0) {
        throw new Error('Không trích xuất được nội dung văn bản nào từ tệp tải lên. Hãy thử ảnh rõ nét hơn.');
      }

      const rawFileName = repairUtf8Mojibake(files[0]?.name || '');
      const nextTitle = repairUtf8Mojibake(
        suggestion.suggestedTitle || rawFileName.replace(/\.[^.]+$/, '') || 'Tài liệu học tập'
      );
      const fallbackContentGuess = inferScopeFromContentHeuristic(
        pages.map((p) => p.rawText).join('\n'),
        rawFileName
      );
      const nextGrade: GradeLevel =
        manualSubject || gradeTouched
          ? manualGrade
          : suggestion.suggestedGrade || fallbackContentGuess.suggestedGrade || '10';
      const nextSubject: SubjectId = manualSubject
        ? manualSubject
        : suggestion.suggestedSubject || fallbackContentGuess.suggestedSubject || 'khac';
      const nextChapters: string[] = fallbackContentGuess.suggestedChapters.length
        ? fallbackContentGuess.suggestedChapters
        : Array.isArray(suggestion.suggestedChapters)
        ? suggestion.suggestedChapters
        : [];
      const nextScope = nextChapters.join(', ');

      const readyDraft: OcrDraftCache = {
        documentId: newDocId,
        documentTitle: nextTitle,
        originalFileName: rawFileName || `${nextTitle}.txt`,
        mimeType: files[0]?.type || 'text/plain',
        grade: nextGrade,
        subject: nextSubject,
        selectedChapters: nextChapters,
        scopeNote: nextScope,
        pages,
        ocrConfirmed: false,
        ocrTextHash: computeStableTextDigest(pages.map((p) => p.rawText).join('\n')),
        ocrDurationMs: Math.max(0, Date.now() - extractStartMs),
        savedAt: new Date().toISOString(),
      };

      persistOcrDraft(readyDraft);

      saveAiJobRecord({
        ...baseJob,
        status: 'completed',
        currentStage: 'retrieving_references',
        stagesCompleted: ['uploading', 'extracting'],
        resultSummary: `Đã trích xuất ${pages.length} trang`,
        updatedAt: new Date().toISOString(),
      }).catch(() => {});

      const unreadablePageNums = pages
        .filter(
          (p) =>
            p.ocrAverageConfidence < 0.55 ||
            !p.rawText?.trim() ||
            /\[KHÔNG NHÌN RÕ\]/i.test(p.rawText || '')
        )
        .map((p) => p.pageNumber);
      const hasLowConfidenceOcr =
        unreadablePageNums.length > 0 ||
        pages.some(
          (p) => p.ocrAverageConfidence < 0.72 || p.blocks.some((b) => b.confidence < 0.65)
        );
      if (unreadablePageNums.length > 0) {
        setWarning(
          `Lưu ý: Kết quả có thể có sai số do ảnh mờ. Vui lòng kiểm tra trang ${unreadablePageNums.join(', ')} hoặc chụp lại ảnh rõ hơn trước khi chấm.`
        );
      }
      if (reviewOcrBeforeGrading || hasLowConfidenceOcr) {
        setProgressDetail(null);
        setStep('review_ocr');
        return;
      }

      // Immediately continue into automatic verification & grading without any manual scope/option screen
      await runVerificationOnDraft(readyDraft, files[0] || null, prefetchedRefPromise);
    } catch {
      const msg = 'Chưa thể xử lý tài liệu. Vui lòng thử lại.';
      setProgressDetail(null);
      setError(msg);
      setLastFailedAction('full');
      setStep('select');
      saveAiJobRecord({
        ...baseJob,
        status: 'failed',
        currentStage: 'extracting',
        error: msg.slice(0, 300),
        updatedAt: new Date().toISOString(),
      }).catch(() => {});
    }
  };

  const handleGradeSavedDraftNow = async (overrideDraft?: OcrDraftCache) => {
    const activeDraft = overrideDraft || ocrDraft;
    if (!activeDraft || !aiEnabled) return;
    setError(null);
    setLastFailedAction(null);
    setStep('processing');
    await runVerificationOnDraft(activeDraft, files[0] || null);
  };

  const activeStageIdx = PIPELINE_STAGES.findIndex((s) => s.id === activeStage);

  const currentFourStage: 1 | 2 | 3 | 4 =
    step === 'select'
      ? 1
      : step === 'review_ocr'
      ? 2
      : activeStage === 'uploading' || activeStage === 'extracting'
      ? 2
      : activeStage === 'completed'
      ? 4
      : 3;

  const livePipelinePct =
    step === 'select'
      ? files.length > 0
        ? 22
        : 10
      : step === 'review_ocr'
      ? 50
      : computeLivePipelineProgressPct(activeStage, progressDetail);

  const isDocFileSelected =
    files.length === 1 &&
    (files[0].type === 'application/pdf' ||
      files[0].name.toLowerCase().endsWith('.pdf') ||
      files[0].name.toLowerCase().endsWith('.docx'));
  const selectedPageCount = files.length;
  const pageUsagePct = Math.min(100, Math.round((selectedPageCount / Math.max(1, maxPages)) * 100));

  return (
    <div ref={workspaceRef} className="space-y-5 sm:space-y-6">
      {/* 4-Stage Visual Progress Bar */}
      <nav
        aria-label="Tiến trình kiểm định tài liệu 4 chặng"
        className="rounded-3xl bg-[#EAF4FF] dark:bg-[#051226] border-[1.5px] border-sky-200/90 dark:border-sky-400/35 p-3.5 sm:p-5"
      >
        <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
          {FOUR_STAGE_STEPS.map((stage) => {
            const isCompleted = stage.id < currentFourStage;
            const isCurrent = stage.id === currentFourStage;
            const isClickable = stage.id === 1 && step === 'review_ocr';
            return (
              <li key={stage.id}>
                <button
                  type="button"
                  disabled={!isClickable}
                  onClick={() => {
                    if (isClickable) setStep('select');
                  }}
                  className={`w-full text-left rounded-2xl px-3.5 py-3 border-[1.5px] transition-colors flex items-start gap-3 ${
                    isCurrent
                      ? 'bg-[#FFFFFF] dark:bg-[#0B1E3B] border-sky-500 dark:border-sky-400 shadow-[0_6px_18px_-8px_rgba(2,132,199,0.35)]'
                      : isCompleted
                      ? 'bg-[#FFFFFF]/90 dark:bg-[#0B1E3B]/85 border-emerald-300/90 dark:border-emerald-500/45'
                      : 'bg-[#FFFFFF]/65 dark:bg-[#0B1E3B]/55 border-sky-200/90 dark:border-sky-400/25 opacity-80'
                  } ${isClickable ? 'cursor-pointer hover:border-sky-500' : 'cursor-default'}`}
                >
                  <span
                    className={`w-8 h-8 rounded-xl flex items-center justify-center text-sm font-bold shrink-0 mt-0.5 ${
                      isCompleted
                        ? 'bg-emerald-500 text-white'
                        : isCurrent
                        ? 'bg-sky-600 dark:bg-sky-500 text-white'
                        : 'bg-[#EAF4FF] dark:bg-[#051226] text-sky-700 dark:text-sky-300 border border-sky-200/90 dark:border-sky-400/35'
                    }`}
                  >
                    {isCompleted ? <Check className="w-4 h-4 stroke-[2.5]" /> : stage.id}
                  </span>
                  <div className="min-w-0">
                    <p
                      className={`text-sm font-bold leading-snug ${
                        isCurrent
                          ? 'text-[#0F1E3A] dark:text-[#EFF6FF]'
                          : isCompleted
                          ? 'text-emerald-800 dark:text-emerald-300'
                          : 'text-[#3B5278] dark:text-[#B4CBE8]'
                      }`}
                    >
                      {stage.id}. {stage.title}
                    </p>
                    <p className="text-sm text-[#475B78] dark:text-[#9BB6D9] leading-snug mt-0.5">
                      {stage.shortDesc}
                    </p>
                  </div>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Resumable OCR Draft Banner */}
      {step === 'select' && ocrDraft && (
        <div className="rounded-3xl p-4 sm:p-5 bg-[#FFFFFF] dark:bg-[#0B1E3B] border-[1.5px] border-sky-200/90 dark:border-sky-400/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 shadow-xs">
          <div className="space-y-1">
            <p className="text-sm font-bold text-[#0F1E3A] dark:text-[#EFF6FF] flex items-center gap-2">
              <ScanText className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
              <span>Bản OCR đã lưu: {ocrDraft.documentTitle}</span>
            </p>
            <p className="text-sm text-[#475B78] dark:text-[#B4CBE8]">
              {ocrDraft.pages.length} trang · Lưu lúc{' '}
              {new Date(ocrDraft.savedAt).toLocaleString('vi-VN')} — có thể đối chiếu thẳng theo chuẩn SGK GDPT 2018.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => persistOcrDraft(null)}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border-[1.5px] border-sky-200/90 dark:border-sky-400/35 bg-[#EAF4FF] dark:bg-[#051226] text-sm font-medium text-[#3B5278] dark:text-[#B4CBE8] hover:border-sky-400 cursor-pointer"
            >
              Bỏ nháp
            </button>
            <button
              type="button"
              onClick={() => setStep('review_ocr')}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border-[1.5px] border-sky-300 dark:border-sky-400/50 bg-[#FFFFFF] dark:bg-[#0B1E3B] text-sm font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40 cursor-pointer"
            >
              Duyệt / sửa OCR
            </button>
            <WaterRippleButton size="sm" disabled={!aiEnabled} onClick={() => void handleGradeSavedDraftNow()}>
              <CheckCircle2 className="w-4 h-4" />
              Đối chiếu SGK ngay
            </WaterRippleButton>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-2xl border-[1.5px] border-rose-300 dark:border-rose-500/50 bg-rose-50 dark:bg-rose-950/60 px-4 py-3.5 text-sm text-rose-900 dark:text-rose-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
          {lastFailedAction && (
            <button
              type="button"
              onClick={() =>
                lastFailedAction === 'verify_draft' && ocrDraft
                  ? handleGradeSavedDraftNow()
                  : handleStartOneClickGrading()
              }
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Thử lại ngay
            </button>
          )}
        </div>
      )}

      {warning && (
        <div className="rounded-2xl border-[1.5px] border-amber-300 dark:border-amber-500/45 bg-amber-50 dark:bg-amber-950/45 px-4 py-3.5 text-sm text-amber-950 dark:text-amber-100 flex items-start gap-2.5">
          <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <span>{warning}</span>
        </div>
      )}

      {/* STEP 1: Select Document / Camera & Configure Grade + Subject */}
      {step === 'select' && (
        <GlassSurface className="upload-step-panel rounded-3xl bg-[#FFFFFF] dark:bg-[#0B1E3B] border-[1.5px] border-sky-200/90 dark:border-sky-400/35 p-5 sm:p-8 space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="space-y-1.5 max-w-2xl">
              <h1 className="font-display text-[clamp(1.35rem,3.4vw,1.75rem)] font-bold text-[#0F1E3A] dark:text-[#EFF6FF] leading-tight">
                Kiểm định tài liệu tự học, đề cương và bài làm
              </h1>
              <p className="text-sm text-[#475B78] dark:text-[#B4CBE8] leading-relaxed">
                Tải lên ảnh chụp bài làm (JPG, PNG, WEBP) hoặc tệp PDF, DOCX để trích xuất OCR và đối chiếu theo chuẩn SGK GDPT 2018. Tối đa{' '}
                <span className="font-semibold text-[#0F1E3A] dark:text-[#EFF6FF]">{maxPages} trang/lần</span>{' '}
                (ảnh ≤ {uploadLimits.maxImageMb}MB tự nén, PDF/DOCX ≤ {uploadLimits.maxDocumentMb}MB).
              </p>
            </div>

            {/* Live Page Counter Pill */}
            <div className="shrink-0 rounded-2xl bg-[#EAF4FF] dark:bg-[#051226] border-[1.5px] border-sky-200/90 dark:border-sky-400/35 px-4 py-2.5 min-w-[148px]">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm font-medium text-[#3B5278] dark:text-[#B4CBE8]">Dung lượng trang</span>
                <span className="font-mono text-base font-bold text-sky-700 dark:text-sky-300 tabular-nums">
                  {selectedPageCount} / {maxPages} trang
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full rounded-full bg-sky-200/80 dark:bg-sky-950 overflow-hidden">
                <div
                  className="h-full rounded-full bg-sky-600 dark:bg-sky-400 transition-all duration-300"
                  style={{ width: `${pageUsagePct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Spacious Drag-and-Drop Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!isDragOver) setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragOver(false);
              validateAndSetFiles(e.dataTransfer.files);
            }}
            aria-busy={suggestingFromFileName}
            className={`relative overflow-hidden rounded-3xl border-2 border-dashed px-5 py-8 sm:px-10 sm:py-11 text-center transition-colors duration-200 ${
              suggestingFromFileName
                ? 'bg-[#EAF4FF] dark:bg-[#051226] border-sky-500 ring-2 ring-sky-400/25'
                : isDragOver
                ? 'bg-[#EAF4FF] dark:bg-[#051226] border-sky-500 dark:border-sky-400'
                : 'bg-[#EAF4FF]/70 dark:bg-[#051226]/75 border-sky-300 dark:border-sky-400/45 hover:border-sky-500 dark:hover:border-sky-300'
            }`}
          >
            {suggestingFromFileName && (
              <div
                role="status"
                aria-live="polite"
                className="mb-6 mx-auto max-w-md rounded-2xl border-[1.5px] border-sky-200/90 dark:border-sky-400/35 bg-[#FFFFFF] dark:bg-[#0B1E3B] p-4 shadow-xs space-y-2.5 text-left"
              >
                <div className="flex items-center justify-between gap-2 text-sm font-semibold text-[#0F1E3A] dark:text-[#EFF6FF]">
                  <span className="inline-flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                    <span>Đang gợi ý Khối lớp & Môn học từ tên tệp</span>
                  </span>
                  <span className="font-mono text-sm text-sky-600 dark:text-sky-400 tabular-nums">
                    {suggestProgressPct}%
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#EAF4FF] dark:bg-[#051226] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-sky-600 dark:bg-sky-400 transition-all duration-300 ease-out"
                    style={{ width: `${Math.max(18, suggestProgressPct)}%` }}
                  />
                </div>
              </div>
            )}

            <div className="w-16 h-16 rounded-2xl bg-[#FFFFFF] dark:bg-[#0B1E3B] border-[1.5px] border-sky-200/90 dark:border-sky-400/35 flex items-center justify-center mx-auto mb-4 shadow-xs">
              <FileUp className="w-8 h-8 text-sky-600 dark:text-sky-400" />
            </div>

            <p className="text-base sm:text-lg font-bold text-[#0F1E3A] dark:text-[#EFF6FF]">
              Kéo thả tài liệu tự học, đề cương hoặc bài làm vào đây
            </p>
            <p className="text-sm text-[#475B78] dark:text-[#B4CBE8] mt-1.5 max-w-xl mx-auto leading-relaxed">
              Chọn tối đa {maxPages} ảnh chụp theo thứ tự trang, hoặc 1 tệp PDF / DOCX. Hệ thống tự nén ảnh để gửi nhanh và giữ nét chữ rõ ràng.
            </p>

            <div className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
              <label className="min-h-[48px] inline-flex items-center justify-center gap-2.5 px-6 py-3 rounded-2xl bg-sky-600 hover:bg-sky-700 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-[#051226] text-sm font-bold cursor-pointer shadow-[0_8px_20px_-6px_rgba(2,132,199,0.5)] transition-colors">
                <FileUp className="w-5 h-5 shrink-0" />
                <span>Chọn tài liệu từ thiết bị</span>
                <input
                  type="file"
                  multiple
                  accept=".pdf,.docx,image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) validateAndSetFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>

              <label className="min-h-[48px] inline-flex items-center justify-center gap-2.5 px-6 py-3 rounded-2xl bg-[#FFFFFF] dark:bg-[#0B1E3B] border-[1.5px] border-sky-300 dark:border-sky-400/45 text-[#0F1E3A] dark:text-[#EFF6FF] hover:border-sky-500 dark:hover:border-sky-300 text-sm font-bold cursor-pointer transition-colors">
                <Camera className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0" />
                <span>Chụp bằng Camera</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) validateAndSetFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </div>

          {/* Selected Pages Preview List (Reorder / Remove) */}
          {files.length > 0 && (
            <div className="rounded-3xl bg-[#EAF4FF]/65 dark:bg-[#051226]/70 border-[1.5px] border-sky-200/90 dark:border-sky-400/35 p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-bold text-[#0F1E3A] dark:text-[#EFF6FF]">
                  Danh sách trang đã chọn ({selectedPageCount} / {maxPages} trang)
                </p>
                {!isDocFileSelected && files.length < maxPages && (
                  <label className="inline-flex items-center gap-1.5 text-sm font-semibold text-sky-700 dark:text-sky-300 hover:underline cursor-pointer">
                    <FileUp className="w-4 h-4" />
                    <span>Thêm trang ảnh</span>
                    <input
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files) validateAndSetFiles(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {files.map((file, idx) => {
                  const thumb = previewUrls[idx];
                  return (
                    <div
                      key={`${file.name}_${idx}`}
                      className="rounded-2xl bg-[#FFFFFF] dark:bg-[#0B1E3B] border-[1.5px] border-sky-200/90 dark:border-sky-400/35 p-3 flex items-center gap-3.5"
                    >
                      <div className="w-14 h-16 rounded-xl overflow-hidden bg-[#EAF4FF] dark:bg-[#051226] border border-sky-200/90 dark:border-sky-400/30 flex items-center justify-center shrink-0">
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={`Xem trước trang ${idx + 1}`}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <FileText className="w-6 h-6 text-sky-600 dark:text-sky-400" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-[#EAF4FF] dark:bg-[#051226] text-xs font-bold text-sky-700 dark:text-sky-300 mb-1">
                          Trang {idx + 1}
                        </span>
                        <p className="text-sm font-semibold text-[#0F1E3A] dark:text-[#EFF6FF] truncate">
                          {file.name}
                        </p>
                        <p className="text-sm text-[#475B78] dark:text-[#9BB6D9] font-mono">
                          {(file.size / 1024 / 1024).toFixed(2)} MB
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {files.length > 1 && (
                          <>
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveFile(idx, -1)}
                              className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-xl border-[1.5px] border-sky-200/90 dark:border-sky-400/35 bg-[#EAF4FF] dark:bg-[#051226] text-[#0F1E3A] dark:text-[#EFF6FF] disabled:opacity-35 cursor-pointer hover:border-sky-500"
                              aria-label={`Đưa trang ${idx + 1} lên trước`}
                              title="Đưa lên trước"
                            >
                              <ArrowUp className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === files.length - 1}
                              onClick={() => moveFile(idx, 1)}
                              className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-xl border-[1.5px] border-sky-200/90 dark:border-sky-400/35 bg-[#EAF4FF] dark:bg-[#051226] text-[#0F1E3A] dark:text-[#EFF6FF] disabled:opacity-35 cursor-pointer hover:border-sky-500"
                              aria-label={`Đưa trang ${idx + 1} xuống sau`}
                              title="Đưa xuống sau"
                            >
                              <ArrowDown className="w-4 h-4" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => removeFile(idx)}
                          className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-xl border-[1.5px] border-rose-200 dark:border-rose-500/45 bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950/80 cursor-pointer"
                          aria-label={`Xóa trang ${idx + 1}`}
                          title="Xóa trang này"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Pill Selectors: Grade (10 / 11 / 12) & Subject */}
          <div className="rounded-3xl bg-[#EAF4FF]/65 dark:bg-[#051226]/70 border-[1.5px] border-sky-200/90 dark:border-sky-400/35 p-4 sm:p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-[#0F1E3A] dark:text-[#EFF6FF]">
                <BookOpenCheck className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                <span>Phạm vi đối chiếu theo chuẩn SGK GDPT 2018</span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {hasManualScope && sgkPrefetchStatus === 'ready' && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-500/45 text-sm font-semibold text-emerald-800 dark:text-emerald-300">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Đã nạp sẵn SGK Lớp {selectedGrade}</span>
                  </span>
                )}
                <button
                  type="button"
                  disabled={suggestingFromFileName}
                  onClick={handleAutoSuggestFromFileName}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#FFFFFF] dark:bg-[#0B1E3B] border-[1.5px] border-sky-300 dark:border-sky-400/45 text-sm font-semibold text-sky-700 dark:text-sky-300 hover:border-sky-500 cursor-pointer disabled:opacity-70"
                >
                  {suggestingFromFileName ? (
                    <CalmDots className="text-sky-600 dark:text-sky-400" />
                  ) : (
                    <Sparkles className="w-4 h-4 shrink-0" />
                  )}
                  <span>{suggestingFromFileName ? 'Đang gợi ý' : 'Tự động từ tên tệp'}</span>
                </button>
              </div>
            </div>

            {/* Grade Pills (10 / 11 / 12) */}
            <div className="space-y-2">
              <p className="text-sm font-semibold text-[#3B5278] dark:text-[#B4CBE8]">Khối lớp</p>
              <div className="flex flex-wrap gap-2.5" role="radiogroup" aria-label="Chọn khối lớp">
                {GRADE_OPTIONS.map((grade) => {
                  const active = selectedGrade === grade;
                  return (
                    <button
                      key={grade}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={suggestingFromFileName}
                      onClick={() => {
                        suggestAbortRef.current?.abort();
                        setSuggestingFromFileName(false);
                        setSelectedGrade(grade);
                        setGradeTouched(true);
                        setAutoSuggestNote(null);
                      }}
                      className={`min-h-[44px] px-5 py-2 rounded-full text-sm font-bold border-[1.5px] transition-colors cursor-pointer disabled:opacity-60 ${
                        active
                          ? 'bg-sky-600 dark:bg-sky-500 border-sky-600 dark:border-sky-400 text-white dark:text-[#051226] shadow-xs'
                          : 'bg-[#FFFFFF] dark:bg-[#0B1E3B] border-sky-200/90 dark:border-sky-400/35 text-[#0F1E3A] dark:text-[#EFF6FF] hover:border-sky-500'
                      }`}
                    >
                      Lớp {grade}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Subject Pills */}
            <div className="space-y-2">
              <p className="text-sm font-semibold text-[#3B5278] dark:text-[#B4CBE8]">Môn học</p>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Chọn môn học">
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedSubject === 'auto'}
                  disabled={suggestingFromFileName}
                  onClick={() => {
                    suggestAbortRef.current?.abort();
                    setSuggestingFromFileName(false);
                    setSelectedSubject('auto');
                    setAutoSuggestNote(null);
                  }}
                  className={`min-h-[42px] px-4 py-2 rounded-full text-sm font-semibold border-[1.5px] transition-colors cursor-pointer disabled:opacity-60 ${
                    selectedSubject === 'auto'
                      ? 'bg-sky-600 dark:bg-sky-500 border-sky-600 dark:border-sky-400 text-white dark:text-[#051226] shadow-xs'
                      : 'bg-[#FFFFFF] dark:bg-[#0B1E3B] border-sky-200/90 dark:border-sky-400/35 text-[#0F1E3A] dark:text-[#EFF6FF] hover:border-sky-500'
                  }`}
                >
                  Tự động nhận diện
                </button>
                {(Object.keys(SUBJECT_LABELS) as SubjectId[]).map((subj) => {
                  const active = selectedSubject === subj;
                  return (
                    <button
                      key={subj}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={suggestingFromFileName}
                      onClick={() => {
                        suggestAbortRef.current?.abort();
                        setSuggestingFromFileName(false);
                        setSelectedSubject(subj);
                        setAutoSuggestNote(null);
                      }}
                      className={`min-h-[42px] px-4 py-2 rounded-full text-sm font-semibold border-[1.5px] transition-colors cursor-pointer disabled:opacity-60 ${
                        active
                          ? 'bg-sky-600 dark:bg-sky-500 border-sky-600 dark:border-sky-400 text-white dark:text-[#051226] shadow-xs'
                          : 'bg-[#FFFFFF] dark:bg-[#0B1E3B] border-sky-200/90 dark:border-sky-400/35 text-[#0F1E3A] dark:text-[#EFF6FF] hover:border-sky-500'
                      }`}
                    >
                      {SUBJECT_LABELS[subj]}
                    </button>
                  );
                })}
              </div>
            </div>

            {autoSuggestNote && (
              <p className="text-sm font-medium text-sky-700 dark:text-sky-300 flex items-center gap-2 pt-0.5">
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>{autoSuggestNote}</span>
              </p>
            )}
          </div>

          {/* Action Footer */}
          {files.length > 0 && (
            <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-sky-200/90 dark:border-sky-400/30">
              <label className="inline-flex items-center gap-2.5 text-sm text-[#0F1E3A] dark:text-[#EFF6FF] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={reviewOcrBeforeGrading}
                  onChange={(e) => setReviewOcrBeforeGrading(e.target.checked)}
                  className="h-4 w-4 accent-sky-600 rounded"
                />
                <span>Duyệt & chỉnh sửa văn bản OCR trước khi đối chiếu SGK</span>
              </label>

              <WaterRippleButton
                size="lg"
                disabled={!aiEnabled}
                onClick={handleStartOneClickGrading}
              >
                <CheckCircle2 className="w-5 h-5" />
                {reviewOcrBeforeGrading
                  ? 'Trích xuất OCR & rà soát'
                  : 'Đối chiếu theo chuẩn SGK GDPT 2018'}
              </WaterRippleButton>
            </div>
          )}

          {/* Recent Jobs */}
          {recentJobs.length > 0 && (
            <div className="pt-4 border-t border-sky-200/90 dark:border-sky-400/30">
              <p className="text-sm font-semibold text-[#3B5278] dark:text-[#B4CBE8] mb-2.5">
                Tiến trình xử lý gần đây
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {recentJobs.map((job) => (
                  <div
                    key={job.jobId}
                    className="rounded-2xl bg-[#EAF4FF]/65 dark:bg-[#051226]/70 border-[1.5px] border-sky-200/90 dark:border-sky-400/30 p-3.5 text-sm"
                  >
                    <p className="font-semibold text-[#0F1E3A] dark:text-[#EFF6FF] truncate">
                      {job.jobType === 'ocr_extract' ? 'Trích xuất OCR' : 'Đối chiếu SGK'} ·{' '}
                      {job.status === 'completed'
                        ? 'Hoàn tất'
                        : job.status === 'failed'
                        ? 'Lỗi'
                        : 'Đang xử lý'}
                    </p>
                    <p className="text-[#475B78] dark:text-[#9BB6D9] truncate mt-0.5">
                      {job.resultSummary || job.error || job.currentStage}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </GlassSurface>
      )}

      {/* STEP 2: Optional / Low-Confidence OCR Review & Edit */}
      {step === 'review_ocr' && ocrDraft && (
        <div className="upload-step-panel">
          <OcrReviewPanel
            pages={ocrDraft.pages}
            previewFiles={files}
            mimeType={ocrDraft.mimeType}
            onChangePages={(updatedPages) => {
              persistOcrDraft({
                ...ocrDraft,
                pages: updatedPages,
                ocrConfirmed: true,
                ocrTextHash: computeStableTextDigest(updatedPages.map((p) => p.rawText).join('\n')),
                savedAt: new Date().toISOString(),
              });
            }}
            onConfirmOcr={() => {
              const confirmedDraft: OcrDraftCache = {
                ...ocrDraft,
                ocrConfirmed: true,
                ocrTextHash: computeStableTextDigest(
                  ocrDraft.pages.map((p) => p.rawText).join('\n')
                ),
                savedAt: new Date().toISOString(),
              };
              persistOcrDraft(confirmedDraft);
              void handleGradeSavedDraftNow(confirmedDraft);
            }}
            onBack={() => setStep('select')}
          />
        </div>
      )}

      {/* STEP 3: Live OCR & GDPT 2018 Textbook Verification Progress */}
      {step === 'processing' && (
        <div className="upload-step-panel rounded-3xl bg-[#FFFFFF] dark:bg-[#0B1E3B] border-[1.5px] border-sky-200/90 dark:border-sky-400/35 p-5 sm:p-7 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl bg-[#EAF4FF] dark:bg-[#051226] border-[1.5px] border-sky-200/90 dark:border-sky-400/35 px-4 py-4">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="inline-flex items-center gap-2 font-bold text-sky-700 dark:text-sky-300">
                  <CalmDots className="text-sky-600 dark:text-sky-400" />
                  <span>
                    Bước {Math.max(1, activeStageIdx + 1)}/{PIPELINE_STAGES.length}
                  </span>
                </span>
                {progressDetail && progressDetail.total > 0 && (
                  <span className="font-mono font-semibold text-sky-700 dark:text-sky-300 tabular-nums">
                    ({progressDetail.current}/{progressDetail.total})
                  </span>
                )}
                {files[0] && (
                  <span className="text-[#475B78] dark:text-[#9BB6D9] truncate max-w-[260px]">
                    {files[0].name}
                  </span>
                )}
              </div>
              <h2 className="upload-status-label font-display text-base sm:text-lg font-bold text-[#0F1E3A] dark:text-[#EFF6FF] leading-snug">
                {statusLabel || PIPELINE_STAGES[Math.max(0, activeStageIdx)]?.label}
              </h2>
            </div>

            <div className="flex items-center gap-3 shrink-0 self-start sm:self-center">
              <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FFFFFF] dark:bg-[#0B1E3B] border-[1.5px] border-sky-200/90 dark:border-sky-400/35 font-mono text-sm font-bold text-[#0F1E3A] dark:text-[#EFF6FF] tabular-nums">
                <Clock className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                <span>{elapsedSeconds}s</span>
              </span>
            </div>
          </div>

          <div ref={progressFillRef} className="space-y-2">
            <div className="h-2 w-full rounded-full bg-[#EAF4FF] dark:bg-[#051226] overflow-hidden">
              <div
                className="h-full rounded-full bg-sky-600 dark:bg-sky-400 transition-all duration-300 ease-out"
                style={{ width: `${Math.max(8, Math.min(100, livePipelinePct))}%` }}
              />
            </div>
            <CalmProgressBar label={statusLabel || 'Đang kiểm định tài liệu'} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {PIPELINE_STAGES.map((st, idx) => {
              const isDone = idx < activeStageIdx;
              const isCurrent = idx === activeStageIdx;
              return (
                <div
                  key={st.id}
                  className={`flex items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-sm border-[1.5px] transition-colors ${
                    isCurrent
                      ? 'bg-[#EAF4FF] dark:bg-[#051226] border-sky-500 dark:border-sky-400 text-[#0F1E3A] dark:text-[#EFF6FF] font-semibold'
                      : isDone
                      ? 'bg-emerald-50/80 dark:bg-emerald-950/35 border-emerald-300/90 dark:border-emerald-500/45 text-emerald-800 dark:text-emerald-300'
                      : 'bg-[#FFFFFF] dark:bg-[#0B1E3B] border-sky-200/70 dark:border-sky-400/25 text-[#475B78] dark:text-[#9BB6D9]'
                  }`}
                >
                  <span className="font-mono text-sm font-bold shrink-0 tabular-nums">
                    {isDone ? '✓' : isCurrent ? '●' : `${idx + 1}.`}
                  </span>
                  <span className="truncate">{st.label}</span>
                </div>
              );
            })}
          </div>

          <p className="text-sm text-center text-[#475B78] dark:text-[#B4CBE8]">
            Giữ tab trình duyệt mở — phiếu kết quả đối chiếu theo chuẩn SGK GDPT 2018 sẽ hiển thị ngay khi hoàn tất.
          </p>
        </div>
      )}
    </div>
  );
};
