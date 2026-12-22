// LiveSocket - one Gemini Live session over a WebSocket. Everything runs on
// the main queue. The server closes a connection after about an hour; the
// session then goes on over a new one, with its memory, through a handle.
import Foundation

final class LiveSocket {
	var onReady: (() -> Void)?
	var onAudio: ((Data) -> Void)?
	var onSaid: ((String) -> Void)? // the next words of the answer
	var onHeard: ((String) -> Void)? // the next words you spoke
	var onInterrupted: (() -> Void)?
	var onTurn: (() -> Void)? // the answer is complete
	var onClosed: ((String) -> Void)?
	private(set) var ready = false
	private let session = URLSession(configuration: .ephemeral, delegate: nil, delegateQueue: .main)
	private var task: URLSessionWebSocketTask?
	private var key = "", model = "", prompt = "", handle: String?
	private var opened = Date.distantPast

	func open(key: String, model: String, prompt: String) {
		self.key = key; self.model = model; self.prompt = prompt; handle = nil
		connect()
	}

	func close() {
		let t = task
		task = nil; ready = false
		t?.cancel(with: .normalClosure, reason: nil)
	}

	func send(audio d: Data) { input(["audio": ["data": d.base64EncodedString(), "mimeType": "audio/pcm;rate=16000"]]) }
	func send(frame d: Data) { input(["video": ["data": d.base64EncodedString(), "mimeType": "image/jpeg"]]) }
	func send(text s: String) { input(["text": s]) }

	private func input(_ o: [String: Any]) { if ready { write(["realtimeInput": o]) } }

	private func write(_ o: [String: Any]) {
		guard let d = try? JSONSerialization.data(withJSONObject: o) else { return }
		task?.send(.string(String(decoding: d, as: UTF8.self))) { _ in } // a failure also ends receive()
	}

	private func connect() {
		ready = false
		opened = Date()
		var req = URLRequest(url: URL(string: "wss://generativelanguage.googleapis.com/ws/"
			+ "google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent")!, timeoutInterval: 15)
		req.setValue(key, forHTTPHeaderField: "x-goog-api-key")
		let t = session.webSocketTask(with: req)
		t.maximumMessageSize = 16 << 20
		task = t
		t.resume()
		let empty = [String: Any]()
		write(["setup": [
			"model": "models/\(model)", "generationConfig": ["responseModalities": ["AUDIO"]],
			"systemInstruction": ["parts": [["text": prompt]]],
			"inputAudioTranscription": empty, "outputAudioTranscription": empty,
			// Without this a session with pictures ends after 2 minutes.
			"contextWindowCompression": ["slidingWindow": empty],
			"sessionResumption": handle.map { ["handle": $0] } ?? empty,
		]])
		receive(t)
	}

	private func receive(_ t: URLSessionWebSocketTask) {
		t.receive { [weak self] result in
			guard let self, self.task === t else { return } // closed or replaced meanwhile
			switch result {
			case .success(.data(let d)): self.take(d)
			case .success(.string(let s)): self.take(Data(s.utf8))
			case .success: break
			case .failure(let e): return self.lost(t, e)
			}
			if self.task === t { self.receive(t) }
		}
	}

	private func take(_ d: Data) {
		guard let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return }
		if o["setupComplete"] != nil { ready = true; onReady?() }
		if let u = o["sessionResumptionUpdate"] as? [String: Any], u["resumable"] as? Bool == true,
			let h = u["newHandle"] as? String, !h.isEmpty { handle = h }
		guard let c = o["serverContent"] as? [String: Any] else { return }
		func words(_ k: String) -> String? { (c[k] as? [String: Any])?["text"] as? String }
		if c["interrupted"] as? Bool == true { onInterrupted?() }
		if let s = words("inputTranscription") { onHeard?(s) }
		for p in ((c["modelTurn"] as? [String: Any])?["parts"] as? [[String: Any]]) ?? [] {
			if let b = (p["inlineData"] as? [String: Any])?["data"] as? String, let a = Data(base64Encoded: b) { onAudio?(a) }
		}
		if let s = words("outputTranscription") { onSaid?(s) }
		if c["turnComplete"] as? Bool == true { onTurn?() }
	}

	private func lost(_ t: URLSessionWebSocketTask, _ e: Error) {
		let said = t.closeReason.map { String(decoding: $0, as: UTF8.self) } ?? ""
		let why = said.isEmpty ? e.localizedDescription : said
		// A connection that lasted goes on over a new one; a quick failure is an error.
		if ready, handle != nil, Date().timeIntervalSince(opened) > 10 {
			log("live: connection closed, going on over a new one: \(why)")
			return connect()
		}
		close()
		onClosed?(why)
	}
}
