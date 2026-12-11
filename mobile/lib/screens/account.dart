import 'package:flutter/material.dart';

import '../api.dart';
import '../ui.dart';
import 'login.dart';

class AccountScreen extends StatelessWidget {
  const AccountScreen({super.key});

  Future<void> _everywhere(BuildContext context) async {
    try {
      await session.logout(everywhere: true);
    } catch (e) {
      if (context.mounted) toast(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final u = session.user ?? const {};
    return Scaffold(
      appBar: AppBar(title: const Text('Account')),
      body: ListView(
        padding: const EdgeInsets.all(12),
        children: [
          Card(
            child: ListTile(title: Text('${u['name'] ?? ''}'), subtitle: Text('${u['email'] ?? ''}\n${u['role_label'] ?? ''}'), isThreeLine: true),
          ),
          Card(
            child: Column(
              children: [
                ListTile(
                  leading: const Icon(Icons.lock_outline),
                  title: const Text('Change password'),
                  onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const PasswordScreen())),
                ),
                ListTile(leading: const Icon(Icons.logout), title: const Text('Sign out'), onTap: () => session.logout()),
                ListTile(leading: const Icon(Icons.devices_other), title: const Text('Sign out of all devices'), onTap: () => _everywhere(context)),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(12),
            child: Text('Server: ${session.server}\nSign-ins last 7 days.', textAlign: TextAlign.center),
          ),
        ],
      ),
    );
  }
}
