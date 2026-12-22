// Agent - one hidden Claude Code session, kept open for spoken commands.
// It talks JSON lines over stdin and stdout, in Claude Code's auto mode. With
// "Ask Before Deleting" on, a command on the ask list arrives as a permission
// question, and it does not run until that is answered.
import Foundation

/// The menu's switch. On unless the user turned it off.
var askBeforeDelete: Bool {
	get { UserDefaults.standard.object(forKey: "askBeforeDelete") as? Bool ?? true }
	set { UserDefaults.standard.set(newValue, forKey: "askBeforeDelete") }
}

func agentRules() -> String { """
	You carry out short spoken commands on this Mac for its owner. Each message is a \
	speech transcript, so a word may be misheard. These rules win over other instructions:
	1. Reply in plain text, one or two short sentences, no Markdown, no startup summary. \
	The reply is shown in a small panel. A list the user asked for may be longer.
	2. Be quick. To open apps or move windows use `open -a` and the pilot CLI \
	(`pilot help`) directly; the workspace survey is not needed. To work inside an app \
	(draw, fill, click through), load the agents:screen-pilot skill and follow it.
	3. Check the result once before you say it is done.
	4. Refuse jobs that use an account: mail, messages, payments, sign-ins, passwords, \
	web forms. Never open a password manager.
	5. \(askBeforeDelete ? deleteAsk : deleteFree)
	6. To ask the user, end your turn with this one line and nothing after it: \
	ASK: the question | label of the yes button | label of the no button
	7. If the job is refused, failed, or the words are not a clear command, do nothing \
	more and start the reply with FAIL: and the reason.
	8. Temporary files go in ~/tmp/dictate, which is emptied after the session; a file the \
	user wants to keep goes elsewhere. Do not edit repos, commit, write learned.md \
	or file improvement ideas.
	"""
}
let deleteAsk = "To delete files, run plain rm or trash and do not ask first: the app itself asks the user. "
	+ "Before you delete in any other way, such as by clicking or in a script, ask."
let deleteFree = "Delete only what the user named, and do not ask first. If it is not clear which one, ask."

final class Agent {
	// Runs without a check. Auto mode judges everything else.
	static let safe = ["Read", "Glob", "Grep", "Skill", "Write(~/tmp/dictate/**)",
		"Bash(pilot *)", "Bash(open -a *)", "Bash(mdfind *)", "Bash(sleep *)",
		"Bash(task-router-2 add *)", "Bash(task-router-2 list *)", "Bash(task-router-2 search *)",
		"Bash(task-router-2 show *)", "Bash(task-router-2 skill show)"]
	// Waits for the user's click while "Ask Before Deleting" is on.
	static let ask = ["rm *", "rmdir *", "unlink *", "trash *", "find * -delete*", "find * -exec rm*", "xargs *rm *",
		"osascript *delete*", "sudo *", "git push", "git push *"].map { "Bash(\($0))" }
	static let never = ["Read(~/dot_local/**)", "Read(~/.ssh/**)", "Bash(himalaya *)", "Bash(bw *)"]

	var onStep: ((String) -> Void)?
	var onPermission: ((_ id: String, _ why: String, _ what: String, _ input: [String: Any]) -> Void)?
	var onResult: ((_ text: String, _ failed: Bool) -> Void)?
	var onExit: (() -> Void)?

	private var process: Process?
	private var input: FileHandle?
	private var buffer = Data()
	private var idle: Timer?
	private let idleSeconds: TimeInterval = 1800 // then the next command starts fresh

	/// Start the session if it is not running. Called when the key goes down,
	/// so it is ready by the time the words are.
	func start() {
		idle?.invalidate()
		guard process == nil else { return }
		let env = ProcessInfo.processInfo.environment
		let p = Process(), i = Pipe(), o = Pipe(), e = Pipe()
		p.executableURL = URL(fileURLWithPath: env["DICTATE_CLAUDE"] ?? home + "/.local/bin/claude")
		p.arguments = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
			"--no-session-persistence", "--strict-mcp-config", "--permission-mode", "auto",
			"--permission-prompt-tool", "stdio", "--tools", "Bash,Read,Glob,Grep,Write,Skill",
			"--allowedTools"] + Agent.safe + ["--disallowedTools"] + Agent.never
			+ ["--append-system-prompt", agentRules()]
		if askBeforeDelete, let d = try? JSONSerialization.data(withJSONObject: ["permissions": ["ask": Agent.ask]]) {
			p.arguments! += ["--settings", String(decoding: d, as: UTF8.self)]
		}
		p.environment = env.merging(["PATH":
			"\(home)/.local/bin:\(home)/dot/script:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"]) { $1 }
		p.currentDirectoryURL = URL(fileURLWithPath: home)
		p.standardInput = i; p.standardOutput = o; p.standardError = e
		sweep()
		buffer = Data()
		o.fileHandleForReading.readabilityHandler = { [weak self] h in
			let d = h.availableData
			if d.isEmpty { h.readabilityHandler = nil; return }
			DispatchQueue.main.async { if self?.process === p { self?.take(d) } }
		}
		e.fileHandleForReading.readabilityHandler = { h in
			let d = h.availableData
			if d.isEmpty { h.readabilityHandler = nil; return }
			log("agent: " + String(decoding: d.prefix(300), as: UTF8.self))
		}
		p.terminationHandler = { [weak self] _ in
			DispatchQueue.main.async {
				guard let self, self.process === p else { return } // stopped on purpose
				self.process = nil; self.input = nil
				log("agent: exited \(p.terminationStatus)")
				self.onExit?()
			}
		}
		do { try p.run() } catch { log("agent: \(error)"); return }
		process = p; input = i.fileHandleForWriting
		log("agent: started")
	}

	func stop() {
		idle?.invalidate()
		let p = process
		process = nil
		try? input?.close(); input = nil
		p?.terminate()
		sweep()
	}

	/// The scratch folder can hold pictures of the screen: its files go to the
	/// Trash when a session starts or closes.
	private func sweep() {
		let fm = FileManager.default, dir = home + "/tmp/dictate"
		try? fm.createDirectory(atPath: dir, withIntermediateDirectories: true)
		for f in (try? fm.contentsOfDirectory(atPath: dir)) ?? [] {
			do { try fm.trashItem(at: URL(fileURLWithPath: "\(dir)/\(f)"), resultingItemURL: nil) } catch {
				log("agent: scratch file not moved to the Trash: \(error.localizedDescription)")
			}
		}
	}

	/// False when there is no session to send to.
	func send(_ text: String) -> Bool {
		start()
		return write(["type": "user", "message": ["role": "user", "content": text]])
	}

	func answer(_ id: String, allow input: [String: Any]?, message: String = "The user said no.") {
		let r: [String: Any] = input.map { ["behavior": "allow", "updatedInput": $0] }
			?? ["behavior": "deny", "message": message]
		_ = write(["type": "control_response",
			"response": ["subtype": "success", "request_id": id, "response": r]])
	}

	func interrupt() {
		_ = write(["type": "control_request", "request_id": UUID().uuidString,
			"request": ["subtype": "interrupt"]])
	}

	private func write(_ o: [String: Any]) -> Bool {
		guard let input, var d = try? JSONSerialization.data(withJSONObject: o) else { return false }
		d.append(10)
		do { try input.write(contentsOf: d) } catch { log("agent: write \(error)"); return false }
		return true
	}

	private func take(_ d: Data) {
		buffer.append(d)
		while let nl = buffer.firstIndex(of: 10) {
			let line = buffer[buffer.startIndex..<nl]
			buffer = Data(buffer[(nl + 1)...])
			if let o = try? JSONSerialization.jsonObject(with: line) as? [String: Any] { handle(o) }
		}
	}

	private func handle(_ o: [String: Any]) {
		switch o["type"] as? String {
		case "assistant":
			let blocks = (o["message"] as? [String: Any])?["content"] as? [[String: Any]] ?? []
			for b in blocks where b["type"] as? String == "tool_use" {
				let i = b["input"] as? [String: Any] ?? [:]
				onStep?(i["description"] as? String ?? step(b["name"] as? String ?? "", i))
			}
		case "control_request":
			let r = o["request"] as? [String: Any] ?? [:]
			guard let id = o["request_id"] as? String, r["subtype"] as? String == "can_use_tool" else { return }
			let i = r["input"] as? [String: Any] ?? [:]
			let tool = r["tool_name"] as? String ?? "a tool"
			let what = i["command"] as? String ?? i["file_path"] as? String ?? "\(i)"
			onPermission?(id, r["description"] as? String ?? "Use \(tool)", what, i)
		case "result":
			idle?.invalidate()
			idle = Timer.scheduledTimer(withTimeInterval: idleSeconds, repeats: false) { [weak self] _ in
				log("agent: idle, closed"); self?.stop()
			}
			onResult?(o["result"] as? String ?? "", o["is_error"] as? Bool ?? false)
		default: break
		}
	}

	private func step(_ tool: String, _ i: [String: Any]) -> String {
		switch tool {
		case "Skill": return "Reading its guide"
		case "Read": return "Reading " + ((i["file_path"] as? String ?? "a file") as NSString).lastPathComponent
		case "Glob", "Grep": return "Searching files"
		case "Write": return "Writing its steps"
		default: return "Working"
		}
	}
}
