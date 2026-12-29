// Dictate - press F14 to talk, F14 again to paste the text. Menu bar app.
// Esc cancels: while recording, nothing is sent; while transcribing, nothing
// is pasted. Esc is taken only during those two states. The menu's "Delete
// Recordings and Logs…" moves every clip and the log to the Trash.
//
// Mixed Tamil and English speech comes out as Tanglish. The clip goes to a
// Gemini model on OpenRouter first; offline, local whisper.cpp plus an Ollama
// model do the same job. While it records, an animated white frame lights
// the screen edges; it runs faster while transcribing.
//
// The mic stays open for 5 minutes after each use, so the next press is
// instant (Bluetooth mics such as AirPods take ~2 s to wake). While it is
// open, AirPods play in call quality. The Tink sound means: talk now.
//
// Env vars: DICTATE_CLOUD_MODEL (default google/gemini-3.8-flash).
// Files: key from ~/dot_local/config/api_keys.sh (OPENROUTER_API_KEY); models
// in ~/.local/share/whisper/; clips in ~/.local/share/dictate/clips/ (newest
// 100, wav + txt); log in ~/Library/Logs/dictate.log.
// Needs: Microphone and Accessibility permission.
import AppKit
import AVFoundation
import Carbon.HIToolbox

// MARK: - Settings

let home = NSHomeDirectory()
let cloudModel = ProcessInfo.processInfo.environment["DICTATE_CLOUD_MODEL"] ?? "google/gemini-3.8-flash"
let keyFile = home + "/dot_local/config/api_keys.sh"
let whisperModel = home + "/.local/share/whisper/ggml-large-v3-turbo-q5_0.bin"
let vadModel = home + "/.local/share/whisper/ggml-silero-v5.1.2.bin"
let ollamaModel = "qwen3:14b"
/// A test keeps its clips apart, so it never pushes out a real one.
let clipsDir = CommandLine.arguments.dropFirst().first == "--dictate"
	? NSTemporaryDirectory() + "dictate-test-\(getpid())" : home + "/.local/share/dictate/clips"
let logFile = home + "/Library/Logs/dictate.log"
let warmSeconds: TimeInterval = 300 // mic stays open this long after a use
let keepClips = 100
let tanglishRule = """
	The speaker mixes Tamil and English. Write it in Tanglish: Tamil words in \
	English letters the way Tamil speakers text, English words in normal English \
	spelling. Output only the text, nothing else.
	"""

func log(_ s: String) {
	let line = "\(Date()) \(s)\n"
	if let h = FileHandle(forWritingAtPath: logFile) {
		h.seekToEndOfFile(); h.write(line.data(using: .utf8)!); h.closeFile()
	} else {
		try? line.write(toFile: logFile, atomically: true, encoding: .utf8)
	}
}

func sound(_ name: String) { NSSound(named: NSSound.Name(name))?.play() }

// MARK: - Recorder: system default mic, 16 kHz mono 16-bit

final class Recorder {
	private var engine = AVAudioEngine(), watch: NSObjectProtocol?
	private let target = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000,
		channels: 1, interleaved: true)!
	private var converter: AVAudioConverter?
	private let lock = NSLock()
	private var samples: [Int16] = []
	private var recording = false
	private var live = false // a non-zero sample arrived since start
	private var idle: Timer?
	var onLive: (() -> Void)?
	var clip: [Int16]? // for tests: this in place of the mic

	func start() throws {
		idle?.invalidate()
		if let clip { samples = clip; return }
		lock.lock(); samples = []; live = false; recording = true; lock.unlock()
		guard !engine.isRunning else { return }
		// A new engine each time: an old one remembers the mic's old format, and then installTap ends the app.
		close()
		if let watch { NotificationCenter.default.removeObserver(watch) }
		engine = AVAudioEngine()
		// A device change (AirPods on or off) stops the engine: the next start makes a new one.
		watch = NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange,
			object: engine, queue: .main) { [weak self] _ in self?.close() }
		let input = engine.inputNode, format = input.outputFormat(forBus: 0)
		guard format.sampleRate > 0, format.channelCount > 0 else {
			throw NSError(domain: "Recorder", code: 1, userInfo: [NSLocalizedDescriptionKey: "no microphone"])
		}
		converter = AVAudioConverter(from: format, to: target)
		input.installTap(onBus: 0, bufferSize: 2048, format: format) { [weak self] buf, _ in
			self?.take(buf)
		}
		engine.prepare()
		try engine.start()
	}

	func stop() -> [Int16] {
		lock.lock(); recording = false; let s = samples; samples = []; lock.unlock()
		idle?.invalidate()
		idle = Timer.scheduledTimer(withTimeInterval: warmSeconds, repeats: false) { [weak self] _ in
			self?.close()
		}
		return s
	}

	func close() {
		engine.stop()
		engine.inputNode.removeTap(onBus: 0)
		converter = nil
	}

	private func take(_ buf: AVAudioPCMBuffer) {
		guard let conv = converter else { return }
		let cap = AVAudioFrameCount(Double(buf.frameLength) * 16000 / buf.format.sampleRate) + 32
		guard let out = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: cap) else { return }
		var fed = false
		var err: NSError?
		conv.convert(to: out, error: &err) { _, status in
			if fed { status.pointee = .noDataNow; return nil }
			fed = true; status.pointee = .haveData; return buf
		}
		guard err == nil, let p = out.int16ChannelData?[0] else { return }
		let chunk = UnsafeBufferPointer(start: p, count: Int(out.frameLength))
		lock.lock(); defer { lock.unlock() }
		guard recording else { return }
		if !live {
			// A waking Bluetooth mic sends exact zeros: drop them, start at real sound.
			guard chunk.contains(where: { $0 > 8 || $0 < -8 }) else { return }
			live = true
			let cb = onLive
			DispatchQueue.main.async { cb?() }
		}
		samples.append(contentsOf: chunk)
	}
}

func wav(_ s: [Int16]) -> Data {
	var d = Data()
	func put<T: FixedWidthInteger>(_ v: T) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
	let bytes = UInt32(s.count * 2)
	d.append(contentsOf: Array("RIFF".utf8)); put(36 + bytes)
	d.append(contentsOf: Array("WAVEfmt ".utf8)); put(UInt32(16)); put(UInt16(1)); put(UInt16(1))
	put(UInt32(16000)); put(UInt32(32000)); put(UInt16(2)); put(UInt16(16))
	d.append(contentsOf: Array("data".utf8)); put(bytes)
	s.withUnsafeBytes { d.append(contentsOf: $0) }
	return d
}

/// The sound in a 16-bit wav file, as it lies there.
func sound(inWav path: String) -> Data? {
	guard let d = FileManager.default.contents(atPath: path), let at = d.range(of: Data("data".utf8)),
		d.count > at.upperBound + 4 else { return nil }
	return Data(d[(at.upperBound + 4)...])
}

// MARK: - Speech to text

func run(_ path: String, _ args: [String]) -> String {
	let p = Process()
	p.executableURL = URL(fileURLWithPath: path)
	p.arguments = args
	let out = Pipe()
	p.standardOutput = out
	p.standardError = FileHandle.nullDevice
	do { try p.run() } catch { log("run \(path): \(error)"); return "" }
	let data = out.fileHandleForReading.readDataToEndOfFile()
	p.waitUntilExit()
	return String(data: data, encoding: .utf8) ?? ""
}

func post(_ url: String, _ body: [String: Any], key: String? = nil, timeout: TimeInterval) -> [String: Any]? {
	var req = URLRequest(url: URL(string: url)!, timeoutInterval: timeout)
	req.httpMethod = "POST"
	req.setValue("application/json", forHTTPHeaderField: "Content-Type")
	if let key { req.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization") }
	req.httpBody = try? JSONSerialization.data(withJSONObject: body)
	var result: [String: Any]?
	let done = DispatchSemaphore(value: 0)
	URLSession.shared.dataTask(with: req) { data, _, error in
		if let error { log("post \(url): \(error.localizedDescription)") }
		if let data { result = try? JSONSerialization.jsonObject(with: data) as? [String: Any] }
		done.signal()
	}.resume()
	done.wait()
	return result
}

func clean(_ s: String?) -> String? {
	let t = (s ?? "").split(whereSeparator: \.isNewline).joined(separator: " ")
		.trimmingCharacters(in: .whitespaces)
	return t.isEmpty ? nil : t
}

/// Whether someone speaks in the clip. A model asked to write down silence makes
/// words up. When the detector is missing or fails, the answer is yes.
func hasSpeech(_ path: String) -> Bool {
	!run("/opt/homebrew/bin/whisper-vad-speech-segments", ["-vm", vadModel, "-vt", "0.3", "-np", "-f", path])
		.contains("Detected 0 speech segments")
}

/// Gemini on OpenRouter: hears the audio and writes Tanglish in one step.
func cloud(_ audio: Data) -> String? {
	let key = run("/bin/bash", ["-c", "source \"$1\" >/dev/null 2>&1; printf %s \"$OPENROUTER_API_KEY\"", "_", keyFile])
	guard !key.isEmpty else { log("cloud: no OPENROUTER_API_KEY in \(keyFile)"); return nil }
	let body: [String: Any] = [
		"model": cloudModel, "temperature": 0,
		"messages": [
			["role": "system", "content": "Transcribe the speech. " + tanglishRule],
			["role": "user", "content": [["type": "input_audio",
				"input_audio": ["data": audio.base64EncodedString(), "format": "wav"]]]],
		],
	]
	let r = post("https://openrouter.ai/api/v1/chat/completions", body, key: key, timeout: 20)
	let msg = ((r?["choices"] as? [[String: Any]])?.first?["message"] as? [String: Any])?["content"] as? String
	if msg == nil { log("cloud: no answer \(String(describing: r?["error"]))") }
	return clean(msg)
}

/// Offline: whisper.cpp in Tamil mode, then an Ollama model writes Tanglish.
func local(_ path: String) -> (raw: String?, text: String?) {
	let raw = clean(run("/opt/homebrew/bin/whisper-cli", ["-m", whisperModel, "-l", "ta", "-nt", "-np",
		"-sns", "--vad", "-vm", vadModel, "-vp", "300", "-f", path]))
	guard let raw else { return (nil, nil) }
	let r = post("http://localhost:11434/api/generate", [
		"model": ollamaModel, "think": false, "stream": false, "keep_alive": "30m",
		"options": ["temperature": 0],
		"system": "Convert dictated Tamil-script text to Tanglish. English loanwords written in Tamil script (மீட்டிங் = meeting) become the English word. " + tanglishRule,
		"prompt": raw,
	], timeout: 30)
	return (raw, clean(r?["response"] as? String) ?? raw)
}

// MARK: - Border: animated white frame, square outside, rounded inside

final class Overlay {
	private var windows: [NSWindow] = []
	let width: CGFloat = 12, radius: CGFloat = 14

	func show(busy: Bool) {
		hide()
		let start = CACurrentMediaTime()
		let fps = CAFrameRateRange(minimum: 20, maximum: 30, preferred: 30)
		for screen in NSScreen.screens { // fresh each time, so new displays get one too
			let w = NSWindow(contentRect: screen.frame, styleMask: .borderless, backing: .buffered, defer: false)
			w.isOpaque = false; w.backgroundColor = .clear; w.hasShadow = false
			w.ignoresMouseEvents = true; w.level = .screenSaver; w.isReleasedWhenClosed = false
			w.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenAuxiliary]
			let view = NSView(frame: NSRect(origin: .zero, size: screen.frame.size))
			view.wantsLayer = true
			view.layer?.addSublayer(frame(view.bounds, busy: busy, start: start, fps: fps))
			w.contentView = view
			w.orderFrontRegardless()
			windows.append(w)
		}
	}

	func hide() { windows.forEach { $0.orderOut(nil) }; windows = [] }

	private func shape(_ b: CGRect) -> CAShapeLayer {
		let s = CAShapeLayer()
		s.frame = b
		let path = CGMutablePath()
		path.addRect(b)
		path.addRoundedRect(in: b.insetBy(dx: width, dy: width), cornerWidth: radius, cornerHeight: radius)
		s.path = path; s.fillRule = .evenOdd; s.fillColor = NSColor.white.cgColor
		return s
	}

	private func frame(_ b: CGRect, busy: Bool, start: CFTimeInterval, fps: CAFrameRateRange) -> CALayer {
		let root = CALayer(); root.frame = b
		// Base: white frame with a glow that breathes.
		let base = shape(b)
		base.shadowColor = NSColor.white.cgColor; base.shadowRadius = 14
		base.shadowOffset = .zero; base.shadowOpacity = 1
		let breathe = CABasicAnimation(keyPath: "opacity")
		breathe.fromValue = 0.3; breathe.toValue = 0.8
		breathe.beginTime = start; breathe.preferredFrameRateRange = fps
		breathe.duration = busy ? 0.5 : 1.6; breathe.autoreverses = true; breathe.repeatCount = .infinity
		breathe.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
		base.add(breathe, forKey: "breathe")
		root.addSublayer(base)
		// Shimmer: a conic gradient spun behind a frame-shaped mask.
		let shine = CALayer(); shine.frame = b; shine.mask = shape(b)
		let side = hypot(b.width, b.height)
		let grad = CAGradientLayer()
		grad.type = .conic
		grad.bounds = CGRect(x: 0, y: 0, width: side, height: side)
		grad.position = CGPoint(x: b.midX, y: b.midY)
		grad.startPoint = CGPoint(x: 0.5, y: 0.5); grad.endPoint = CGPoint(x: 0.5, y: 0)
		let clear = NSColor.white.withAlphaComponent(0).cgColor, white = NSColor.white.cgColor
		grad.colors = [clear, clear, white, clear, clear, white, clear]
		grad.locations = [0, 0.1, 0.25, 0.4, 0.6, 0.75, 0.9]
		let spin = CABasicAnimation(keyPath: "transform.rotation.z")
		spin.fromValue = 0; spin.toValue = -2 * Double.pi
		spin.beginTime = start; spin.preferredFrameRateRange = fps
		spin.duration = busy ? 0.9 : 3.0; spin.repeatCount = .infinity
		grad.add(spin, forKey: "spin")
		shine.addSublayer(grad)
		// A mask clips its own layer's shadow, so the glow sits on a parent.
		let glow = CALayer(); glow.frame = b; glow.addSublayer(shine)
		glow.shadowColor = NSColor.white.cgColor; glow.shadowRadius = 24
		glow.shadowOffset = .zero; glow.shadowOpacity = 1
		root.addSublayer(glow)
		return root
	}
}

// MARK: - Controller: idle -> recording -> busy -> idle

final class Controller {
	enum State { case idle, recording, busy }
	private(set) var state = State.idle
	private var run = 0 // bumped on cancel, so a late transcript is dropped
	let recorder = Recorder()
	let overlay = Overlay()
	var onText: ((String?, String) -> Void)? // for tests: gets the text, so nothing is pasted

	init() { recorder.onLive = { [weak self] in if self?.state == .recording { sound("Tink") } } }

	/// F14.
	func toggle() {
		switch state {
		case .idle:
			do { try recorder.start() } catch {
				log("mic: \(error)"); sound("Basso"); return
			}
			state = .recording
			escKey(on: true)
			overlay.show(busy: false)
		case .recording:
			let samples = recorder.stop()
			state = .busy
			overlay.show(busy: true)
			sound("Pop")
			let id = run
			DispatchQueue.global(qos: .userInitiated).async { self.finish(samples, id) }
		case .busy:
			sound("Basso") // still transcribing: ignore the press
		}
	}

	func cancel() {
		guard state != .idle else { return }
		if state == .recording { _ = recorder.stop() }
		run += 1
		state = .idle
		escKey(on: false)
		overlay.hide()
		sound("Funk")
		log("cancelled")
	}

	private func finish(_ samples: [Int16], _ id: Int) {
		var text: String?, raw: String?, via = "none"
		let audio = wav(samples)
		let ts = DateFormatter.stamp.string(from: Date())
		try? FileManager.default.createDirectory(atPath: clipsDir, withIntermediateDirectories: true)
		let path = "\(clipsDir)/\(ts).wav"
		try? audio.write(to: URL(fileURLWithPath: path))
		if samples.count >= 16000 / 3, hasSpeech(path) { // under 1/3 s of sound is a miss, not speech
			text = cloud(audio); via = "cloud"
			if text == nil { (raw, text) = local(path); via = "local" }
		}
		let note = "via: \(via)\nwhisper: \(raw ?? "")\nfinal: \(text ?? "")\n"
		try? note.write(toFile: "\(clipsDir)/\(ts).txt", atomically: true, encoding: .utf8)
		prune()
		DispatchQueue.main.async {
			guard id == self.run else { return } // cancelled meanwhile
			escKey(on: false)
			self.overlay.hide()
			self.state = .idle
			if let f = self.onText { f(text, via) } else if let text { paste(text + " ") } else { sound("Basso") }
		}
	}

	private func prune() {
		let fm = FileManager.default
		let wavs = ((try? fm.contentsOfDirectory(atPath: clipsDir)) ?? []).filter { $0.hasSuffix(".wav") }.sorted()
		for old in wavs.dropLast(keepClips) {
			try? fm.removeItem(atPath: "\(clipsDir)/\(old)")
			try? fm.removeItem(atPath: "\(clipsDir)/\(old.dropLast(4)).txt")
		}
	}
}

extension DateFormatter {
	static let stamp: DateFormatter = {
		let f = DateFormatter(); f.dateFormat = "yyyyMMdd-HHmmss-SSS"; return f
	}()
}

/// Paste with Cmd+V, then put the old clipboard back.
func paste(_ text: String) {
	if !AXIsProcessTrusted() { log("paste: no Accessibility permission, text not pasted") }
	let pb = NSPasteboard.general
	let old = pb.string(forType: .string)
	pb.clearContents(); pb.setString(text, forType: .string)
	let src = CGEventSource(stateID: .combinedSessionState)
	for down in [true, false] {
		let e = CGEvent(keyboardEventSource: src, virtualKey: CGKeyCode(kVK_ANSI_V), keyDown: down)
		e?.flags = .maskCommand
		e?.post(tap: .cghidEventTap)
	}
	DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
		pb.clearContents()
		if let old { pb.setString(old, forType: .string) }
	}
}

// MARK: - App: F14 hotkey and a menu bar item

var escRef: EventHotKeyRef?
/// Esc is a hotkey only while dictating; otherwise it reaches apps as usual.
func escKey(on: Bool) {
	if on, escRef == nil {
		RegisterEventHotKey(UInt32(kVK_Escape), 0, EventHotKeyID(signature: OSType(0x4443_5454), id: 2),
			GetApplicationEventTarget(), 0, &escRef)
	} else if !on, let r = escRef {
		UnregisterEventHotKey(r); escRef = nil
	}
}

if CommandLine.arguments.dropFirst().contains(where: { ["-h", "--help", "help"].contains($0) }) {
	print("""
		usage: Dictate [-h|--help|help]
		       Dictate --dictate FILE
		Menu bar app: F14 starts dictation, F14 again pastes Tanglish text.
		Esc cancels while recording or transcribing.
		--dictate FILE     dictate FILE (16 kHz mono 16-bit wav) in place of the mic,
		                   print the text and exit; nothing is pasted
		example: Dictate --dictate clip.wav
		Env: DICTATE_CLOUD_MODEL. Log: ~/Library/Logs/dictate.log
		""")
	exit(0)
}

let controller = Controller()
let app = NSApplication.shared
app.setActivationPolicy(.accessory)

// --dictate: the same path as F14, F14, with a voice clip in place of the mic.
if CommandLine.arguments.dropFirst().first == "--dictate" {
	guard let path = CommandLine.arguments.dropFirst(2).first, let d = sound(inWav: path) else {
		FileHandle.standardError.write(Data("Dictate: missing FILE, or not a wav\n".utf8)); exit(1)
	}
	controller.recorder.clip = d.withUnsafeBytes { raw in
		(0..<d.count / 2).map { Int16(littleEndian: raw.loadUnaligned(fromByteOffset: $0 * 2, as: Int16.self)) }
	}
	controller.onText = { text, via in
		print("\(via): \(text ?? "no text")")
		try? FileManager.default.removeItem(atPath: clipsDir)
		exit(text == nil ? 1 : 0)
	}
	DispatchQueue.main.async { controller.toggle() }
	DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { controller.toggle() }
	app.run()
}

var hotKey: EventHotKeyRef?
var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
InstallEventHandler(GetApplicationEventTarget(), { _, event, _ in
	var hid = EventHotKeyID()
	GetEventParameter(event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID),
		nil, MemoryLayout<EventHotKeyID>.size, nil, &hid)
	DispatchQueue.main.async {
		hid.id == 2 ? controller.cancel() : controller.toggle()
	}
	return noErr
}, 1, &spec, nil, nil)
let hk = RegisterEventHotKey(UInt32(kVK_F14), 0, EventHotKeyID(signature: OSType(0x4443_5454), id: 1),
	GetApplicationEventTarget(), 0, &hotKey)
if hk != noErr { log("F14 hotkey not registered: \(hk)") }

/// Menu actions. Off while dictating.
final class Actions: NSObject, NSMenuItemValidation {
	func validateMenuItem(_ m: NSMenuItem) -> Bool { controller.state == .idle }

	@objc func deleteAll() {
		let fm = FileManager.default
		let clips = ((try? fm.contentsOfDirectory(atPath: clipsDir)) ?? []).map { "\(clipsDir)/\($0)" }
		let count = clips.filter { $0.hasSuffix(".wav") }.count
		let alert = NSAlert()
		alert.messageText = "Delete \(count) recordings and the log?"
		alert.informativeText = "They go to the Trash, so you can get them back until you empty it."
		alert.addButton(withTitle: "Delete")
		alert.addButton(withTitle: "Cancel")
		NSApp.activate(ignoringOtherApps: true)
		guard alert.runModal() == .alertFirstButtonReturn, controller.state == .idle else { return }
		var failed = 0
		for path in clips + [logFile] where fm.fileExists(atPath: path) {
			do { try fm.trashItem(at: URL(fileURLWithPath: path), resultingItemURL: nil) } catch { failed += 1 }
		}
		log("deleted \(count) recordings and the log (to Trash), \(failed) failed")
		sound(failed == 0 ? "Glass" : "Basso")
	}
}
let actions = Actions()

let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
item.button?.image = NSImage(systemSymbolName: "mic", accessibilityDescription: "Dictate")
let menu = NSMenu()
menu.addItem(NSMenuItem(title: "Dictate: press F14, Esc cancels", action: nil, keyEquivalent: ""))
let del = NSMenuItem(title: "Delete Recordings and Logs…", action: #selector(Actions.deleteAll), keyEquivalent: "")
del.target = actions
menu.addItem(del)
menu.addItem(NSMenuItem(title: "Quit", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"))
item.menu = menu

// Ask for Accessibility (needed to paste) once, at launch.
_ = AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue(): true] as CFDictionary)
log("started, cloud model \(cloudModel)")
app.run()
