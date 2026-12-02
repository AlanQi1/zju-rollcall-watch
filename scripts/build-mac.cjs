// 在 macOS 环境下构建 Apple Silicon (arm64) 与 Intel (x64) 安装镜像 .dmg（仅打包白名单源码，不含任何隐私数据）。
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

if (process.platform !== 'darwin') {
  console.error('打包 macOS .dmg 需要在 macOS 环境下运行（可使用 GitHub Actions macos-latest 自动构建）。');
  process.exit(1);
}

const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const pngIcon = path.join(root, 'build', 'icon.png');
if (!fs.existsSync(pngIcon)) {
  execFileSync(process.execPath, [path.join(__dirname, 'generate-icon.mjs')], { cwd: root, stdio: 'inherit' });
}

const builderCli = path.join(root, 'node_modules', 'electron-builder', 'cli.js');
if (!fs.existsSync(builderCli)) {
  console.error('未安装 electron-builder，请先运行 npm install');
  process.exit(1);
}

const requestedArchs = process.argv.slice(2).filter((a) => a === '--arm64' || a === '--x64');
const archFlags = requestedArchs.length ? requestedArchs : ['--arm64', '--x64'];

const env = { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' };
delete env.ELECTRON_RUN_AS_NODE;

execFileSync(process.execPath, [builderCli, '--mac', 'dmg', ...archFlags, '--publish', 'never'], {
  cwd: root,
  env,
  stdio: 'inherit',
});

const releaseDir = path.join(root, 'release');
const expectedDmgs = archFlags.map((f) => `RollcallRadar-${pkg.version}-macOS-${f.slice(2)}.dmg`);

// 清理中间解压目录和 blockmap/yml，保留最终分发产物（.dmg / .exe）。
for (const entry of fs.readdirSync(releaseDir)) {
  if (!/\.(dmg|exe)$/i.test(entry)) {
    fs.rmSync(path.join(releaseDir, entry), { recursive: true, force: true });
  }
}

for (const name of expectedDmgs) {
  const full = path.join(releaseDir, name);
  if (!fs.existsSync(full)) {
    console.error('打包失败：未找到输出文件 ' + full);
    process.exit(1);
  }
  const sizeMB = (fs.statSync(full).size / (1024 * 1024)).toFixed(2);
  console.log(`macOS DMG ready: ${full} (${sizeMB} MB)`);
}
