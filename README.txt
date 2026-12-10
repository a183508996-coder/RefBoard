RefBoard 0.3.7：文件夹名称/图标适配缩放、收起不加载素材、文字字号与颜色样式栏。详见 CHANGES-0.3.7.txt。

RefBoard 0.3.6：支持网页图片直接拖到画布/文件夹，自动保存为本地素材。详见 CHANGES-0.3.6.txt 和 docs/WEB-DROP.md。

RefBoard 0.3.5：新增 PureRef 2.0/2.1 .pur 导入。保留原文件，导入后保存为 .refboard。详见 CHANGES-0.3.5.txt 与 docs/PUR-IMPORT.md。

RefBoard 0.3.4：Ctrl+V 粘贴截图/剪贴板图片，支持右键入口。输入框正常粘贴文字。已包含于 0.3.6 正式版。

RefBoard 0.3.3：I 吸色并复制 RGB；H 居中图片/视频；全景视频空格播放暂停。详见 CHANGES-0.3.3.txt。

RefBoard 0.3.2：修复全景视频暂停跳转后画面不刷新。详见 CHANGES-0.3.2.txt。

RefBoard 0.3.1：修复工程打开和全景进度拖动；Ctrl+N 新建画布。详见 CHANGES-0.3.1.txt。

RefBoard 0.3.0：全景视频、INSV 双镜头查看与高清抓帧。详见 CHANGES-0.3.0.txt。

RefBoard 0.2.3：圆角白头鹰图标；排布面板点击其他素材和标记锚点时保持显示。快捷键保持原样。

RefBoard 0.2.2：白头鹰图标与设置底部反馈邮箱。详见 CHANGES-0.2.2.txt。

RefBoard 0.2.1：应用全屏、设置与可编辑快捷键。详见 CHANGES-0.2.1.txt 和 快捷键说明.txt。

RefBoard 0.2.0：新增标签分组与锚点排布，详细修复/使用方法见 CHANGES-0.2.0.txt。

RefBoard 源码说明
=================

一个看图 / 看视频的参考板（Electron 实现）。

运行
----
1. 安装 Node.js 24 以上
2. 在源码目录执行：npm ci
3. 启动：npm start

打包
----
node pack.js
生成 dist/RefBoard/RefBoard.exe（绿色免安装，整个文件夹可以随意拷贝）。

代码结构
--------
main.js              主进程：窗口、IPC、HEIC 解码、Windows OCR 调用、工程读写
preload.js           预加载脚本：向页面暴露 window.api
ocr.ps1              调用 Windows.Media.Ocr 识别文字（离线，支持中文）
renderer/index.html  界面结构
renderer/app.js      画布逻辑：素材、文件夹、笔迹、文字、框选取字、排盘
renderer/pano.js     WebGL 全景查看器 + 分块超采样截图
renderer/fullview.js 空格全屏看图
renderer/style.css   样式

依赖
----
electron      开发时运行容器（不打包进 app 目录，运行用的是官方运行时）
heic-decode   HEIC/HEIF 解码（libheif 的 WASM 版，纯离线）

注意
----
如果从某些开发者终端启动出现“一闪就退”，多半是环境里设了
ELECTRON_RUN_AS_NODE（Electron 会被当成 Node 跑）。清掉它再启动，
或者直接用目录里的 start.bat。

快捷键
------
滚轮 缩放        中键 平移          右键拖动 移动窗口
T 打字           B 画笔             O 框选取字
Ctrl+G 文件夹    G 排布             F 适应窗口
空格 全屏看图 / 视频播放暂停        ← → 逐帧
双击 图片 全景查看                  Ctrl+S 保存工程
