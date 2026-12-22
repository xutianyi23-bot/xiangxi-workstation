# 相析 macOS 构建与验证

本目录包含两个独立应用。相析主工作站管理课题、文献、日历、实验和汇报。相析-论文工作站用于整理期刊样本、复算数据、生成稿件、筛查问题和逐条确认 Word 修改。两个应用共用原生文件处理与部分界面代码，构建时请保留整个目录。

## 准备环境

使用 Mac、Xcode 命令行工具、macOS SDK 和 Bash。运行测试还需带有桌面登录会话的 macOS、Node.js 22 或更高版本和 Python 3.9 或更高版本。DMG 打包工具单独安装到项目下的 `build/`，不会加入应用。所有命令从本目录运行。

## 测试

```bash
bash scripts/test.sh
```

测试使用模拟课题、合成 PDF、临时 DOCX 和本地表格。WebKit 使用隔离数据存储和临时工作区，测试结束后删除测试数据。真实文件读写经过应用的 Swift 处理代码。网络模型使用预设回复，模拟邮件使用本地收件样本。测试不会要求账户登录、读取个人资料或写入正式工作区。

在已安装 Rosetta 的 Apple 芯片 Mac 上，可单独运行 Intel 测试。

```bash
TEST_ARCH=x86_64 bash scripts/test.sh
```

## 构建通用应用

```bash
bash scripts/build.sh
bash scripts/build_paper_station.sh
```

- 主应用生成在 `build/<版本>/相析.app`。
- 论文应用生成在 `build/paper-station/<版本>/相析-论文工作站.app`。
- 两个脚本也会生成 ZIP 并校验。均使用本地临时签名，没有开发者证书签名和 Apple 公证。

## 制作 DMG

先运行上方两个构建脚本。首次安装工具需要访问 Python 软件包源。

```bash
python3 -m pip install --target build/dmg-tools -r scripts/requirements-dmg.txt
PYTHONPATH="$PWD/build/dmg-tools" python3 -B scripts/build_dmg.py
```

生成的镜像位于 `build/macOS/`。脚本会验证镜像、只读挂载，检查拖拽目标、Finder 图标位置和两种处理器架构，再把应用复制到临时目录，复核代码签名和每个文件的内容。整个过程不会把应用写入本机的“应用程序”目录。

## 主要目录

| 路径 | 作用 |
| --- | --- |
| `macos/` | Swift、Objective-C、原生文件处理、资源和主应用信息 |
| `web/` | 主应用界面、公共组件、图表与数据处理 |
| `paper-station/` | 论文工作站的界面、协作与稿件审核流程 |
| `scripts/` | 资源组装、双架构构建、DMG 制作与测试入口 |
| `tests/` | 脚本测试、原生文件测试和 WebKit 交互回归 |

## 运行时说明

系统最低版本为 macOS 13。主工作站的自定义汇报模板、邮件读取等辅助功能需要可用的 Python 3。在线模型、论文提供商、邮件、语音和本地 Codex 需要各自的配置或授权。两款应用使用独立的数据目录。论文工作站首次启动会读取主应用已配置的服务商信息。

## 许可

© 2026 徐天翼（笔名：鸡腿堡）。本项目按 GNU GPL 第 3 版（GPL-3.0-only）发布，详见 [LICENSE.md](LICENSE.md)。分发修改版时，须按同一许可证提供相应源码并保留相关声明。
