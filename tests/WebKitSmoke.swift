import Cocoa
import WebKit

// Run the shipped UI offscreen. Only this temporary directory receives saves.
// Hardware, keychain, model and network operations are deliberately unavailable.
final class WebKitSmoke: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    private let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    private lazy var workspace = Workspace(dataFolder: root.appendingPathComponent("TestWorkspace"))
    private var web: WKWebView!
    private var pass = 0
    private var saves = 0
    private var injectFailure = ProcessInfo.processInfo.environment["TEST_SAVE_FAILURE"]=="1"
    private var script = ""
    private var journalFixture = ""

    static func main() {
        #if PAPER_STATION
        if CommandLine.arguments.count == 1 {
            do { try NativeWorkflow.run() }
            catch { fputs("Native workflow: \(error)\n", stderr); exit(1) }
            return
        }
        #endif
        _ = NSApplication.shared
        let test = WebKitSmoke()
        do {
            try test.run()
            DispatchQueue.main.asyncAfter(deadline: .now() + 40) { test.finish("WebKit timed out") }
            NSApp.run()
        } catch { test.finish(error.localizedDescription) }
    }

    func run() throws {
        let args = CommandLine.arguments
        precondition(args.count == 3, "Usage: WebKitSmoke <index.html> <test.js>")
        let page = URL(fileURLWithPath: args[1]).standardizedFileURL
        script = try String(contentsOfFile: "tests/webkit-helpers.js", encoding: .utf8)
            + "\n" + String(contentsOfFile: args[2], encoding: .utf8)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: false)
        if ProcessInfo.processInfo.environment["TEST_JOURNAL"]=="1" {
            journalFixture=UUID().uuidString+".pdf"
            try FileManager.default.createDirectory(at:workspace.referenceFolder,withIntermediateDirectories:true)
            let sample="The reference material was recorded under matching conditions. A second measurement was recorded for comparison. "
            let sections=["Abstract","Introduction","Methods","Results","Conclusions"]
            let lines=sections.flatMap { [$0,String(repeating:sample,count:4)] }
            let paragraphs=lines.map { ["runs":[["text":$0]]] }
            try writeProjectPDF(["paragraphs":paragraphs],to:workspace.referenceFolder.appendingPathComponent(journalFixture))
        }
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.add(self, name: "workspace")
        config.userContentController.addUserScript(WKUserScript(source: """
            window.testErrors=[];
            addEventListener('error',e=>testErrors.push([e.message,e.filename,e.lineno].join(' ')));
            addEventListener('unhandledrejection',e=>testErrors.push(String(e.reason)));
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let width = Int(ProcessInfo.processInfo.environment["TEST_WIDTH"] ?? "") ?? 1050
        web = WKWebView(frame: NSRect(x: 0, y: 0, width: CGFloat(width), height: 720), configuration: config)
        web.navigationDelegate = self
        workspace.web = web
        web.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent())
    }

    func finish(_ message: String? = nil) -> Never {
        try? FileManager.default.removeItem(at: root)
        if let message { fputs("WebKit: \(message)\n", stderr); exit(1) }
        print("WebKit 通过，保存 \(saves) 次并重新打开工作区。")
        exit(0)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        finish(error.localizedDescription)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let m = message.body as? [String:Any], let op = m["op"] as? String else { finish("Missing op") }
        // Permit offline file operations inside the disposable workspace only.
        // Native windows, providers and machine-specific configuration stay off.
        switch op {
        case "load":
            workspace.userContentController(controller, didReceive: message)
            web.evaluateJavaScript("Boolean(db)") { ready, error in
                guard ready as? Bool == true else {self.finish("Native load failed: " + String(describing:error))}
                self.checkPage()
            }
        case "save":
            guard let body=m["state"] as? [String:Any],
                  (body["providers"] as? [Any] ?? []).isEmpty else {finish("Expected offline test state")}
            if injectFailure && saves == 1 {
                injectFailure=false
                do {
                    // Temporarily obstruct only the disposable workspace. This goes
                    // through the actual native write and error-receipt code.
                    let fm=FileManager.default, previous=root.appendingPathComponent("previous")
                    let original=try Data(contentsOf:workspace.stateFile)
                    try fm.moveItem(at:workspace.dataFolder,to:previous)
                    try Data("blocked".utf8).write(to:workspace.dataFolder)
                    workspace.userContentController(controller, didReceive: message)
                    try fm.removeItem(at:workspace.dataFolder)
                    try fm.moveItem(at:previous,to:workspace.dataFolder)
                    guard try Data(contentsOf:workspace.stateFile)==original else {finish("Failed write damaged prior state")}
                } catch {finish(error.localizedDescription)}
                return
            }
            workspace.userContentController(controller, didReceive: message)
            do {
                let data=try Data(contentsOf:workspace.stateFile)
                let written=try JSONSerialization.jsonObject(with:data) as? NSDictionary
                guard written == body as NSDictionary else {finish("State on disk differs from submitted state")}
            } catch {finish(error.localizedDescription)}
            saves += 1
        case "wordCreate", "wordRead", "wordSample", "wordAssess", "wordApply", "wordApplyApproved", "readAttachment":
            guard (m["link"] as? String ?? "").isEmpty else {finish("Unexpected external Word link")}
            workspace.userContentController(controller, didReceive: message)
        case "openArea", "closeArea", "interfaceLanguage", "backupDrives", "vpnServices", "wordPreviewStatus": break
        default: finish("Unexpected operation \(op)")
        }
    }

    func checkPage() {
        web.callAsyncJavaScript(script, arguments: ["reopened": pass == 1, "journalFixture": journalFixture], in: nil, in: .page) { result in
            switch result {
            case .failure(let error): self.finish(String(describing:(error as NSError).userInfo))
            case .success(let message):
                print(message)
                if self.pass == 1 { self.finish() }
                guard self.saves > 0 else { self.finish("No persisted state") }
                self.pass = 1
                self.web.reload()
            }
        }
    }
}
