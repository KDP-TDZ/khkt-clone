import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { computeProgressPercent, formatSlideNumber, stepSlideIndex } from '../core/landingCarousel';

export interface HeroSlideItem {
  id: string;
  kicker: string;
  cardKicker: string;
  cardTitle: string;
  titleLines: [string, string, string];
  scriptPhrase: string;
  shortDescription: string;
  image: string;
  imageMobile: string;
  imageThumb: string;
  imageAlt: string;
  targetSectionId: 'specimen' | 'workspace-preview' | 'faq';
  targetSectionLabel: string;
  expandedDetail: {
    summary: string;
    proofLabel: string;
    proofValue: string;
    highlights: { title: string; desc: string }[];
    workflowSteps: string[];
  };
}

const FONT_SERIF = "'Cormorant Garamond', 'Plus Jakarta Sans', serif";
const FONT_SCRIPT = "'Dancing Script', 'Plus Jakarta Sans', cursive";

export const HERO_SLIDES: readonly HeroSlideItem[] = [
  {
    id: 'sgk-verify',
    kicker: 'Tài liệu học tập · GDPT 2018',
    cardKicker: 'Chuẩn SGK 2018',
    cardTitle: 'Kiểm định nội dung theo SGK',
    titleLines: ['Kiểm định', 'nội dung tài liệu', 'theo chuẩn SGK'],
    scriptPhrase: 'chuẩn SGK',
    shortDescription:
      'Tải lên đề cương tự soạn, bài làm hoặc tài liệu tham khảo để đối chiếu với nội dung sách giáo khoa (SGK). Hệ thống hỗ trợ rà soát độ chính xác kiến thức, phát hiện nội dung sai lệch, xác định những kiến thức còn thiếu và đối chiếu với bài học, số trang SGK tương ứng theo Chương trình GDPT 2018.',
    image: '/assets/hero/hero-vn-1.webp',
    imageMobile: '/assets/hero/hero-vn-1.webp',
    imageThumb: '/assets/hero/hero-vn-1.webp',
    imageAlt: 'Lớp học trường THPT Việt Nam tràn nắng với học sinh đang học nhóm',
    targetSectionId: 'specimen',
    targetSectionLabel: 'Xem mẫu đối chiếu SGK',
    expandedDetail: {
      summary:
        'StudyCheck AI tách tài liệu của bạn thành từng mệnh đề độc lập và đối chiếu theo 4 lớp: khái niệm cốt lõi, công thức và đơn vị, điều kiện áp dụng, trích dẫn số trang SGK GDPT 2018.',
      proofLabel: 'Cách phân loại minh bạch',
      proofValue: 'Đúng theo SGK · Thiếu điều kiện · Sai kiến thức · Độ bao phủ chương',
      highlights: [
        { title: 'Không đánh đồng viết thiếu với viết sai', desc: 'Tách rõ mệnh đề đúng, mục thiếu điều kiện áp dụng và mức độ bao phủ mục tiêu của chương.' },
        { title: 'Trích dẫn chính xác số trang SGK', desc: 'Mỗi nhận định sai hoặc cần bổ sung đều kèm chương, bài và trang SGK để bạn kiểm chứng lại.' },
        { title: 'Gợi ý chỉnh sửa trực tiếp vào đề cương', desc: 'Chỉ rõ cụm từ cần thay hoặc điều kiện cần bổ sung để câu trả lời đạt yêu cầu.' },
      ],
      workflowSteps: [
        'Tải lên ảnh chụp, PDF hoặc DOCX đề cương tự soạn theo khối 10–12.',
        'Hệ thống nhận diện môn học, tách mệnh đề và đối chiếu kho SGK.',
        'Nhận báo cáo khoanh vùng Đỏ / Cam / Xanh cùng gợi ý sửa chi tiết.',
      ],
    },
  },
  {
    id: 'ocr-review',
    kicker: 'Nhận diện chữ viết · Không chấm oan',
    cardKicker: 'Duyệt OCR',
    cardTitle: 'Bài tự làm viết tay',
    titleLines: ['Rà soát', 'bài tự làm viết tay', 'qua OCR thông minh'],
    scriptPhrase: 'OCR thông minh',
    shortDescription:
      'Chụp ảnh bài giải tự làm hoặc đề cương chép tay. Hệ thống cho rà lại vùng chữ mờ và bảo toàn ký hiệu Toán – Lý – Hóa trước khi đối chiếu.',
    image: '/assets/hero/hero-vn-2.webp',
    imageMobile: '/assets/hero/hero-vn-2.webp',
    imageThumb: '/assets/hero/hero-vn-2.webp',
    imageAlt: 'Học sinh THPT Việt Nam viết bài giải tay bên cửa sổ lớp học',
    targetSectionId: 'specimen',
    targetSectionLabel: 'Xem kết quả sau khi duyệt OCR',
    expandedDetail: {
      summary:
        'StudyCheck AI hiển thị song song ảnh gốc và văn bản nhận diện để bạn xác nhận trước khi đối chiếu kiến thức, tránh chấm sai vì đọc nhầm chữ viết tay hoặc chỉ số dưới.',
      proofLabel: 'Định dạng đầu vào hỗ trợ',
      proofValue: 'Ảnh chụp điện thoại (JPG, PNG, WEBP, HEIC), PDF nhiều trang và DOCX tối đa 4 trang',
      highlights: [
        { title: 'Cảnh báo vùng chữ mờ', desc: 'Đoạn có độ tin cậy OCR thấp được đánh dấu để bạn chỉnh sửa ngay trong vài giây.' },
        { title: 'Bảo toàn ký hiệu khoa học', desc: 'Hỗ trợ công thức H₂SO₄, đơn vị SI, chỉ số mũ và biểu thức toán phổ thông.' },
        { title: 'Không chấm oan lỗi nhận diện', desc: 'Kết quả chỉ được tính trên nội dung bạn đã xác nhận chính xác.' },
      ],
      workflowSteps: [
        'Chụp bài tự làm bằng điện thoại hoặc chọn nhiều ảnh cùng lúc.',
        'Rà nhanh những dòng chữ được đánh dấu trên màn hình chia đôi.',
        'Xác nhận văn bản và chạy phân tích đối chiếu SGK.',
      ],
    },
  },
  {
    id: 'exam-2025',
    kicker: 'Luyện tập 10 môn · Cấu trúc 2025',
    cardKicker: 'Đề thi 2025',
    cardTitle: 'Luyện đề & Sổ tay lỗi sai',
    titleLines: ['Luyện tập', 'đề thi thử 2025', 'cùng sổ tay lỗi sai'],
    scriptPhrase: 'sổ tay lỗi sai',
    shortDescription:
      'Làm quen đủ 3 dạng câu hỏi chuẩn 2025 và tự động gom các lỗi kiến thức từng gặp vào chu trình ôn tập ngắt quãng.',
    image: '/assets/hero/hero-vn-3.webp',
    imageMobile: '/assets/hero/hero-vn-3.webp',
    imageThumb: '/assets/hero/hero-vn-3.webp',
    imageAlt: 'Học sinh THPT Việt Nam luyện đề thi thử trong lớp học sáng sủa',
    targetSectionId: 'workspace-preview',
    targetSectionLabel: 'Thử ngay câu Đúng/Sai 2025',
    expandedDetail: {
      summary:
        'Trung tâm Đề thi mô phỏng cấu trúc thi tốt nghiệp THPT mới. Lỗi sai được gom vào sổ tay và lên lịch ôn lặp lại ngắt quãng 1 – 3 – 7 – 14 ngày.',
      proofLabel: 'Thang điểm Phần II',
      proofValue: 'Đúng 1 ý: 0,10đ · 2 ý: 0,25đ · 3 ý: 0,50đ · 4 ý: 1,00đ',
      highlights: [
        { title: 'Đủ 3 phần thi chuẩn 2025', desc: 'Phần I nhiều lựa chọn, Phần II đúng/sai 4 mệnh đề và Phần III trả lời ngắn.' },
        { title: 'Giải thích từng mệnh đề', desc: 'Sau khi nộp bài, mỗi ý a, b, c, d đều có giải thích theo SGK.' },
        { title: 'Sổ tay lỗi sai tự động', desc: 'Lỗi từng gặp được lưu và nhắc ôn đúng thời điểm trước khi bạn quên.' },
      ],
      workflowSteps: [
        'Chọn khối lớp và đề thi theo môn hoặc tải đề riêng lên luyện tập.',
        'Hoàn thành 3 phần thi dưới đồng hồ đếm ngược.',
        'Xem điểm chi tiết, lời giải và lưu lỗi sai vào sổ tay ôn tập.',
      ],
    },
  },
];

const renderScriptLine = (line: string, phrase: string) => {
  const i = line.indexOf(phrase);
  if (i < 0) return line;
  return (
    <>
      {line.slice(0, i)}
      <span style={{ fontFamily: FONT_SCRIPT }} className="font-bold text-[#5EEAD4]">
        {phrase}
      </span>
      {line.slice(i + phrase.length)}
    </>
  );
};

interface LandingHeroCarouselProps {
  activeSection: string;
  onScrollToSection: (sectionId: string) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
}

const AUTO_ADVANCE_MS = 7500;

export const LandingHeroCarousel: React.FC<LandingHeroCarouselProps> = ({
  onScrollToSection,
  onOpenAuth,
}) => {
  const [prefersReduced, setPrefersReduced] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const [isHoverPaused, setIsHoverPaused] = useState(false);
  const touchStartXRef = useRef<number | null>(null);

  const totalSlides = HERO_SLIDES.length;
  const activeSlide = HERO_SLIDES[activeIndex];
  const progressPercent = computeProgressPercent(activeIndex, totalSlides);
  const formattedIndex = formatSlideNumber(activeIndex, totalSlides);
  const formattedTotal = String(totalSlides).padStart(2, '0');

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setPrefersReduced(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const handleNext = useCallback(() => {
    setActiveIndex((current) => stepSlideIndex(current, totalSlides, 1));
  }, [totalSlides]);

  const handlePrev = useCallback(() => {
    setActiveIndex((current) => stepSlideIndex(current, totalSlides, -1));
  }, [totalSlides]);

  useEffect(() => {
    if (prefersReduced || isHoverPaused) return;
    const timer = window.setInterval(handleNext, AUTO_ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [prefersReduced, isHoverPaused, handleNext]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'ArrowRight') handleNext();
      else if (e.key === 'ArrowLeft') handlePrev();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNext, handlePrev]);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };
  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const deltaX = endX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(deltaX) > 48) {
      if (deltaX < 0) handleNext();
      else handlePrev();
    }
  };

  return (
    <section
      id="top"
      aria-label="Giới thiệu nổi bật StudyCheck AI"
      onMouseEnter={() => setIsHoverPaused(true)}
      onMouseLeave={() => setIsHoverPaused(false)}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="relative overflow-hidden bg-[#0C2A44] text-white min-h-[570px] lg:min-h-[600px] flex items-center"
    >
      {/* Full-bleed background photos (cross-fade) */}
      <div aria-hidden="true" className="absolute inset-0 z-0">
        {HERO_SLIDES.map((slide, i) => (
          <img
            key={slide.id}
            src={slide.image}
            alt=""
            width={1280}
            height={714}
            loading={i === 0 ? 'eager' : 'lazy'}
            decoding="async"
            data-no-privacy-blur="true"
            className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-700 motion-reduce:transition-none ${
              i === activeIndex ? 'opacity-100' : 'opacity-0'
            }`}
          />
        ))}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(100deg, rgba(10,38,64,0.76) 0%, rgba(12,52,82,0.52) 44%, rgba(12,52,82,0.14) 76%, rgba(10,38,64,0.34) 100%)',
          }}
        />
      </div>

      <div className="relative z-10 mx-auto max-w-6xl w-full px-4 sm:px-8 py-12 lg:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-end">
          {/* LEFT */}
          <div className="lg:col-span-6 select-text">
            <div key={activeSlide.id}>
              <p className="inline-flex items-center gap-2 rounded-full bg-white/10 border border-white/20 backdrop-blur-sm px-3 py-1 text-xs font-medium text-white/95">
                <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-[#FDE047]" />
                {activeSlide.kicker}
              </p>

              <h1 className="mt-4 font-sans text-[clamp(2.4rem,5vw,4rem)] font-bold leading-[1.24] tracking-tight text-white drop-shadow-[0_3px_16px_rgba(8,30,52,0.55)]">
                <span className="block">{activeSlide.titleLines[0]}</span>
                <span
                  style={{ fontFamily: FONT_SERIF }}
                  className="block italic font-semibold text-[#FDE047] text-[1.14em]"
                >
                  {activeSlide.titleLines[1]}
                </span>
                <span className="block">
                  {renderScriptLine(activeSlide.titleLines[2], activeSlide.scriptPhrase)}
                </span>
              </h1>

              <p className="mt-4 text-sm sm:text-[15px] text-stone-200/95 leading-[1.65] max-w-xl text-justify drop-shadow-[0_2px_8px_rgba(8,30,52,0.5)]">
                {activeSlide.shortDescription}
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onOpenAuth('register')}
                  className="h-11 px-6 rounded-full bg-[#FBBF24] hover:bg-[#F59E0B] text-[#0F172A] font-bold text-sm inline-flex items-center gap-2 whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <span>Bắt đầu ngay</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onScrollToSection('specimen')}
                  className="h-11 px-5 rounded-full bg-white/10 hover:bg-white/20 border border-white/25 text-white text-sm font-semibold backdrop-blur-sm whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FBBF24]"
                >
                  Xem mẫu đối chiếu
                </button>
              </div>
            </div>

            <div className="mt-8 flex items-center gap-3">
              <button
                type="button"
                onClick={handlePrev}
                aria-label="Chuyển về mục trước"
                className="w-9 h-9 rounded-full border border-white/25 bg-black/30 hover:bg-black/50 text-white flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FBBF24]"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleNext}
                aria-label="Chuyển sang mục tiếp theo"
                className="w-9 h-9 rounded-full border border-white/25 bg-black/30 hover:bg-black/50 text-white flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FBBF24]"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <div aria-hidden="true" className="flex-1 h-px max-w-[140px] bg-white/25 overflow-hidden">
                <div
                  className="h-full w-full origin-left bg-amber-400 transition-transform duration-500 ease-out motion-reduce:transition-none"
                  style={{ transform: `scaleX(${progressPercent / 100})` }}
                />
              </div>
              <span aria-live="polite" className="font-mono text-xs text-white/85 tabular-nums">
                {formattedIndex} / {formattedTotal}
              </span>
            </div>
          </div>

          {/* RIGHT: exactly 3 portrait cards */}
          <div className="lg:col-span-6">
            <div className="grid grid-cols-3 gap-3 sm:gap-4">
              {HERO_SLIDES.map((card, i) => {
                const isActive = i === activeIndex;
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => setActiveIndex(i)}
                    aria-label={`Xem mục ${card.cardTitle}`}
                    aria-pressed={isActive}
                    className={`relative aspect-[3/4] rounded-2xl overflow-hidden text-left border transition-all duration-300 motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                      isActive
                        ? 'border-amber-400 ring-2 ring-amber-400/50 -translate-y-1 shadow-2xl'
                        : 'border-white/20 opacity-80 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={card.imageThumb}
                      alt=""
                      width={214}
                      height={285}
                      loading="lazy"
                      decoding="async"
                      data-no-privacy-blur="true"
                      className="absolute inset-0 w-full h-full object-cover object-center"
                    />
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent"
                    />
                    <div className="absolute inset-x-0 bottom-0 p-3 sm:p-3.5">
                      <span className="block text-[11px] font-semibold text-[#FDE047] truncate">
                        {card.cardKicker}
                      </span>
                      <span className="mt-1 block font-sans text-[13px] sm:text-sm font-bold leading-[1.3] text-white">
                        {card.cardTitle}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
