import SwiftUI

@main
struct AppMain: App {
	var body: some Scene {
		WindowIfMacOS(Text("Enhanced GitHub"), id: "main") {
			MainScreen()
		}
		#if os(macOS)
		.windowStyle(.hiddenTitleBar)
		.windowResizability(.contentSize)
		.defaultPosition(.center)
		.commands {
			CommandGroup(replacing: .newItem) {}
			CommandGroup(replacing: .help) {
				Link(
					"Website",
					systemImage: "safari",
					destination: "https://github.com/pdfowler/refined-github"
				)
			}
		}
		#endif
	}
}
