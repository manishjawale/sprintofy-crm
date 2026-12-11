import 'package:flutter_test/flutter_test.dart';
import 'package:sprintofy_crm/ui.dart';

void main() {
  test('money is shown the Indian way', () {
    expect(inr(95000), '₹95,000');
    expect(inrShort(150000), '₹1.5 L');
    expect(inrShort(24000000), '₹2.4 Cr');
    expect(inrShort(1000000), '₹10 L');
  });

  test('overdue dates count as negative days', () {
    expect(daysLeft('2000-01-01')! < 0, isTrue);
    expect(daysLeft(null), isNull);
  });
}
