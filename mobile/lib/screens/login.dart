import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../api.dart';
import '../ui.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});
  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _server = TextEditingController(text: session.server);
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _code = TextEditingController();
  Json? _step;
  String? _error;
  bool _busy = false, _hide = true;
  int _wait = 0;
  Timer? _timer;

  @override
  void dispose() {
    _timer?.cancel();
    for (final c in [_server, _email, _password, _code]) {
      c.dispose();
    }
    super.dispose();
  }

  void _countdown(int seconds) {
    _timer?.cancel();
    setState(() => _wait = seconds);
    _timer = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted || _wait <= 1) t.cancel();
      if (mounted) setState(() => _wait = _wait > 0 ? _wait - 1 : 0);
    });
  }

  Future<void> _run(Future<void> Function() action) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await action();
    } catch (e) {
      if (mounted) {
        _code.clear();
        setState(() => _error = '$e');
      }
    }
    if (mounted) setState(() => _busy = false);
  }

  Future<void> _signIn() => _run(() async {
    await session.setServer(_server.text);
    final step = await session.login(_email.text.trim(), _password.text);
    if (step != null && mounted) {
      setState(() => _step = step);
      _code.clear();
      _countdown(n(step['resend_in']).toInt());
    }
  });

  Future<void> _verify() => _run(() => session.verify(_step!['challenge'] as String, _code.text));

  Future<void> _resend() => _run(() async {
    final r = await session.post('/auth/login/resend', {'challenge': _step!['challenge']});
    _countdown(n(r['resend_in']).toInt());
    if (mounted) setState(() => _step = {..._step!, 'dev_code': r['dev_code']});
    if (mounted) toast(context, 'A new code is on its way.');
  });

  @override
  Widget build(BuildContext context) {
    final muted = TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant);
    final title = Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700);
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                        decoration: BoxDecoration(color: brandRed, borderRadius: BorderRadius.circular(8)),
                        child: const Text(
                          'CRM',
                          style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Text('Sprintofy', style: title),
                    ],
                  ),
                  const SizedBox(height: 32),
                  if (_step == null) ...[
                    Text('Welcome back', style: title),
                    const SizedBox(height: 4),
                    Text('Sign in to your workspace.', style: muted),
                    const SizedBox(height: 20),
                    TextField(
                      controller: _server,
                      keyboardType: TextInputType.url,
                      autocorrect: false,
                      decoration: const InputDecoration(labelText: 'CRM address', hintText: 'crm.sprintofy.com'),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _email,
                      keyboardType: TextInputType.emailAddress,
                      autocorrect: false,
                      autofillHints: const [AutofillHints.email],
                      decoration: const InputDecoration(labelText: 'Work email'),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _password,
                      obscureText: _hide,
                      autofillHints: const [AutofillHints.password],
                      onSubmitted: (_) => _signIn(),
                      decoration: InputDecoration(
                        labelText: 'Password',
                        suffixIcon: IconButton(
                          tooltip: _hide ? 'Show password' : 'Hide password',
                          icon: Icon(_hide ? Icons.visibility : Icons.visibility_off),
                          onPressed: () => setState(() => _hide = !_hide),
                        ),
                      ),
                    ),
                  ] else ...[
                    Text('Check your email', style: title),
                    const SizedBox(height: 4),
                    Text('We sent a 6-digit code to ${_step!['email']}. You will stay signed in for 7 days.', style: muted),
                    const SizedBox(height: 20),
                    if (_step!['dev_code'] != null) ...[
                      Text('Email is not set up yet. Your code is ${_step!['dev_code']}', style: const TextStyle(fontWeight: FontWeight.w700)),
                      const SizedBox(height: 12),
                    ],
                    TextField(
                      controller: _code,
                      autofocus: true,
                      keyboardType: TextInputType.number,
                      textAlign: TextAlign.center,
                      autofillHints: const [AutofillHints.oneTimeCode],
                      inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(6)],
                      style: const TextStyle(fontSize: 28, letterSpacing: 12),
                      onChanged: (v) {
                        if (v.length == 6 && !_busy) _verify();
                      },
                      decoration: const InputDecoration(labelText: 'Sign-in code'),
                    ),
                  ],
                  if (_error != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 12),
                      child: Text(_error!, style: const TextStyle(color: brandRed)),
                    ),
                  const SizedBox(height: 18),
                  FilledButton(
                    onPressed: _busy ? null : (_step == null ? _signIn : _verify),
                    child: _busy
                        ? const SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2))
                        : Text(_step == null ? 'Continue' : 'Verify and sign in'),
                  ),
                  if (_step != null)
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        TextButton(
                          onPressed: () => setState(() {
                            _step = null;
                            _error = null;
                          }),
                          child: const Text('Back'),
                        ),
                        TextButton(onPressed: _wait > 0 || _busy ? null : _resend, child: Text(_wait > 0 ? 'Resend in ${_wait}s' : 'Resend code')),
                      ],
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class PasswordScreen extends StatefulWidget {
  const PasswordScreen({super.key, this.forced = false});
  final bool forced;
  @override
  State<PasswordScreen> createState() => _PasswordScreenState();
}

class _PasswordScreenState extends State<PasswordScreen> {
  final _current = TextEditingController(), _next = TextEditingController(), _again = TextEditingController();
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    for (final c in [_current, _next, _again]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    if (_next.text != _again.text) return setState(() => _error = 'The new passwords do not match.');
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await session.post('/auth/password', {'current_password': _current.text, 'new_password': _next.text});
      await session.refreshUser();
      if (mounted) {
        toast(context, 'Password changed.');
        if (!widget.forced) Navigator.pop(context);
      }
    } catch (e) {
      if (mounted) setState(() => _error = '$e');
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text(widget.forced ? 'Choose your password' : 'Change password')),
    body: ListView(
      padding: const EdgeInsets.all(20),
      children: [
        if (widget.forced)
          const Padding(padding: EdgeInsets.only(bottom: 16), child: Text('You signed in with a temporary password. Set your own to continue.')),
        for (final f in [
          (_current, widget.forced ? 'Temporary password' : 'Current password'),
          (_next, 'New password (8+, letters and numbers)'),
          (_again, 'Confirm new password'),
        ])
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: TextField(
              controller: f.$1,
              obscureText: true,
              decoration: InputDecoration(labelText: f.$2),
            ),
          ),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Text(_error!, style: const TextStyle(color: brandRed)),
          ),
        FilledButton(onPressed: _busy ? null : _save, child: const Text('Save password')),
        if (widget.forced) TextButton(onPressed: () => session.logout(), child: const Text('Sign out')),
      ],
    ),
  );
}

class CustomerNotice extends StatelessWidget {
  const CustomerNotice({super.key});
  @override
  Widget build(BuildContext context) => Scaffold(
    body: Center(
      child: Padding(
        padding: const EdgeInsets.all(32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Text('This app is for the Sprintofy team. Please use the customer portal in your web browser.', textAlign: TextAlign.center),
            const SizedBox(height: 16),
            FilledButton(onPressed: () => openLink(context, session.server), child: const Text('Open the portal')),
            TextButton(onPressed: () => session.logout(), child: const Text('Sign out')),
          ],
        ),
      ),
    ),
  );
}
