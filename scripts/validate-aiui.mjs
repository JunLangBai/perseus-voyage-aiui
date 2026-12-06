import { spawnSync } from 'node:child_process';
import {
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
} from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const root = path.resolve(import.meta.dirname, '..');
const requiredFiles = [
  'AGENTS.md',
  'app.json',
  'app.js',
  'package.json',
  'pages/index/index.ink',
  'styles/app.css',
  'interaction/gaze.js',
  'interaction/bridge-spatial.js',
  'interaction/bridge-console.js',
  'interaction/starfield.js',
  'interaction/temple.js',
  'interaction/spatial-controller.js',
  'interaction/cutscene-renderer.js',
  'interaction/voice-tts.js',
  'interaction/voice-commands.js',
  'ui/gaze-layout.js',
  'ui/view-model.js',
  'ui/focus-targets.js',
  'assets/hud/cockpit-frame.png',
  'assets/hud/starfield-disc-inner.png',
  'assets/hud/starfield-disc-outer.png',
  'assets/icons/iso-population.png',
  'assets/icons/iso-energy.png',
  'assets/icons/iso-alloy.png',
  'assets/icons/iso-ships.png',
  'assets/icons/iso-mail.png',
  'assets/icons/iso-star.png',
  'assets/icons/iso-planet-owned.png',
  'assets/icons/iso-planet-unowned.png',
  'assets/icons/iso-planet-ring.png',
  'assets/icons/iso-planet-prism.png',
  'assets/tutorial/slide-01.png',
  'assets/tutorial/slide-02.png',
  'assets/tutorial/slide-03.png',
  'assets/tutorial/slide-04.png',
  'assets/tutorial/slide-05.png',
  'assets/tutorial/slide-06.png',
  'assets/tutorial/slide-07.png',
];
const allowedTags = new Set([
  'page',
  'view',
  'text',
  'button',
  'scroll-view',
  'canvas',
  'image',
]);
const failures = [];

function fail(message) {
  failures.push(message);
}

function assertFile(relativePath) {
  const absolutePath = path.join(root, relativePath);
  if (!existsSync(absolutePath)) fail(`missing file: ${relativePath}`);
  return absolutePath;
}

function checkJavaScript(relativePath) {
  const absolutePath = assertFile(relativePath);
  if (!existsSync(absolutePath)) return;
  const result = spawnSync(process.execPath, ['--check', absolutePath], {
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    fail(`JavaScript syntax error in ${relativePath}\n${result.stderr || result.stdout}`);
  }
}

requiredFiles.forEach(assertFile);

let appConfig = null;
try {
  appConfig = JSON.parse(readFileSync(path.join(root, 'app.json'), 'utf8'));
} catch (error) {
  fail(`app.json is invalid: ${error.message}`);
}

for (const route of appConfig?.pages || []) {
  const inkPath = path.join(root, `${route}.ink`);
  const multiFilePaths = ['json', 'wxml', 'wxss', 'js']
    .map((extension) => path.join(root, `${route}.${extension}`));
  const hasInk = existsSync(inkPath);
  const hasAllMultiFiles = multiFilePaths.every((filePath) => existsSync(filePath));
  if (hasInk === hasAllMultiFiles) {
    fail(`Page ${route} must resolve to exactly one source form`);
  }
}

const inkRelativePath = 'pages/index/index.ink';
const inkPath = path.join(root, inkRelativePath);
const ink = readFileSync(inkPath, 'utf8');
const defMatch = ink.match(/<script def>\s*([\s\S]*?)\s*<\/script>/);
const setupMatch = ink.match(/<script setup>\s*([\s\S]*?)\s*<\/script>/);
const pageMatch = ink.match(/<page>([\s\S]*?)<\/page>/);
const styleMatch = ink.match(/<style>\s*([\s\S]*?)\s*<\/style>/);

if (!defMatch) fail('missing <script def>');
if (!setupMatch) fail('missing <script setup>');
if (!pageMatch) fail('missing <page> root');
if (!styleMatch) fail('missing <style>');
if ((ink.match(/<page>/g) || []).length !== 1) fail('expected exactly one <page> root');
if ((ink.match(/<widget>/g) || []).length !== 0) fail('Page file must not contain <widget>');

if (defMatch) {
  try {
    const defConfig = JSON.parse(defMatch[1]);
    if (defConfig.target !== '_blank') {
      fail('<script def> must declare "target": "_blank" for full-screen Rokid Glasses re-entry');
    }
    if (!defConfig.schema || defConfig.schema.data?.type !== 'object') {
      fail('<script def> must declare a valid schema.data object for AIX tool metadata');
    }
  } catch (error) {
    fail(`<script def> is invalid JSON: ${error.message}`);
  }
}

if (setupMatch) {
  const syntax = spawnSync(
    process.execPath,
    ['--check', '--input-type=module'],
    { input: setupMatch[1], encoding: 'utf8' },
  );
  if (syntax.status !== 0) {
    fail(`<script setup> syntax error\n${syntax.stderr || syntax.stdout}`);
  }

  const importPattern = /from\s+['"]([^'"]+)['"]/g;
  for (const match of setupMatch[1].matchAll(importPattern)) {
    const importPath = match[1];
    if (!importPath.startsWith('.')) continue;
    const resolved = path.resolve(path.dirname(inkPath), importPath);
    if (!existsSync(resolved)) fail(`unresolved import: ${importPath}`);
  }

  if (!/import\s+wx\s+from\s+['"]wx['"]/.test(setupMatch[1])) {
    fail('Page <script setup> must import default wx for createCanvasContext');
  }

  const onLoadRaw = setupMatch[1].match(/onLoad\(\)\s*\{([\s\S]*?)\n  \},/)?.[1] || '';
  const onLoadBody = onLoadRaw.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  if (/enableWorldAwareness\s*\(/.test(onLoadBody)) {
    fail('onLoad must not call enableWorldAwareness() unconditionally; defer to GazeAimController tier-2 fallback');
  }
}

if (pageMatch) {
  const tags = new Set(
    [...pageMatch[1].matchAll(/<([a-z][a-z0-9-]*)\b/g)].map((match) => match[1]),
  );
  for (const tag of tags) {
    if (!allowedTags.has(tag)) fail(`unsupported or undeclared component tag: <${tag}>`);
  }

  const handlerPattern = /\b(?:bind|catch)[a-z]+="([A-Za-z_$][\w$]*)"/g;
  for (const match of pageMatch[1].matchAll(handlerPattern)) {
    const handler = match[1];
    const declaration = new RegExp(`\\n  ${handler}\\s*\\(`);
    if (!declaration.test(setupMatch?.[1] || '')) {
      fail(`template handler is missing from the Page object: ${handler}`);
    }
  }
}

if (styleMatch) {
  const importPattern = /@import\s+["']([^"']+)["']/g;
  for (const match of styleMatch[1].matchAll(importPattern)) {
    const importPath = match[1];
    const resolved = importPath.startsWith('/')
      ? path.resolve(root, `.${importPath}`)
      : path.resolve(path.dirname(inkPath), importPath);
    if (!existsSync(resolved)) fail(`unresolved style import: ${match[1]}`);
  }
}

const appStyles = readFileSync(path.join(root, 'styles', 'app.css'), 'utf8');
const appShellRule = appStyles.match(/\.app-shell\s*\{([\s\S]*?)\}/)?.[1] || '';
if (/width:\s*480px/.test(appShellRule) || /height:\s*352px/.test(appShellRule)) {
  fail('app-shell must use the device viewport instead of fixed 480x352 dimensions');
}
if (/animation(?:-iteration-count)?\s*:[^;]*\binfinite\b/.test(appStyles)) {
  fail('continuous infinite CSS animations should be avoided on Rokid Glasses');
}
if (/\bperspective\s*:|translate3d|rotate3d|rotateX|rotateY/.test(appStyles)) {
  fail('unsupported 3D CSS / perspective found in styles/app.css');
}
if (/\bbox-shadow\s*:/.test(appStyles)) {
  fail('box-shadow blur found in styles/app.css; avoid expensive shadow fills on Rokid Glasses');
}
if (!/\.starfield-track\s*\{[\s\S]*?transition:\s*transform/.test(appStyles)) {
  fail('starfield-track must define a smooth horizontal transform transition');
}
if (!/class="app-shell app-viewport-fill\b/.test(ink) || !/style="width:\s*480px;\s*height:\s*352px;\{\{shellViewportStyle\}\}"/.test(ink)) {
  fail('root <view> must keep static 480x352 AIX layout hint alongside app-viewport-fill responsive sizing');
}
if (!/\.app-viewport-fill\s*\{[\s\S]*?width:\s*100vw\s*!important;[\s\S]*?height:\s*100vh\s*!important;/.test(appStyles)) {
  fail('styles/app.css must define .app-viewport-fill with 100vw/100vh !important');
}
if (!/<scroll-view[^>]+class="viewport"/.test(ink)) {
  fail('the main viewport must use scroll-view for smaller device surfaces');
}
if (!/<canvas[^>]+id="gazeCanvas"/.test(ink)) {
  fail('Page must render the full-screen gazeCanvas overlay for gaze reticle drawing');
}
if (!/<canvas[^>]+id="bridgeConsoleCanvas"/.test(ink)) {
  fail('Page must render the pseudo-3D bridgeConsoleCanvas for the 3-panel spatial console');
}
if (!/onKeyDown\(event\)/.test(setupMatch?.[1] || '') || !/onKeyUp\(event\)/.test(setupMatch?.[1] || '')) {
  fail('Page must implement onKeyDown and onKeyUp for Rokid temple signals');
}
for (const handler of [
  'scheduleSingleTap',
  'applyTempleIntent',
  'toggleControlMode',
  'selectControlMode',
  'selectStarfieldSector',
  'goBridgeConsole',
  'expandBridgeZone',
  'handleConsoleFocusChange',
  'handleConsoleConfirm',
  'handleGazeFocusChange',
  'handleGazeConfirm',
  'openTutorial',
  'nextTutorialSlide',
  'skipTutorial',
  'goVoiceCommands',
  'stepVoiceCommandPage',
]) {
  if (!new RegExp(`\\n  ${handler}\\(`).test(setupMatch?.[1] || '')) {
    fail(`missing handler: ${handler}`);
  }
}

const templeSource = readFileSync(path.join(root, 'interaction', 'temple.js'), 'utf8');
if (!/isDesktopOnlyCode/.test(templeSource)) {
  fail('interaction/temple.js must explicitly reject desktop-only keyboard shortcuts');
}
for (const forbidden of ['KeyN', 'KeyW', 'KeyA', 'KeyS', 'KeyD']) {
  if (templeSource.includes(`'${forbidden}'`)) {
    fail(`desktop keyboard code found in interaction/temple.js: ${forbidden}`);
  }
}
const previewSource = readFileSync(path.join(root, 'preview', 'app.js'), 'utf8');
if (/addEventListener\(['"]key(?:down|up)['"]/.test(previewSource)) {
  fail('desktop keyboard listener found in preview/app.js; use Rokid glasses controls only');
}

if (/\b(?:App|Page|Widget)\s*\(/.test(ink)) {
  fail('legacy registration call found in .ink source');
}
if (/"workers"\s*:/.test(readFileSync(path.join(root, 'app.json'), 'utf8'))) {
  fail('legacy "workers" field found; use "agentWorkers"');
}
if (!Array.isArray(appConfig?.permissions) || !appConfig.permissions.includes('RECORD_AUDIO')) {
  fail('app.json must declare RECORD_AUDIO permission for on-demand SpeechRecognition');
}

function collectJavaScript(directory) {
  return readdirSync(directory)
    .flatMap((name) => {
      if (name.startsWith('.')) return [];
      const absolutePath = path.join(directory, name);
      if (statSync(absolutePath).isDirectory()) {
        if (['node_modules', '.agents', 'output', 'dist'].includes(name)) return [];
        return collectJavaScript(absolutePath);
      }
      return name.endsWith('.js') || name.endsWith('.mjs')
        ? [absolutePath]
        : [];
    });
}

const jsModules = collectJavaScript(root);
jsModules.forEach((filePath) => {
  const relativePath = path.relative(root, filePath).replaceAll('\\', '/');
  checkJavaScript(relativePath);
});

if (failures.length > 0) {
  console.error('AIUI validation failed:');
  failures.forEach((message) => console.error(`- ${message}`));
  process.exitCode = 1;
} else {
  console.log(`AIUI validation passed: ${appConfig.pages.length} Page, ${jsModules.length} JS modules checked.`);
}
