import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const MOCK_MODULES = new Map([
  [
    'expo-secure-store',
    `
const store = new Map();
export async function isAvailableAsync() { return true; }
export async function getItemAsync(k) { return store.has(k) ? store.get(k) : null; }
export async function setItemAsync(k, v) { store.set(k, v); }
export async function deleteItemAsync(k) { store.delete(k); }
`,
  ],
  [
    '@react-native-async-storage/async-storage',
    `
const store = new Map();
const AsyncStorage = {
  async getItem(k) { return store.has(k) ? store.get(k) : null; },
  async setItem(k, v) { store.set(k, v); },
  async removeItem(k) { store.delete(k); },
};
export default AsyncStorage;
`,
  ],
  [
    'react',
    `
export function useSyncExternalStore(_sub, getSnap) { return getSnap(); }
`,
  ],
  [
    'react-native',
    `
export const Platform = { OS: 'ios' };
export const AppState = { addEventListener() { return { remove() {} }; } };
`,
  ],
  [
    'expo-file-system/legacy',
    `
export const documentDirectory = '/tmp/';
export async function writeAsStringAsync() {}
`,
  ],
  [
    '@/modules/widget-bridge',
    `
export function reloadWidgets() {}
export function widgetGroupPath() { return null; }
export async function writeGroupWidgetJson() { return false; }
`,
  ],
]);

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (MOCK_MODULES.has(specifier)) {
      return { url: `mock:${specifier}`, shortCircuit: true };
    }
    if (specifier.startsWith('@/')) {
      const base = path.resolve(root, specifier.slice(2));
      if (!path.extname(base) && fs.existsSync(`${base}.ts`)) {
        return { url: pathToFileURL(`${base}.ts`).href, shortCircuit: true };
      }
      if (fs.existsSync(path.join(base, 'index.ts'))) {
        return { url: pathToFileURL(path.join(base, 'index.ts')).href, shortCircuit: true };
      }
    }
    if (specifier.startsWith('crypto-js/') && !path.extname(specifier)) {
      const target = path.resolve(root, 'node_modules', `${specifier}.js`);
      if (fs.existsSync(target)) {
        return { url: pathToFileURL(target).href, shortCircuit: true };
      }
    }
    if (specifier.startsWith('./') || specifier.startsWith('../')) {
      const parentPath = context.parentURL ? fileURLToPath(context.parentURL) : root;
      const base = path.resolve(path.dirname(parentPath), specifier);
      if (!path.extname(base) && fs.existsSync(`${base}.ts`)) {
        return { url: pathToFileURL(`${base}.ts`).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith('mock:')) {
      const source = MOCK_MODULES.get(url.slice(5));
      return { format: 'module', source, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

await import('./foundation.test.ts');
await import('./academic.test.ts');
await import('./layout.test.ts');
await import('./scheduleShare.test.ts');
await import('./motionHaptics.test.ts');
