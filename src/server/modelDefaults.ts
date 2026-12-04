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
    displayName: 'Google Gemini · Gemini 4 Hydrogen (Mặc định · Kiểm định & OCR)',
    provider: 'gemini',
    tier: 'free',
    strengths:
      'Model chính hãng Google Gemini — mặc định cho Kiểm định kiến thức, phân tích độ bao phủ và OCR ảnh chụp tài liệu.',
    supportsMultimodal: true,
    supportsGoogleSearch: false,
  },
  {
    modelId: 'gemini:gemini-3.6-flash',
    displayName: 'Google Gemini · Gemini 3.6 Flash (Nhanh · Dự phòng)',
    provider: 'gemini',
    tier: 'free',
    strengths:
      'Tốc độ cao, ổn định — dự phòng chính hãng cho kiểm định, tạo câu hỏi trắc nghiệm, flashcard và các tác vụ nhanh.',
    supportsMultimodal: true,
    supportsGoogleSearch: false,
  },
  {
    modelId: 'mistral:mistral-small-latest',
    displayName: 'Mistral AI · Mistral Small Latest (Dự phòng Kiểm định & OCR)',
    provider: 'mistral',
    tier: 'free',
    strengths:
      'Dự phòng chính hãng cho Kiểm định kiến thức, đối soát mệnh đề và OCR ảnh khi Gemini bận hoặc chưa cấu hình.',
    supportsMultimodal: true,
    supportsGoogleSearch: false,
  },
  {
    modelId: 'mistral:ministral-8b-latest',
    displayName: 'Mistral AI · Ministral 8B Fast (Tác vụ nhẹ)',
    provider: 'mistral',
    tier: 'free',
    strengths:
      'Tốc độ cao cho đối soát nhanh, phân loại môn học và xử lý phản hồi.',
    supportsMultimodal: false,
    supportsGoogleSearch: false,
  },
  {
    modelId: 'groq:openai/gpt-oss-120b',
    displayName: 'Groq · GPT-OSS 120B (Mặc định · Trắc nghiệm & Giải thích)',
    provider: 'groq',
    tier: 'free',
    strengths:
      'Tốc độ siêu nhanh — mặc định cho tạo câu hỏi trắc nghiệm, ma trận đề và giải thích đáp án.',
    supportsMultimodal: false,
    supportsGoogleSearch: false,
  },
  {
    modelId: 'groq:openai/gpt-oss-20b',
    displayName: 'Groq · GPT-OSS 20B Fast (Mặc định · Tác vụ nhanh)',
    provider: 'groq',
    tier: 'free',
    strengths:
      'Siêu nhanh cho nhận diện môn học, flashcard, kiểm định câu hỏi và phân tích phản hồi.',
    supportsMultimodal: false,
    supportsGoogleSearch: false,
  },
  {
    modelId: 'groq:qwen/qwen3.8-27b',
    displayName: 'Groq · Qwen 3.8 27B Vision (Dự phòng đa phương thức)',
    provider: 'groq',
    tier: 'free',
    strengths:
      'Model đa phương thức dự phòng trên Groq khi Gemini và Mistral bận.',
    supportsMultimodal: true,
    supportsGoogleSearch: false,
  },
  {
    modelId: 'cf:@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    displayName: 'Cloudflare · Llama 3.3 70B FP8 Fast (Dự phòng mở rộng)',
    provider: 'cloudflare',
    tier: 'free',
    strengths:
      'Dự phòng mở rộng (10.000 Neurons/ngày) khi đã cấu hình Cloudflare Workers AI.',
    supportsMultimodal: false,
    supportsGoogleSearch: false,
  },
  {
    modelId: 'cf:@cf/qwen/qwen3.8-27b',
    displayName: 'Cloudflare · Qwen 3.8 27B Vision (Dự phòng mở rộng)',
    provider: 'cloudflare',
    tier: 'free',
    strengths:
      'Dự phòng hỗ trợ ảnh trên Cloudflare Workers AI.',
    supportsMultimodal: true,
    supportsGoogleSearch: false,
  },
  {
    modelId: 'cf:@cf/meta/llama-3.1-8b-instruct-fast',
    displayName: 'Cloudflare · Llama 3.1 8B Fast (Dự phòng nhẹ)',
    provider: 'cloudflare',
    tier: 'free',
    strengths:
      'Dự phòng siêu nhẹ cho flashcard và phân tích phản hồi.',
    supportsMultimodal: false,
    supportsGoogleSearch: false,
  },
  {
    modelId: 'bear:gpt-6-sol',
    displayName: 'BearAPI · GPT-6 Sol (Tùy chọn mở rộng)',
    provider: 'bearapi',
    tier: 'paid',
    strengths:
      'Tùy chọn trả phí mở rộng (chỉ kích hoạt khi máy chủ cấu hình BEARAPI_API_KEY).',
    supportsMultimodal: true,
    supportsGoogleSearch: false,
  },
  {
    modelId: 'bear:gpt-5.6-sol',
    displayName: 'BearAPI · GPT-5.6 Sol (Tùy chọn mở rộng)',
    provider: 'bearapi',
    tier: 'paid',
    strengths:
      'Tùy chọn đối soát trả phí (chỉ kích hoạt khi máy chủ cấu hình BEARAPI_API_KEY).',
    supportsMultimodal: true,
    supportsGoogleSearch: false,
  },
  {
    modelId: 'bear:gemini-3.8-flash',
    displayName: 'BearAPI · Gemini 3.8 Flash (Tùy chọn mở rộng)',
    provider: 'bearapi',
    tier: 'paid',
    strengths:
      'Tùy chọn OCR trả phí qua BearAPI (chỉ kích hoạt khi cấu hình BEARAPI_API_KEY).',
    supportsMultimodal: true,
    supportsGoogleSearch: false,
  },
];

// Official 3-provider defaults: Google Gemini + Mistral + Groq
export const UNIFIED_PRIMARY_MODEL = 'gemini:gemini-4-hydrogen';
export const UNIFIED_VERIFY_MODEL = 'mistral:mistral-small-latest';
export const UNIFIED_FALLBACK_MODEL = 'gemini:gemini-3.6-flash';
export const UNIFIED_FAST_MODEL = 'gemini:gemini-3.6-flash';

export const TASK_MODELS_SCHEMA_VERSION = 'v8.1_gemini4_hydrogen';

/**
 * Default routing across official APIs (Google Gemini + Mistral + Groq):
 * - Knowledge verification & OCR: primary `gemini:gemini-4-hydrogen`, fallback `gemini:gemini-3.6-flash` (then Mistral/Groq).
 * - Quiz generation & fast tasks: primary `groq:...`, fallback `gemini:gemini-3.6-flash`.
 * BearAPI is strictly optional and never required when BEARAPI_API_KEY is unset.
 */
export const DEFAULT_TASK_MODELS: Record<AiTaskType, TaskModelConfig> = {
  // === KIỂM ĐỊNH KIẾN THỨC & OCR: Gemini 4 Hydrogen -> Gemini 3.6 Flash -> Mistral/Groq ===
  curriculum_extraction: {
    defaultModel: 'gemini:gemini-4-hydrogen',
    fallbackModel: 'gemini:gemini-3.6-flash',
    enableFallback: true,
    oneTimeOverrideModel: null,
    promptVersion: TASK_MODELS_SCHEMA_VERSION,
  },
  knowledge_analysis: {
    defaultModel: 'gemini:gemini-4-hydrogen',
    fallbackModel: 'gemini:gemini-3.6-flash',
    enableFallback: true,
    oneTimeOverrideModel: null,
    promptVersion: TASK_MODELS_SCHEMA_VERSION,
  },
  completeness_analysis: {
    defaultModel: 'gemini:gemini-4-hydrogen',
    fallbackModel: 'gemini:gemini-3.6-flash',
    enableFallback: true,
    oneTimeOverrideModel: null,
    promptVersion: TASK_MODELS_SCHEMA_VERSION,
  },
  claim_validation: {
    defaultModel: 'mistral:mistral-small-latest',
    fallbackModel: 'gemini:gemini-3.6-flash',
    enableFallback: true,
    oneTimeOverrideModel: null,
    promptVersion: TASK_MODELS_SCHEMA_VERSION,
  },

  // === TRẮC NGHIỆM & TÁC VỤ NHANH: Groq -> Gemini 3.6 Flash ===
  subject_classification: {
    defaultModel: 'groq:openai/gpt-oss-20b',
    fallbackModel: 'gemini:gemini-3.6-flash',
    enableFallback: true,
    oneTimeOverrideModel: null,
    promptVersion: TASK_MODELS_SCHEMA_VERSION,
  },
  quiz_blueprint: {
    defaultModel: 'groq:openai/gpt-oss-120b',
    fallbackModel: 'gemini:gemini-3.6-flash',
    enableFallback: true,
    oneTimeOverrideModel: null,
    promptVersion: TASK_MODELS_SCHEMA_VERSION,
  },
  quiz_generation: {
    defaultModel: 'groq:openai/gpt-oss-120b',
    fallbackModel: 'gemini:gemini-3.6-flash',
    enableFallback: true,
    oneTimeOverrideModel: null,
    promptVersion: TASK_MODELS_SCHEMA_VERSION,
  },
  quiz_validation: {
    defaultModel: 'groq:openai/gpt-oss-20b',
    fallbackModel: 'gemini:gemini-3.6-flash',
    enableFallback: true,
    oneTimeOverrideModel: null,
    promptVersion: TASK_MODELS_SCHEMA_VERSION,
  },
  answer_explanation: {
    defaultModel: 'groq:openai/gpt-oss-120b',
    fallbackModel: 'gemini:gemini-3.6-flash',
    enableFallback: true,
    oneTimeOverrideModel: null,
    promptVersion: TASK_MODELS_SCHEMA_VERSION,
  },
  flashcard_generation: {
    defaultModel: 'groq:openai/gpt-oss-20b',
    fallbackModel: 'gemini:gemini-3.6-flash',
    enableFallback: true,
    oneTimeOverrideModel: null,
    promptVersion: TASK_MODELS_SCHEMA_VERSION,
  },
  feedback_analysis: {
    defaultModel: 'groq:openai/gpt-oss-20b',
    fallbackModel: 'gemini:gemini-3.6-flash',
    enableFallback: true,
    oneTimeOverrideModel: null,
    promptVersion: TASK_MODELS_SCHEMA_VERSION,
  },
};
