import 'package:flutter/material.dart';

import '../api.dart';
import 'account.dart';
import 'customers.dart';
import 'dashboard.dart';
import 'leads.dart';
import 'meetings.dart';
import 'tasks.dart';

/// Bottom tab bar. Each tab appears only if the signed-in role may use it.
class Shell extends StatefulWidget {
  const Shell({super.key});
  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> {
  int _at = 0;

  @override
  Widget build(BuildContext context) {
    final tabs = <(String, IconData, Widget)>[
      ('Home', Icons.dashboard_outlined, const DashboardScreen()),
      if (session.can(['leads.view.all', 'leads.view.own'])) ('Leads', Icons.filter_alt_outlined, const LeadsScreen()),
      if (session.can(['tasks.view.all', 'tasks.view.assigned'])) ('Tasks', Icons.checklist, const TasksScreen()),
      if (session.can(['meetings.view.own', 'meetings.view.all', 'meetings.manage', 'calls.make'])) ('Meetings', Icons.event_outlined, const MeetingsScreen()),
      if (session.can(['customers.view.all', 'customers.view.own'])) ('Customers', Icons.people_outline, const CustomersScreen()),
    ];
    final at = _at < tabs.length ? _at : 0;
    return Scaffold(
      appBar: AppBar(
        title: Text(tabs[at].$1, style: const TextStyle(fontWeight: FontWeight.w700)),
        actions: [
          IconButton(
            tooltip: 'Account',
            icon: const Icon(Icons.account_circle_outlined),
            onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const AccountScreen())),
          ),
        ],
      ),
      body: KeyedSubtree(key: ValueKey(tabs[at].$1), child: tabs[at].$3),
      bottomNavigationBar: tabs.length < 2
          ? null
          : NavigationBar(
              selectedIndex: at,
              onDestinationSelected: (i) => setState(() => _at = i),
              destinations: [for (final t in tabs) NavigationDestination(icon: Icon(t.$2), label: t.$1)],
            ),
    );
  }
}
