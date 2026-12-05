// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "pilot",
    platforms: [.macOS("15.2")],
    targets: [
        .target(name: "PilotCore"),
        .executableTarget(name: "pilot", dependencies: ["PilotCore"]),
        .testTarget(name: "PilotCoreTests", dependencies: ["PilotCore"]),
    ]
)
