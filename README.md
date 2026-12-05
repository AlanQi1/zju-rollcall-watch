# 签到雷达（Rollcall Radar）

基于 Electron 的跨平台独立桌面应用（**Windows + macOS**）：实时监听「学在浙大」当前进行中的课堂点名，支持系统托盘 / 顶部菜单栏常驻、圆角玻璃置顶弹窗提醒，以及可配置的雷达点名自动签到。

> 本项目完全开源、零后端服务器，所有网络请求仅直连 `*.zju.edu.cn`，账号与密码仅保存在本机 `accounts.env` 文件中。

## 主要功能

- **开箱即用（Windows / macOS）**：
  - **Windows**：单文件便携 `.exe`，双击即可运行，无需安装 Node.js 或解压零散目录。
  - **macOS**：原生 `.dmg` 安装包（分别提供 Apple Silicon M 系列 `arm64` 与 Intel `x64`），拖入「应用程序」即用，适配原生红黄绿三键、标准 `Cmd+C/V/Q` 快捷键与全屏空间悬浮提醒。
- **程序内账号管理（本地 `.env` 存储）**：
  - 首页与「账号」页面均提供 **添加账号** 入口，支持多账号添加、编辑、启停与删除。
  - 账号与密码统一以标准 `.env` 格式保存在本地 `accounts.env` 文件中（程序内置 **打开 `accounts.env`** 与 **打开配置目录** 按钮）。
  - 界面与日志对学号自动脱敏，密码永不写入日志。
- **实时监听与后台常驻**：
  - 默认每 30 秒查询一次（可选 15 秒 / 30 秒 / 60 秒 / 2 分钟），关闭主窗口后自动收起到系统托盘（Windows）或顶部菜单栏（macOS）继续后台运行。
  - 支持开机自动启动，电脑休眠唤醒后自动补查。
  - 自动配置 `NO_PROXY`，避免本地代理工具干扰校园网直连。
- **玻璃置顶提醒**：
  - 发现新签到时弹出置顶玻璃卡片（Windows 位于右下角，macOS 位于右上角且支持在全屏应用上方显示），不抢占当前输入焦点；支持提示音与自定义停留时间（鼠标悬停暂停倒计时）。
  - 内置「测试提醒」按钮，明确标注非真实签到，用于验证弹窗与声音效果。
- **可选雷达自动签到（默认关闭）**：
  - 默认仅提醒，不自动代签；可在「偏好设置 → 自动签到（雷达点名）」中按需开启。
  - **延迟提交（默认 5 秒，可配 0–60 秒）**：检测到雷达点名后先按正常时间立即弹出签到提醒，等待设定秒数并先回读确认尚未手动签到或结束，再自动提交；成功后另发绿色「自动签到成功」卡片。
  - 内置 12 个浙大常用教学楼点位（WGS84），支持自定义 `经度,纬度`，并支持按账号单独指定点位或单独退出自动签到。
  - 严格状态确认：只有平台明确返回已签到或回读确认已签才标记成功，结果支持跨重启去重。

## 快速开始

前往 [GitHub Releases](https://github.com/AlanQi1/zju-rollcall-watch/releases) 下载对应系统的最新版本：

### macOS 安装指南（M1/M2/M3/M4 与 Intel）

1. 按电脑芯片下载对应 `.dmg` 安装包：
   - **Apple Silicon（M1 / M2 / M3 / M4）**：`RollcallRadar-2.4.0-macOS-arm64.dmg`
   - **Intel 芯片**：`RollcallRadar-2.4.0-macOS-x64.dmg`
2. 双击打开 `.dmg`，将 **RollcallRadar** 拖入 **Applications（应用程序）** 文件夹。
3. **首次打开放行**：由于开源项目未购买苹果年度开发者签名，首次启动可能提示「已损坏，无法打开」或「无法验证开发者」。打开系统「终端」运行一次以下命令即可：
   ```bash
   xattr -cr /Applications/RollcallRadar.app
   ```
4. 打开应用，点击首页 **「添加账号」** 录入浙大学号与 ZJUAM 密码，凭据将自动保存到本机 `~/Library/Application Support/ZjuRollcallWatch/accounts.env` 并开始监听。

### Windows 使用指南（Windows 10/11 64 位）

1. 下载单文件便携程序 `RollcallRadar-2.4.0-Windows-x64.exe`。
2. 双击运行（如触发 Windows SmartScreen 提示，点击 **「更多信息 → 仍要运行」**）。
3. 点击首页或「账号管理」页的 **「添加账号」** 保存学号密码，凭据自动写入 `%APPDATA%\ZjuRollcallWatch\accounts.env`。

> 若需要手动指定 `.env` 文件，也可以直接将 `accounts.env` 或 `.env` 放在便携 `.exe` 同级目录，或通过环境变量 `ROLLCALL_ENV_FILE` 指定路径。格式参考 [.env.example](.env.example)。

### 从源码运行与本地打包

环境要求：Node.js 20+（推荐 22/24），支持 Windows 10/11 与 macOS 12+。

```bash
# 1. 安装依赖
npm install

# 2. 启动桌面应用（开发模式，数据保存在项目 data/ 目录，已加入 .gitignore）
npm start

# 3. 运行单元测试（114 项，纯本地模拟，不请求学校接口）
npm test

# 4. 运行桌面端到端自测（独立临时目录 + 模拟客户端）
npm run test:desktop

# 5. 打包当前平台安装包
npm run build       # Windows 单文件便携 .exe
npm run build:mac   # macOS arm64 + x64 .dmg（需在 macOS 上执行）

# 6. 验证打包产物并运行隐私审计
npm run test:exe    # Windows 单文件 .exe 端到端验证
npm run test:mac    # macOS .dmg 挂载并端到端验证
npm run audit:release
```

> 仓库已配置 [GitHub Actions 发布工作流](.github/workflows/release.yml)：推送 `v*` 标签或手动触发 workflow，即会自动在 `windows-latest` 与 `macos-latest` 上完成全量测试、打包、真机端到端验证与 GitHub Release 发布。

## 本地配置与环境变量

| 配置文件 | 说明 |
| --- | --- |
| `accounts.env` | 本地账号凭据（标准 `.env` 格式），由程序内「添加/编辑/删除账号」自动维护 |
| `config.json` | 监听间隔、弹窗、提示音、自动签到开关与全局默认点位 |
| `auto-sign.json` | 自动签到记录与去重状态（不含密码与完整学号） |
| `reminded.json` | 普通弹窗提醒去重记录 |

支持的环境变量字段（详见 [.env.example](.env.example)）：

```env
ZJU_USER=你的学号
ZJU_PASSWORD=你的密码
ZJU_LABEL=主账号
ZJU_LOCATION=东一教学楼
ZJU_ENABLED=true
ZJU_AUTO_ANSWER=true
```

多账号可使用 `_2`、`_3` 等数字后缀（如 `ZJU_USER_2`、`ZJU_PASSWORD_2`）。

## 隐私与安全说明

- **本地存储**：账号密码仅保存在本机 `accounts.env` 中（权限 `0600`）；`.gitignore` 已默认忽略 `.env`、`accounts.env`、`data/`、`release/` 等所有本地文件，防止开源提交时误传敏感信息。
- **网络白名单**：HTTP 客户端强制校验目标主机必须为 `*.zju.edu.cn`，拒绝任何非浙大域名请求与跨站跳转。
- **内存会话**：登录后的会话 Cookie 仅保存在进程内存中，不落盘、不输出日志。
- **开源构建白名单**：`package.json` 中的 `build.files` 严格按白名单打包应用源码，确保生成的安装包不包含任何本地配置、日志或凭据。

## 致谢

本项目的部分关键思路与点位数据参考自以下开源项目，特此致谢：

- **[ZJU-live-better](https://github.com/5dbwat4/ZJU-live-better)**（`GPL-3.0-only`）— 雷达点名内置的 12 个教学楼信标点位（`src/locations.js`）与基于距离回读的三点定位反推思路（`src/trilateration.js`）源自该项目。
- **[login-zju](https://github.com/5dbwat4/login-zju)** — ZJUAM 统一身份认证（CAS）登录流程与 RSA 公钥加密细节的参考实现。

## 开源协议与免责声明

本项目采用 **[GNU General Public License v3.0 (GPL-3.0-only)](LICENSE)** 开源协议，Copyright (C) 2026 AlanQi1。

因本项目的雷达点位数据与定位算法衍生自以 GPL-3.0 协议发布的 [ZJU-live-better](https://github.com/5dbwat4/ZJU-live-better)，遵循该协议的传染性（Copyleft）要求，本项目同样以 `GPL-3.0-only` 发布。任何修改与再分发（包括二进制可执行文件分发）均须遵循 GPL-3.0 条款、保留原版权与许可声明并提供对应源代码。

本项目仅供学习交流与课堂签到提醒辅助使用，请勿用于任何商业用途；自动签到功能默认关闭，使用前请自行了解并遵守学校及课程相关规定，因使用本项目产生的一切后果由使用者自行承担。
