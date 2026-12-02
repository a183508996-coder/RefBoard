# 第三方依赖说明

PureRef 2.x 文件格式的互操作实现参考 LazyRef（MIT）的公开格式文档。该项目的完整致谢和许可保留在 `assets/licenses/LazyRef-MIT.txt`。RefBoard 的只读解析器为独立实现。

RefBoard 的程序包包含 Electron/Chromium 运行时及 HEIC/HEIF 解码依赖。第三方组件不因本项目的 MIT 声明而改变其许可。

- Electron：运行时目录的 `LICENSE`。
- Chromium 及其第三方组件：运行时目录的 `LICENSES.chromium.html`。
- `heic-decode`、`libheif-js` 与其 WASM 组件：保留 `resources/app/node_modules/` 内各包提供的 LICENSE 文件。
- 单文件 EXE 使用发行打包器封装这些已有文件；运行后会释放所需的运行文件。源码仓库不提交第三方运行时二进制。

运行时与解码库均来自原应用已带的依赖或 `package-lock.json` 指定的软件包。构建时须继续保留这些第三方许可；任何分发仍应遵守各组件原许可。
