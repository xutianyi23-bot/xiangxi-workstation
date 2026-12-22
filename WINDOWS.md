# 相析 Windows x64 源码说明

本目录对应相析 1.0.9 和相析-论文工作站 0.2.3。可从 [Releases](https://github.com/xutianyi23-bot/xiangxi-workstation/releases) 下载独立 EXE。运行条件与数据位置见 [使用说明](windows/使用说明.txt)。

## 构建两个应用

在 Windows 10 或 11 x64 上安装 Python 3.9 或更高版本并使用 .NET Framework 4.8。启动应用还需要 Microsoft Edge WebView2 运行时。编译过程使用 Python 标准库及 Windows 自带的 .NET Framework C# 编译器。请先完整解压源码，建议放在层级较浅的可写目录。

在包含本文件的目录打开命令提示符，运行以下命令。首次构建会从 NuGet 下载固定版本的组件并校验 SHA-256。仓库不包含第三方包缓存。

~~~bat
python -B scripts\build_windows.py
python -B scripts\test_windows.py --with-mail
~~~

输出为 build\Windows-x64\相析.exe 和 build\Windows-x64\相析-论文工作站.exe。主应用与论文工作站可以独立复制、部署和启动。交付的 EXE 未做代码签名。编译器、构建环境和程序集标识可能令重新编译的文件校验值不同，交付校验值仅对应实际送测的两个文件。

- 如只构建一款，可给构建命令加 --product main 或 --product paper。
- 首次构建成功后，可加 --offline 复用本地缓存。--packages 可指定独立的包目录。
- 编译器默认使用 %WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe。可用 --compiler 指定其他兼容 C# 5 的编译器。--framework 可传入包含 System.Speech 等引用程序集的完整 .NET Framework 4.8 引用目录。
- 在配有 Mono 的 macOS 或 Linux 上，也可用 python3 -B scripts/build_windows.py 和 python3 -B scripts/test_windows.py --with-mail 交叉构建、运行文件与协议测试。可用 --runner 指定 Mono 路径。窗口、系统语音、DPAPI 和 WebView2 需在 Windows 上测。

## 验证和体验

在命令提示符中进入 build\Windows-x64 后运行下列命令。自测在临时目录使用合成数据，不读取已有课题、邮箱或真实 API 凭据。

~~~bat
start "" /wait "相析.exe" --self-test
echo %ERRORLEVEL%
start "" /wait "相析-论文工作站.exe" --self-test
echo %ERRORLEVEL%
~~~

退出码为 0 表示完成并通过。请同时查看 EXE 旁同名的「-验证.txt」，检查最后的 PASS、可选系统组件的 WARN 以及程序 SHA-256。重复运行会重写同名日志。日志所在目录需可写。

自测包括界面操作与重开、保存回执、失败重试、课题暂停导入与备份、表格、Word 版本与原件保护、PPTX、PDF 和两种窗口宽度的七种界面语言。模型请求使用内存中的模拟响应，邮件使用合成 MIME，语音使用合成 WAV。系统语言组件、实际收件箱、在线模型输出、机构认证及具体 Office 客户端需根据使用环境另行验收。

需要手动体验时运行“相析.exe --demo”或“相析-论文工作站.exe --demo”。体验数据各自保存在 %LOCALAPPDATA% 下名称以 -Demo 结尾的独立目录中，重启后保留。体验窗口中的联网功能仍会使用当前电脑的网络。

需要额外做公开目录连通性测试时，在源码根目录运行以下命令。它先跑本地测试，再用固定期刊号 1932-6203 向 Crossref 和 Europe PMC 查询公开元数据，只在控制台显示匹配数和状态。网络或服务商限流可能影响结果。

~~~bat
python -B scripts\test_windows.py --with-mail --public-catalog
~~~

如需运行共享界面逻辑测试，可另装 Node.js 22 或更高版本，在源码根目录的命令提示符执行以下命令。

~~~bat
node --test "tests/*.cjs"
~~~

## 目录

| 位置 | 内容 |
| --- | --- |
| windows/ | WinForms 与 WebView2 容器、存储、导入、办公文档、模型、期刊、语音和文件检查 |
| windows/mail/ | 使用 MailKit 的只读 IMAP 收件适配器 |
| windows/licenses/ | 第三方组件说明和许可证 |
| web/ | 主工作站与共用界面 |
| paper-station/ | 论文工作站界面及翻译表 |
| tests/ | C#、JavaScript 测试和邮件测试夹具。macos/mail_reader.py 仅用于生成离线测试邮件 |
| scripts/ | 两款程序的构建与验证入口 |
| build/windows-packages/ | 本地缓存的原始 NuGet 包。版本和 SHA-256 记录在 windows/packages.json、windows/mail/packages.json 和 windows/framework.json |

## 数据维护

正式工作区分别位于 %LOCALAPPDATA%\Xiangxi-Beta 和 %LOCALAPPDATA%\Xiangxi-PaperStation。现有用户替换版本前应退出程序并保留原工作区副本。请勿在旧版和新版中同时编辑同一份记录。

备份 ZIP 中的 workspace.json 和关联附件可供恢复。先完整解压到新目录检查内容，再退出应用并保留原工作区副本。恢复时将记录和对应附件目录作为一组放入正确的独立工作区，避免混用两款应用的 JSON。请另存外部链接原件。备份不含账户密钥、邮箱授权码、浏览器登录会话及外部原件的位置书签，迁移电脑后需重新配置。

源码许可见 [LICENSE.md](LICENSE.md)。
