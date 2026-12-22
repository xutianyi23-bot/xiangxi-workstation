// Copyright © 2026 徐天翼（笔名：鸡腿堡）
// SPDX-License-Identifier: GPL-3.0-only
#if PAPER_STATION
import Foundation

enum StationDataImport {
    static let extensions = ["txt", "csv", "tsv", "md", "json", "xlsx", "pdf", "docx"]

    static func read(_ urls: [URL]) -> [String: [[String: String]]] {
        let files = FileManager.default
        let keys: Set<URLResourceKey> = [.isRegularFileKey, .isDirectoryKey, .isSymbolicLinkKey, .isPackageKey, .fileSizeKey]
        var entries = [[String: String]]()
        var skipped = [[String: String]]()

        func skip(_ name: String, _ reason: String) {
            skipped.append(["name": name, "reason": reason])
        }

        func readFile(_ url: URL, name: String, values: URLResourceValues) {
            guard values.isRegularFile == true, values.isSymbolicLink != true,
                  extensions.contains(url.pathExtension.lowercased()) else { return }
            guard (values.fileSize ?? 0) <= 32 * 1024 * 1024 else {
                skip(name, "文件超过 32 MB，请拆分后导入。")
                return
            }
            do {
                let text = try workspaceText(url)
                let tabular = ["csv","tsv"].contains(url.pathExtension.lowercased())
                let body = text.trimmingCharacters(in: tabular ? .newlines : .whitespacesAndNewlines)
                guard body.rangeOfCharacter(from: .whitespacesAndNewlines.inverted) != nil else {
                    skip(name, "文件没有可读的数据。")
                    return
                }
                guard body.utf8.count <= 96_000 else {
                    skip(name, "提取的文本超过 96 KB，请先整理需要写入论文的数据。")
                    return
                }
                entries.append(["name": name, "text": body])
            } catch {
                skip(name, error.localizedDescription)
            }
        }

        for url in urls {
            let name = url.lastPathComponent
            do {
                let values = try url.resourceValues(forKeys: keys)
                if values.isDirectory != true {
                    readFile(url, name: name, values: values)
                    continue
                }
                guard values.isSymbolicLink != true, values.isPackage != true else { continue }
                // The enumerator can expand /var to /private/var. Count descendants,
                // not path components from a different representation of the root.
                let start = entries.count
                let previousSkips = skipped.count
                guard let children = files.enumerator(at: url, includingPropertiesForKeys: Array(keys),
                    options: [.skipsHiddenFiles, .skipsPackageDescendants], errorHandler: { file, error in
                        skip(file.lastPathComponent, error.localizedDescription)
                        return true
                    }) else {
                    skip(name, "无法读取此文件夹。")
                    continue
                }
                var supported = [(url: URL, name: String, values: URLResourceValues)]()
                for case let file as URL in children {
                    guard extensions.contains(file.pathExtension.lowercased()) else { continue }
                    let path = ([name] + file.pathComponents.suffix(children.level)).joined(separator: "/")
                    do {
                        let properties = try file.resourceValues(forKeys: keys)
                        if properties.isRegularFile == true, properties.isSymbolicLink != true {
                            supported.append((file, path, properties))
                        }
                    } catch {
                        skip(path, error.localizedDescription)
                    }
                }
                for file in supported.sorted(by: { $0.name < $1.name }) {
                    readFile(file.url, name: file.name, values: file.values)
                }
                if entries.count == start, skipped.count == previousSkips {
                    skip(name, "文件夹中没有支持的数据文件。")
                }
            } catch {
                skip(name, error.localizedDescription)
            }
        }
        return ["entries": entries, "skipped": skipped]
    }
}
#endif
