// Localiza o rosto ao longo do vídeo com o detector do próprio macOS (Vision). Não usa internet.
// Compilar: swiftc -O rostos.swift -o ~/.edicao/bin/rostos
// Uso: rostos <vídeo> <passo em segundos> > rostos.json
// Saída: lista de [tempo, x, y, largura, altura, olhosX, olhosY], tudo de 0 a 1, com a origem no canto superior esquerdo.
import AVFoundation
import Foundation
import Vision

let args = CommandLine.arguments
let asset = AVURLAsset(url: URL(fileURLWithPath: args[1]))
let passo = Double(args[2]) ?? 0.2
let gerador = AVAssetImageGenerator(asset: asset)
gerador.appliesPreferredTrackTransform = true
gerador.requestedTimeToleranceBefore = CMTime(value: 1, timescale: 60)
gerador.requestedTimeToleranceAfter = CMTime(value: 1, timescale: 60)

func media(_ p: [CGPoint]) -> CGPoint {
    CGPoint(x: p.map(\.x).reduce(0, +) / CGFloat(p.count), y: p.map(\.y).reduce(0, +) / CGFloat(p.count))
}

let duracao = CMTimeGetSeconds(asset.duration)
var linhas: [String] = []
var t = 0.0
while t < duracao {
    autoreleasepool {
        guard let img = try? gerador.copyCGImage(at: CMTime(seconds: t, preferredTimescale: 600), actualTime: nil) else { return }
        let pedido = VNDetectFaceLandmarksRequest()
        try? VNImageRequestHandler(cgImage: img, options: [:]).perform([pedido])
        guard let f = (pedido.results ?? []).max(by: { $0.boundingBox.width < $1.boundingBox.width }) else { return }
        let b = f.boundingBox
        var olhos = CGPoint(x: 0.5, y: 0.6)
        if let e = f.landmarks?.leftEye?.normalizedPoints, let d = f.landmarks?.rightEye?.normalizedPoints, !e.isEmpty, !d.isEmpty {
            olhos = media(e + d)
        }
        let v: [Double] = [t, Double(b.minX), Double(1 - b.maxY), Double(b.width), Double(b.height),
                           Double(b.minX + olhos.x * b.width), Double(1 - (b.minY + olhos.y * b.height))]
        linhas.append("[" + v.map { String(format: "%.4f", $0) }.joined(separator: ",") + "]")
    }
    t += passo
}
print("[\n" + linhas.joined(separator: ",\n") + "\n]")
