import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

/// Set at build time with --dart-define=API_URL=https://crm.example.com, or typed on the sign-in screen.
const _builtInServer = String.fromEnvironment('API_URL');

class ApiException implements Exception {
  ApiException(this.status, this.message);
  final int status;
  final String message;
  @override
  String toString() => message;
}

/// The signed-in session. Widgets listen to it and rebuild on sign-in and sign-out.
class Session extends ChangeNotifier {
  final _store = const FlutterSecureStorage();
  String server = _builtInServer;
  String? _token;
  DateTime? _expires;
  Map<String, dynamic>? user;
  bool ready = false;
  String? startError;

  bool get signedIn => user != null;
  bool get expired => _expires != null && DateTime.now().isAfter(_expires!);

  bool can(List<String> perms) {
    final mine = (user?['permissions'] as List?)?.cast<String>() ?? const [];
    return mine.contains('*') || perms.any(mine.contains);
  }

  Future<void> restore() async {
    startError = null;
    try {
      server = await _store.read(key: 'server') ?? _builtInServer;
      _token = await _store.read(key: 'token');
      _expires = DateTime.tryParse(await _store.read(key: 'expires') ?? '');
      if (_token != null) {
        if (expired) {
          await _forget();
        } else {
          user = (await get('/auth/me'))['user'] as Map<String, dynamic>;
        }
      }
    } on ApiException catch (e) {
      // A 401 already cleared the session. Anything else (offline) keeps it, so the person can retry.
      if (e.status != 401) startError = e.message;
    } catch (_) {
      await _forget();
    }
    ready = true;
    notifyListeners();
  }

  Future<void> setServer(String url) async {
    var u = url.trim().replaceAll(RegExp(r'/+$'), '');
    // A bare IP address is a computer on the office network, which has no HTTPS. Domain names get HTTPS.
    if (u.isNotEmpty && !u.startsWith(RegExp(r'https?://'))) u = RegExp(r'^(\d{1,3}(\.\d{1,3}){3}|localhost)(:\d+)?(/|$)').hasMatch(u) ? 'http://$u' : 'https://$u';
    server = u;
    await _store.write(key: 'server', value: u);
  }

  /// Returns the code step ({challenge, email, ...}) when an emailed code is needed.
  Future<Map<String, dynamic>?> login(String email, String password) async {
    final r = await post('/auth/login', {'email': email, 'password': password}) as Map<String, dynamic>;
    if (r['otp_required'] == true) return r;
    await _signedIn(r);
    return null;
  }

  Future<void> verify(String challenge, String code) async =>
      _signedIn(await post('/auth/login/verify', {'challenge': challenge, 'code': code}) as Map<String, dynamic>);

  Future<void> _signedIn(Map<String, dynamic> r) async {
    _token = r['token'] as String;
    _expires = DateTime.tryParse(r['expires_at'] as String? ?? '');
    await _store.write(key: 'token', value: _token);
    await _store.write(key: 'expires', value: _expires?.toIso8601String());
    user = r['user'] as Map<String, dynamic>;
    notifyListeners();
  }

  Future<void> refreshUser() async {
    user = (await get('/auth/me'))['user'] as Map<String, dynamic>;
    notifyListeners();
  }

  Future<void> logout({bool everywhere = false}) async {
    try {
      await post(everywhere ? '/auth/logout-all' : '/auth/logout', {});
    } on ApiException {
      if (everywhere) rethrow; // don't pretend other devices were signed out
    }
    await _forget();
    notifyListeners();
  }

  Future<void> _forget() async {
    _token = null;
    _expires = null;
    user = null;
    await _store.delete(key: 'token');
    await _store.delete(key: 'expires');
  }

  Future<dynamic> get(String path) => _send('GET', path);
  Future<dynamic> post(String path, Object body) => _send('POST', path, body);
  Future<dynamic> put(String path, Object body) => _send('PUT', path, body);

  Future<dynamic> _send(String method, String path, [Object? body]) async {
    if (server.isEmpty) throw ApiException(0, 'Enter your CRM address first.');
    final request = http.Request(method, Uri.parse('$server/api$path'));
    if (_token != null) request.headers['Authorization'] = 'Bearer $_token';
    if (body != null) {
      request.headers['Content-Type'] = 'application/json';
      request.body = jsonEncode(body);
    }
    final http.Response res;
    try {
      res = await http.Response.fromStream(await request.send().timeout(const Duration(seconds: 20)));
    } catch (_) {
      throw ApiException(0, 'Cannot reach $server. Check that the phone is on the same network as the server and the address is right.');
    }
    dynamic data;
    try {
      data = jsonDecode(utf8.decode(res.bodyBytes));
    } catch (_) {
      /* empty or non-JSON body */
    }
    if (res.statusCode == 401 && !path.startsWith('/auth/login') && _token != null) {
      await _forget();
      notifyListeners();
    }
    if (res.statusCode >= 400) {
      throw ApiException(res.statusCode, (data is Map ? data['error'] as String? : null) ?? 'Request failed (${res.statusCode}).');
    }
    return data;
  }
}

final session = Session();
