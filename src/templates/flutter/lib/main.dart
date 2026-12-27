import 'dart:async';
import 'package:flutter/material.dart';

void main() => runApp(const FocusApp());

class FocusApp extends StatelessWidget {
  const FocusApp({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
    debugShowCheckedModeBanner: false,
    theme: ThemeData.dark(useMaterial3: true),
    home: const FocusScreen(),
  );
}

class FocusScreen extends StatefulWidget {
  const FocusScreen({super.key});

  @override
  State<FocusScreen> createState() => _FocusScreenState();
}

class _FocusScreenState extends State<FocusScreen> {
  int seconds = 1500;
  Timer? timer;

  bool get running => timer != null;
  String get timerLabel {
    final minutes = (seconds ~/ 60).toString().padLeft(2, '0');
    final remainder = (seconds % 60).toString().padLeft(2, '0');
    return minutes + ':' + remainder;
  }

  void toggleTimer() {
    setState(() {
      if (running) {
        timer!.cancel();
        timer = null;
        return;
      }
      timer = Timer.periodic(const Duration(seconds: 1), (_) {
        setState(() {
          seconds--;
          if (seconds == 0) {
            timer!.cancel();
            timer = null;
            seconds = 1500;
          }
        });
      });
    });
  }

  @override
  void dispose() {
    timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF131821),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(22),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text('TODAY', style: TextStyle(color: Color(0xFFAEF2CB),
                  fontSize: 12, fontWeight: FontWeight.bold, letterSpacing: 2)),
              const SizedBox(height: 14),
              const Text('Focus', style: TextStyle(color: Colors.white,
                  fontSize: 42, fontWeight: FontWeight.bold)),
              const SizedBox(height: 14),
              Container(
                decoration: BoxDecoration(
                  color: const Color(0xFFAEF2CB),
                  borderRadius: BorderRadius.circular(28),
                ),
                padding: const EdgeInsets.all(22),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Text('Focus session', textAlign: TextAlign.center,
                        style: TextStyle(color: Color(0xFF131821), fontSize: 15,
                            fontWeight: FontWeight.w500)),
                    const SizedBox(height: 12),
                    Text(seconds == 1500 ? '25:00' : timerLabel,
                        textAlign: TextAlign.center,
                        style: const TextStyle(color: Color(0xFF131821),
                            fontSize: 64, fontWeight: FontWeight.bold)),
                    const SizedBox(height: 12),
                    FilledButton(
                      onPressed: toggleTimer,
                      style: FilledButton.styleFrom(
                        minimumSize: const Size.fromHeight(48),
                        backgroundColor: const Color(0xFF131821),
                        foregroundColor: Colors.white,
                      ),
                      child: Text(running ? 'Pause' : 'Start',
                          style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 28),
              const Text('My tasks', style: TextStyle(color: Colors.white,
                  fontSize: 22, fontWeight: FontWeight.w600)),
              const SizedBox(height: 14),
              const TaskRow('Plan the day', '10 min'),
              const SizedBox(height: 14),
              const TaskRow('Design a screen', '25 min'),
              const SizedBox(height: 14),
              const TaskRow('Test on device', '15 min'),
            ],
          ),
        ),
      ),
    );
  }
}

class TaskRow extends StatefulWidget {
  final String title;
  final String duration;
  const TaskRow(this.title, this.duration, {super.key});

  @override
  State<TaskRow> createState() => _TaskRowState();
}

class _TaskRowState extends State<TaskRow> {
  bool completed = false;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      checked: completed,
      child: Material(
        color: const Color(0xFF212937),
        borderRadius: BorderRadius.circular(16),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: () => setState(() => completed = !completed),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Row(children: [
              Icon(completed ? Icons.check_circle : Icons.radio_button_unchecked,
                  color: const Color(0xFFAEF2CB)),
              const SizedBox(width: 12),
              Expanded(child: Text(widget.title, style: TextStyle(
                  color: Colors.white, fontSize: 16,
                  decoration: completed ? TextDecoration.lineThrough : TextDecoration.none))),
              const SizedBox(width: 12),
              Text(widget.duration, style: const TextStyle(
                  color: Color(0xFFAFBACC), fontSize: 12)),
            ]),
          ),
        ),
      ),
    );
  }
}
