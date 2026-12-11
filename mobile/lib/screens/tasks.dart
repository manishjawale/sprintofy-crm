import 'package:flutter/material.dart';

import '../api.dart';
import '../ui.dart';

const _statuses = ['To do', 'In progress', 'Review', 'Done'];

class TasksScreen extends StatefulWidget {
  const TasksScreen({super.key});
  @override
  State<TasksScreen> createState() => _TasksScreenState();
}

class _TasksScreenState extends State<TasksScreen> {
  final _list = GlobalKey<LoaderState<List>>();
  String? _status;

  Future<void> _move(Json task, String status) async {
    try {
      await session.put('/tasks/${task['id']}', {'status': status});
      if (mounted) toast(context, 'Moved to $status');
      _list.currentState?.reload();
    } catch (e) {
      if (mounted) toast(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final canMove = session.can(['tasks.manage', 'tasks.update.status']);
    return Column(
      children: [
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 12),
          child: Row(
            children: [
              for (final s in <String?>[null, ..._statuses])
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: Text(s ?? 'Open'),
                    selected: _status == s,
                    onSelected: (_) {
                      setState(() => _status = s);
                      _list.currentState?.reload();
                    },
                  ),
                ),
            ],
          ),
        ),
        Expanded(
          child: Loader<List>(
            key: _list,
            load: () async => await session.get(_status == null ? '/tasks?open=1' : '/tasks?status=${Uri.encodeQueryComponent(_status!)}') as List,
            builder: (context, rows, _) => refreshableList([
              for (final t in rows.cast<Json>())
                Card(
                  child: ListTile(
                    title: Text('${t['title']}', style: const TextStyle(fontWeight: FontWeight.w600)),
                    subtitle: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        if (t['project_name'] != null) Text('${t['project_name']}'),
                        Text((t['assignees'] as List).map((a) => a['name']).join(', ')),
                        const SizedBox(height: 4),
                        Wrap(
                          spacing: 8,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            Tag(
                              '${t['priority']}',
                              color: t['priority'] == 'Urgent'
                                  ? brandRed
                                  : t['priority'] == 'High'
                                  ? warnAmber
                                  : brandSlate,
                            ),
                            Tag('${t['status']}', color: t['status'] == 'Done' ? okGreen : brandSlate),
                            if (t['due_date'] != null)
                              Text(day(t['due_date']), style: TextStyle(fontSize: 12, color: t['status'] == 'Done' ? null : dueColor(context, t['due_date']))),
                          ],
                        ),
                      ],
                    ),
                    trailing: canMove
                        ? PopupMenuButton<String>(
                            tooltip: 'Move task',
                            onSelected: (s) => _move(t, s),
                            itemBuilder: (_) => [
                              for (final s in _statuses)
                                if (s != t['status']) PopupMenuItem(value: s, child: Text(s)),
                            ],
                          )
                        : null,
                  ),
                ),
            ], empty: 'No tasks here.'),
          ),
        ),
      ],
    );
  }
}
