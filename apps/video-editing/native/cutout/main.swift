// cutout <entrada> <saida.png>: recorta o(s) sujeito(s) com o Vision e grava PNG com alpha (lado maior <= 1600).
// Saídas: 0 ok, 2 nada encontrado, 3 macOS < 14, 1 erro.
import Foundation
import CoreImage
import Vision
import ImageIO
import UniformTypeIdentifiers

let args = CommandLine.arguments
guard args.count == 3 else {
  FileHandle.standardError.write(Data("uso: cutout <entrada> <saida.png>\n".utf8))
  exit(1)
}

@available(macOS 14.0, *)
func run(_ input: String, _ output: String) -> Int32 {
  do {
    let url = URL(fileURLWithPath: input)
    guard let src = CIImage(contentsOf: url, options: [.applyOrientationProperty: true]) else { return 1 }
    let handler = VNImageRequestHandler(ciImage: src, options: [:])
    let request = VNGenerateForegroundInstanceMaskRequest()
    try handler.perform([request])
    guard let obs = request.results?.first, !obs.allInstances.isEmpty else { return 2 }
    let buffer = try obs.generateMaskedImage(ofInstances: obs.allInstances, from: handler, croppedToInstancesExtent: true)
    var img = CIImage(cvPixelBuffer: buffer)
    let longer = max(img.extent.width, img.extent.height)
    if longer > 1600 {
      let s = 1600 / longer
      img = img.transformed(by: CGAffineTransform(scaleX: s, y: s))
    }
    let ctx = CIContext()
    guard let cg = ctx.createCGImage(img, from: img.extent, format: .RGBA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)) else { return 1 }
    guard let dest = CGImageDestinationCreateWithURL(URL(fileURLWithPath: output) as CFURL, UTType.png.identifier as CFString, 1, nil) else { return 1 }
    CGImageDestinationAddImage(dest, cg, nil)
    return CGImageDestinationFinalize(dest) ? 0 : 1
  } catch {
    FileHandle.standardError.write(Data("erro: \(error)\n".utf8))
    return 1
  }
}

if #available(macOS 14.0, *) {
  exit(run(args[1], args[2]))
} else {
  exit(3)
}
