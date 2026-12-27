import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:focus_app/main.dart';

void main() {
  testWidgets('Timer resumes after a pause', (tester) async {
    await tester.pumpWidget(const FocusApp());
    expect(find.text('25:00'), findsOneWidget);
    await tester.tap(find.text('Start'));
    await tester.pump(const Duration(seconds: 1));
    expect(find.text('24:59'), findsOneWidget);
    await tester.tap(find.text('Pause'));
    await tester.pump(const Duration(seconds: 1));
    expect(find.text('24:59'), findsOneWidget);
    await tester.tap(find.text('Start'));
    await tester.pump(const Duration(seconds: 1));
    expect(find.text('24:58'), findsOneWidget);
    await tester.tap(find.text('Pause'));
    await tester.pumpAndSettle();
  });

  testWidgets('Each task can be checked', (tester) async {
    await tester.pumpWidget(const FocusApp());
    await tester.tap(find.text('Plan the day'));
    await tester.pump();
    expect(find.byIcon(Icons.check_circle), findsOneWidget);
  });
}
