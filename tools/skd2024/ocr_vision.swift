// OCR page images with macOS Vision. Prints one JSON line per image: [[x0,y0,x1,y1,text], ...] in pixels.
import Foundation
import Vision
import AppKit

for path in CommandLine.arguments.dropFirst() {
    guard let img = NSImage(contentsOfFile: path)?.cgImage(forProposedRect: nil, context: nil, hints: nil) else { exit(1) }
    let req = VNRecognizeTextRequest()
    req.recognitionLevel = .accurate
    req.usesLanguageCorrection = false
    try VNImageRequestHandler(cgImage: img).perform([req])
    let W = Double(img.width), H = Double(img.height)
    let out: [[Any]] = (req.results ?? []).compactMap { o in
        guard let t = o.topCandidates(1).first?.string else { return nil }
        let b = o.boundingBox
        return [Int(b.minX * W), Int((1 - b.maxY) * H), Int(b.maxX * W), Int((1 - b.minY) * H), t]
    }
    print(String(data: try JSONSerialization.data(withJSONObject: out), encoding: .utf8)!)
}
