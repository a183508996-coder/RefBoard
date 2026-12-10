# 开发、验证与打包

## 环境

- Windows 10/11 x64。
- Node.js 24+，npm。
- Electron 45.5.0 与 electron-builder 26.18.0，由 lockfile 固定。
- Windows PowerShell 用于生成多尺寸 ICO、写入并验证 EXE 图标资源。

```powershell
npm ci
npm test
npm start
```

## 文件夹绿色版

```powershell
npm run pack
```

产物：`dist/RefBoard/RefBoard.exe`。需要连同该目录的 DLL、resources 和其他文件一起分发。

如果电脑已有本项目绿色运行时，可以复用：

```powershell
$env:REFBOARD_ELECTRON_RUNTIME = 'C:\path\to\RefBoard'
npm run pack
```

打包脚本会检查输出目录边界，复制运行时、应用代码及 HEIC 模块，再嵌入 16/24/32/48/64/128/256 像素图标并验证资源。不会修改输入运行时目录。

## 单文件 EXE

```powershell
npm run dist:exe
```

先构建上述目录，再使用 electron-builder portable 目标封装为 `release/RefBoard-0.3.7-x64.exe`。此文件无需安装；启动时释放运行文件，应用设置仍保存在当前 Windows 用户的应用数据目录。

单文件不是把 Electron 变成原生小程序，文件体积仍包含 Chromium、Electron 和解码依赖。首次解包也会占用临时磁盘空间。

## 检查

- `npm test`：工程校验、几何、保存失败保护、另存为、快捷键/偏好和全景识别的核心测试。
- `tests/renderer-smoke.js`：通过应用已有的 `--script` 诊断入口执行实际 Electron 集成检查。使用 `REFBOARD_TEST_USER_DATA` 指向独立测试目录，避免触碰正式用户偏好。
- 发行 EXE 必须实际启动验证，检查图标、设置反馈、工程/媒体与退出。

`--script`、`--demo`、`--snap`、`--exit-after` 是原应用保留的本地诊断入口；不要使用来源不明的脚本参数。

## 仓库与 Release 分工

- `main`：当前稳定程序源代码与用户文档。
- `develop`：后续开发。
- 不提交 `node_modules/`、`dist/`、`release/`、用户工程、缓存或凭据。
- 大型 EXE/ZIP 作为 GitHub Release 附件，不放进 Git 历史。
- Release 包含单文件 EXE、文件夹 ZIP、SHA256SUMS 与发行说明。

构建使用 `package-lock.json`，依赖版本发生变化时应同时更新锁文件并重新验证。

暂停画面回归：tests/paused-frame-smoke.js 使用 REFBOARD_VIDEO_FIXTURES.first 指定本地有运动画面的全景视频，比较跳转前后实际画布像素，并对照目标帧截图；不能仅检查 currentTime。

RGB 画面验证：隔离用户数据目录后可设置 REFBOARD_RENDER_OFFSCREEN=1，启用 Electron 离屏合成渲染，避免隐藏窗口停止合成导致采样到旧画面。此变量仅供测试，正式运行默认关闭。吸色核心测试为 tests/color-sampler.test.cjs。

剪贴板回归：tests/clipboard-image.test.cjs 验证空内容、持久存储和重复粘贴。tools/clipboard-test-helper.cjs 仅供测试，使用 Electron ClipboardItem 向系统剪贴板写入测试图片，并在内存中保存、重建及恢复原剪贴板，不打包到应用中。

实际剪贴板集成测试：node tests/clipboard-e2e.cjs portable "release/RefBoard-0.3.7-x64.exe"。通过独立测试用户目录和离屏合成启动 EXE，覆盖 Ctrl+V、透明度、文本粘贴、快捷键修改、工程重开及原有 56 项界面检查。结果保存在 work/test-results。测试期间会写入测试剪贴板内容，结束时恢复原剪贴板。

PureRef 导入使用随 Electron 提供的 node:sqlite，无需额外数据库软件。tests/pur-import.test.cjs 验证容器校验、工作线程、取消清理、重复图片、坐标变换、矩形裁剪、分组和纯文本转换。解析器不运行 PureRef。

实际 EXE 验证：`node tests/pur-e2e.cjs portable release/RefBoard-0.3.7-x64.exe C:/path/to/fixture.pur 318 312`。最后两个参数为无警告图片场景夹具的对象数和独立素材数。使用隔离测试目录，核对大场景适应、图片解码、工程重开、原文件保护；并生成裁剪/翻转/旋转/透明度场景做像素检查，覆盖错误文件、取消和原有界面回归。夹具不随源码分发。

网页拖入核心检查：tests/web-image.test.cjs。实际 EXE 检查：node tests/web-drop-e2e.cjs portable release/RefBoard-0.3.7-x64.exe，使用本机 HTTP 夹具和 Chromium 原生拖放事件；覆盖 HTML 外层链接、重定向、图片格式、透明度、虚拟 File、data URI、错误响应、落点/文件夹、本地拖放、画布切换及离线重开。无需访问真实网站，测试结果在 work/test-results。

文件夹与文字集成测试：node tests/folders-text-e2e.cjs portable release/RefBoard-0.3.7-x64.exe C:/path/to/short-video.mp4。使用隔离目录和离屏渲染，监测媒体请求，验证收起零加载、展开/卸载/重载、视频 0 秒恢复、名称/图标缩放、字号/颜色/拖拽、工程重开及原有 56 项界面回归；测试视频不随源码分发。
