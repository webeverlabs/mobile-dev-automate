import React, { Component, useEffect, useState, useRef } from 'react';
import {
  StyleSheet,
  View,
  StatusBar,
  Text,
  Platform,
  Image,
  Dimensions,
  ActivityIndicator
} from 'react-native';
import { WebView } from 'react-native-webview';
import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import * as Sharing from 'expo-sharing';
import * as Linking from 'expo-linking';
import * as Device from 'expo-device';
import { Video, ResizeMode } from 'expo-av';
import StaticServer from 'react-native-static-server';
import { registerRootComponent } from 'expo';
import JSZip from 'jszip';

const SPLASH_BG = '#641DFF';
const SPLASH_TYPE = 'image';
const APP_NAME = 'Routine';
const APP_VERSION = '1.0.0';

const FALLBACK_HTML = `<!DOCTYPE html>
<html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>
  body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:${SPLASH_BG};color:#f1f5f9;
       display:flex;align-items:center;justify-content:center;min-height:100vh;text-align:center;padding:24px}
  h1{font-size:1.4rem;margin-bottom:8px} p{opacity:.8;line-height:1.55;max-width:320px;margin:0 auto 8px}
  code{background:#1e293b;padding:2px 6px;border-radius:4px;font-size:0.85em}
</style></head><body>
<div>
  <h1>Could not load content</h1>
  <p>Re-upload <code>index.html</code> at the project root and build again.</p>
</div>
</body></html>`;

const BRIDGE_INJECT = `
(function() {
  if (window.DolphinNative) return;
  const callbacks = {};
  window.DolphinNative = {
    call: function(method, params) {
      return new Promise(function(resolve, reject) {
        const id = 'c_' + Math.random().toString(36).slice(2) + Date.now();
        callbacks[id] = { resolve, reject };
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'dolphine-bridge',
          id: id,
          method: method,
          params: params || {}
        }));
      });
    },
    getDeviceInfo: function() { return this.call('getDeviceInfo'); },
    vibrate: function(style) { return this.call('vibrate', { style: style || 'medium' }); },
    share: function(opts) { return this.call('share', opts || {}); },
    openURL: function(url) { return this.call('openURL', { url: url }); },
    getAppInfo: function() { return this.call('getAppInfo'); },
    readFile: function(path) { return this.call('readFile', { path: path }); },
    writeFile: function(path, content, encoding) { return this.call('writeFile', { path: path, content: content, encoding: encoding || 'utf8' }); },
    listDir: function(path) { return this.call('listDir', { path: path }); },
    ready: true
  };
  window.addEventListener('message', function(ev) {
    try {
      const data = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data;
      if (data && data.type === 'dolphine-bridge-response' && data.id && callbacks[data.id]) {
        const cb = callbacks[data.id];
        delete callbacks[data.id];
        if (data.error) cb.reject(new Error(data.error));
        else cb.resolve(data.result);
      }
    } catch (e) {}
  });
  document.addEventListener('message', function(ev) {
    window.dispatchEvent(new MessageEvent('message', { data: ev.data }));
  });
  console.log('[DolphinNative] Bridge ready');
})();
true;
`;

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error: error && error.message ? error.message : String(error) };
  }
  componentDidCatch(error, info) {
    console.warn('App ErrorBoundary', error, info);
  }
  render() {
    if (this.state.error) {
      return (
        <View style={styles.boot}>
          <StatusBar barStyle="light-content" backgroundColor={SPLASH_BG} />
          <Image source={require('./assets/splash.png')} style={styles.splashLogo} resizeMode="contain" />
          <Text style={styles.bootTitle}>Something went wrong</Text>
          <Text style={styles.bootText}>{this.state.error}</Text>
        </View>
      );
    }
    return this.props.children;
  }
}

async function unpackWww() {
  const root = FileSystem.documentDirectory + 'dolphine-www/';
  const marker = root + '.ready';
  try {
    const m = await FileSystem.getInfoAsync(marker);
    const idx = await FileSystem.getInfoAsync(root + 'index.html');
    if (m.exists && idx.exists) return root;
  } catch (_) {}

  try {
    const info = await FileSystem.getInfoAsync(root);
    if (info.exists) await FileSystem.deleteAsync(root, { idempotent: true });
  } catch (_) {}
  await FileSystem.makeDirectoryAsync(root, { intermediates: true });

  const asset = Asset.fromModule(require('./assets/www.zip'));
  await asset.downloadAsync();
  const uri = asset.localUri || asset.uri;
  if (!uri) throw new Error('www.zip asset missing');

  const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
  const zip = await JSZip.loadAsync(b64, { base64: true });
  for (const name of Object.keys(zip.files)) {
    const entry = zip.files[name];
    if (!entry || entry.dir) continue;
    const rel = String(name).replace(/^[/\\\\]+/, '').replace(/\\\\/g, '/');
    if (!rel || rel.includes('..')) continue;
    const dest = root + rel;
    const dir = dest.substring(0, dest.lastIndexOf('/'));
    if (dir) {
      try { await FileSystem.makeDirectoryAsync(dir, { intermediates: true }); } catch (_) {}
    }
    const content = await entry.async('base64');
    await FileSystem.writeAsStringAsync(dest, content, { encoding: FileSystem.EncodingType.Base64 });
  }
  await FileSystem.writeAsStringAsync(marker, String(Date.now()));
  return root;
}

function SplashScreen({ type }) {
  if (type === 'video') {
    return (
      <View style={styles.boot}>
        <StatusBar barStyle="light-content" backgroundColor={SPLASH_BG} />
        <Video
          source={require('./assets/splash-video.mp4')}
          style={StyleSheet.absoluteFill}
          resizeMode={ResizeMode.COVER}
          isLooping
          shouldPlay
          isMuted
        />
        <View style={styles.splashOverlay}>
          <ActivityIndicator color="#fff" size="large" />
          <Text style={styles.bootBrand}>Loading…</Text>
        </View>
      </View>
    );
  }
  if (type === 'html') {
    const html = '<!DOCTYPE html><html><body style="margin:0;background:' + SPLASH_BG + ';display:flex;align-items:center;justify-content:center;height:100vh;color:#fff;font-family:system-ui"><div style="text-align:center"><div style="font-size:48px">🐬</div><p>Loading…</p></div></body></html>';
    return (
      <View style={styles.boot}>
        <StatusBar barStyle="light-content" backgroundColor={SPLASH_BG} />
        <WebView
          originWhitelist={['*']}
          source={{ html }}
          style={StyleSheet.absoluteFill}
          scrollEnabled={false}
        />
      </View>
    );
  }
  return (
    <View style={styles.boot}>
      <StatusBar barStyle="light-content" backgroundColor={SPLASH_BG} />
      <Image
        source={require('./assets/splash.png')}
        style={styles.splashLogo}
        resizeMode="contain"
      />
      <ActivityIndicator color="#94a3b8" style={{ marginTop: 12 }} />
      <Text style={styles.bootBrand}>Loading…</Text>
    </View>
  );
}

function AppInner() {
  const [serverUrl, setServerUrl] = useState(null);
  const [localIndex, setLocalIndex] = useState(null);
  const [error, setError] = useState(null);
  const [ready, setReady] = useState(false);
  const [webLoaded, setWebLoaded] = useState(false);
  const serverRef = useRef(null);
  const webRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const wwwRoot = await unpackWww();
        if (cancelled) return;
        // Fallback if the native static server cannot start: load index.html straight from disk
        setLocalIndex(wwwRoot + 'index.html');
        const server = new StaticServer(0, wwwRoot, { localOnly: true });
        serverRef.current = server;
        const url = await server.start();
        if (cancelled) {
          server.stop();
          return;
        }
        setServerUrl(url);
        setReady(true);
      } catch (e) {
        console.warn('Setup failed', e);
        if (!cancelled) {
          setError(String((e && e.message) || e));
          setReady(true);
        }
      }
    })();
    return () => {
      cancelled = true;
      if (serverRef.current) {
        try { serverRef.current.stop(); } catch (_) {}
      }
    };
  }, []);

  const handleMessage = async (event) => {
    let msg;
    try { msg = JSON.parse(event.nativeEvent.data); } catch { return; }
    if (!msg || msg.type !== 'dolphine-bridge') return;
    const { id, method, params } = msg;
    let result = null;
    let err = null;
    try {
      switch (method) {
        case 'getDeviceInfo':
          result = {
            platform: Platform.OS,
            version: Platform.Version,
            brand: Device.brand,
            model: Device.modelName,
            isDevice: Device.isDevice,
            osName: Device.osName,
            osVersion: Device.osVersion
          };
          break;
        case 'vibrate':
          const style = (params && params.style) || 'medium';
          if (style === 'light') await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          else if (style === 'heavy') await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
          else await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          result = true;
          break;
        case 'share':
          result = true;
          break;
        case 'openURL':
          if (params && params.url) await Linking.openURL(params.url);
          result = true;
          break;
        case 'getAppInfo':
          result = { name: APP_NAME, version: APP_VERSION };
          break;
        case 'readFile':
          if (params && params.path) {
            const full = FileSystem.documentDirectory + 'dolphine-www/' + params.path.replace(/^\\/+/, '');
            result = await FileSystem.readAsStringAsync(full);
          }
          break;
        case 'writeFile':
          if (params && params.path && params.content != null) {
            const full = FileSystem.documentDirectory + 'dolphine-www/' + params.path.replace(/^\\/+/, '');
            await FileSystem.writeAsStringAsync(full, String(params.content));
            result = true;
          }
          break;
        case 'listDir':
          if (params && params.path) {
            const full = FileSystem.documentDirectory + 'dolphine-www/' + params.path.replace(/^\\/+/, '');
            result = await FileSystem.readDirectoryAsync(full);
          }
          break;
        default:
          err = 'Unknown method: ' + method;
      }
    } catch (e) {
      err = e.message || String(e);
    }
    if (webRef.current) {
      const response = JSON.stringify({
        type: 'dolphine-bridge-response',
        id,
        result,
        error: err
      });
      webRef.current.injectJavaScript(
        'window.dispatchEvent(new MessageEvent("message", { data: ' + JSON.stringify(response) + ' })); true;'
      );
    }
  };

  if (!ready) {
    return <SplashScreen type={SPLASH_TYPE} />;
  }

  const source = serverUrl
    ? { uri: serverUrl + '/index.html' }
    : localIndex
      ? { uri: localIndex }
      : { html: FALLBACK_HTML + (error ? '<p style="color:#f87171">' + error + '</p>' : '') };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={SPLASH_BG} />
      {!webLoaded && (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <SplashScreen type={SPLASH_TYPE} />
        </View>
      )}
      <WebView
        ref={webRef}
        originWhitelist={['*']}
        source={source}
        style={[styles.webview, !webLoaded && { opacity: 0 }]}
        javaScriptEnabled={true}
        domStorageEnabled={true}
        allowFileAccess={true}
        allowFileAccessFromFileURLs={true}
        allowUniversalAccessFromFileURLs={true}
        mixedContentMode="always"
        startInLoadingState={false}
        injectedJavaScript={BRIDGE_INJECT}
        onMessage={handleMessage}
        onLoadEnd={() => setWebLoaded(true)}
        onError={(e) => {
          console.warn('WebView error', e.nativeEvent);
          setError(e.nativeEvent.description || 'WebView failed');
          setWebLoaded(true);
        }}
      />
    </View>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <AppInner />
    </ErrorBoundary>
  );
}

export default App;

const { width: W } = Dimensions.get('window');
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: SPLASH_BG },
  webview: { flex: 1, backgroundColor: 'transparent' },
  boot: {
    flex: 1,
    backgroundColor: SPLASH_BG,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24
  },
  splashLogo: {
    width: Math.min(W * 0.42, 160),
    height: Math.min(W * 0.42, 160),
    marginBottom: 20
  },
  splashOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)'
  },
  bootBrand: {
    color: '#94a3b8',
    fontSize: 15,
    fontWeight: '500',
    letterSpacing: 0.3,
    marginTop: 8
  },
  bootTitle: {
    color: '#f1f5f9',
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 8,
    textAlign: 'center'
  },
  bootText: {
    color: '#94a3b8',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
    maxWidth: 280
  }
});
