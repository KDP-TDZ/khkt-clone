import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { buildSampleExamFileJson, parseRawExamQuestions } from '../core/rawExamParser';
import { toExamCatalogItem } from '../core/examCatalog';

// Bundle against a deliberately small fake SDK, so these tests never contact Firebase.
const result = await build({
  entryPoints: ['src/services/firestoreService.ts'], bundle: true, write: false,
  platform: 'node', format: 'esm',
  plugins: [{ name: 'fake-firestore', setup(builder) {
    builder.onResolve({ filter: /^(firebase\/firestore|\.\.\/firebase|\.\/apiClient)$/ }, (args) => ({ path: args.path, namespace: 'fake' }));
    builder.onLoad({ filter: /.*/, namespace: 'fake' }, ({ path }) => ({ contents: path === '../firebase'
      ? `export const db = {}; export const OperationType = {}; export function handleFirestoreError(e) { throw e; }`
      : path === './apiClient'
        ? `export function authorizedFetch() { throw new Error('unexpected API request'); } export function parseApiResponse() {}`
        : `
          export const state = { docs: new Map(), reads: [], writes: [], commits: [] };
          globalThis.__examCatalogTestState = state;
          export const doc = (_db, ...parts) => parts.join('/');
          export const collection = doc;
          export const deleteField = () => ({ __delete: true });
          const snapshot = (path, data) => ({ id: path.split('/').at(-1), exists: () => data !== undefined, data: () => data });
          export async function getDoc(path) { state.reads.push(path); return snapshot(path, state.docs.get(path)); }
          export async function getDocs(path) {
            state.reads.push(path);
            return { docs: [...state.docs].filter(([key]) => key.startsWith(path + '/')).map(([key, data]) => snapshot(key, data)) };
          }
          function merge(old, patch) {
            const output = { ...old };
            for (const [key, value] of Object.entries(patch)) {
              if (value && value.__delete) delete output[key];
              else if (value && typeof value === 'object' && !Array.isArray(value)) output[key] = merge(output[key], value);
              else output[key] = value;
            }
            return output;
          }
          export async function setDoc(path, data, options) {
            state.writes.push({ path, data, options });
            state.docs.set(path, options?.merge ? merge(state.docs.get(path), data) : structuredClone(data));
          }
          export async function deleteDoc(path) { state.docs.delete(path); }
          export function writeBatch() {
            const operations = [];
            return { set: (path, data) => operations.push([path, data]), commit: async () => {
              state.commits.push(operations.length);
              for (const [path, data] of operations) await setDoc(path, data);
            } };
          }
          export const updateDoc = setDoc;
          export const limit = () => {}; export const orderBy = () => {}; export const query = (ref) => ref;
          export const startAfter = () => {}; export const where = () => {};
        ` }));
  } }],
});
const service: typeof import('./firestoreService') = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);
const state = (globalThis as unknown as { __examCatalogTestState: {
  docs: Map<string, any>; reads: string[]; writes: { path: string; data: any; options?: { merge: boolean } }[]; commits: number[];
} }).__examCatalogTestState;
const storage = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
} });

function reset() {
  service.invalidateExamListCache();
  state.docs.clear(); state.reads.length = 0; state.writes.length = 0; state.commits.length = 0;
}
const sample = () => parseRawExamQuestions(buildSampleExamFileJson()).examDocuments![0];

test('catalog reads one document, filters/sorts client-side, caches and force-refreshes', async () => {
  reset();
  const first = toExamCatalogItem({ ...sample(), examId: 'catalog_a', updatedAt: '2026-01-01' });
  const second = { ...first, examId: 'catalog_b', published: false, updatedAt: '2026-02-01' };
  state.docs.set('examCatalog/exam', { items: { catalog_a: first, catalog_b: second } });
  assert.deepEqual(await service.listExamCatalog('exam'), [first]);
  assert.deepEqual(await service.listExamCatalog('exam', false), [second, first]);
  assert.deepEqual(state.reads, ['examCatalog/exam']);
  assert.equal(storage.size, 1);
  await service.listExamCatalog('exam', false, { forceRefresh: true });
  assert.equal(state.reads.length, 2);
  assert.deepEqual(await service.listExamCatalog('practice'), []);
  assert.equal(state.reads.at(-1), 'examCatalog/practice');
});

test('full document lookup caches by ID and supports missing documents', async () => {
  reset();
  const exam = { ...sample(), examId: 'lookup_a' };
  state.docs.set('exams/lookup_a', exam);
  const [a, b] = await Promise.all([service.getExamDocumentById('lookup_a'), service.getExamDocumentById('lookup_a')]);
  assert.deepEqual(a, exam); assert.deepEqual(b, exam);
  assert.deepEqual(await service.getExamDocumentById('lookup_a'), exam);
  assert.deepEqual(state.reads, ['exams/lookup_a']);
  assert.equal(await service.getExamDocumentById('lookup_missing'), null);
});

test('200-document save uses batches of 50 and only two catalog writes; mode changes remove old entry', async () => {
  reset();
  const base = sample();
  const exams = Array.from({ length: 200 }, (_, index) => ({ ...base, examId: `bulk_${index}` }));
  const saved = await service.saveExamDocumentsBatch(exams);
  assert.equal(saved.length, 200);
  assert.deepEqual(state.commits, [50, 50, 50, 50]);
  assert.equal(state.writes.filter((write) => write.path.startsWith('examCatalog/')).length, 2);
  assert.deepEqual(state.reads, ['examCatalog/exam', 'examCatalog/practice']);
  assert.equal(Object.keys(state.docs.get('examCatalog/exam').items).length, 200);
  assert.equal('questions' in state.docs.get('examCatalog/exam').items.bulk_0, false);
  assert.equal(storage.size, 0);
  await service.saveExamDocument({ ...saved[0], createdAt: 'new-import-date', examType: 'on_tap_tong_hop' });
  assert.equal('bulk_0' in state.docs.get('examCatalog/exam').items, false);
  assert.equal(state.docs.get('examCatalog/practice').items.bulk_0.examType, 'on_tap_tong_hop');
  assert.equal(state.docs.get('exams/bulk_0').createdAt, saved[0].createdAt);
  await service.deleteExamDocument('bulk_0');
  assert.equal(state.docs.has('exams/bulk_0'), false);
  assert.equal('bulk_0' in state.docs.get('examCatalog/practice').items, false);
});

test('rebuild replaces both maps from the entire exams collection and removes stale keys', async () => {
  reset();
  const base = sample();
  for (let i = 0; i < 605; i += 1) state.docs.set(`exams/rebuild_${i}`, { ...base, examId: `rebuild_${i}` });
  state.docs.set('examCatalog/practice', { items: { stale: toExamCatalogItem(base) } });
  const items = await service.rebuildExamCatalogFromExams();
  assert.equal(items.length, 605);
  assert.deepEqual(state.reads, ['exams']);
  assert.deepEqual(state.commits, [2]);
  assert.deepEqual(state.docs.get('examCatalog/practice').items, {});
});
