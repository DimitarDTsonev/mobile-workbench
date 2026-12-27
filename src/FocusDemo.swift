// Standalone compiler check. The timer advances by simulated seconds so that
// the entire test completes immediately. This file uses the Swift standard library.
struct FocusTimer {
    var seconds = 25 * 60
    var running = false

    mutating func advance(by elapsed: Int) {
        guard running, elapsed > 0 else { return }
        seconds = max(0, seconds - elapsed)
        if seconds == 0 { running = false }
    }

    var clock: String {
        let remainder = seconds % 60
        return "\(seconds / 60):\(remainder < 10 ? "0" : "")\(remainder)"
    }
}

let bg = CommandLine.arguments.last == "bg"
print(bg ? "Focus · Конзолен тест със Swift" : "Focus · Swift console test")
var timer = FocusTimer()
let initial = timer.clock
timer.running = true
timer.advance(by: 60)
let paused = timer.clock
timer.running = false
timer.advance(by: 10)
precondition(initial == "25:00" && paused == "24:00" && timer.clock == paused)
timer.running = true
timer.advance(by: 1500)
precondition(timer.seconds == 0 && !timer.running)
print("\(initial) → \(paused) → \(timer.clock)")

let tasks = [
    (name: bg ? "Планирай деня" : "Plan the day", minutes: 10),
    (name: bg ? "Създай екран" : "Design a screen", minutes: 25),
    (name: bg ? "Тествай на устройство" : "Test on device", minutes: 15)
]
for task in tasks { print("• \(task.name) · \(task.minutes) min") }
let total = tasks.reduce(0) { $0 + $1.minutes }
precondition(total == 50)
print(bg ? "Общо \(total) минути. Проверките минаха успешно." : "\(total) minutes total. All checks passed.")
