import 'package:flutter/material.dart';

import '../api.dart';
import '../ui.dart';

class CustomersScreen extends StatefulWidget {
  const CustomersScreen({super.key});
  @override
  State<CustomersScreen> createState() => _CustomersScreenState();
}

class _CustomersScreenState extends State<CustomersScreen> {
  final _list = GlobalKey<LoaderState<List>>();
  String _q = '';

  @override
  Widget build(BuildContext context) => Column(
    children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(12, 4, 12, 4),
        child: TextField(
          textInputAction: TextInputAction.search,
          onSubmitted: (v) {
            _q = v.trim();
            _list.currentState?.reload();
          },
          decoration: const InputDecoration(hintText: 'Search customers', prefixIcon: Icon(Icons.search), isDense: true),
        ),
      ),
      Expanded(
        child: Loader<List>(
          key: _list,
          load: () async => await session.get('/customers?q=${Uri.encodeQueryComponent(_q)}') as List,
          builder: (context, rows, _) => refreshableList([
            for (final c in rows.cast<Json>())
              Card(
                child: ListTile(
                  leading: CircleAvatar(child: Text('${c['name']}'.characters.take(1).toString())),
                  title: Text('${c['name']}', style: const TextStyle(fontWeight: FontWeight.w600)),
                  subtitle: Text(
                    [c['contact_name'], c['city'], if (n(c['mrr']) > 0) '${inrShort(c['mrr'])}/mo'].where((v) => '${v ?? ''}'.isNotEmpty).join(' · '),
                  ),
                  trailing: n(c['outstanding']) > 0 ? Tag('${inrShort(c['outstanding'])} due', color: brandRed) : null,
                  onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => CustomerScreen(id: n(c['id']).toInt()))),
                ),
              ),
          ], empty: 'No customers found.'),
        ),
      ),
    ],
  );
}

class CustomerScreen extends StatelessWidget {
  const CustomerScreen({super.key, required this.id});
  final int id;

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Customer')),
    body: Loader<Json>(
      load: () async => await session.get('/customers/$id') as Json,
      builder: (context, c, _) {
        final phone = '${c['phone'] ?? ''}';
        List<Json> list(String k) => (c[k] as List? ?? const []).cast<Json>();
        return refreshableList([
          Text('${c['name']}', style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700)),
          Text([c['contact_name'], c['email'], c['city']].where((v) => '${v ?? ''}'.isNotEmpty).join(' · ')),
          if (phone.isNotEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 12),
              child: Row(
                children: [
                  Expanded(
                    child: FilledButton.icon(onPressed: () => callPhone(context, phone), icon: const Icon(Icons.call), label: const Text('Call')),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton.icon(onPressed: () => whatsApp(context, phone), icon: const Icon(Icons.chat), label: const Text('WhatsApp')),
                  ),
                ],
              ),
            ),
          SectionCard(
            title: 'Packages',
            empty: 'No packages.',
            children: [
              for (final s in list('subscriptions'))
                ListTile(
                  title: Text('${s['name']}'),
                  subtitle: Text('${s['service']} · ${s['status']}'),
                  trailing: n(s['monthly_price']) > 0
                      ? Text('${inrShort(s['monthly_price'])}/mo')
                      : n(s['one_time_price']) > 0
                      ? Text(inrShort(s['one_time_price']))
                      : null,
                ),
            ],
          ),
          SectionCard(
            title: 'Projects',
            empty: 'No projects.',
            children: [
              for (final p in list('projects'))
                ListTile(
                  title: Text('${p['name']}'),
                  subtitle: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('${p['status']} · ${n(p['progress'])}%'),
                      const SizedBox(height: 4),
                      LinearProgressIndicator(value: n(p['progress']) / 100),
                    ],
                  ),
                ),
            ],
          ),
          if (c['invoices'] != null)
            SectionCard(
              title: 'Invoices',
              empty: 'No invoices.',
              children: [
                for (final i in list('invoices'))
                  ListTile(title: Text('${i['number']}'), subtitle: Text('${i['status']} · due ${day(i['due_date'])}'), trailing: Text(inr(i['total']))),
              ],
            ),
          SectionCard(
            title: 'Activity',
            empty: 'No activity yet.',
            children: [
              for (final a in list('activity').take(15))
                ListTile(title: Text('${a['body']}'), subtitle: Text('${a['kind']} · ${a['user_name'] ?? 'System'} · ${dayTime(a['created_at'])}')),
            ],
          ),
        ]);
      },
    ),
  );
}
