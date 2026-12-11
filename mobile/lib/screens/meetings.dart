import 'package:flutter/material.dart';

import '../api.dart';
import '../ui.dart';

class MeetingsScreen extends StatelessWidget {
  const MeetingsScreen({super.key});

  @override
  Widget build(BuildContext context) => DefaultTabController(
    length: 3,
    child: Column(
      children: [
        const TabBar(
          tabs: [
            Tab(text: 'Upcoming'),
            Tab(text: 'Needs update'),
            Tab(text: 'Past'),
          ],
        ),
        Expanded(
          child: TabBarView(
            children: [
              for (final view in const ['upcoming', 'pending', 'done'])
                Loader<List>(
                  load: () async => await session.get('/meetings?view=$view') as List,
                  builder: (context, rows, _) => refreshableList([for (final m in rows.cast<Json>()) _card(context, m)], empty: 'No meetings.'),
                ),
            ],
          ),
        ),
      ],
    ),
  );

  Widget _card(BuildContext context, Json m) {
    final phone = '${m['phone'] ?? ''}', where = '${m['location'] ?? ''}';
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(dayTime(m['starts_at']), style: const TextStyle(fontWeight: FontWeight.w700)),
                ),
                Tag(
                  '${m['status']}',
                  color: m['status'] == 'Done'
                      ? okGreen
                      : m['status'] == 'No-show'
                      ? brandRed
                      : brandSlate,
                ),
              ],
            ),
            const SizedBox(height: 4),
            Text('${m['client_name']}', style: Theme.of(context).textTheme.titleMedium),
            Text('${m['mode']} · ${m['assigned_name']}'),
            if (where.isNotEmpty) Text(where),
            if ('${m['brief'] ?? ''}'.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text('${m['brief']}')),
            Wrap(
              spacing: 8,
              children: [
                if (phone.isNotEmpty) TextButton.icon(onPressed: () => callPhone(context, phone), icon: const Icon(Icons.call), label: const Text('Call')),
                if (phone.isNotEmpty) TextButton.icon(onPressed: () => whatsApp(context, phone), icon: const Icon(Icons.chat), label: const Text('WhatsApp')),
                if (where.startsWith('http'))
                  TextButton.icon(onPressed: () => openLink(context, where), icon: const Icon(Icons.videocam), label: const Text('Join'))
                else if (where.isNotEmpty)
                  TextButton.icon(
                    onPressed: () => openLink(context, 'https://www.google.com/maps/search/?api=1&query=${Uri.encodeQueryComponent(where)}'),
                    icon: const Icon(Icons.map),
                    label: const Text('Map'),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
