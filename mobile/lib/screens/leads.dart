import 'package:flutter/material.dart';

import '../api.dart';
import '../ui.dart';

class LeadsScreen extends StatefulWidget {
  const LeadsScreen({super.key});
  @override
  State<LeadsScreen> createState() => _LeadsScreenState();
}

class _LeadsScreenState extends State<LeadsScreen> {
  final _list = GlobalKey<LoaderState<List>>();
  String _view = 'open', _q = '';

  String get _path {
    final filter = _view == 'due'
        ? 'follow=due'
        : _view == 'all'
        ? ''
        : 'status=$_view';
    return '/leads?$filter&q=${Uri.encodeQueryComponent(_q)}';
  }

  void _apply(VoidCallback change) {
    setState(change);
    _list.currentState?.reload();
  }

  Future<void> _push(Widget page) async {
    await Navigator.push(context, MaterialPageRoute(builder: (_) => page));
    _list.currentState?.reload();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    floatingActionButton: session.can(['leads.create'])
        ? FloatingActionButton.extended(onPressed: () => _push(const LeadFormScreen()), icon: const Icon(Icons.add), label: const Text('Add lead'))
        : null,
    body: Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 4, 12, 8),
          child: TextField(
            textInputAction: TextInputAction.search,
            onSubmitted: (v) => _apply(() => _q = v.trim()),
            decoration: const InputDecoration(hintText: 'Search name, company, phone', prefixIcon: Icon(Icons.search), isDense: true),
          ),
        ),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 12),
          child: Row(
            children: [
              for (final v in const [('open', 'Open'), ('due', 'Due'), ('New', 'New'), ('Converted', 'Converted'), ('Lost', 'Lost'), ('all', 'All')])
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(label: Text(v.$2), selected: _view == v.$1, onSelected: (_) => _apply(() => _view = v.$1)),
                ),
            ],
          ),
        ),
        Expanded(
          child: Loader<List>(
            key: _list,
            load: () async => await session.get(_path) as List,
            builder: (context, rows, _) => ListView.builder(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.fromLTRB(12, 8, 12, 96),
              itemCount: rows.isEmpty ? 1 : rows.length,
              itemBuilder: (context, i) {
                if (rows.isEmpty) {
                  return const Padding(
                    padding: EdgeInsets.all(32),
                    child: Text('No leads here.', textAlign: TextAlign.center),
                  );
                }
                final l = rows[i] as Json;
                return Card(
                  child: ListTile(
                    title: Text('${l['name']}', style: const TextStyle(fontWeight: FontWeight.w600)),
                    subtitle: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text([l['company'], l['service']].where((v) => '${v ?? ''}'.isNotEmpty).join(' · ')),
                        const SizedBox(height: 4),
                        Row(
                          children: [
                            Tag('${l['status']}'),
                            const SizedBox(width: 8),
                            if (l['next_follow_up'] != null)
                              Text('Follow up ${day(l['next_follow_up'])}', style: TextStyle(fontSize: 12, color: dueColor(context, l['next_follow_up']))),
                          ],
                        ),
                      ],
                    ),
                    trailing: '${l['phone'] ?? ''}'.isEmpty
                        ? null
                        : IconButton.filledTonal(
                            tooltip: 'Call ${l['name']}',
                            icon: const Icon(Icons.call),
                            onPressed: () => callPhone(context, '${l['phone']}'),
                          ),
                    onTap: () => _push(LeadScreen(id: n(l['id']).toInt())),
                  ),
                );
              },
            ),
          ),
        ),
      ],
    ),
  );
}

class LeadScreen extends StatefulWidget {
  const LeadScreen({super.key, required this.id});
  final int id;
  @override
  State<LeadScreen> createState() => _LeadScreenState();
}

class _LeadScreenState extends State<LeadScreen> {
  final _page = GlobalKey<LoaderState<Json>>();

  Future<void> _log() async {
    final saved = await showModalBottomSheet<bool>(context: context, isScrollControlled: true, useSafeArea: true, builder: (_) => _LogSheet(widget.id));
    if (saved == true) _page.currentState?.reload();
  }

  @override
  Widget build(BuildContext context) {
    final editable = session.can(['leads.edit.all', 'leads.edit.own']);
    return Scaffold(
      appBar: AppBar(title: const Text('Lead')),
      floatingActionButton: editable
          ? FloatingActionButton.extended(onPressed: _log, icon: const Icon(Icons.edit_note), label: const Text('Log activity'))
          : null,
      body: Loader<Json>(
        key: _page,
        load: () async => await session.get('/leads/${widget.id}') as Json,
        builder: (context, l, _) {
          final phone = '${l['phone'] ?? ''}';
          final rows = <(String, Object?)>[
            ('Company', l['company']),
            ('Phone', phone),
            ('Email', l['email']),
            ('City', l['city']),
            ('Source', l['source']),
            ('Service', l['service']),
            ('Budget', n(l['budget']) > 0 ? inr(l['budget']) : ''),
            ('Owner', l['owner_name']),
            ('Next follow-up', l['next_follow_up'] == null ? '' : day(l['next_follow_up'])),
            ('Requirement', l['requirement']),
          ];
          return refreshableList([
            Text('${l['name']}', style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700)),
            const SizedBox(height: 6),
            Align(alignment: Alignment.centerLeft, child: Tag('${l['status']}')),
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
              title: 'Details',
              children: [
                for (final r in rows)
                  if ('${r.$2 ?? ''}'.isNotEmpty)
                    ListTile(
                      dense: true,
                      title: Text(r.$1),
                      subtitle: Text('${r.$2}', style: Theme.of(context).textTheme.bodyLarge),
                    ),
              ],
            ),
            SectionCard(
              title: 'History',
              empty: 'No activity yet.',
              children: [
                for (final a in (l['activity'] as List).cast<Json>())
                  ListTile(title: Text('${a['body']}'), subtitle: Text('${a['kind']} · ${a['user_name'] ?? 'System'} · ${dayTime(a['created_at'])}')),
              ],
            ),
          ]);
        },
      ),
    );
  }
}

class _LogSheet extends StatefulWidget {
  const _LogSheet(this.id);
  final int id;
  @override
  State<_LogSheet> createState() => _LogSheetState();
}

class _LogSheetState extends State<_LogSheet> {
  final _note = TextEditingController();
  String _kind = 'Call';
  DateTime? _next;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await session.post('/leads/${widget.id}/activities', {
        'kind': _kind,
        'body': _note.text,
        if (_next != null) 'next_follow_up': _next!.toIso8601String().substring(0, 10),
      });
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = '$e';
          _busy = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.fromLTRB(16, 20, 16, 16 + MediaQuery.viewInsetsOf(context).bottom),
    child: SingleChildScrollView(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            spacing: 8,
            children: [
              for (final k in const ['Call', 'WhatsApp', 'Meeting', 'Email', 'Note'])
                ChoiceChip(label: Text(k), selected: _kind == k, onSelected: (_) => setState(() => _kind = k)),
            ],
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _note,
            minLines: 3,
            maxLines: 6,
            decoration: const InputDecoration(labelText: 'What happened?'),
          ),
          const SizedBox(height: 8),
          OutlinedButton.icon(
            icon: const Icon(Icons.event),
            label: Text(_next == null ? 'Set next follow-up' : 'Next follow-up: ${day(_next!.toIso8601String())}'),
            onPressed: () async {
              final today = DateTime.now();
              final picked = await showDatePicker(
                context: context,
                initialDate: _next ?? today,
                firstDate: today,
                lastDate: today.add(const Duration(days: 730)),
              );
              if (picked != null && mounted) setState(() => _next = picked);
            },
          ),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text(_error!, style: const TextStyle(color: brandRed)),
            ),
          const SizedBox(height: 12),
          FilledButton(onPressed: _busy ? null : _save, child: const Text('Save')),
        ],
      ),
    ),
  );
}

class LeadFormScreen extends StatefulWidget {
  const LeadFormScreen({super.key});
  @override
  State<LeadFormScreen> createState() => _LeadFormScreenState();
}

class _LeadFormScreenState extends State<LeadFormScreen> {
  final _fields = {
    for (final k in ['name', 'company', 'phone', 'email', 'city', 'budget', 'requirement']) k: TextEditingController(),
  };
  final _choice = <String, String?>{'source': null, 'service': null};
  Map<String, List<String>> _lists = {};
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    session
        .get('/lookups')
        .then((r) {
          final lists = r['lists'] as Json;
          List<String> active(String k) => [
            for (final x in (lists[k] as List? ?? const []))
              if (x['is_active'] == true) '${x['value']}',
          ];
          if (mounted) setState(() => _lists = {'source': active('lead_source'), 'service': active('service')});
        })
        .catchError((e) {
          if (mounted) toast(context, e);
        });
  }

  @override
  void dispose() {
    for (final c in _fields.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await session.post('/leads', {for (final e in _fields.entries) e.key: e.value.text, for (final e in _choice.entries) e.key: e.value ?? ''});
      if (mounted) Navigator.pop(context);
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = '$e';
          _busy = false;
        });
      }
    }
  }

  Widget _text(String key, String label, [TextInputType? type, int lines = 1]) => Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: TextField(
      controller: _fields[key],
      keyboardType: type,
      maxLines: lines,
      decoration: InputDecoration(labelText: label),
    ),
  );

  Widget _pick(String key, String label) => Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: DropdownButtonFormField<String>(
      initialValue: _choice[key],
      isExpanded: true,
      decoration: InputDecoration(labelText: label),
      items: [for (final v in _lists[key] ?? const <String>[]) DropdownMenuItem(value: v, child: Text(v))],
      onChanged: (v) => _choice[key] = v,
    ),
  );

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Add lead')),
    body: ListView(
      padding: const EdgeInsets.all(16),
      children: [
        _text('name', 'Name *'),
        _text('company', 'Company'),
        _text('phone', 'Phone', TextInputType.phone),
        _text('email', 'Email', TextInputType.emailAddress),
        _text('city', 'City'),
        _pick('source', 'Source'),
        _pick('service', 'Service'),
        _text('budget', 'Budget (₹)', TextInputType.number),
        _text('requirement', 'Requirement', TextInputType.multiline, 4),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Text(_error!, style: const TextStyle(color: brandRed)),
          ),
        FilledButton(onPressed: _busy ? null : _save, child: const Text('Save lead')),
      ],
    ),
  );
}
