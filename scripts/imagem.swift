// Prepara as imagens dos carrosséis: põe a foto em pé, em sRGB e num tamanho leve, tira um quadro de um vídeo
// e diz onde estão os rostos e o assunto. Tudo com o Vision do próprio Mac; o arquivo original nunca muda.
// Uso: imagem entrar <foto> <saida sem extensão> [lado maior]     →  {"file":"….jpg","w":…,"h":…,"faces":[[l,t,r,b]],"focus":{…}}
//      imagem quadro <vídeo> <segundo> <saida sem extensão>        →  o mesmo, para um quadro do vídeo
//      imagem quadros <vídeo> <t1,t2,…>                           →  uma linha por quadro: nitidez, olhos abertos, rosto
// Compilar: swiftc -O imagem.swift -o ~/.edicao/bin/imagem
import AVFoundation
import Foundation
import ImageIO
import UniformTypeIdentifiers
import Vision

let a = CommandLine.arguments
func sai(_ m: String, _ c: Int32 = 2) -> Never { FileHandle.standardError.write((m + "\n").data(using: .utf8)!); exit(c) }
func r4(_ v: CGFloat) -> Double { (min(1, max(0, Double(v))) * 1e4).rounded() / 1e4 }
func caixa(_ b: CGRect) -> [Double] { [r4(b.minX), r4(1 - b.maxY), r4(b.maxX), r4(1 - b.minY)] }   // o zero no alto
func maiores(_ l: [CGRect], _ parte: CGFloat) -> [CGRect] { let m = l.map { $0.width * $0.height }.max() ?? 0; return l.filter { $0.width * $0.height >= m * parte } }
func uniao(_ l: [CGRect]) -> CGRect { l.dropFirst().reduce(l[0]) { $0.union($1) } }
func escreve(_ o: Any) { print(String(data: try! JSONSerialization.data(withJSONObject: o, options: [.sortedKeys, .withoutEscapingSlashes]), encoding: .utf8)!) }
let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!

/// Onde a imagem é calma: uma grade de 12 × 12 com o brilho e o detalhe de cada parte (dois números em hexadecimal por célula).
func mapa(_ img: CGImage) -> String {
    let n = 240, g = 12, s = n / g; guard let c = CGContext(data: nil, width: n, height: n, bitsPerComponent: 8, bytesPerRow: n, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: 0) else { return "" }
    c.interpolationQuality = .high; c.setFillColor(gray: 0, alpha: 1); c.fill(CGRect(x: 0, y: 0, width: n, height: n)); c.draw(img, in: CGRect(x: 0, y: 0, width: n, height: n)); let d = c.data!.assumingMemoryBound(to: UInt8.self); var t = ""
    for gy in 0..<g { for gx in 0..<g {
        var luz = 0, dif = 0; for y in gy * s..<(gy + 1) * s { for x in gx * s..<(gx + 1) * s { let i = y * n + x, v = Int(d[i]); luz += v; dif += abs(v - Int(d[x + 1 < n ? i + 1 : i])) + abs(v - Int(d[y + 1 < n ? i + n : i])) } }
        t += String(format: "%02x%02x", luz / (s * s), min(255, dif * 4 / (s * s)))
    } }
    return t
}
func olha(_ img: CGImage) -> [String: Any] {
    let rostos = VNDetectFaceRectanglesRequest(), gente = VNDetectHumanRectanglesRequest(), olhar = VNGenerateAttentionBasedSaliencyImageRequest(), objeto = VNGenerateObjectnessBasedSaliencyImageRequest()
    gente.upperBodyOnly = false; let h = VNImageRequestHandler(cgImage: img, options: [:])
    for r in [rostos, gente, olhar, objeto] as [VNRequest] { try? h.perform([r]) }
    let caras = maiores((rostos.results ?? []).filter { $0.confidence > 0.55 && $0.boundingBox.height > 0.03 }.map(\.boundingBox), 0.2)
    let corpos = maiores((gente.results ?? []).filter { $0.confidence > 0.45 && $0.boundingBox.height > 0.12 }.map(\.boundingBox), 0.35)
    let chama = (olhar.results?.first?.salientObjects ?? []).map(\.boundingBox), coisas = maiores((objeto.results?.first?.salientObjects ?? []).map(\.boundingBox), 0.35)
    var foco: [String: Any] = ["kind": "none", "box": [0.3, 0.3, 0.7, 0.7]]
    if !caras.isEmpty { foco = ["kind": "face", "box": caixa(uniao(caras))] } else if !corpos.isEmpty { foco = ["kind": "person", "box": caixa(uniao(corpos))] }
    else if !coisas.isEmpty { foco = ["kind": "object", "box": caixa(uniao(coisas))] } else if !chama.isEmpty { foco = ["kind": "look", "box": caixa(uniao(chama))] }
    if !chama.isEmpty || !coisas.isEmpty { foco["scene"] = caixa(uniao(chama.isEmpty ? coisas : chama)) }
    return ["faces": caras.map(caixa), "focus": foco, "map": mapa(img)]
}
func guarda(_ img: CGImage, _ base: String) {
    let w = img.width, h = img.height, vazado = ![.none, .noneSkipFirst, .noneSkipLast].contains(img.alphaInfo)
    guard let c = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: sRGB, bitmapInfo: (vazado ? CGImageAlphaInfo.premultipliedLast : .noneSkipLast).rawValue) else { sai("sem memória") }
    c.interpolationQuality = .high; c.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
    var transparente = false
    if vazado, let d = c.data { let p = d.assumingMemoryBound(to: UInt8.self), row = c.bytesPerRow; busca: for y in stride(from: 0, to: h, by: 3) { for x in stride(from: 0, to: w, by: 3) where p[y * row + x * 4 + 3] < 245 { transparente = true; break busca } } }
    let f = base + (transparente ? ".png" : ".jpg"); guard let pronta = c.makeImage(), let out = CGImageDestinationCreateWithURL(URL(fileURLWithPath: f) as CFURL, (transparente ? UTType.png : UTType.jpeg).identifier as CFString, 1, nil) else { sai("não gravou") }
    CGImageDestinationAddImage(out, pronta, [kCGImageDestinationLossyCompressionQuality: 0.93] as CFDictionary); if !CGImageDestinationFinalize(out) { sai("não gravou") }
    var o = olha(pronta); o["file"] = (f as NSString).lastPathComponent; o["w"] = w; o["h"] = h; escreve(o)
}
func gerador(_ f: String) -> AVAssetImageGenerator { let g = AVAssetImageGenerator(asset: AVURLAsset(url: URL(fileURLWithPath: f))); g.appliesPreferredTrackTransform = true; g.requestedTimeToleranceBefore = .zero; g.requestedTimeToleranceAfter = .zero; return g }
/// Vídeo comum: os mesmos números de cor que o app mostra (só troca a etiqueta). HDR: converte.
func cores(_ img: CGImage, _ f: String) -> CGImage {
    let hdr = AVURLAsset(url: URL(fileURLWithPath: f)).tracks(withMediaType: .video).first?.hasMediaCharacteristic(.containsHDRVideo) ?? false
    return hdr ? img : (img.copy(colorSpace: sRGB) ?? img)
}
func pega(_ g: AVAssetImageGenerator, _ t: Double) -> CGImage? { try? g.copyCGImage(at: CMTime(seconds: t, preferredTimescale: 600), actualTime: nil) }

switch a.count > 1 ? a[1] : "" {
case "entrar" where a.count >= 4:
    guard let f = CGImageSourceCreateWithURL(URL(fileURLWithPath: a[2]) as CFURL, nil), CGImageSourceGetCount(f) > 0 else { sai("esta imagem não abre", 3) }
    let p = CGImageSourceCopyPropertiesAtIndex(f, 0, nil) as? [CFString: Any], w = p?[kCGImagePropertyPixelWidth] as? Int ?? 0, h = p?[kCGImagePropertyPixelHeight] as? Int ?? 0, lado = min(max(w, h), a.count > 4 ? Int(a[4]) ?? 2600 : 2600)
    guard lado > 0, let img = CGImageSourceCreateThumbnailAtIndex(f, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceThumbnailMaxPixelSize: lado, kCGImageSourceCreateThumbnailWithTransform: true] as CFDictionary) else { sai("esta imagem não abre", 3) }
    guarda(img, a[3])
case "quadro" where a.count >= 5:
    let g = gerador(a[2]); g.maximumSize = CGSize(width: 2600, height: 2600); let t = max(0, Double(a[3]) ?? 0)
    guard let img = pega(g, t) ?? pega(g, max(0, t - 0.2)) else { sai("não há imagem nesse instante", 3) }
    guarda(cores(img, a[2]), a[4])
case "quadros" where a.count >= 4:
    let g = gerador(a[2]); g.maximumSize = CGSize(width: 1100, height: 1100)
    for t in a[3].split(separator: ",").compactMap({ Double($0) }) { autoreleasepool {
        guard let img = pega(g, t) else { return }
        let W = CGFloat(img.width), H = CGFloat(img.height), q = VNDetectFaceCaptureQualityRequest(), m = VNDetectFaceLandmarksRequest(); try? VNImageRequestHandler(cgImage: img, options: [:]).perform([q, m])
        var o: [String: Any] = ["t": t, "q": 0, "olhos": 0]
        if let r = (q.results ?? []).max(by: { $0.boundingBox.height < $1.boundingBox.height }) { o["q"] = r4(CGFloat(r.faceCaptureQuality ?? 0)); o["face"] = caixa(r.boundingBox) }
        if let r = (m.results ?? []).max(by: { $0.boundingBox.height < $1.boundingBox.height }), let k = r.landmarks {
            func aberto(_ e: VNFaceLandmarkRegion2D?) -> CGFloat? { guard let p = e?.normalizedPoints, p.count > 3 else { return nil }; let x = p.map { $0.x * r.boundingBox.width * W }, y = p.map { $0.y * r.boundingBox.height * H }; return (y.max()! - y.min()!) / max(1, x.max()! - x.min()!) }
            let e = [aberto(k.leftEye), aberto(k.rightEye)].compactMap { $0 }; o["olhos"] = r4(e.isEmpty ? 0 : e.reduce(0, +) / CGFloat(e.count))
            if let b = k.innerLips?.normalizedPoints, b.count > 3 { o["boca"] = r4((b.map(\.y).max()! - b.map(\.y).min()!) * r.boundingBox.height * H / (r.boundingBox.height * H)) }
            o["gira"] = (r.yaw?.doubleValue ?? 0) * 57.3
        }
        // nitidez no rosto (ou no meio da imagem), medida numa cópia cinza
        let alvo = (o["face"] as? [Double]).map { CGRect(x: $0[0] * Double(W), y: $0[1] * Double(H), width: ($0[2] - $0[0]) * Double(W), height: ($0[3] - $0[1]) * Double(H)) } ?? CGRect(x: W * 0.25, y: H * 0.25, width: W * 0.5, height: H * 0.5), n = 160
        if let corte = img.cropping(to: alvo), let c = CGContext(data: nil, width: n, height: n, bitsPerComponent: 8, bytesPerRow: n, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: 0) {
            c.interpolationQuality = .high; c.draw(corte, in: CGRect(x: 0, y: 0, width: n, height: n)); let d = c.data!.assumingMemoryBound(to: UInt8.self); var s = 0.0
            for y in 1..<n - 1 { for x in 1..<n - 1 { let i = y * n + x, l = 4 * Double(d[i]) - Double(d[i - 1]) - Double(d[i + 1]) - Double(d[i - n]) - Double(d[i + n]); s += l * l } }; o["nitidez"] = (s / Double(n * n)).rounded()
        }
        escreve(o)
    } }
default: sai("uso: imagem entrar|quadro|quadros …")
}
