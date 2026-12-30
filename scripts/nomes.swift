// Diz a classe de cada palavra falada (nome de coisa, nome próprio, verbo…), para sugerir onde cabe uma imagem.
// Uso: echo '{"words":["pulga","atrás"],"lang":"pt"}' | nomes   →   ["Noun","Adverb"]
import Foundation
import NaturalLanguage

struct Pedido: Decodable { let words: [String]; let lang: String? }
guard let p = try? JSONDecoder().decode(Pedido.self, from: FileHandle.standardInput.readDataToEndOfFile()) else {
    FileHandle.standardError.write("pedido inválido\n".data(using: .utf8)!); exit(1)
}
var texto = "", inicio: [Int] = []
for w in p.words { inicio.append(texto.utf16.count); texto += w + " " }
let tagger = NLTagger(tagSchemes: [.lexicalClass, .nameType])
tagger.string = texto
if let l = p.lang, !l.isEmpty, l != "auto" { tagger.setLanguage(NLLanguage(rawValue: l), range: texto.startIndex..<texto.endIndex) }
var saida: [String] = []
for (i, w) in p.words.enumerated() {
    // a primeira letra da palavra decide: pontuação e aspas ficam de fora
    let salto = w.unicodeScalars.prefix(while: { !CharacterSet.alphanumerics.contains($0) }).reduce(0) { $0 + String($1).utf16.count }
    let onde = String.Index(utf16Offset: min(inicio[i] + salto, max(0, texto.utf16.count - 1)), in: texto)
    let nome = tagger.tag(at: onde, unit: .word, scheme: .nameType).0?.rawValue ?? ""
    let classe = tagger.tag(at: onde, unit: .word, scheme: .lexicalClass).0?.rawValue ?? ""
    saida.append(["PersonalName", "PlaceName", "OrganizationName"].contains(nome) ? nome : classe)
}
print(String(data: try! JSONEncoder().encode(saida), encoding: .utf8)!)
