import 'package:flutter/material.dart';

import 'api.dart';
import 'screens/login.dart';
import 'screens/shell.dart';
import 'ui.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  session.restore();
  runApp(const CrmApp());
}

ThemeData _theme(Brightness brightness) {
  final dark = brightness == Brightness.dark;
  final scheme = ColorScheme.fromSeed(
    seedColor: brandSlate,
    brightness: brightness,
  ).copyWith(primary: brandRed, onPrimary: Colors.white, surface: dark ? const Color(0xFF0C1418) : const Color(0xFFF3F7F9));
  return ThemeData(
    colorScheme: scheme,
    scaffoldBackgroundColor: scheme.surface,
    appBarTheme: AppBarTheme(backgroundColor: scheme.surface, scrolledUnderElevation: 0),
    cardTheme: CardThemeData(
      color: dark ? const Color(0xFF1B2C37) : Colors.white,
      elevation: 0,
      margin: const EdgeInsets.symmetric(vertical: 6),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: scheme.outlineVariant.withValues(alpha: .6)),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(border: OutlineInputBorder(borderRadius: BorderRadius.circular(12))),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size(64, 48),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
    ),
  );
}

class CrmApp extends StatefulWidget {
  const CrmApp({super.key});
  @override
  State<CrmApp> createState() => _CrmAppState();
}

class _CrmAppState extends State<CrmApp> with WidgetsBindingObserver {
  final _navigator = GlobalKey<NavigatorState>();
  bool _wasSignedIn = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    session.addListener(_onSession);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    session.removeListener(_onSession);
    super.dispose();
  }

  // When a session ends, close any screens opened on top so the sign-in screen is what shows.
  void _onSession() {
    if (_wasSignedIn && !session.signedIn) _navigator.currentState?.popUntil((r) => r.isFirst);
    _wasSignedIn = session.signedIn;
  }

  // Coming back to the app: check with the server whether the 7-day session is still good.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && session.signedIn) {
      session.refreshUser().catchError((_) {});
    }
  }

  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'Sprintofy CRM',
    debugShowCheckedModeBanner: false,
    navigatorKey: _navigator,
    theme: _theme(Brightness.light),
    darkTheme: _theme(Brightness.dark),
    home: ListenableBuilder(
      listenable: session,
      builder: (context, _) {
        if (!session.ready) return const Scaffold(body: Center(child: CircularProgressIndicator()));
        if (session.startError != null && !session.signedIn) {
          return Scaffold(
            body: Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Padding(
                    padding: const EdgeInsets.all(24),
                    child: Text(session.startError!, textAlign: TextAlign.center),
                  ),
                  FilledButton(onPressed: session.restore, child: const Text('Try again')),
                  TextButton(onPressed: () => session.logout(), child: const Text('Sign in again')),
                ],
              ),
            ),
          );
        }
        if (!session.signedIn) return const LoginScreen();
        if (session.user!['must_change_password'] == true) return const PasswordScreen(forced: true);
        if (session.user!['role'] == 'customer') return const CustomerNotice();
        return const Shell();
      },
    ),
  );
}
