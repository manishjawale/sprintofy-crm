import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:url_launcher/url_launcher.dart';

const brandRed = Color(0xFFE3120B);
const brandInk = Color(0xFF14232D);
const brandSlate = Color(0xFF2E6F8E);
const okGreen = Color(0xFF1D7A4B);
const warnAmber = Color(0xFFC26A00);

typedef Json = Map<String, dynamic>;

num n(dynamic v) => v is num ? v : num.tryParse('${v ?? ''}') ?? 0;

final _inr = NumberFormat.currency(locale: 'en_IN', symbol: '₹', decimalDigits: 0);
String inr(dynamic v) => _inr.format(n(v));
String inrShort(dynamic v) {
  final x = n(v).toDouble(), a = x.abs();
  String f(double d, String s) => '${x < 0 ? '−' : ''}₹${d.toStringAsFixed(d < 10 ? 2 : 1).replaceAll(RegExp(r'\.?0+$'), '')}$s';
  if (a >= 1e7) return f(a / 1e7, ' Cr');
  if (a >= 1e5) return f(a / 1e5, ' L');
  return inr(x);
}

String day(dynamic iso) {
  final d = DateTime.tryParse('${iso ?? ''}');
  return d == null ? '—' : DateFormat('d MMM').format(d);
}

String dayTime(dynamic iso) {
  final d = DateTime.tryParse('${iso ?? ''}')?.toLocal();
  return d == null ? '' : DateFormat('d MMM, h:mm a').format(d);
}

/// Days from today to a YYYY-MM-DD date; negative means overdue.
int? daysLeft(dynamic iso) {
  final d = DateTime.tryParse('${iso ?? ''}');
  if (d == null) return null;
  final now = DateTime.now();
  return DateTime.utc(d.year, d.month, d.day).difference(DateTime.utc(now.year, now.month, now.day)).inDays;
}

Color dueColor(BuildContext context, dynamic iso) {
  final left = daysLeft(iso);
  if (left != null && left < 0) return brandRed;
  if (left == 0) return warnAmber;
  return Theme.of(context).colorScheme.onSurfaceVariant;
}

void toast(BuildContext context, Object message) =>
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$message'), behavior: SnackBarBehavior.floating));

Future<void> _open(BuildContext context, Uri uri) async {
  final ok = await launchUrl(uri, mode: LaunchMode.externalApplication).catchError((_) => false);
  if (!ok && context.mounted) toast(context, 'No app on this phone can open that.');
}

String _digits(String phone) => phone.replaceAll(RegExp(r'[^0-9+]'), '');
void callPhone(BuildContext context, String phone) => _open(context, Uri(scheme: 'tel', path: _digits(phone)));
void whatsApp(BuildContext context, String phone) {
  var d = _digits(phone).replaceAll('+', '');
  if (d.length == 10) d = '91$d';
  _open(context, Uri.parse('https://wa.me/$d'));
}

void openLink(BuildContext context, String url) => _open(context, Uri.parse(url));

class Tag extends StatelessWidget {
  const Tag(this.text, {super.key, this.color = brandSlate});
  final String text;
  final Color color;
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
    decoration: BoxDecoration(color: color.withValues(alpha: .13), borderRadius: BorderRadius.circular(20)),
    child: Text(
      text,
      style: TextStyle(color: color, fontSize: 12, fontWeight: FontWeight.w600),
    ),
  );
}

class SectionCard extends StatelessWidget {
  const SectionCard({super.key, required this.title, required this.children, this.empty = 'Nothing here.'});
  final String title, empty;
  final List<Widget> children;
  @override
  Widget build(BuildContext context) => Card(
    child: Padding(
      padding: const EdgeInsets.symmetric(vertical: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 6),
            child: Text(title, style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
          ),
          if (children.isEmpty)
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 4),
              child: Text(empty, style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)),
            )
          else
            ...children,
        ],
      ),
    ),
  );
}

/// Loads data, shows a spinner or a retry message, and supports pull to refresh.
class Loader<T> extends StatefulWidget {
  const Loader({super.key, required this.load, required this.builder});
  final Future<T> Function() load;
  final Widget Function(BuildContext context, T data, Future<void> Function() reload) builder;
  @override
  State<Loader<T>> createState() => LoaderState<T>();
}

class LoaderState<T> extends State<Loader<T>> {
  T? _data;
  Object? _error;
  int _seq = 0;

  @override
  void initState() {
    super.initState();
    reload();
  }

  Future<void> reload() async {
    final seq = ++_seq;
    try {
      final data = await widget.load();
      if (mounted && seq == _seq) {
        setState(() {
          _data = data;
          _error = null;
        });
      }
    } catch (e) {
      if (mounted && seq == _seq) {
        setState(() => _error = e);
        if (_data != null) toast(context, e);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final data = _data;
    if (data != null) return RefreshIndicator(onRefresh: reload, child: widget.builder(context, data, reload));
    if (_error != null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text('$_error', textAlign: TextAlign.center),
              const SizedBox(height: 12),
              FilledButton(onPressed: reload, child: const Text('Try again')),
            ],
          ),
        ),
      );
    }
    return const Center(child: CircularProgressIndicator());
  }
}

/// A list that still pulls to refresh when it is empty.
Widget refreshableList(List<Widget> children, {String empty = 'Nothing here yet.'}) => ListView(
  physics: const AlwaysScrollableScrollPhysics(),
  padding: const EdgeInsets.fromLTRB(12, 8, 12, 96),
  children: children.isEmpty
      ? [
          Padding(
            padding: const EdgeInsets.all(32),
            child: Text(empty, textAlign: TextAlign.center),
          ),
        ]
      : children,
);
