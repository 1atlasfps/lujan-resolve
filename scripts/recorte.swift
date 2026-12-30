// Recorta a pessoa de um trecho de vídeo com o recurso do próprio macOS (Vision). Não usa internet.
// Compilar: swiftc -O recorte.swift -o ~/.edicao/bin/recorte
// Uso: recorte <largura> <altura> < quadros BGRA crus > máscaras cinza cruas (branco = pessoa)
import CoreVideo
import Foundation
import Vision

let w = Int(CommandLine.arguments[1])!, h = Int(CommandLine.arguments[2])!
let entrada = FileHandle.standardInput, saida = FileHandle.standardOutput
let pedido = VNGeneratePersonSegmentationRequest()
pedido.qualityLevel = .accurate
pedido.outputPixelFormat = kCVPixelFormatType_OneComponent8
let sequencia = VNSequenceRequestHandler()
let tam = w * h * 4
var guardado = Data()
while true {
    let segue: Bool = autoreleasepool {
        while guardado.count < tam {
            guard let d = try? entrada.read(upToCount: tam - guardado.count), !d.isEmpty else { return false }
            guardado.append(d)
        }
        var px: CVPixelBuffer?
        CVPixelBufferCreate(nil, w, h, kCVPixelFormatType_32BGRA, [kCVPixelBufferIOSurfacePropertiesKey: [:]] as CFDictionary, &px)
        CVPixelBufferLockBaseAddress(px!, [])
        let passo = CVPixelBufferGetBytesPerRow(px!), base = CVPixelBufferGetBaseAddress(px!)!
        guardado.withUnsafeBytes { o in for y in 0..<h { memcpy(base + y * passo, o.baseAddress! + y * w * 4, w * 4) } }
        CVPixelBufferUnlockBaseAddress(px!, [])
        guardado = Data()
        try? sequencia.perform([pedido], on: px!)
        guard let m = pedido.results?.first?.pixelBuffer else { FileHandle.standardError.write("sem máscara\n".data(using: .utf8)!); exit(1) }
        CVPixelBufferLockBaseAddress(m, .readOnly)
        let mw = CVPixelBufferGetWidth(m), mh = CVPixelBufferGetHeight(m), mp = CVPixelBufferGetBytesPerRow(m), mb = CVPixelBufferGetBaseAddress(m)!
        var linha = Data(capacity: mw * mh + 8)
        for v in [Int32(mw), Int32(mh)] { withUnsafeBytes(of: v.littleEndian) { linha.append(contentsOf: $0) } }
        for y in 0..<mh { linha.append(Data(bytes: mb + y * mp, count: mw)) }
        CVPixelBufferUnlockBaseAddress(m, .readOnly)
        saida.write(linha)
        return true
    }
    if !segue { break }
}
