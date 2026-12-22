// LiveVoice - the mic and the speaker of a Gemini Live session.
// Both run on one engine with macOS voice processing, which takes Gemini's
// own voice out of the mic, so it does not answer itself on loudspeakers.
import AVFoundation

final class LiveVoice {
	var onMic: ((Data) -> Void)? // 16 kHz mono 16-bit, on the main queue
	var on = true { didSet { if !on { hush() } } } // off: the mic stays on, nothing is played
	private var engine: AVAudioEngine?
	private var player = AVAudioPlayerNode()
	private var watch: NSObjectProtocol?
	private let heard = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true)!
	private let spoken = AVAudioFormat(standardFormatWithSampleRate: 24000, channels: 1)!

	func start() throws {
		stop()
		let e = AVAudioEngine(), p = AVAudioPlayerNode()
		try e.inputNode.setVoiceProcessingEnabled(true)
		// Without this macOS turns every other app's sound far down.
		e.inputNode.voiceProcessingOtherAudioDuckingConfiguration = .init(enableAdvancedDucking: false, duckingLevel: .min)
		e.attach(p)
		e.connect(p, to: e.mainMixerNode, format: spoken)
		let from = e.inputNode.outputFormat(forBus: 0)
		// Voice processing can report many channels; the clean voice is the first.
		guard from.sampleRate > 0, let mono = AVAudioFormat(standardFormatWithSampleRate: from.sampleRate, channels: 1),
			let conv = AVAudioConverter(from: mono, to: heard) else {
			throw NSError(domain: "LiveVoice", code: 1, userInfo: [NSLocalizedDescriptionKey: "no microphone"])
		}
		// With a Bluetooth headset the engine starts only when the output runs in the mic's format.
		e.connect(e.mainMixerNode, to: e.outputNode, format: mono)
		e.inputNode.installTap(onBus: 0, bufferSize: 4800, format: from) { [weak self, heard] buf, _ in
			guard let d = LiveVoice.convert(buf, mono, conv, heard) else { return }
			DispatchQueue.main.async { if self?.engine === e { self?.onMic?(d) } }
		}
		e.prepare()
		try e.start()
		p.play()
		engine = e; player = p
		// AirPods on or off stops the engine: build a new one on the new device.
		watch = NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange,
			object: e, queue: .main) { [weak self] _ in
			DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
				guard let self, self.engine === e, !e.isRunning else { return }
				do { try self.start() } catch { log("live: mic lost: \(error.localizedDescription)") }
			}
		}
	}

	func stop() {
		if let watch { NotificationCenter.default.removeObserver(watch) }
		watch = nil
		player.stop()
		engine?.inputNode.removeTap(onBus: 0)
		engine?.stop()
		engine = nil
	}

	/// Play a piece of Gemini's answer: 24 kHz mono 16-bit.
	func play(_ d: Data) {
		let n = d.count / 2
		guard on, n > 0, engine?.isRunning == true,
			let buf = AVAudioPCMBuffer(pcmFormat: spoken, frameCapacity: AVAudioFrameCount(n)),
			let out = buf.floatChannelData?[0] else { return }
		buf.frameLength = AVAudioFrameCount(n)
		d.withUnsafeBytes { raw in
			for i in 0..<n { out[i] = Float(Int16(littleEndian: raw.loadUnaligned(fromByteOffset: i * 2, as: Int16.self))) / 32768 }
		}
		player.scheduleBuffer(buf)
	}

	/// Drop what is still to be played: you started to talk, or turned the voice off.
	func hush() {
		player.stop()
		if engine?.isRunning == true { player.play() }
	}

	private static func convert(_ buf: AVAudioPCMBuffer, _ mono: AVAudioFormat, _ conv: AVAudioConverter,
		_ to: AVAudioFormat) -> Data? {
		guard let src = buf.floatChannelData?[0],
			let one = AVAudioPCMBuffer(pcmFormat: mono, frameCapacity: buf.frameLength) else { return nil }
		one.frameLength = buf.frameLength
		one.floatChannelData![0].update(from: src, count: Int(buf.frameLength))
		let cap = AVAudioFrameCount(Double(buf.frameLength) * to.sampleRate / mono.sampleRate) + 32
		guard let out = AVAudioPCMBuffer(pcmFormat: to, frameCapacity: cap) else { return nil }
		var fed = false
		var err: NSError?
		conv.convert(to: out, error: &err) { _, status in
			if fed { status.pointee = .noDataNow; return nil }
			fed = true; status.pointee = .haveData; return one
		}
		guard err == nil, out.frameLength > 0, let p = out.int16ChannelData?[0] else { return nil }
		return Data(bytes: p, count: Int(out.frameLength) * 2)
	}
}
