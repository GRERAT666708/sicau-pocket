#!/usr/bin/env node
/**
 * 一键改版本号，避免「app.json / lib/version.ts / 站点文案」三处漏改。
 *
 *   node scripts/bump-version.mjs patch     # 0.10.19 → 0.10.20，versionCode +1
 *   node scripts/bump-version.mjs minor     # 0.10.19 → 0.11.0
 *   node scripts/bump-version.mjs 0.12.3    # 指定版本号
 *   node scripts/bump-version.mjs patch --code 42   # 指定 versionCode
 *
 * 会改：app.json（expo.version / expo.android.versionCode / expo.ios.buildNumber）
 *       package.json（version）
 *       lib/version.ts（APP_VERSION / APP_BUILD）
 *       site/index.html、site/download.html 里的 vX.Y.Z（只替换「当前版本」，历史记录不动）
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const target = args.find((a) => !a.startsWith('--'));
const codeIdx = args.indexOf('--code');

if (!target) {
  console.error('用法: node scripts/bump-version.mjs <patch|minor|major|X.Y.Z> [--code N]');
  process.exit(1);
}

const pkgPath = join(root, 'app.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
const before = pkg.expo.version;
const beforeCode = pkg.expo.android.versionCode;
if (!before || typeof beforeCode !== 'number') {
  console.error('✗ app.json 里缺 expo.version 或 expo.android.versionCode');
  process.exit(1);
}

function next(cur, kind) {
  if (/^\d+\.\d+\.\d+$/.test(kind)) return kind;
  const [a, b, c] = cur.split('.').map(Number);
  if (kind === 'major') return `${a + 1}.0.0`;
  if (kind === 'minor') return `${a}.${b + 1}.0`;
  if (kind === 'patch') return `${a}.${b}.${c + 1}`;
  throw new Error(`不认识的版本参数：${kind}`);
}

const after = next(before, target);
const afterCode = codeIdx >= 0 ? Number(args[codeIdx + 1]) : beforeCode + 1;
if (!Number.isInteger(afterCode) || afterCode <= beforeCode) {
  console.error(`✗ versionCode 必须比 ${beforeCode} 大`);
  process.exit(1);
}

// 1) app.json
pkg.expo.version = after;
pkg.expo.android.versionCode = afterCode;
// iOS 的 buildNumber 每次上传 TestFlight 都得比上一版大（同一 version 下也要求递增），
// 以前是手动改，忘了就会在 altool 上传时被拒。
const rawIosBuild = Number(pkg.expo.ios?.buildNumber ?? 0);
if (!Number.isInteger(rawIosBuild) || rawIosBuild < 0) {
  console.error(`✗ app.json 里 expo.ios.buildNumber 不是有效非负整数：${String(pkg.expo.ios?.buildNumber)}`);
  process.exit(1);
}
const iosBuild = rawIosBuild;
pkg.expo.ios = { ...(pkg.expo.ios ?? {}), buildNumber: String(iosBuild + 1) };
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');

// 2) package.json
const npmPkgPath = join(root, 'package.json');
const npmPkg = JSON.parse(readFileSync(npmPkgPath, 'utf8'));
npmPkg.version = after;
writeFileSync(npmPkgPath, JSON.stringify(npmPkg, null, 2) + '\n');

// 3) lib/version.ts
const verPath = join(root, 'lib', 'version.ts');
let ver = readFileSync(verPath, 'utf8');
ver = ver.replace(/export const APP_VERSION = '[^']*';/, `export const APP_VERSION = '${after}';`);
ver = ver.replace(/export const APP_BUILD = \d+;/, `export const APP_BUILD = ${afterCode};`);
writeFileSync(verPath, ver);

// 4) 站点里「当前版本」的字样（历史更新记录里出现过的旧版本号不动）
const siteFiles = ['site/index.html', 'site/download.html'];
let touched = 0;
for (const rel of siteFiles) {
  const p = join(root, rel);
  let html;
  try {
    html = readFileSync(p, 'utf8');
  } catch {
    continue;
  }
  // 整块跳过包含 ver-col 或 <td>v 的历史记录行（兼容多行 <tr>...</tr>）
  const trHistoryRanges = [];
  for (const m of html.matchAll(/<tr\b[\s\S]*?<\/tr>/gi)) {
    if (/<td[^>]*>\s*v\d|class="[^"]*ver-col[^"]*"/.test(m[0])) {
      trHistoryRanges.push([m.index ?? 0, (m.index ?? 0) + m[0].length]);
    }
  }
  const replaceCurrent = (text) =>
    text
      .replace(new RegExp(`v${before.replace(/\./g, '\\.')}(?![0-9])`, 'g'), `v${after}`)
      .replace(/"softwareVersion":\s*"[^"]*"/, `"softwareVersion": "${after}"`)
      .replace(/(id="verify-version">[^<]*)\(\d+\)/, `$1(${afterCode})`);
  let cursor = 0;
  let built = '';
  for (const [start, end] of trHistoryRanges) {
    built += replaceCurrent(html.slice(cursor, start));
    built += html.slice(start, end);
    cursor = end;
  }
  built += replaceCurrent(html.slice(cursor));
  if (built !== html) {
    writeFileSync(p, built);
    touched += 1;
  }
}

console.log(`✓ 版本：${before} (${beforeCode}) → ${after} (${afterCode})`);
console.log(`  app.json、package.json、lib/version.ts${touched ? `、${touched} 个站点页` : ''} 已更新`);
console.log('');
console.log('下一步：');
console.log(`  1. 手动补写 lib/changelog.ts 的 '${after}' 更新说明，并核对 git diff site/download.html`);
console.log(`  2. 改 site/download.html 的「更新记录」，加一条 v${after}`);
console.log('  3. bash scripts/build-apk-local.sh --arm64        # Android APK（完后同步官网体积文案）');
console.log(`  4. node scripts/gen-version-json.mjs sicau-pocket.apk --notes /tmp/notes.txt --min ${beforeCode}`);
console.log(`  5. bash scripts/ios-release.sh --upload           # iOS TestFlight（buildNumber → ${iosBuild + 1}）`);
