// Lê os textos de um vídeo (legendas, títulos) com o Vision do próprio Mac: onde estão, o tamanho, a cor,
// o peso e a fonte mais parecida instalada aqui. E os rostos ("f"). Uso: textos <vídeo> <leituras por segundo> [até o segundo] > saida.jsonl
import AVFoundation
import CoreText
import Foundation
import Vision

let a = CommandLine.arguments
guard a.count >= 3, let rate = Double(a[2]) else { FileHandle.standardError.write("uso: textos <video> <fps>\n".data(using: .utf8)!); exit(2) }
let asset = AVURLAsset(url: URL(fileURLWithPath: a[1]))
guard let track = asset.tracks(withMediaType: .video).first, let reader = try? AVAssetReader(asset: asset) else { exit(3) }
let out = AVAssetReaderTrackOutput(track: track, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
out.alwaysCopiesSampleData = false; reader.add(out); reader.startReading()
let turned = abs(track.preferredTransform.b) == 1
#if FOTO   // para carrosséis (bin/textos_foto): mais cortes de cada família, porque são poucos quadros
let FONTS = ["HelveticaNeue-Light", "HelveticaNeue", "HelveticaNeue-Medium", "HelveticaNeue-Bold", "HelveticaNeue-Italic", "HelveticaNeue-BoldItalic", "HelveticaNeue-CondensedBold", "AvenirNext-Regular", "AvenirNext-Medium", "AvenirNext-DemiBold", "AvenirNext-Bold", "AvenirNext-Heavy", "Futura-Medium", "Futura-Bold", "Futura-CondensedExtraBold", "Impact", "Arial-Black", "DINCondensed-Bold",
  "TimesNewRomanPSMT", "TimesNewRomanPS-ItalicMT", "TimesNewRomanPS-BoldItalicMT", "TimesNewRomanPS-BoldMT", "Georgia", "Georgia-Italic", "Georgia-Bold", "Georgia-BoldItalic", "Didot", "Didot-Italic", "Didot-Bold", "BodoniSvtyTwoITCTT-Book", "BodoniSvtyTwoITCTT-BookIta", "BodoniSvtyTwoITCTT-Bold", "Baskerville", "Baskerville-Italic", "Baskerville-SemiBold", "Baskerville-Bold", "Baskerville-BoldItalic",
  "AmericanTypewriter", "AmericanTypewriter-Bold", "CourierNewPSMT", "Menlo-Regular", "MarkerFelt-Wide", "SnellRoundhand", "Rockwell-Regular", "Rockwell-Bold"]
#else
let FONTS = ["HelveticaNeue-Light", "HelveticaNeue", "HelveticaNeue-Bold", "HelveticaNeue-CondensedBold", "AvenirNext-Medium", "AvenirNext-Heavy", "Futura-Medium", "Futura-CondensedExtraBold", "Impact", "Arial-Black", "DINCondensed-Bold",
  "TimesNewRomanPSMT", "TimesNewRomanPS-ItalicMT", "TimesNewRomanPS-BoldItalicMT", "TimesNewRomanPS-BoldMT", "Georgia", "Georgia-BoldItalic", "Didot", "Didot-Italic", "BodoniSvtyTwoITCTT-Book", "AmericanTypewriter", "CourierNewPSMT", "Menlo-Regular", "MarkerFelt-Wide", "SnellRoundhand", "Rockwell-Bold"]
#endif

struct Ink { var w = 0, h = 0; var on: [Bool] = [] }
func fit(_ m: [Bool], _ w: Int, _ h: Int) -> Ink? {   // só a caixa onde há tinta
  var x0 = w, x1 = -1, y0 = h, y1 = -1
  for y in 0..<h { for x in 0..<w where m[y * w + x] { x0 = min(x0, x); x1 = max(x1, x); y0 = min(y0, y); y1 = max(y1, y) } }
  if x1 - x0 < 8 || y1 - y0 < 5 { return nil }
  var k = Ink(); k.w = x1 - x0 + 1; k.h = y1 - y0 + 1; k.on.reserveCapacity(k.w * k.h)
  for y in y0...y1 { for x in x0...x1 { k.on.append(m[y * w + x]) } }
  return k
}
var drawn: [String: Ink] = [:]
func render(_ s: String, _ font: String) -> Ink? {
  if let k = drawn[font + "|" + s] { return k }
  let f = CTFontCreateWithName(font as CFString, 48, nil), at = NSAttributedString(string: s, attributes: [kCTFontAttributeName as NSAttributedString.Key: f, kCTForegroundColorFromContextAttributeName as NSAttributedString.Key: true])
  let line = CTLineCreateWithAttributedString(at), w = Int(CTLineGetTypographicBounds(line, nil, nil, nil)) + 40, h = 96
  guard w < 4000, let c = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: 0) else { return nil }
  c.setFillColor(gray: 1, alpha: 1); c.textPosition = CGPoint(x: 18, y: 30); CTLineDraw(line, c)
  let d = c.data!.assumingMemoryBound(to: UInt8.self); var m = [Bool](repeating: false, count: w * h); for i in 0..<w * h { m[i] = d[i] > 110 }
  let k = fit(m, w, h); if let k = k { if drawn.count > 6000 { drawn.removeAll() }; drawn[font + "|" + s] = k }; return k
}
func alike(_ p: Ink, _ q: Ink) -> Double {   // quanto os dois desenhos coincidem, depois de levados ao mesmo tamanho
  let W = 160, H = 24; var both = 0.0, any = 0.0
  for y in 0..<H { for x in 0..<W {
    let u = p.on[(y * p.h / H) * p.w + x * p.w / W], v = q.on[(y * q.h / H) * q.w + x * q.w / W]
    if u && v { both += 1 }; if u || v { any += 1 }
  } }
  let shape = Double(p.w) / Double(p.h) / (Double(q.w) / Double(q.h))
  return (any > 0 ? both / any : 0) - 0.35 * abs(log(shape))
}
func r3(_ v: Double) -> Double { (v * 10000).rounded() / 10000 }

let until = a.count > 3 ? Double(a[3]) ?? 1e9 : 1e9
var next = 0.0
while let sample = out.copyNextSampleBuffer() {
  let t = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sample)); if t > until { break }; if t + 1e-3 < next { continue }; next += 1 / rate; if next <= t { next = t + 1 / rate }
  guard let px = CMSampleBufferGetImageBuffer(sample) else { continue }
  autoreleasepool {
    let q = VNRecognizeTextRequest(); q.recognitionLevel = .accurate; q.usesLanguageCorrection = false; q.recognitionLanguages = ["pt-BR", "es-ES", "en-US"]; q.minimumTextHeight = 0.009
    let faces = VNDetectFaceRectanglesRequest()
    try? VNImageRequestHandler(cvPixelBuffer: px, orientation: turned ? .right : .up).perform([q, faces])
    var rows: [[String: Any]] = []
    CVPixelBufferLockBaseAddress(px, .readOnly); defer { CVPixelBufferUnlockBaseAddress(px, .readOnly) }
    let W = CVPixelBufferGetWidth(px), H = CVPixelBufferGetHeight(px), row = CVPixelBufferGetBytesPerRow(px), d = CVPixelBufferGetBaseAddress(px)!.assumingMemoryBound(to: UInt8.self)
    func rgb(_ x: Int, _ y: Int) -> (Double, Double, Double) { let i = min(H - 1, max(0, y)) * row + min(W - 1, max(0, x)) * 4; return (Double(d[i + 2]), Double(d[i + 1]), Double(d[i])) }
    func lum(_ c: (Double, Double, Double)) -> Double { 0.2126 * c.0 + 0.7152 * c.1 + 0.0722 * c.2 }
    for o in q.results ?? [] {
      guard let best = o.topCandidates(1).first, best.confidence > 0.3 else { continue }
      let b = o.boundingBox; var r: [String: Any] = ["s": best.string, "c": r3(Double(best.confidence)), "x": r3(b.minX), "y": r3(1 - b.maxY), "w": r3(b.width), "h": r3(b.height)]
      let tilt = atan2((o.topRight.y - o.topLeft.y) * Double(H), (o.topRight.x - o.topLeft.x) * Double(W)) * 180 / .pi; if abs(tilt) > 1.2 { r["a"] = r3(-tilt) }
      if !turned && abs(tilt) < 1.2 {
        let x0 = Int(b.minX * Double(W)), y0 = Int((1 - b.maxY) * Double(H)), w = max(4, Int(b.width * Double(W))), h = max(4, Int(b.height * Double(H)))
        var L = [Double](); L.reserveCapacity(w * h); var hist = [Int](repeating: 0, count: 256)
        for y in y0..<y0 + h { for x in x0..<x0 + w { let l = lum(rgb(x, y)); L.append(l); hist[Int(l)] += 1 } }
        var sum = 0.0; for i in 0..<256 { sum += Double(i * hist[i]) }; var wB = 0.0, sB = 0.0, top = -1.0, cut = 128.0; let n = Double(w * h)
        for i in 0..<256 { wB += Double(hist[i]); if wB == 0 || wB == n { continue }; sB += Double(i * hist[i]); let mB = sB / wB, mF = (sum - sB) / (n - wB), v = wB * (n - wB) * (mB - mF) * (mB - mF); if v > top { top = v; cut = Double(i) } }
        var ring = [Double](), outer = [(Double, Double, Double)](), inner = [(Double, Double, Double)]()   // em volta do texto e mais longe
        let e = max(2, h / 7), far = Int(Double(h) * 1.1)
        for x in stride(from: x0, to: x0 + w, by: 2) { for y in [y0 - e, y0 + h + e] { let c = rgb(x, y); ring.append(lum(c)); inner.append(c) }; for y in [y0 - far, y0 + h + far] { outer.append(rgb(x, y)) } }
        let around = ring.reduce(0, +) / Double(ring.count), light = L.filter { $0 > cut }.count, bright = around <= cut || Double(light) < n * 0.5
        let m = L.map { bright ? $0 > cut : $0 <= cut }, ink = Double(m.filter { $0 }.count) / n
        var s = (0.0, 0.0, 0.0), k = 0.0; let sorted = zip(L, m).filter { $0.1 }.map { $0.0 }.sorted(), mark = sorted.isEmpty ? 0 : sorted[min(sorted.count - 1, Int(Double(sorted.count) * (bright ? 0.6 : 0.4)))]
        for y in 0..<h { for x in 0..<w where m[y * w + x] && (bright ? L[y * w + x] >= mark : L[y * w + x] <= mark) { let c = rgb(x0 + x, y0 + y); s = (s.0 + c.0, s.1 + c.1, s.2 + c.2); k += 1 } }
        func mean(_ v: [(Double, Double, Double)]) -> (Double, Double, Double) { let n = Double(max(1, v.count)); return v.reduce((0, 0, 0)) { ($0.0 + $1.0 / n, $0.1 + $1.1 / n, $0.2 + $1.2 / n) } }
        func spread(_ v: [(Double, Double, Double)]) -> Double { let m = lum(mean(v)); return (v.reduce(0) { $0 + pow(lum($1) - m, 2) } / Double(max(1, v.count))).squareRoot() }
        let hex = { (c: (Double, Double, Double)) in String(format: "#%02x%02x%02x", Int(c.0), Int(c.1), Int(c.2)) }
        if k > 0 { r["cor"] = hex((s.0 / k, s.1 / k, s.2 / k)) }; r["tinta"] = r3(ink); r["fundo"] = hex(mean(inner)); r["liso"] = r3(spread(inner)); r["longe"] = hex(mean(outer)); r["claro"] = bright
        if best.confidence > 0.45, best.string.count >= 4, best.string.count < 40, abs(lum((s.0 / max(k, 1), s.1 / max(k, 1), s.2 / max(k, 1))) - around) > 60, let p = fit(m, w, h) {
          let marks = FONTS.compactMap { f in render(best.string, f).map { (f, alike(p, $0)) } }.sorted { $0.1 > $1.1 }
          r["fontes"] = marks.prefix(4).map { [$0.0, r3($0.1)] as [Any] }
          if let f = marks.first, let k = render(best.string, f.0) { r["tam"] = r3(48 * Double(p.h) / Double(k.h) / Double(H)); r["larg"] = r3(Double(p.w) / Double(p.h) / (Double(k.w) / Double(k.h))) }   // tamanho da letra (parte da altura do vídeo) e largura contra a fonte
        }
      }
      rows.append(r)
    }
    if let j = try? JSONSerialization.data(withJSONObject: ["t": r3(t), "b": rows, "f": (faces.results ?? []).map { [r3($0.boundingBox.minX), r3(1 - $0.boundingBox.maxY), r3($0.boundingBox.width), r3($0.boundingBox.height)] }], options: [.sortedKeys]) { print(String(data: j, encoding: .utf8)!) }
  }
}
