// Copyright © 2026 徐天翼（笔名：鸡腿堡）
// SPDX-License-Identifier: GPL-3.0-only
import Cocoa
import PDFKit
import UniformTypeIdentifiers

let paperStationRules: Set<String> = [
    "paperStationTest", "journalStyle", "journalWriting", "authorGuide", "paperQuery", "paperOutline",
    "paperSection", "paperWhole", "wordRevision", "mailReview", "revisionItem",
    "stationDataPlan", "stationScreen", "stationLogic", "stationFigure", "stationWordDraft", "stationReview",
    "interfacePack"
]

#if PAPER_STATION
let paperStationOperations: Set<String> = [
    "vpnServices", "paperAccess", "paperAPIKey", "paperCancel", "journalNames", "journalFigure",
    "journalGuide", "journalCatalogPage", "paperEvidence", "verifyPaper", "formatDOI",
    "journalFullText", "wordLink", "wordRead", "wordApply", "wordAssess", "wordApplyApproved", "wordCreate",
    "wordPreview", "wordPreviewStatus", "wordOpen", "wordExport", "wordSample",
    "cancelModel", "workflowAI", "readAttachment", "openReference",
    "credential", "modelList", "locateCodex", "composeFeedback", "interfaceLanguage"
]

extension Workspace {
    private func legacyStationSettings() -> [String: Any] {
        let legacy = dataFolder.deletingLastPathComponent()
            .appendingPathComponent("Xiangxi-Beta/workspace.json")
        guard let bytes = try? Data(contentsOf: legacy),
              let state = try? JSONSerialization.jsonObject(with: bytes) as? [String: Any] else { return [:] }
        return state
    }

    func handlePaperStation(_ op: String, _ message: [String: Any]) throws -> Bool {
        switch op {
        case "load":
            if FileManager.default.fileExists(atPath: stateFile.path) {
                try loadWorkspace()
                return true
            }
            let legacy = legacyStationSettings()
            var settings: [String: Any] = [:]
            for field in ["providers", "publishers", "networks", "aiChoices", "uiLanguage", "languagePacks"] {
                settings[field] = legacy[field]
            }
            if let entries = settings["providers"] as? [[String: Any]] {
                settings["providers"] = entries.map { $0.merging(["legacy": true]) { _, value in value } }
            }
            if let entries = settings["publishers"] as? [[String: Any]] {
                settings["publishers"] = entries.map { entry in
                    entry.filter { !["sessionStatus", "sessionTime"].contains($0.key) }
                }
            }
            providers = catalog(settings)
            emit("load", settings)
        case "save":
            guard let state = message["state"] as? [String: Any],
                  let records = state["papers"] as? [[String: Any]],
                  !records.isEmpty else { throw ServiceIssue.message("论文工作区数据格式无效。") }
            let entries = state["providers"] as? [[String: Any]] ?? []
            let next = try entries.map { try ModelService($0) }
            try FileManager.default.createDirectory(at: dataFolder, withIntermediateDirectories: true)
            try JSONSerialization.data(withJSONObject: state).write(to: stateFile, options: .atomic)
            providers = next
            emit("saved", ["saveRevision":message["saveRevision"] ?? NSNull()])
        case "stationCopyKey":
            guard let id = message["provider"] as? String,
                  let current = providers.first(where: { $0.id == id && $0.format != "codexCLI" }),
                  catalog(legacyStationSettings()).contains(where: { $0.id == id && $0.base == current.base }) else {
                throw ServiceIssue.message("旧版中找不到同一服务地址的配置。")
            }
            DispatchQueue.global(qos: .userInitiated).async {
                let reply: String
                do {
                    let key = try current.credential(legacy: true)
                    guard !key.isEmpty else { throw ServiceIssue.message("旧版没有已保存的 API 密钥。") }
                    try current.setCredential(key)
                    reply = "已将旧版密钥复制到论文工作站的钥匙串。"
                } catch {
                    reply = error.localizedDescription
                }
                DispatchQueue.main.async { self.emit("providerNotice", reply) }
            }
        case "stationSelectData", "stationSelectCorpus":
            guard let id = message["requestID"] as? String else { return true }
            selectStationFiles(request: id, corpus: op == "stationSelectCorpus")
        case "stationFocus":
            window.makeKeyAndOrderFront(nil)
        case "stationOpenURL":
            guard let raw = message["url"] as? String, let url = URL(string: raw),
                  url.scheme == "https", url.host != nil, url.user == nil, url.password == nil else {
                throw ServiceIssue.message("无法打开此网址。")
            }
            NSWorkspace.shared.open(url)
        default:
            return false
        }
        return true
    }

    private func selectStationFiles(request: String, corpus: Bool) {
        let panel = NSOpenPanel()
        panel.title = InterfaceLanguage.text(corpus ? "选择同刊全文 PDF" : "选择数据文件或文件夹")
        panel.allowsMultipleSelection = !corpus
        panel.canChooseDirectories = !corpus
        let extensions = corpus ? ["pdf"] : StationDataImport.extensions
        panel.allowedContentTypes = extensions.compactMap { UTType(filenameExtension: $0) }
        panel.beginSheetModal(for: window) { result in
            let urls = panel.urls
            guard result == .OK, !urls.isEmpty else {
                self.emit("batchRPC", ["requestID": request, "value": NSNull()] as [String: Any])
                return
            }
            DispatchQueue.global(qos: .userInitiated).async {
                var payload: [String: Any] = ["requestID": request]
                do {
                    if corpus, let url = urls.first {
                        let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
                        guard size <= 32 * 1024 * 1024 else {
                            throw ServiceIssue.message(url.lastPathComponent + " 超过 32 MB，请拆分后导入。")
                        }
                        guard let document = PDFDocument(url: url),
                              (0..<min(4, document.pageCount)).contains(where: {
                                  !(document.page(at: $0)?.string ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                              }) else {
                            throw ServiceIssue.message("PDF 没有可读文本，请导入带文本层的版本。")
                        }
                        payload["value"] = try PaperPDF.archive(url, folder: self.referenceFolder)
                    } else {
                        payload["value"] = StationDataImport.read(urls)
                    }
                } catch {
                    payload["error"] = error.localizedDescription
                }
                let reply = payload
                DispatchQueue.main.async { self.emit("batchRPC", reply) }
            }
        }
    }
}
#endif
