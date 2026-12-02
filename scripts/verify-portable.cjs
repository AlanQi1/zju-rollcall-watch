// 验证开发态、Windows 单文件 .exe 或 macOS .dmg 内 .app 的真实 Electron 窗口、IPC、accounts.env 持久化与自动签到模拟链路。
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const development = process.argv.includes('--dev');
const verifyMac = process.argv.includes('--mac') || (!development && process.platform === 'darwin');

let executable;
let mode;
let mountPoint = '';

if (development) {
  mode = 'dev';
  executable = require('electron');
} else if (verifyMac) {
  if (process.platform !== 'darwin') {
    console.error('--mac 验证只能在 macOS 上执行');
    process.exit(1);
  }
  mode = `macos-dmg-${process.arch}`;
  const dmgPath = path.join(root, 'release', `RollcallRadar-${pkg.version}-macOS-${process.arch}.dmg`);
  if (!fs.existsSync(dmgPath)) {
    console.error('macOS DMG not found:', dmgPath);
    process.exit(1);
  }
  mountPoint = fs.mkdtempSync(path.join(os.tmpdir(), 'rollcall-dmg-mount-'));
  execFileSync('hdiutil', ['attach', dmgPath, '-nobrowse', '-readonly', '-mountpoint', mountPoint], { stdio: 'inherit' });
  executable = path.join(mountPoint, 'RollcallRadar.app', 'Contents', 'MacOS', 'RollcallRadar');
} else {
  mode = 'single-exe';
  executable = path.join(root, 'release', `RollcallRadar-${pkg.version}-Windows-x64.exe`);
}

function cleanupMount() {
  if (!mountPoint) return;
  try { execFileSync('hdiutil', ['detach', mountPoint, '-force'], { stdio: 'ignore' }); } catch { /* ignore */ }
  try { fs.rmSync(mountPoint, { recursive: true, force: true }); } catch { /* ignore */ }
  mountPoint = '';
}

if (!fs.existsSync(executable)) {
  console.error('Executable not found:', executable);
  cleanupMount();
  process.exit(1);
}

const output = fs.mkdtempSync(path.join(os.tmpdir(), `rollcall-verify-${mode}-`));
const dataDir = path.join(output, 'data');
const env = { ...process.env, ROLLCALL_TEST_OUTPUT: output, ROLLCALL_DATA_DIR: dataDir };
delete env.ELECTRON_RUN_AS_NODE;

const started = Date.now();
const child = spawn(executable, development ? [root, '--self-test'] : ['--self-test'], {
  env,
  stdio: 'inherit',
});

child.on('error', (error) => {
  console.error(error.message);
  fs.rmSync(output, { recursive: true, force: true });
  cleanupMount();
  process.exitCode = 1;
});

child.on('exit', (code) => {
  try {
    if (code !== 0) throw new Error('App exited with code ' + code);
    const filename = path.join(output, 'report.json');
    if (fs.statSync(filename).mtimeMs < started) throw new Error('No fresh test report generated');
    const report = JSON.parse(fs.readFileSync(filename, 'utf8'));
    console.log(JSON.stringify({
      mode,
      platform: report.platform || process.platform,
      passed: report.passed,
      checks: report.assertions.length,
      failures: report.assertions.filter((a) => !a.pass),
      errors: report.errors,
    }, null, 2));
    process.exitCode = report.passed ? 0 : 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    fs.rmSync(output, { recursive: true, force: true });
    cleanupMount();
  }
});
