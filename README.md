<p align="center"><img src="web/xiangxi.svg" width="84" alt="相析"></p>

<h1 align="center">相析 · Xiangxi</h1>
<p align="center">面向生物、化学、环境与材料研究者的两款开源桌面应用</p>
<p align="center">
  <a href="#下载安装">下载安装</a>　·　
  <a href="#相析">课题管理图解</a>　·　
  <a href="#论文工作站">论文改稿图解</a>　·　
  <a href="#开发与反馈">开发与反馈</a>
</p>

**还在做实验？** 用「相析」整理文献、设计实验、跟踪任务，准备组会汇报。

**已经有数据或手稿？** 直接用「论文工作站」导入表格或 Word，核对稿件并保留修订版本。

## 下载安装

| 应用 | macOS 13+ · Apple 芯片和 Intel | Windows 10 / 11 · x64 |
| --- | --- | --- |
| **相析 1.0.9** | [下载 DMG](https://github.com/xutianyi23-bot/xiangxi-workstation/releases/download/v1.0.9/Xiangxi-1.0.9-macOS-universal.dmg) | [下载 EXE](https://github.com/xutianyi23-bot/xiangxi-workstation/releases/download/v1.0.9/Xiangxi-1.0.9-Windows-x64.exe) |
| **相析 · 论文工作站 0.2.3** | [下载 DMG](https://github.com/xutianyi23-bot/xiangxi-workstation/releases/download/v1.0.9/Xiangxi-Paper-Station-0.2.3-macOS-universal.dmg) | [下载 EXE](https://github.com/xutianyi23-bot/xiangxi-workstation/releases/download/v1.0.9/Xiangxi-Paper-Station-0.2.3-Windows-x64.exe) |

[校验文件 SHA-256](https://github.com/xutianyi23-bot/xiangxi-workstation/releases/download/v1.0.9/SHA256SUMS.txt) · [macOS 对应源码](https://github.com/xutianyi23-bot/xiangxi-workstation/tree/macos-1.0.9-paper-0.2.3) · [Windows 对应源码](https://github.com/xutianyi23-bot/xiangxi-workstation/tree/v1.0.9)

- **macOS** 打开 DMG，将应用拖入「应用程序」。应用采用本地临时签名，未经 Developer ID 签名和 Apple 公证。
- **Windows** 下载 EXE 后直接运行。需要 .NET Framework 4.8 和 [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。EXE 未做代码签名。
- **升级前** 请先用旧版备份工作区和外链原件。两款应用各自保存数据，可以只安装其中一款。

## 相析

下面用「薄膜厚度如何影响可见光透过率？」演示两款应用。四张图均截自 macOS 版界面，课题、数据和筛查报告均为演示样例。

**01　建立课题，安排第一项任务**

在左侧「我的课题」旁点 **＋ 添加**，写下研究问题。点 **＋ 添加体系**，为「可见光透射光谱」单独归档文献、方案和测量结果。再点 **＋ 新建任务**，把「核对光谱数据与样品编号」安排到下午。

![相析课题总览，展示研究问题、可见光透射光谱体系和两项近期任务](docs/images/project.png)

**02　在日历里跟踪进度**

打开 **课题日历**，按日期查看任务，完成后直接勾选。点 **＋ 新建日程** 添加安排。准备组会时，进入左侧「汇报助手」整理阶段结果并导出 PPTX。

![课题日历，显示本月关键节点和 22 日的两项任务](docs/images/calendar.png)

已有一批资料时，可从文件夹或 ZIP 导入。先检查分类结果，再确认归档。导入过程中可以暂停，下次打开时继续。

## 论文工作站

**01　选定期刊，导入数据或手稿**

在「论文工作台」点 **＋ 新建论文**，通过「期刊设置」按刊名或 ISSN 查找期刊。在「论文优化」中按手头的材料选择入口。

| 手头的材料 | 操作 |
| --- | --- |
| CSV、TSV 或 XLSX | 选 **现有数据**，导入文件或文件夹，补充研究说明和分组方式。 |
| Word 初稿 | 选 **现有手稿 → 导入 Word 手稿**，在右侧「稿件版本」预览原稿。也可以附上原始数据表。 |

![论文工作台，左侧选择目标期刊并导入手稿和数据，右侧预览或导出 Word](docs/images/paper.png)

需要按期刊要求生成 Word 时，先在「模型服务」完成配置，再补入至少一篇有权使用的同刊全文。

**02　核对原文，只修改选中的问题**

打开 **稿件筛查**，选择版本，点 **开始筛查** 并选择复核模型。示例中，正文写的是 95%，三次测量的均值却是 92%。核对原始记录后，只勾选数值问题，点 **按所选 1 项改稿**。图注可以留到下一轮处理。

![稿件筛查报告，勾选数值与单位问题，保留未选中的图注建议](docs/images/paper-review.png)

回到「论文工作台」，在「稿件版本」中对照原稿与修订稿，确认后导出 .docx。

[返回下载区](#下载安装)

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
