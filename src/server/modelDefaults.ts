import type { AiProviderId, AiTaskType, TaskModelConfig } from '../core/types.js';

export interface ModelCatalogItem {
  modelId: string;
  displayName: string;
  provider: AiProviderId;
  tier: 'free' | 'paid';
  strengths: string;
  supportsMultimodal: boolean;
  supportsGoogleSearch: boolean;
}

export const MODEL_CATALOG: ModelCatalogItem[] = [
  {
    modelId: 'gemini:gemini-4-hydrogen',
    displayName: 'Google Gemini · Gemini 4 Hydrogen (Thủ công · Chậm · Miễn phí 20 yêu cầu/ngày)',
    provider: 'gemini',
    tier: 'free',
    strengths: 'Phản hồi chậm. Hạn mức miễn phí: 20 yêu cầu/ngày.',
    supportsMultimodal: true,
    supportsGoogleSearch: false,
  },
  {
    modelId: 'gemini:gemini-3.6-flash',
    displayName: 'Google Gemini · Gemini 3.6 Flash (Nhanh · Catalog tương thích)',
    provider: 'gemini',
    tier: 'free',
    strengths: 'Model Gemini nhanh được giữ lại cho cấu hình thủ công.',
    supportsMultimodal: true,
    supportsGoogleSearch: false,
  },
  {
    modelId: 'gemini:gemini-3.1-flash-lite',
    displayName: 'Google Gemini · Gemini 3.1 Flash Lite (Mặc định · Kiểm định & OCR)',
    provider: 'gemini',
    tier: 'free',
    strengths: 'Model nhanh cho kiểm định, phân tích độ bao phủ, OCR và dự phòng.',
    supportsMultimodal: true,
    supportsGoogleSearch: false,
  },
  {
    modelId: 'groq:openai/gpt-oss-120b',
    displayName: 'Groq · GPT-OSS 120B (Mặc định · Tác vụ dài)',
    provider: 'groq',
    tier: 'free',
    strengths: 'Model mạnh cho tạo đề, giải thích và dự phòng kiểm định.',
    supportsMultimodal: false,
    supportsGoogleSearch: false,
  },
  {
    modelId: 'groq:openai/gpt-oss-20b',
    displayName: 'Groq · GPT-OSS 20B (Mặc định · Tác vụ nhanh)',
    provider: 'groq',
    tier: 'free',
    strengths: 'Model nhanh cho phân loại và các tác vụ ngắn.',
    supportsMultimodal: false,
    supportsGoogleSearch: false,
  },
  {
    modelId: 'groq:qwen/qwen3.8-27b',
    displayName: 'Groq · Qwen 3.8 27B Vision (Dự phòng OCR)',
    provider: 'groq',
    tier: 'free',
    strengths: 'Model đa phương thức dự phòng cho OCR và ảnh.',
    supportsMultimodal: true,
    supportsGoogleSearch: false,
  },
];

export const UNIFIED_PRIMARY_MODEL = 'gemini:gemini-3.1-flash-lite';
export const UNIFIED_FALLBACK_MODEL = 'gemini:gemini-3.1-flash-lite';
export const UNIFIED_FAST_MODEL = 'gemini:gemini-3.1-flash-lite';
export const TASK_MODELS_SCHEMA_VERSION = 'v11_task_routes_by_task';

const config = (defaultModel: string, fallbackModel: string): TaskModelConfig => ({
  defaultModel,
  fallbackModel,
  enableFallback: true,
  oneTimeOverrideModel: null,
  promptVersion: TASK_MODELS_SCHEMA_VERSION,
});

export const DEFAULT_TASK_MODELS: Record<AiTaskType, TaskModelConfig> = {
  subject_classification: config('groq:openai/gpt-oss-20b', UNIFIED_FAST_MODEL),
  curriculum_extraction: config(UNIFIED_PRIMARY_MODEL, 'groq:openai/gpt-oss-120b'),
  knowledge_analysis: config(UNIFIED_PRIMARY_MODEL, 'groq:openai/gpt-oss-120b'),
  completeness_analysis: config(UNIFIED_PRIMARY_MODEL, 'groq:openai/gpt-oss-120b'),
  claim_validation: config('groq:openai/gpt-oss-120b', UNIFIED_PRIMARY_MODEL),
  quiz_blueprint: config('groq:openai/gpt-oss-120b', UNIFIED_FAST_MODEL),
  quiz_generation: config('groq:openai/gpt-oss-120b', UNIFIED_FAST_MODEL),
  quiz_validation: config('groq:openai/gpt-oss-20b', UNIFIED_FAST_MODEL),
  answer_explanation: config('groq:openai/gpt-oss-120b', UNIFIED_FAST_MODEL),
  flashcard_generation: config('groq:openai/gpt-oss-20b', UNIFIED_FAST_MODEL),
  feedback_analysis: config('groq:openai/gpt-oss-20b', UNIFIED_FAST_MODEL),
};
