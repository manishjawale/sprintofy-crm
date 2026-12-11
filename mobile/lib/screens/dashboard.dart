import 'package:flutter/material.dart';

import '../api.dart';
import '../ui.dart';
import 'leads.dart';

class _Data {
  _Data(this.dash, this.insights, this.followups, this.tasks, this.meetings);
  final Json? dash, insights;
  final List followups, tasks, meetings;
}

/// Managers see the business dashboard; everyone else sees their own day.
class DashboardScreen extends StatelessWidget {
  const DashboardScreen({super.key});

  Future<_Data> _load() async {
    if (session.can(['dashboard.view'])) {
      final r = await Future.wait([session.get('/dashboard'), session.get('/insights')]);
      final d = r[0] as Json, x = r[1] as Json;
      return _Data(d, x, d['followups'] as List, const [], x['upcoming'] as List);
    }
    Future<List> list(bool allowed, String path) async => allowed ? await session.get(path) as List : const [];
    final r = await Future.wait([
      list(session.can(['leads.view.all', 'leads.view.own']), '/leads?follow=due'),
      list(session.can(['tasks.view.all', 'tasks.view.assigned']), '/tasks?open=1&scope=mine'),
      list(session.can(['meetings.view.own', 'meetings.view.all', 'meetings.manage', 'calls.make']), '/meetings?view=upcoming'),
    ]);
    return _Data(null, null, r[0], r[1], r[2]);
  }

  @override
  Widget build(BuildContext context) => Loader<_Data>(
    load: _load,
    builder: (context, data, reload) {
      final d = data.dash, x = data.insights;
      final money = d?['money'] as Json?;
      return refreshableList([
        _Hero(followups: data.followups.length, today: d?['today'] as Json?, tasks: data.tasks.length),
        if (d != null && x != null) ...[
          _stats(d, x, money),
          _TargetCard(x['target'] as Json),
          if (x['collections'] != null) _Months(x['collections'] as List),
          _Attention(d['today'] as Json, money),
        ],
        SectionCard(
          title: 'Follow-ups due',
          empty: 'You are all caught up.',
          children: [
            for (final l in data.followups.take(6).cast<Json>())
              ListTile(
                title: Text('${l['name']}'),
                subtitle: Text('${l['company'] ?? ''}  ·  ${day(l['next_follow_up'])}', style: TextStyle(color: dueColor(context, l['next_follow_up']))),
                trailing: '${l['phone'] ?? ''}'.isEmpty
                    ? null
                    : IconButton.filledTonal(tooltip: 'Call ${l['name']}', icon: const Icon(Icons.call), onPressed: () => callPhone(context, '${l['phone']}')),
                onTap: () async {
                  await Navigator.push(context, MaterialPageRoute(builder: (_) => LeadScreen(id: n(l['id']).toInt())));
                  reload();
                },
              ),
          ],
        ),
        if (d == null)
          SectionCard(
            title: 'My open tasks',
            children: [
              for (final t in data.tasks.take(6).cast<Json>())
                ListTile(
                  title: Text('${t['title']}'),
                  subtitle: Text('${t['status']}  ·  ${day(t['due_date'])}', style: TextStyle(color: dueColor(context, t['due_date']))),
                ),
            ],
          ),
        SectionCard(
          title: 'Upcoming meetings',
          empty: 'Nothing booked.',
          children: [
            for (final m in data.meetings.take(5).cast<Json>())
              ListTile(leading: const Icon(Icons.event), title: Text('${m['client_name']}'), subtitle: Text('${dayTime(m['starts_at'])}  ·  ${m['mode']}')),
          ],
        ),
        if (x != null) ...[
          SectionCard(
            title: 'Top sellers this month',
            empty: 'No deals won yet.',
            children: [
              for (final (i, p) in (x['sellers'] as List).cast<Json>().indexed)
                ListTile(
                  leading: CircleAvatar(child: Text('${i + 1}')),
                  title: Text('${p['name']}'),
                  trailing: Text(inrShort(p['value']), style: const TextStyle(fontWeight: FontWeight.w700)),
                ),
            ],
          ),
          SectionCard(
            title: 'Recent activity',
            children: [
              for (final a in (x['activity'] as List).take(6).cast<Json>())
                ListTile(
                  title: Text('${a['subject']}'),
                  subtitle: Text('${a['text']}\n${a['who']} · ${dayTime(a['at'])}', maxLines: 3, overflow: TextOverflow.ellipsis),
                ),
            ],
          ),
        ],
      ]);
    },
  );

  Widget _stats(Json d, Json x, Json? money) {
    final spark = x['spark'] as Json, sales = d['sales'] as Json;
    List<num> series(String k) => (spark[k] as List? ?? const []).map(n).toList();
    num total(List<num> v) => v.fold(0, (a, b) => a + b);
    final tiles = <_Stat>[
      if (money != null) _Stat('Collected this month', inrShort(money['collected_month']), okGreen, series('collected')),
      if (money != null) _Stat('Monthly recurring', inrShort(money['mrr']), brandSlate, const []),
      _Stat('Leads this month', '${n(sales['leads_month'])}', brandRed, series('leads')),
      _Stat('Calls, 14 days', '${total(series('calls'))}', warnAmber, series('calls')),
    ];
    return LayoutBuilder(
      builder: (context, box) => Wrap(
        spacing: 8,
        children: [for (final t in tiles) SizedBox(width: (box.maxWidth - 8) / 2, child: t)],
      ),
    );
  }
}

class _Hero extends StatelessWidget {
  const _Hero({required this.followups, required this.today, required this.tasks});
  final int followups, tasks;
  final Json? today;

  @override
  Widget build(BuildContext context) {
    final hour = DateTime.now().hour;
    final greet = hour < 12
        ? 'Good morning'
        : hour < 17
        ? 'Good afternoon'
        : 'Good evening';
    final due = today == null ? followups : n(today!['followups_today']) + n(today!['followups_overdue']);
    final work = today == null ? tasks : n(today!['tasks_due_today']) + n(today!['tasks_overdue']);
    return Container(
      margin: const EdgeInsets.only(bottom: 6),
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(20),
        gradient: const LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [brandInk, Color(0xFF23485C), Color(0xFF8C1F2B)]),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            '$greet, ${'${session.user?['name'] ?? ''}'.split(' ').first}',
            style: const TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 6),
          Text('$due follow-ups waiting · $work ${today == null ? 'open tasks' : 'tasks due'}', style: const TextStyle(color: Colors.white70)),
        ],
      ),
    );
  }
}

class _Stat extends StatelessWidget {
  const _Stat(this.label, this.value, this.color, this.series);
  final String label, value;
  final Color color;
  final List<num> series;

  @override
  Widget build(BuildContext context) => Card(
    child: Padding(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: Theme.of(context).textTheme.bodySmall),
          const SizedBox(height: 4),
          FittedBox(
            child: Text(value, style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800)),
          ),
          const SizedBox(height: 8),
          SizedBox(
            height: 28,
            width: double.infinity,
            child: series.isEmpty ? null : CustomPaint(painter: _Spark(series, color)),
          ),
        ],
      ),
    ),
  );
}

class _Spark extends CustomPainter {
  _Spark(this.values, this.color);
  final List<num> values;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final max = values.fold<num>(1, (a, b) => b > a ? b : a);
    final line = Path();
    for (var i = 0; i < values.length; i++) {
      final x = size.width * i / (values.length > 1 ? values.length - 1 : 1);
      final y = size.height - 2 - (values[i] / max) * (size.height - 4);
      i == 0 ? line.moveTo(x, y) : line.lineTo(x, y);
    }
    final area = Path.from(line)
      ..lineTo(size.width, size.height)
      ..lineTo(0, size.height)
      ..close();
    canvas.drawPath(area, Paint()..color = color.withValues(alpha: .14));
    canvas.drawPath(
      line,
      Paint()
        ..color = color
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2,
    );
  }

  @override
  bool shouldRepaint(_Spark old) => old.values != values || old.color != color;
}

class _TargetCard extends StatelessWidget {
  const _TargetCard(this.target);
  final Json target;
  @override
  Widget build(BuildContext context) {
    final goal = n(target['target']), won = n(target['won']);
    final part = goal > 0 ? won / goal : 0.0;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Row(
          children: [
            SizedBox.square(
              dimension: 76,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  CircularProgressIndicator(
                    value: part.clamp(0, 1).toDouble(),
                    strokeWidth: 8,
                    backgroundColor: Theme.of(context).colorScheme.outlineVariant,
                    color: part >= 1 ? okGreen : brandRed,
                  ),
                  Center(
                    child: Text(goal > 0 ? '${(part * 100).round()}%' : '—', style: const TextStyle(fontWeight: FontWeight.w800)),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 16),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Monthly sales target', style: TextStyle(fontWeight: FontWeight.w700)),
                  Text(goal > 0 ? '${inrShort(won)} won of ${inrShort(goal)}' : '${inrShort(won)} won. No targets set.'),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Months extends StatelessWidget {
  const _Months(this.rows);
  final List rows;
  @override
  Widget build(BuildContext context) {
    final max = rows.fold<num>(1, (a, r) => n(r['value']) > a ? n(r['value']) : a);
    const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('Money collected, 6 months', style: TextStyle(fontWeight: FontWeight.w700)),
            const SizedBox(height: 12),
            SizedBox(
              height: 130,
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  for (final r in rows.cast<Json>())
                    Expanded(
                      child: Semantics(
                        label: '${r['month']}: ${inr(r['value'])}',
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.end,
                          children: [
                            Container(
                              height: 2 + 96 * (n(r['value']) / max),
                              margin: const EdgeInsets.symmetric(horizontal: 6),
                              decoration: BoxDecoration(color: brandSlate, borderRadius: BorderRadius.circular(4)),
                            ),
                            const SizedBox(height: 6),
                            Text(names[int.parse('${r['month']}'.substring(5)) - 1], style: Theme.of(context).textTheme.bodySmall),
                          ],
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Attention extends StatelessWidget {
  const _Attention(this.today, this.money);
  final Json today;
  final Json? money;
  @override
  Widget build(BuildContext context) => SectionCard(
    title: 'Needs attention',
    children: [
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12),
        child: Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            Tag('${n(today['followups_overdue'])} follow-ups overdue', color: brandRed),
            Tag('${n(today['unassigned_leads'])} unassigned leads', color: warnAmber),
            Tag('${n(today['tasks_overdue'])} tasks overdue', color: brandRed),
            if (money != null) Tag('${inrShort(money!['overdue_amount'])} overdue', color: brandRed),
            if (money != null) Tag('${inrShort(money!['unbilled_amount'])} not billed', color: warnAmber),
          ],
        ),
      ),
    ],
  );
}
