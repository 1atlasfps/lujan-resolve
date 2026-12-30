// Diz onde está o assunto de uma imagem (rosto, pessoa ou o que chama a atenção), para o recorte de tela cheia não cortar a cabeça de ninguém.
// Uso: foco imagem.jpg [outra.png …]   →   {"imagem.jpg":{"kind":"face","box":[l,t,r,b]}, …}   (de 0 a 1, a partir do alto)
// Compilar: swiftc -O foco.swift -o ~/.edicao/bin/foco
import Foundation
import ImageIO
import Vision

struct Foco: Encodable { let kind: String; let box: [Double]; let scene: [Double]? }   // scene: a cena toda, quando o rosto é pequeno
func caixa(_ l: [CGRect]) -> [Double] {   // a união, com o zero no alto
    let u = l.dropFirst().reduce(l[0]) { $0.union($1) }
    return [u.minX, 1 - u.maxY, u.maxX, 1 - u.minY].map { (min(1, max(0, Double($0))) * 1e4).rounded() / 1e4 }
}
func maiores(_ l: [CGRect], _ parte: CGFloat) -> [CGRect] { let m = l.map { $0.width * $0.height }.max() ?? 0; return l.filter { $0.width * $0.height >= m * parte } }
var saida: [String: Foco] = [:]
for arq in CommandLine.arguments.dropFirst() {
    let opc = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceThumbnailMaxPixelSize: 1280, kCGImageSourceCreateThumbnailWithTransform: true] as CFDictionary
    guard let f = CGImageSourceCreateWithURL(URL(fileURLWithPath: arq) as CFURL, nil), let img = CGImageSourceCreateThumbnailAtIndex(f, 0, opc) else { continue }
    let rostos = VNDetectFaceRectanglesRequest(), gente = VNDetectHumanRectanglesRequest(), olhar = VNGenerateAttentionBasedSaliencyImageRequest(), objeto = VNGenerateObjectnessBasedSaliencyImageRequest()
    gente.upperBodyOnly = false
    let h = VNImageRequestHandler(cgImage: img, options: [:])
    for r in [rostos, gente, olhar, objeto] as [VNRequest] { try? h.perform([r]) }
    let caras = maiores((rostos.results ?? []).filter { $0.confidence > 0.55 && $0.boundingBox.height > 0.03 }.map(\.boundingBox), 0.35)
    let corpos = maiores((gente.results ?? []).filter { $0.confidence > 0.45 && $0.boundingBox.height > 0.12 }.map(\.boundingBox), 0.35)
    let chama = (olhar.results?.first?.salientObjects ?? []).map(\.boundingBox), coisas = maiores((objeto.results?.first?.salientObjects ?? []).map(\.boundingBox), 0.35)
    let cena = chama.isEmpty ? (coisas.isEmpty ? nil : caixa(coisas)) : caixa(chama)
    if !caras.isEmpty { saida[arq] = Foco(kind: "face", box: caixa(caras), scene: cena) }
    else if !corpos.isEmpty { saida[arq] = Foco(kind: "person", box: caixa(corpos), scene: cena) }
    else if !coisas.isEmpty { saida[arq] = Foco(kind: "object", box: caixa(coisas), scene: cena) }
    else if !chama.isEmpty { saida[arq] = Foco(kind: "look", box: caixa(chama), scene: cena) }
}
let e = JSONEncoder(); e.outputFormatting = [.withoutEscapingSlashes, .sortedKeys]
print(String(data: try! e.encode(saida), encoding: .utf8)!)
