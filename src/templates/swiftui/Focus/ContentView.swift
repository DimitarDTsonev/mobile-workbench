import SwiftUI

struct ContentView: View {
    @State private var running = false
    @State private var seconds = 1500

    private var timerLabel: String {
        String(format: "%02d:%02d", seconds / 60, seconds % 60)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text("TODAY")
                    .font(.system(size: 12, weight: .bold))
                    .tracking(2)
                    .foregroundStyle(Color(red: 0.682, green: 0.949, blue: 0.796))

                Text("Focus")
                    .font(.system(size: 42, weight: .bold, design: .rounded))

                VStack(spacing: 12) {
                    Text("Focus session")
                        .font(.system(size: 15, weight: .medium))
                    Text(seconds == 1500 ? "25:00" : timerLabel)
                        .font(.system(size: 64, weight: .bold, design: .rounded))
                        .monospacedDigit()
                        .minimumScaleFactor(0.65)
                        .lineLimit(1)
                    Button {
                        running.toggle()
                    } label: {
                        Text(running ? "Pause" : "Start")
                            .font(.system(size: 17, weight: .semibold))
                            .frame(maxWidth: .infinity, minHeight: 48)
                            .foregroundStyle(.white)
                            .background(Color(red: 0.075, green: 0.094, blue: 0.129))
                            .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                }
                .foregroundStyle(Color(red: 0.075, green: 0.094, blue: 0.129))
                .padding(22)
                .background(Color(red: 0.682, green: 0.949, blue: 0.796))
                .clipShape(RoundedRectangle(cornerRadius: 28))

                Text("My tasks")
                    .font(.system(size: 22, weight: .semibold))
                    .padding(.top, 14)

                TaskRow("Plan the day", "10 min")
                TaskRow("Design a screen", "25 min")
                TaskRow("Test on device", "15 min")
            }
            .foregroundStyle(.white)
            .padding(22)
        }
        .background(Color(red: 0.075, green: 0.094, blue: 0.129))
        .preferredColorScheme(.dark)
        .task(id: running) {
            guard running else { return }
            while seconds > 0 {
                do {
                    try await Task.sleep(for: .seconds(1))
                } catch {
                    return
                }
                seconds -= 1
            }
            running = false
            seconds = 1500
        }
    }
}

private struct TaskRow: View {
    let title: String
    let duration: String
    @State private var completed = false

    init(_ title: String, _ duration: String) {
        self.title = title
        self.duration = duration
    }

    var body: some View {
        Button {
            completed.toggle()
        } label: {
            HStack(spacing: 12) {
                Image(systemName: completed ? "checkmark.circle.fill" : "circle")
                    .font(.title2)
                    .foregroundStyle(Color(red: 0.682, green: 0.949, blue: 0.796))
                Text(title)
                    .font(.system(size: 16, weight: .medium))
                    .strikethrough(completed)
                Spacer()
                Text(duration)
                    .font(.system(size: 12))
                    .foregroundStyle(Color(red: 0.686, green: 0.729, blue: 0.8))
            }
            .padding(16)
            .background(Color(red: 0.129, green: 0.161, blue: 0.216))
            .clipShape(RoundedRectangle(cornerRadius: 16))
        }
        .buttonStyle(.plain)
        .accessibilityValue(completed ? "Complete" : "Pending")
    }
}

#Preview {
    ContentView()
}
