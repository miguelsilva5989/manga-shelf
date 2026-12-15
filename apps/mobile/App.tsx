import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useCameraPermissions } from "expo-camera";
import * as SecureStore from "expo-secure-store";
import WebView, { type WebViewMessageEvent } from "react-native-webview";
import {
  LibraryBig,
  QrCode,
  ShoppingBag,
  Server,
  ArrowRight,
  ShieldCheck,
  RefreshCw,
  WifiOff,
} from "lucide-react-native";
import {
  clearSnapshot,
  loadSnapshot,
  saveSnapshot,
  type Snapshot,
} from "./src/cache";
import {
  linkType,
  serverOrigin,
  verifyServer,
  Transfer,
} from "./src/connection";
import OfflineShelf from "./src/OfflineShelf";
import BarcodeScanner from "./src/BarcodeScanner";

const hostKey = "manga-shelf-server";
const choices = [
  ["live", "Library", LibraryBig],
  ["shop", "Store mode", ShoppingBag],
  ["server", "Server", Server],
] as const;
type Tab = (typeof choices)[number][0];

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <Shelf />
    </SafeAreaProvider>
  );
}

function Shelf() {
  const dark = useColorScheme() === "dark";
  const bg = dark ? "#10131c" : "#fff8f1",
    ink = dark ? "#fff7ed" : "#292132",
    muted = dark ? "#b8bdcc" : "#675967";
  const surface = dark ? "#1f2431" : "#ffffff",
    border = dark ? "#363d50" : "#e7dcd5",
    accent = dark ? "#ff996a" : "#bf4022";
  const [origin, setOrigin] = useState("");
  const [input, setInput] = useState("");
  const [opening, setOpening] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("live");
  const [status, setStatus] = useState<
    "loading" | "failed" | "login" | "ready"
  >("loading");
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [camera, requestCamera] = useCameraPermissions();
  const view = useRef<WebView<unknown>>(null);
  const active = useRef<Transfer | null>(null);
  const sequence = useRef(0);

  useEffect(() => {
    async function restore() {
      const saved = await SecureStore.getItemAsync(hostKey);
      if (!saved || serverOrigin(saved) !== saved) return;
      setSnapshot(await loadSnapshot(saved).catch(() => null));
      setOrigin(saved);
    }
    void restore()
      .catch(() => setError("Could not restore this phone’s connection."))
      .finally(() => setOpening(false));
  }, []);
  useEffect(() => {
    if (tab !== "server") return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      setTab("live");
      return true;
    });
    return () => back.remove();
  }, [tab]);
  useEffect(() => {
    if (!origin || status !== "loading") return;
    const timer = setTimeout(() => setStatus("failed"), 22000);
    return () => clearTimeout(timer);
  }, [origin, status]);
  useEffect(() => {
    if (!saving) return;
    const timer = setTimeout(() => syncFailed(), 30000);
    return () => clearTimeout(timer);
  }, [saving]);

  async function connect() {
    const next = serverOrigin(input);
    if (!next)
      return setError(
        "Enter an HTTPS server address without a path or sign-in details.",
      );
    setOpening(true);
    setError("");
    try {
      if (!(await verifyServer(next)))
        return setError(
          "This address didn’t return a compatible Manga Shelf server.",
        );
      await SecureStore.setItemAsync(hostKey, next);
      setStatus("loading");
      setTab("live");
      setInput("");
      setOrigin(next);
    } catch {
      setError(
        "Can’t connect. Check your home Wi-Fi, address and HTTPS certificate.",
      );
    } finally {
      setOpening(false);
    }
  }
  async function forget(disconnect = false) {
    active.current = null;
    setSaving(false);
    setSnapshot(null);
    try {
      await clearSnapshot(origin);
      if (disconnect) {
        await SecureStore.deleteItemAsync(hostKey);
        setOrigin("");
        setTab("live");
        setStatus("loading");
      }
    } catch {
      Alert.alert(
        "Couldn’t remove local data",
        "Please retry from Server before handing over your device.",
      );
    }
  }
  function send(data: object) {
    view.current?.injectJavaScript(
      'window.dispatchEvent(new CustomEvent("manga-shelf",{detail:' +
        JSON.stringify(data) +
        "}));true;",
    );
  }
  async function scan() {
    try {
      if (camera?.granted || (await requestCamera()).granted)
        return setScanning(true);
    } catch {
      /* The web form still allows a typed ISBN. */
    }
    if (origin) send({ type: "type" });
    else setError("Camera unavailable. Type the server address instead.");
  }
  function refresh() {
    if (active.current) return;
    if (status !== "ready") {
      setTab("live");
      return;
    }
    const request = ++sequence.current;
    active.current = new Transfer(request);
    setSaving(true);
    send({ type: "sync", request });
  }
  function syncFailed() {
    active.current = null;
    setSaving(false);
    Alert.alert(
      "Couldn’t save the shelf",
      "Reconnect to your server and retry. Any previous copy is still available.",
    );
  }
  async function receive({ nativeEvent: { url, data } }: WebViewMessageEvent) {
    if (linkType(url, origin) !== "library") return;
    let message;
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    switch (message?.type) {
      case "ready":
        setStatus("ready");
        return;
      case "login":
        setStatus("login");
        active.current = null;
        setSaving(false);
        return;
      case "logout":
        setStatus("login");
        await forget();
        return;
      case "busy":
        Alert.alert("Finish the open form first");
        return;
      case "export": {
        const { format, contents } = message;
        if (
          status !== "ready" ||
          !["json", "csv"].includes(format) ||
          typeof contents !== "string"
        )
          return;
        const file = new File(Paths.cache, "manga-shelf." + format);
        try {
          file.create({ overwrite: true });
          await file.write(contents);
          await Sharing.shareAsync(file.uri, {
            mimeType: format === "csv" ? "text/csv" : "application/json",
          });
        } catch {
          Alert.alert(
            "Couldn’t open the share sheet",
            "Try exporting from the web library.",
          );
        } finally {
          if (file.exists) file.delete();
        }
        return;
      }
      case "scan":
        if (status === "ready") void scan();
        return;
      case "page":
      case "saved":
      case "failed": {
        const transfer = active.current;
        if (!transfer || message.request !== transfer.request) return;
        try {
          const result = transfer.receive(message);
          if (!result) return;
          await saveSnapshot(origin, result);
          if (active.current === transfer) {
            setSnapshot(result);
            setSaving(false);
            active.current = null;
          }
        } catch {
          if (active.current === transfer) syncFailed();
        }
      }
    }
  }
  function allow(url: string) {
    const type = linkType(url, origin);
    if (type === "external")
      void Linking.openURL(url).catch(() =>
        Alert.alert("Couldn’t open this link."),
      );
    return type === "library";
  }
  const action = (title: string, press: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={press}
      style={({ pressed }) => [
        s.action,
        { opacity: disabled || pressed ? 0.6 : 1 },
      ]}
    >
      <Text style={s.actionText}>{title}</Text>
      <ArrowRight size={19} color="white" />
    </Pressable>
  );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: bg }}>
      {!origin ? (
        <KeyboardAvoidingView
          style={s.fill}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={s.center}
          >
            <View style={s.card}>
              <Image style={s.logo} source={require("./assets/icon.png")} />
              <Text style={[s.eyebrow, { color: accent }]}>MANGA SHELF</Text>
              <Text style={[s.heading, { color: ink }]}>
                Bring your shelf{"\n"}with you.
              </Text>
              <Text style={[s.body, { color: muted }]}>
                Connect to your library on home Wi-Fi. Save a copy before
                heading to the bookstore.
              </Text>
              <Text style={[s.label, { color: ink }]}>Server address</Text>
              <TextInput
                value={input}
                onChangeText={setInput}
                autoCorrect={false}
                autoCapitalize="none"
                keyboardType="url"
                accessibilityLabel="Server address"
                placeholder="https://shelf.example.org"
                placeholderTextColor={muted}
                editable={!opening}
                returnKeyType="go"
                onSubmitEditing={connect}
                style={[
                  s.field,
                  { color: ink, backgroundColor: surface, borderColor: border },
                ]}
              />
              {!!error && (
                <Text accessibilityRole="alert" style={{ color: accent }}>
                  {error}
                </Text>
              )}
              {action(
                opening ? "Connecting…" : "Connect to library",
                connect,
                opening || !input.trim(),
              )}
              <Pressable
                onPress={scan}
                accessibilityRole="button"
                style={[s.row, { justifyContent: "center", minHeight: 44 }]}
              >
                <QrCode color={accent} size={19} />
                <Text style={[s.label, { color: accent }]}>
                  Scan server QR code
                </Text>
              </Pressable>
              {scanning && (
                <BarcodeScanner
                  pairing
                  onScan={(value) => {
                    setInput(value);
                    setScanning(false);
                    setError("");
                  }}
                  onType={() => setScanning(false)}
                  onClose={() => setScanning(false)}
                />
              )}
              <View style={s.row}>
                <ShieldCheck size={18} color={muted} />
                <Text style={[s.note, { color: muted }]}>
                  Only connect to a server you trust. Sign in directly on that
                  server.
                </Text>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      ) : (
        <>
          <View
            style={tab === "live" ? s.fill : s.hidden}
            pointerEvents={tab === "live" ? "auto" : "none"}
            accessibilityElementsHidden={tab !== "live"}
            importantForAccessibility={
              tab === "live" ? "auto" : "no-hide-descendants"
            }
          >
            <WebView<unknown>
              ref={view}
              source={{ uri: origin + "/" }}
              style={{ backgroundColor: bg }}
              incognito
              sharedCookiesEnabled={false}
              thirdPartyCookiesEnabled={false}
              allowFileAccess={false}
              mixedContentMode="never"
              originWhitelist={["*"]}
              allowsInlineMediaPlayback
              mediaCapturePermissionGrantType="prompt"
              onShouldStartLoadWithRequest={(request) => allow(request.url)}
              onOpenWindow={(event) => allow(event.nativeEvent.targetUrl)}
              onMessage={receive}
              onError={() => setStatus("failed")}
              onHttpError={(e) => {
                if (e.nativeEvent.url === origin + "/") setStatus("failed");
              }}
              onContentProcessDidTerminate={() => {
                setStatus("loading");
                view.current?.reload();
              }}
            />
            {status === "loading" && (
              <View
                style={[
                  StyleSheet.absoluteFill,
                  s.center,
                  { backgroundColor: bg },
                ]}
              >
                <ActivityIndicator color={accent} />
                <Text style={{ color: muted }}>Opening your shelf…</Text>
              </View>
            )}
            {status === "failed" && (
              <View
                style={[
                  StyleSheet.absoluteFill,
                  s.center,
                  { backgroundColor: bg },
                ]}
              >
                <WifiOff size={36} color={accent} />
                <Text style={[s.heading, { color: ink }]}>
                  Can’t reach home
                </Text>
                <Text style={[s.body, { color: muted }]}>{origin}</Text>
                {action("Try again", () => {
                  setStatus("loading");
                  view.current?.reload();
                })}
                {snapshot && action("Browse saved shelf", () => setTab("shop"))}
              </View>
            )}
          </View>
          {tab === "shop" && (
            <OfflineShelf
              snapshot={snapshot}
              onBack={() => setTab("live")}
              onRefresh={status === "ready" ? refresh : undefined}
              refreshing={saving}
              onOpenBook={
                status === "ready"
                  ? (book) => {
                      setTab("live");
                      send({ type: "book", id: book.id });
                    }
                  : undefined
              }
              onLookupISBN={
                status === "ready"
                  ? (code) => {
                      setTab("live");
                      send({ type: "lookup", code });
                    }
                  : undefined
              }
            />
          )}
          {tab === "server" && (
            <ScrollView contentContainerStyle={s.center}>
              <View style={s.card}>
                <Image style={s.logo} source={require("./assets/icon.png")} />
                <Text style={[s.heading, { color: ink }]}>Your server</Text>
                <Text selectable style={[s.body, { color: muted }]}>
                  {origin}
                </Text>
                <Pressable
                  style={s.row}
                  onPress={() => {
                    setTab("live");
                    setStatus("loading");
                    view.current?.reload();
                  }}
                >
                  <RefreshCw color={accent} size={18} />
                  <Text style={[s.label, { color: accent }]}>
                    Reload library
                  </Text>
                </Pressable>
                <Text style={[s.label, { color: ink }]}>Store mode</Text>
                <Text style={[s.body, { color: muted }]}>
                  Save titles, covers, release lists and wishes on this phone.
                  Anyone with access to this app can read the saved copy
                  offline. Refresh it before shopping.
                </Text>
                {snapshot && (
                  <Text style={{ color: muted }}>
                    {snapshot.books.length} books ·{" "}
                    {new Date(snapshot.savedAt).toLocaleString()}
                  </Text>
                )}
                {action(
                  status !== "ready"
                    ? "Open library"
                    : saving
                      ? "Saving…"
                      : snapshot
                        ? "Refresh offline copy"
                        : "Save offline copy",
                  refresh,
                  saving,
                )}
                {snapshot && (
                  <Pressable style={s.link} onPress={() => forget()}>
                    <Text style={{ color: accent }}>Remove offline copy</Text>
                  </Pressable>
                )}
                <Pressable
                  style={s.link}
                  onPress={() =>
                    Alert.alert(
                      "Disconnect server?",
                      "Removes the server and saved copy from this phone. Your books stay on the server.",
                      [
                        { text: "Cancel", style: "cancel" },
                        {
                          text: "Disconnect",
                          style: "destructive",
                          onPress: () => forget(true),
                        },
                      ],
                    )
                  }
                >
                  <Text style={[s.label, { color: accent }]}>
                    Disconnect server
                  </Text>
                </Pressable>
              </View>
            </ScrollView>
          )}
          <View
            style={[s.nav, { backgroundColor: surface, borderColor: border }]}
          >
            {choices.map(([value, title, Icon]) => {
              const color = tab === value ? accent : muted;
              return (
                <Pressable
                  key={value}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: tab === value }}
                  style={s.item}
                  onPress={() => setTab(value)}
                >
                  <Icon size={22} color={color} />
                  <Text style={[s.caption, { color }]}>{title}</Text>
                </Pressable>
              );
            })}
          </View>
          {scanning && (
            <BarcodeScanner
              onScan={(code) => {
                setScanning(false);
                send({ type: "lookup", code });
              }}
              onClose={() => setScanning(false)}
              onType={() => {
                setScanning(false);
                send({ type: "type" });
              }}
            />
          )}
        </>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  hidden: { position: "absolute", width: "100%", height: "100%", opacity: 0 },
  center: {
    flexGrow: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
    gap: 16,
  },
  card: { width: "100%", maxWidth: 460, gap: 16 },
  logo: { width: 68, height: 68, borderRadius: 18 },
  eyebrow: { fontSize: 12, letterSpacing: 2, fontWeight: "800" },
  heading: {
    fontSize: 34,
    lineHeight: 39,
    fontWeight: "800",
    letterSpacing: -1.1,
  },
  body: { fontSize: 16, lineHeight: 23 },
  label: { fontSize: 15, fontWeight: "700" },
  field: { borderRadius: 14, borderWidth: 1, fontSize: 16, padding: 15 },
  action: {
    backgroundColor: "#c74426",
    borderRadius: 14,
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  actionText: { color: "white", fontSize: 16, fontWeight: "700" },
  row: {
    flexDirection: "row",
    gap: 9,
    alignItems: "center",
    paddingVertical: 6,
  },
  note: { flex: 1, fontSize: 13, lineHeight: 19 },
  link: { paddingVertical: 10, alignItems: "center" },
  nav: {
    flexDirection: "row",
    borderTopWidth: 1,
    paddingTop: 6,
    paddingBottom: 4,
  },
  item: { flex: 1, gap: 4, paddingVertical: 6, alignItems: "center" },
  caption: { fontSize: 12, fontWeight: "600" },
});
