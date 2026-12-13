import AVFoundation
import CoreImage
// usage: film.swift spec.json out.mp4
// spec: {"width":472,"kbps":1000,"parts":[{"file":"...","from":0,"to":9,"speed":1.5,"bands":[[from,to,top,bottom,left,right]]}]}
// "audio": true keeps the recording's sound (use it only with parts at speed 1, or voices change pitch).
// Bands use the SOURCE clip's own times; top/bottom/left/right are fractions of the frame (top from the top).
struct Part: Decodable { let file: String; let from: Double; let to: Double; let speed: Double; let bands: [[Double]]? }
struct Spec: Decodable { let width: Double; let kbps: Double?; let cropTop: Double?; let audio: Bool?; let parts: [Part] }
let a = CommandLine.arguments
let spec = try! JSONDecoder().decode(Spec.self, from: Data(contentsOf: URL(fileURLWithPath: a[1])))
let outURL = URL(fileURLWithPath: a[2]); try? FileManager.default.removeItem(at: outURL)
func T(_ s: Double) -> CMTime { CMTime(seconds: s, preferredTimescale: 600) }
let comp = AVMutableComposition()
let track = comp.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid)!
let sound = spec.audio == true ? comp.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid) : nil
var cursor = 0.0
var bands: [(Double, Double, Double, Double, Double, Double)] = []
var size = CGSize.zero
for p in spec.parts {
  let asset = AVURLAsset(url: URL(fileURLWithPath: p.file))
  let src = asset.tracks(withMediaType: .video)[0]
  if size == .zero { size = src.naturalSize }
  let range = CMTimeRange(start: T(p.from), end: T(p.to))
  try! track.insertTimeRange(range, of: src, at: T(cursor))
  if let sound, let a = asset.tracks(withMediaType: .audio).first { try! sound.insertTimeRange(range, of: a, at: T(cursor)) }
  let outDur = (p.to - p.from) / p.speed
  track.scaleTimeRange(CMTimeRange(start: T(cursor), duration: range.duration), toDuration: T(outDur))
  for b in p.bands ?? [] {
    let s = max(b[0], p.from), e = min(b[1], p.to); if e <= s { continue }
    bands.append((cursor + (s - p.from) / p.speed, cursor + (e - p.from) / p.speed, b[2], b[3], b[4], b[5]))
  }
  cursor += outDur
}
let scale = spec.width / Double(size.width)
let top = spec.cropTop ?? 0
let W = Int(spec.width / 2) * 2, H = Int(Double(size.height) * (1 - top) * scale / 2) * 2
let vc = AVMutableVideoComposition(asset: comp) { req in
  let t = CMTimeGetSeconds(req.compositionTime)
  var img = req.sourceImage
  let ext = img.extent
  for b in bands where t >= b.0 - 0.05 && t < b.1 + 0.05 {
    let r = CGRect(x: ext.minX + ext.width * b.4, y: ext.minY + ext.height * (1 - b.3), width: ext.width * (b.5 - b.4), height: ext.height * (b.3 - b.2))
    let hidden = img.cropped(to: r).clampedToExtent()
      .applyingFilter("CIPixellate", parameters: [kCIInputScaleKey: 90, kCIInputCenterKey: CIVector(x: r.midX, y: r.midY)])
      .applyingGaussianBlur(sigma: 50).cropped(to: r)
    let solid = CIImage(color: CIColor(red: 0.5, green: 0.5, blue: 0.52, alpha: 1)).cropped(to: r)
    img = hidden.composited(over: solid).composited(over: img)
  }
  req.finish(with: img.cropped(to: CGRect(x: ext.minX, y: ext.minY, width: ext.width, height: ext.height * (1 - top))).transformed(by: CGAffineTransform(scaleX: CGFloat(scale), y: CGFloat(scale))).cropped(to: CGRect(x: 0, y: 0, width: W, height: H)), context: nil)
}
vc.renderSize = CGSize(width: W, height: H)
vc.frameDuration = CMTime(value: 1, timescale: 30)
let reader = try! AVAssetReader(asset: comp)
let rout = AVAssetReaderVideoCompositionOutput(videoTracks: [track], videoSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange])
rout.videoComposition = vc
reader.add(rout)
let writer = try! AVAssetWriter(outputURL: outURL, fileType: .mp4)
writer.shouldOptimizeForNetworkUse = true
let win = AVAssetWriterInput(mediaType: .video, outputSettings: [
  AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: W, AVVideoHeightKey: H,
  AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: (spec.kbps ?? 1000) * 1000, AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel, AVVideoMaxKeyFrameIntervalKey: 60] as [String: Any]])
win.expectsMediaDataInRealTime = false
writer.add(win)
var aout: AVAssetReaderAudioMixOutput? = nil, ain: AVAssetWriterInput? = nil
if let sound {
  aout = AVAssetReaderAudioMixOutput(audioTracks: [sound], audioSettings: [AVFormatIDKey: kAudioFormatLinearPCM])
  reader.add(aout!)
  ain = AVAssetWriterInput(mediaType: .audio, outputSettings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVNumberOfChannelsKey: 1, AVSampleRateKey: 44100, AVEncoderBitRateKey: 64000])
  ain!.expectsMediaDataInRealTime = false
  writer.add(ain!)
}
reader.startReading(); writer.startWriting(); writer.startSession(atSourceTime: .zero)
let sem = DispatchSemaphore(value: 0)
let both = DispatchGroup()
if let ain, let aout {
  both.enter()
  ain.requestMediaDataWhenReady(on: DispatchQueue(label: "a")) {
    while ain.isReadyForMoreMediaData {
      if let buf = aout.copyNextSampleBuffer() { ain.append(buf) } else { ain.markAsFinished(); both.leave(); return }
    }
  }
}
win.requestMediaDataWhenReady(on: DispatchQueue(label: "w")) {
  while win.isReadyForMoreMediaData {
    if let buf = rout.copyNextSampleBuffer() { win.append(buf) }
    else { win.markAsFinished(); both.notify(queue: .global()) { writer.finishWriting { sem.signal() } }; return }
  }
}
sem.wait()
print(writer.status == .completed ? "ok \(W)x\(H) \(cursor)s" : "failed \(String(describing: writer.error)) \(String(describing: reader.error))")
