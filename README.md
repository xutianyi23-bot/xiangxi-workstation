<p align="center"><img src="web/xiangxi.svg" width="84" alt="相析"></p>

# 相析 · Xiangxi

相析为生物、化学、环境和材料方向的研究者提供两款桌面应用。可以从一篇文献开始规划实验，也可以直接带着数据表和手稿进入论文工作站。

## 下载安装

| 应用 | macOS 13+ · Apple 芯片和 Intel | Windows 10 / 11 · x64 |
| --- | --- | --- |
| **相析 1.0.9** | [下载 DMG](https://github.com/xutianyi23-bot/xiangxi-workstation/releases/download/v1.0.9/Xiangxi-1.0.9-macOS-universal.dmg) | [下载 EXE](https://github.com/xutianyi23-bot/xiangxi-workstation/releases/download/v1.0.9/Xiangxi-1.0.9-Windows-x64.exe) |
| **相析 · 论文工作站 0.2.3** | [下载 DMG](https://github.com/xutianyi23-bot/xiangxi-workstation/releases/download/v1.0.9/Xiangxi-Paper-Station-0.2.3-macOS-universal.dmg) | [下载 EXE](https://github.com/xutianyi23-bot/xiangxi-workstation/releases/download/v1.0.9/Xiangxi-Paper-Station-0.2.3-Windows-x64.exe) |

[校验文件 SHA-256](https://github.com/xutianyi23-bot/xiangxi-workstation/releases/download/v1.0.9/SHA256SUMS.txt) · [macOS 对应源码](https://github.com/xutianyi23-bot/xiangxi-workstation/tree/macos-1.0.9-paper-0.2.3) · [Windows 对应源码](https://github.com/xutianyi23-bot/xiangxi-workstation/tree/v1.0.9)

- **macOS** 打开 DMG，将应用拖入「应用程序」。应用采用本地临时签名，未经 Developer ID 签名和 Apple 公证。
- **Windows** 下载 EXE 后直接运行。需要 .NET Framework 4.8 和 [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。EXE 未做代码签名。
- **升级前** 请先用旧版备份工作区和外链原件。两款应用各自保存数据，可以只安装其中一款。

## 先用哪一款

### 相析 · 从课题到组会

在「我的课题」旁点「＋ 添加」，为同一个研究问题建立多个实验体系。把参考文献、实验方案、对照组和测量结果归到对应体系，再用日历安排下一次实验。准备组会时，可以把阶段结果整理成 PPTX 汇报。

已有一批资料时，可从文件夹或 ZIP 导入。先检查分类结果，再确认归档。导入过程中可以暂停，下次打开时继续。

### 论文工作站 · 从数据到改稿

1. 按刊名或 ISSN 查找目标期刊，从 Crossref 和 Europe PMC 检索题录，导入有权使用的样刊。
2. 导入 CSV、TSV 或 XLSX，按列和分组复算数值。已有手稿时也可以直接从 DOCX 开始。
3. 在「稿件筛查」中选出要处理的问题，逐条确认数值、图表和结论修改。每次修订另存版本，方便回看原稿。

## 数据和模型

工作区保存在本机。可选模型接口包括 Chat Completions、Responses、Anthropic Messages 和本机 Codex CLI。调用在线服务会向所选服务商发送本次任务所需的材料，可能产生费用。请先确认保密要求和数据授权，并自行核对引用、数值及模型生成的结论。

文献全文访问取决于开放许可和个人或机构授权。邮箱、机构登录和模型密钥由使用者自行配置。提交问题时请使用虚构样例，避免附上未发表的论文、个人邮箱、工作区备份或密钥。

## 开发与反馈

| 环境 | 在仓库根目录运行 | 详细说明 |
| --- | --- | --- |
| macOS | `bash scripts/build.sh` 和 `bash scripts/build_paper_station.sh` | [双架构构建、测试与 DMG 打包](MACOS.md) |
| Windows | `python scripts/build_windows.py` | [组件校验、构建与实机自测](WINDOWS.md) |

原生实现位于 `macos/` 和 `windows/`，共用界面位于 `web/`，论文工作站位于 `paper-station/`。测试在 `tests/` 中。

欢迎通过 [Issues](https://github.com/xutianyi23-bot/xiangxi-workstation/issues) 提交系统版本、应用版本、复现步骤和预期结果。修改共用界面时，请同时检查两个应用。

## 许可

© 2026 徐天翼（笔名：鸡腿堡）。项目源码采用 [GPL-3.0-only](LICENSE.md)。第三方组件保留各自的许可，详见 [Windows 组件说明](windows/licenses/组件说明.txt)。
