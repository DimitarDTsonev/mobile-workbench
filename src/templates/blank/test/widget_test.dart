import 'package:flutter_test/flutter_test.dart';
import 'package:focus_app/main.dart';

void main() {
  testWidgets('Displays a greeting', (tester) async {
    await tester.pumpWidget(const MyApp());
    expect(find.text('Hello, world!'), findsOneWidget);
  });
}
