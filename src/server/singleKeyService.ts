import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  AiProviderId,
  ColdStartProviderReadiness,
  ColdStartReadinessReport,
  KeyTestStatus,
  ProviderKeysStatus,
  SingleApiKeyStatus,
} from '../core/types.js';
import {
  resolveScopedStageApiKey,
  type AdaptiveSlotNumber,
  type AdaptiveStageCode,
} from '../core/adaptiveApiPlan.js';
import {
  firestoreRestDelete,
  firestoreRestGet,
  firestoreRestSet,
} from './firebaseServer.js';
import { recordAuditLog } from './aiGuardService.js';
import { GROQ_API_ENDPOINT, isGroqVisionModelId } from './groqProvider.js';
import { createLlmFetch, llmDeadline } from './llmAttempt.js';

interface StoredEncryptedSecret {
  secretId: string;
  ciphertext: string;
  iv: string;
  authTag: string;
  maskedIdentifier: string;
  label: string;
  updatedAt: string;
  updatedBy: string;
  lastTestStatus?: KeyTestStatus;
  lastTestAt?: string;
  lastTestMessage?: string;
}

interface CachedSingleKey {
  rawKey: string;
  maskedKey: string;
  label: string;
  updatedAt: string;
  updatedBy: string;
  lastTestStatus?: KeyTestStatus;
  lastTestAt?: string;
  lastTestMessage?: string;
}

const DATA_DIR = path.resolve(process.cwd(), '.data');

const GROQ_ENCRYPTED_KEY_FILE = path.join(DATA_DIR, 'groq-api-key.enc');
const TMP_GROQ_ENCRYPTED_KEY_FILE = path.join(os.tmpdir(), 'studycheck-groq-api-key.enc');
const FIRESTORE_GROQ_DOC = 'adminSecrets/groq';

let ephemeralProcessAesKey: Buffer | null = null;
let warnedMissingEncryptionSecret = false;

export function isPersistentEncryptionSecretConfigured(): boolean {
  return Boolean(
    process.env.KEY_ENCRYPTION_SECRET?.trim() || process.env.ADMIN_KEY_ENCRYPTION_SECRET?.trim()
  );
}

function deriveAesKey(): Buffer {
  const configuredSeed =
    process.env.KEY_ENCRYPTION_SECRET?.trim() || process.env.ADMIN_KEY_ENCRYPTION_SECRET?.trim();
  if (configuredSeed) {
    return crypto.createHash('sha256').update(`studycheck-aes-v2:${configuredSeed}`).digest();
  }
  if (!ephemeralProcessAesKey) {
    ephemeralProcessAesKey = crypto.randomBytes(32);
    if (!warnedMissingEncryptionSecret) {
      warnedMissingEncryptionSecret = true;
      console.warn(
        'Security notice: KEY_ENCRYPTION_SECRET is not set. Using an ephemeral in-memory encryption key for this process; configure KEY_ENCRYPTION_SECRET in server environment variables before deploying.'
      );
    }
  }
  return ephemeralProcessAesKey;
}

export function encryptSecretPayload(rawValue: string): { ciphertext: string; iv: string; authTag: string } {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveAesKey(), iv);
  const encrypted = Buffer.concat([cipher.update(rawValue, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    ciphertext: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
  };
}

export function decryptSecretPayload(payload: { ciphertext: string; iv: string; authTag: string }): string {
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    deriveAesKey(),
    Buffer.from(payload.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(payload.authTag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(payload.ciphertext, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function maskApiKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (trimmed.length <= 8) return '••••';
  return `${trimmed.slice(0, 6)}••••${trimmed.slice(-4)}`;
}

export function maskCompactSecret(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= 8) return '••••';
  return `${trimmed.slice(0, 4)}••${trimmed.slice(-4)}`;
}

export function validateApiKeyInput(rawKey: string): { valid: boolean; reason?: string } {
  const trimmed = rawKey.trim();
  if (trimmed.length < 16) {
    return { valid: false, reason: 'API key quá ngắn (cần tối thiểu 16 ký tự).' };
  }
  if (trimmed.length > 512) {
    return { valid: false, reason: 'API key quá dài (tối đa 512 ký tự).' };
  }
  if (/\s/.test(trimmed)) {
    return { valid: false, reason: 'API key không được chứa khoảng trắng hoặc xuống dòng.' };
  }
  return { valid: true };
}

let cachedGroqKey: CachedSingleKey | null = null;

function writeEncryptedSecretFiles(
  primaryFile: string,
  tmpFile: string,
  record: StoredEncryptedSecret
): void {
  const serialized = JSON.stringify(record, null, 2);
  if (process.env.VERCEL !== '1') {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
      }
      fs.writeFileSync(primaryFile, serialized, { mode: 0o600 });
    } catch {
      // Fallback to os.tmpdir() on read-only serverless containers
    }
  }
  try {
    fs.writeFileSync(tmpFile, serialized, { mode: 0o600 });
  } catch {
    // Ignore if tmpdir unavailable
  }
}

function removeEncryptedSecretFiles(primaryFile: string, tmpFile: string): void {
  for (const filePath of [primaryFile, tmpFile]) {
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch {
      // Ignore cleanup errors
    }
  }
}

function readLocalEncryptedRecord(primaryFile: string, tmpFile: string): StoredEncryptedSecret | null {
  for (const filePath of [primaryFile, tmpFile]) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw) as StoredEncryptedSecret;
      if (!parsed.ciphertext || !parsed.iv || !parsed.authTag) continue;
      return parsed;
    } catch {
      // Ignore corrupted local cache
    }
  }
  return null;
}

function loadLocalEncryptedFiles(): void {
  const groqDoc = readLocalEncryptedRecord(GROQ_ENCRYPTED_KEY_FILE, TMP_GROQ_ENCRYPTED_KEY_FILE);
  if (groqDoc) {
    try {
      const rawKey = decryptSecretPayload(groqDoc);
      if (rawKey) {
        cachedGroqKey = {
          rawKey,
          maskedKey: groqDoc.maskedIdentifier || maskApiKey(rawKey),
          label: groqDoc.label || 'Groq Cloud Free API Key',
          updatedAt: groqDoc.updatedAt || new Date().toISOString(),
          updatedBy: groqDoc.updatedBy || 'admin',
          lastTestStatus: groqDoc.lastTestStatus,
          lastTestAt: groqDoc.lastTestAt,
          lastTestMessage: groqDoc.lastTestMessage,
        };
      }
    } catch {
      cachedGroqKey = null;
    }
  }

}

// Hydrate immediately on backend boot if previously saved locally
loadLocalEncryptedFiles();

function getEnvFallbackGroqKey(): string | null {
  const candidates = [
    process.env.GROQ_API_KEY,
    process.env.GROQ_API_KEY_1,
    process.env.GROQ_KEY_QUET_1,
    process.env.GROQ_KEY_DO_1,
    process.env.GROQ_KEY_CHAM_1,
  ];
  for (const candidate of candidates) {
    const clean = candidate?.trim();
    if (clean) return clean;
  }
  return null;
}

const MISSING_KEY_CACHE_TTL_MS = 5 * 60 * 1000;
const lastMissingCheckAt = {
  groq: 0,
};

async function hydrateGroqSecretFromFirestore(idToken: string): Promise<void> {
  if (cachedGroqKey) return;
  if (Date.now() - lastMissingCheckAt.groq < MISSING_KEY_CACHE_TTL_MS) return;
  try {
    const doc = await firestoreRestGet<StoredEncryptedSecret>(FIRESTORE_GROQ_DOC, idToken);
    if (!doc || !doc.ciphertext || !doc.iv || !doc.authTag) {
      lastMissingCheckAt.groq = Date.now();
      return;
    }
    const rawKey = decryptSecretPayload(doc);
    if (!rawKey) {
      lastMissingCheckAt.groq = Date.now();
      return;
    }
    lastMissingCheckAt.groq = 0;
    cachedGroqKey = {
      rawKey,
      maskedKey: doc.maskedIdentifier || maskApiKey(rawKey),
      label: doc.label || 'Groq Cloud Free API Key',
      updatedAt: doc.updatedAt || new Date().toISOString(),
      updatedBy: doc.updatedBy || 'admin',
      lastTestStatus: doc.lastTestStatus,
      lastTestAt: doc.lastTestAt,
      lastTestMessage: doc.lastTestMessage,
    };
    writeEncryptedSecretFiles(GROQ_ENCRYPTED_KEY_FILE, TMP_GROQ_ENCRYPTED_KEY_FILE, doc);
  } catch {
    lastMissingCheckAt.groq = Date.now();
    // Ignore if doc does not exist yet
  }
}

/**
 * Hydrates the encrypted Groq key from Firestore
 * in parallel after a serverless cold start so verified users immediately benefit from Admin keys.
 */
export async function hydrateAllProviderKeysFromFirestore(idToken: string): Promise<void> {
  if (!idToken) return;
  await Promise.allSettled([
    hydrateGroqSecretFromFirestore(idToken),
  ]);
}

export async function hydrateSingleKeyForSuperAdmin(idToken: string): Promise<void> {
  await hydrateAllProviderKeysFromFirestore(idToken);
}

export const hydrateSingleKeyFromFirestore = hydrateSingleKeyForSuperAdmin;

export async function getGroqKeyStatus(idToken?: string): Promise<SingleApiKeyStatus> {
  if (idToken && !cachedGroqKey) {
    await hydrateGroqSecretFromFirestore(idToken);
  }

  const hasEnvFallbackKey = Boolean(getEnvFallbackGroqKey());

  if (cachedGroqKey) {
    return {
      configured: true,
      source: 'admin',
      maskedKey: cachedGroqKey.maskedKey,
      label: cachedGroqKey.label,
      hasEnvFallbackKey,
      lastTestStatus: cachedGroqKey.lastTestStatus || 'Untested',
      lastTestAt: cachedGroqKey.lastTestAt,
      lastTestMessage: cachedGroqKey.lastTestMessage,
      updatedAt: cachedGroqKey.updatedAt,
      updatedBy: cachedGroqKey.updatedBy,
    };
  }

  const envKey = getEnvFallbackGroqKey();
  if (envKey) {
    return {
      configured: true,
      source: 'server_env',
      maskedKey: maskApiKey(envKey),
      label: 'Biến môi trường máy chủ (GROQ_API_KEY)',
      hasEnvFallbackKey: true,
      lastTestStatus: 'Untested',
    };
  }

  return {
    configured: false,
    source: 'none',
    maskedKey: '',
    label: '',
    hasEnvFallbackKey: false,
    lastTestStatus: 'Untested',
  };
}

export async function getProviderKeysStatus(idToken?: string): Promise<ProviderKeysStatus> {
  return { groq: await getGroqKeyStatus(idToken) };
}

export async function setGroqApiKey(params: {
  rawKey: string;
  label?: string;
  actorUid: string;
  actorEmail: string;
  idToken: string;
}): Promise<{ ok: true; status: SingleApiKeyStatus } | { ok: false; error: string }> {
  const { rawKey, label, actorUid, actorEmail, idToken } = params;
  const trimmed = rawKey.trim();
  const check = validateApiKeyInput(trimmed);
  if (!check.valid) {
    return { ok: false, error: check.reason || 'Groq API key không hợp lệ.' };
  }

  const now = new Date().toISOString();
  const maskedIdentifier = maskApiKey(trimmed).slice(0, 40);
  const encrypted = encryptSecretPayload(trimmed);
  const finalLabel = ((label || '').trim() || 'Groq Cloud Free API Key').slice(0, 100);

  const storedDoc: StoredEncryptedSecret = {
    secretId: 'groq',
    ciphertext: encrypted.ciphertext,
    iv: encrypted.iv,
    authTag: encrypted.authTag,
    maskedIdentifier,
    label: finalLabel,
    updatedAt: now,
    updatedBy: (actorEmail || actorUid).slice(0, 128),
    lastTestStatus: 'Untested',
    lastTestAt: '',
    lastTestMessage: '',
  };

  lastMissingCheckAt.groq = 0;
  cachedGroqKey = {
    rawKey: trimmed,
    maskedKey: maskedIdentifier,
    label: finalLabel,
    updatedAt: now,
    updatedBy: storedDoc.updatedBy,
    lastTestStatus: 'Untested',
  };

  if (!isPersistentEncryptionSecretConfigured()) {
    console.warn(
      'Groq key kept in memory only: KEY_ENCRYPTION_SECRET is not set, so skipping encrypted disk/Firestore persistence to avoid unreadable ciphertext across restarts.'
    );
  } else {
    writeEncryptedSecretFiles(GROQ_ENCRYPTED_KEY_FILE, TMP_GROQ_ENCRYPTED_KEY_FILE, storedDoc);

    try {
      await firestoreRestSet(
        FIRESTORE_GROQ_DOC,
        storedDoc as unknown as Record<string, unknown>,
        idToken
      );
    } catch (err) {
      console.warn('Could not persist encrypted Groq key to Firestore:', err);
      if (process.env.VERCEL === '1') {
        return {
          ok: false,
          error:
            'Không thể lưu khóa Groq mã hóa lên Cloud Firestore (adminSecrets/groq). Vui lòng kiểm tra quyền Super Admin hoặc kết nối Firestore.',
        };
      }
    }
  }

  await recordAuditLog(
    {
      actorUid,
      actorEmail,
      action: 'GROQ_API_KEY_SAVED',
      resourceType: 'adminSecrets',
      resourceId: 'groq',
      status: 'success',
      metadata: {
        maskedIdentifier,
        label: finalLabel,
      },
    },
    idToken
  );

  return { ok: true, status: await getGroqKeyStatus() };
}

export async function clearGroqApiKey(params: {
  actorUid: string;
  actorEmail: string;
  idToken: string;
}): Promise<{ ok: true; status: SingleApiKeyStatus }> {
  const { actorUid, actorEmail, idToken } = params;
  cachedGroqKey = null;
  lastMissingCheckAt.groq = 0;
  removeEncryptedSecretFiles(GROQ_ENCRYPTED_KEY_FILE, TMP_GROQ_ENCRYPTED_KEY_FILE);

  try {
    await firestoreRestDelete(FIRESTORE_GROQ_DOC, idToken);
  } catch {
    // Ignore if not present in Firestore
  }

  await recordAuditLog(
    {
      actorUid,
      actorEmail,
      action: 'GROQ_API_KEY_CLEARED',
      resourceType: 'adminSecrets',
      resourceId: 'groq',
      status: 'success',
      metadata: {},
    },
    idToken
  );

  return { ok: true, status: await getGroqKeyStatus() };
}

export async function testGroqApiKey(params: {
  rawKeyOverride?: string;
  actorUid: string;
  actorEmail: string;
  idToken: string;
}): Promise<{
  status: KeyTestStatus;
  message: string;
  testedSource: 'admin' | 'server_env' | 'preview_input' | 'none';
  testedAt: string;
  keyStatus: SingleApiKeyStatus;
  availableModels?: string[];
}> {
  const { rawKeyOverride, actorUid, actorEmail, idToken } = params;
  const testedAt = new Date().toISOString();

  if (!cachedGroqKey) {
    await hydrateGroqSecretFromFirestore(idToken);
  }

  let keyToTest = '';
  let testedSource: 'admin' | 'server_env' | 'preview_input' | 'none' = 'none';

  if (rawKeyOverride && rawKeyOverride.trim()) {
    keyToTest = rawKeyOverride.trim();
    testedSource = 'preview_input';
  } else if (cachedGroqKey) {
    keyToTest = cachedGroqKey.rawKey;
    testedSource = 'admin';
  } else {
    const envKey = getEnvFallbackGroqKey();
    if (envKey) {
      keyToTest = envKey;
      testedSource = 'server_env';
    }
  }

  if (!keyToTest) {
    return {
      status: 'Invalid key',
      message: 'Chưa cấu hình Groq API Key. Hãy dán key (gsk_...) rồi bấm Lưu hoặc Thử nghiệm.',
      testedSource: 'none',
      testedAt,
      keyStatus: await getGroqKeyStatus(),
    };
  }

  let resultStatus: KeyTestStatus = 'Connected';
  let resultMessage = '';
  let availableModels: string[] = [];

  try {
    const modelsRes = await fetch('https://api.groq.com/openai/v1/models', {
      method: 'GET',
      headers: { Authorization: `Bearer ${keyToTest}` },
      signal: AbortSignal.timeout(15_000),
    });

    if (modelsRes.status === 401 || modelsRes.status === 403) {
      resultStatus = 'Invalid key';
      resultMessage = 'Groq API Key không hợp lệ hoặc đã bị thu hồi.';
    } else if (modelsRes.status === 429) {
      resultStatus = 'Quota exceeded';
      resultMessage = 'Tài khoản Groq đang chạm hạn mức (429).';
    } else if (!modelsRes.ok) {
      resultStatus = 'Temporary provider error';
      resultMessage = `Groq API phản hồi HTTP ${modelsRes.status}.`;
    } else {
      const modelsData = (await modelsRes.json()) as {
        data?: Array<{ id?: string; active?: boolean }>;
      };
      const excluded = ['whisper', 'tts', 'playai', 'guard', 'safeguard', 'orpheus', 'compound'];
      availableModels = (modelsData.data || [])
        .filter((m) => m && typeof m.id === 'string' && m.active !== false)
        .map((m) => m.id!.trim())
        .filter((id) => !excluded.some((tok) => id.toLowerCase().includes(tok)));

      const preferred = [
        'openai/gpt-oss-120b',
        'openai/gpt-oss-20b',
        'llama-3.3-70b-versatile',
        'llama-3.1-8b-instant',
        'qwen/qwen3.8-27b',
        'qwen/qwen3-32b',
      ];
      const availableVisionModels = availableModels.filter((m) => isGroqVisionModelId(m));
      const chosenModel =
        preferred.find((p) => availableModels.some((m) => m.toLowerCase() === p)) ||
        availableModels[0] ||
        'openai/gpt-oss-120b';

      const ping = createLlmFetch('groq');
      const limit = { deadline: Date.now() + 15_000, signal: AbortSignal.timeout(15_000) };
      const { res: pingRes, data } = await llmDeadline.run(limit, () => ping(chosenModel, GROQ_API_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${keyToTest}`,
          'Content-Type': 'application/json',
        },
        body: {
          model: chosenModel,
          messages: [{ role: 'user', content: 'Trả lời duy nhất 1 từ: OK' }],
          temperature: 0.1,
          max_tokens: 1024,
        },
      }));

      if (pingRes.ok && data?.choices?.[0]?.finish_reason === 'length') {
        resultStatus = 'Temporary provider error';
        resultMessage = 'Groq: finish_reason=length';
      } else if (pingRes.ok) {
        resultStatus = 'Connected';
        const visionStatusText =
          availableVisionModels.length > 0
            ? `Vision OCR sẵn sàng: ${availableVisionModels.slice(0, 2).join(', ')}`
            : 'Chưa thấy model Vision OCR trên key Groq này. Có thể dùng Gemini để đọc ảnh.';
        resultMessage = `Kết nối Groq Cloud thành công (model ${chosenModel} phản hồi tốt; ${availableModels.length} model khả dụng; ${visionStatusText}).`;
      } else {
        const errText = await pingRes.text().catch(() => '');
        if (pingRes.status === 401 || pingRes.status === 403) {
          resultStatus = 'Invalid key';
          resultMessage = 'Groq API Key không có quyền gọi chat completion.';
        } else if (pingRes.status === 429) {
          resultStatus = 'Quota exceeded';
          resultMessage = 'Groq API Key đã chạm hạn mức (429).';
        } else if (pingRes.status === 404) {
          resultStatus = 'Model unavailable';
          resultMessage = `Model ${chosenModel} không khả dụng trên tài khoản Groq này.`;
        } else {
          resultStatus = 'Temporary provider error';
          resultMessage = `Lỗi Groq (HTTP ${pingRes.status}): ${errText.slice(0, 120)}`;
        }
      }
    }
  } catch (err) {
    resultStatus = 'Temporary provider error';
    resultMessage = `Lỗi kết nối Groq Cloud: ${(err instanceof Error ? err.message : String(err)).slice(0, 140)}`;
  }

  if (testedSource === 'preview_input' && resultStatus === 'Connected') {
    const check = validateApiKeyInput(keyToTest);
    if (check.valid) {
      await setGroqApiKey({
        rawKey: keyToTest,
        label: cachedGroqKey?.label || 'Groq Cloud Free API Key',
        actorUid,
        actorEmail,
        idToken,
      });
      resultMessage = `${resultMessage} Đã tự động lưu và kích hoạt khóa Groq này cho Kiểm định.`;
    }
  }

  if (
    (testedSource === 'admin' || (testedSource === 'preview_input' && resultStatus === 'Connected')) &&
    cachedGroqKey
  ) {
    cachedGroqKey.lastTestStatus = resultStatus;
    cachedGroqKey.lastTestAt = testedAt;
    cachedGroqKey.lastTestMessage = resultMessage.slice(0, 280);

    const encrypted = encryptSecretPayload(cachedGroqKey.rawKey);
    const updatedDoc: StoredEncryptedSecret = {
      secretId: 'groq',
      ciphertext: encrypted.ciphertext,
      iv: encrypted.iv,
      authTag: encrypted.authTag,
      maskedIdentifier: cachedGroqKey.maskedKey.slice(0, 40),
      label: cachedGroqKey.label.slice(0, 100),
      updatedAt: cachedGroqKey.updatedAt,
      updatedBy: cachedGroqKey.updatedBy,
      lastTestStatus: resultStatus,
      lastTestAt: testedAt,
      lastTestMessage: cachedGroqKey.lastTestMessage,
    };
    if (isPersistentEncryptionSecretConfigured()) {
      writeEncryptedSecretFiles(GROQ_ENCRYPTED_KEY_FILE, TMP_GROQ_ENCRYPTED_KEY_FILE, updatedDoc);
      try {
        await firestoreRestSet(
          FIRESTORE_GROQ_DOC,
          updatedDoc as unknown as Record<string, unknown>,
          idToken
        );
      } catch {
        // Non-fatal
      }
    }
  }

  await recordAuditLog(
    {
      actorUid,
      actorEmail,
      action: 'GROQ_API_KEY_TESTED',
      resourceType: 'adminSecrets',
      resourceId: 'groq',
      status: resultStatus === 'Connected' ? 'success' : 'failure',
      metadata: {
        resultStatus,
        testedSource,
      },
    },
    idToken
  );

  return {
    status: resultStatus,
    message: resultMessage,
    testedSource,
    testedAt,
    keyStatus: await getGroqKeyStatus(),
    availableModels: availableModels.slice(0, 10),
  };
}

/**
 * Resolves the active Groq Cloud API Key (Admin in-web key first, GROQ_API_KEY env fallback).
 */
export function resolveActiveGroqApiKey(): string {
  if (cachedGroqKey?.rawKey) {
    return cachedGroqKey.rawKey;
  }
  return getEnvFallbackGroqKey() || '';
}

/**
 * Resolve optional scoped per-stage & slot API key (e.g., GROQ_KEY_QUET_1, KEY_DO_1)
 * falling back cleanly to the active Admin / Server Env provider key.
 */
export function resolveScopedApiKeyForStage(
  provider: 'groq',
  stage: AdaptiveStageCode,
  slot: AdaptiveSlotNumber
): string | undefined {
  const defaultKey = resolveActiveGroqApiKey();
  const resolved = resolveScopedStageApiKey({
    provider,
    stage,
    slot,
    env: process.env,
    defaultKey,
  });
  return resolved || undefined;
}

export function getColdStartEnvTemplate(): string {
  return [
    '# Google Gemini (Chính hãng — Mặc định #1 cho Kiểm định & OCR)',
    'GEMINI_API_KEY=',
    '',
    '# Khóa bí mật ngẫu nhiên (tối thiểu 32 ký tự) để bảo vệ cấu hình khi server khởi động lại',
    'KEY_ENCRYPTION_SECRET=',
    '# Tên miền web production của bạn (nếu frontend và backend khác domain)',
    'ALLOWED_ORIGIN=',
    '',
    'GROQ_API_KEY=',
    'AI_VERIFY_MODE=off',
  ].join('\n');
}

export function detectProviderFromModelId(modelId: string): AiProviderId {
  const lower = (modelId || '').trim().toLowerCase();
  if (lower.startsWith('gemini:') || lower.startsWith('gemini-')) {
    return 'gemini';
  }
  if (lower.startsWith('groq:')) return 'groq';
  return 'gemini';
}

export interface ColdStartReadinessInput {
  activeModel: string;
  runtimePlatform: 'vercel' | 'render' | 'standard';
  encryptionSecretConfigured: boolean;
  geminiEnvConfigured?: boolean;
  groqEnvConfigured: boolean;
  groqAdminOverrideActive: boolean;
}

export function buildColdStartReadinessReport(
  input: ColdStartReadinessInput
): ColdStartReadinessReport {
  const activeProvider = detectProviderFromModelId(input.activeModel);
  const geminiEnv = Boolean(input.geminiEnvConfigured);

  const gemini: ColdStartProviderReadiness = {
    provider: 'gemini',
    label: 'Google Gemini (Chính hãng)',
    envVarNames: ['GEMINI_API_KEY'],
    envConfigured: geminiEnv,
    adminOverrideActive: false,
    configuredNow: geminiEnv,
    survivesColdStartWhenAdminOffline: geminiEnv,
  };

  const groq: ColdStartProviderReadiness = {
    provider: 'groq',
    label: 'Groq Cloud Free',
    envVarNames: ['GROQ_API_KEY'],
    envConfigured: input.groqEnvConfigured,
    adminOverrideActive: input.groqAdminOverrideActive,
    configuredNow: input.groqEnvConfigured || input.groqAdminOverrideActive,
    survivesColdStartWhenAdminOffline: input.groqEnvConfigured,
  };

  const providers = { gemini, groq };
  const activeProviderInfo = providers[activeProvider];
  const activeModelCoveredByEnv = activeProviderInfo.envConfigured;
  const anyProviderCoveredByEnv = gemini.envConfigured || groq.envConfigured;

  const warnings: string[] = [];

  if (!anyProviderCoveredByEnv) {
    warnings.push(
      'Chưa có GEMINI_API_KEY hoặc GROQ_API_KEY trên máy chủ. Dịch vụ có thể gián đoạn khi khởi động lại.'
    );
  } else if (!activeModelCoveredByEnv) {
    warnings.push(
      `Model mặc định đang chọn (${activeProviderInfo.label}) chưa có biến môi trường ${activeProviderInfo.envVarNames.join(' / ')} trên máy chủ. Khi server reset lúc Admin ngoại tuyến, hệ thống sẽ tự chuyển sang nhà cung cấp dự phòng.`
    );
  }

  if (!input.encryptionSecretConfigured) {
    warnings.push(
      'Chưa cấu hình KEY_ENCRYPTION_SECRET trên máy chủ. Mọi API key dán trực tiếp trong trang Admin chỉ có tác dụng tạm thời trong RAM và sẽ không giải mã được sau khi server khởi động lại.'
    );
  }

  const anyAdminOnlyWithoutEnv =
    groq.adminOverrideActive && !groq.envConfigured;

  if (anyAdminOnlyWithoutEnv && anyProviderCoveredByEnv) {
    const missingEnvLabels = [groq]
      .filter((p) => p.adminOverrideActive && !p.envConfigured)
      .map((p) => `${p.label} (${p.envVarNames.join(' + ')})`);
    warnings.push(
      `Các khóa đang dán trong Admin nhưng chưa có biến môi trường dự phòng trên server: ${missingEnvLabels.join(', ')}.`
    );
  }

  let overallStatus: ColdStartReadinessReport['overallStatus'] = 'ready_24_7';
  if (!anyProviderCoveredByEnv) {
    overallStatus = 'at_risk';
  } else if (!activeModelCoveredByEnv || !input.encryptionSecretConfigured) {
    overallStatus = 'partial_risk';
  }

  return {
    overallStatus,
    runtimePlatform: input.runtimePlatform,
    activeModel: input.activeModel,
    activeProvider,
    activeModelCoveredByEnv,
    anyProviderCoveredByEnv,
    encryptionSecretConfigured: input.encryptionSecretConfigured,
    providers,
    warnings,
    envTemplate: getColdStartEnvTemplate(),
  };
}

export function evaluateColdStartReadiness(activeModel: string): ColdStartReadinessReport {
  const runtimePlatform: ColdStartReadinessReport['runtimePlatform'] =
    process.env.VERCEL === '1'
      ? 'vercel'
      : process.env.RENDER === 'true' || Boolean(process.env.RENDER_SERVICE_ID)
        ? 'render'
        : 'standard';

  return buildColdStartReadinessReport({
    activeModel,
    runtimePlatform,
    encryptionSecretConfigured: isPersistentEncryptionSecretConfigured(),
    geminiEnvConfigured: Boolean(String(process.env.GEMINI_API_KEY || '').trim()),
    groqEnvConfigured: Boolean(getEnvFallbackGroqKey()),
    groqAdminOverrideActive: Boolean(cachedGroqKey?.rawKey),
  });
}

