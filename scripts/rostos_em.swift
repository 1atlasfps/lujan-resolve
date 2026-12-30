// Onde está o rosto em alguns instantes de um vídeo, com o detector do próprio Mac. Rápido: aceita o quadro-chave mais perto.
// Uso: rostos_em <vídeo> <t1,t2,…>   Saída, uma linha por instante com rosto: [t, x, y, largura, altura] de 0 a 1, origem no alto à esquerda.
import AVFoundation
import Foundation
import Vision
let a = CommandLine.arguments
guard a.count > 2 else { exit(2) }
let g = AVAssetImageGenerator(asset: AVURLAsset(url: URL(fileURLWithPath: a[1])))
g.appliesPreferredTrackTransform = true; g.maximumSize = CGSize(width: 960, height: 960)
g.requestedTimeToleranceBefore = CMTime(value: 1, timescale: 2); g.requestedTimeToleranceAfter = CMTime(value: 1, timescale: 2)
for t in a[2].split(separator: ",").compactMap({ Double($0) }) {
  autoreleasepool {
    guard let img = try? g.copyCGImage(at: CMTime(seconds: t, preferredTimescale: 600), actualTime: nil) else { return }
    let q = VNDetectFaceRectanglesRequest(); try? VNImageRequestHandler(cgImage: img, options: [:]).perform([q])
    guard let b = (q.results ?? []).max(by: { $0.boundingBox.width < $1.boundingBox.width })?.boundingBox else { return }
    print(String(format: "[%.3f,%.4f,%.4f,%.4f,%.4f]", t, b.minX, 1 - b.maxY, b.width, b.height))
  }
}
