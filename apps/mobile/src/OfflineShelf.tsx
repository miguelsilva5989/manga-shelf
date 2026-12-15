import { type ComponentRef, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  Image,
  Keyboard,
  Linking,
  Pressable,
  Share,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from "react-native";
import { useCameraPermissions } from "expo-camera";
import {
  ArrowLeft,
  BookmarkMinus,
  Cat,
  CheckCircle2,
  ChevronRight,
  Heart,
  RefreshCw,
  ScanBarcode,
  Search,
  Share2,
  X,
} from "lucide-react-native";
import {
  languages,
  standaloneLabel,
  type Book,
} from "../../../packages/core/books";
import type { Snapshot } from "./cache";
import {
  indexShelf,
  searchShelf,
  wishlistText,
  type ShelfEntry,
  type ShelfTab,
} from "./offlineIndex";
import BarcodeScanner from "./BarcodeScanner";

type Props = {
  snapshot: Snapshot | null;
  onBack: () => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  onOpenBook?: (book: Book) => void;
  onLookupISBN?: (code: string) => void;
};

const labels = { owned: "Owned", missing: "Missing", wishlist: "Wishlist" };
const tabs = Object.keys(labels) as ShelfTab[];
const details = {
  owned: "Books saved on this device",
  missing: "Released volumes missing from verified editions",
  wishlist: "Books you’d like to pick up",
};

function Jacket({ book }: { book: Book }) {
  const [failed, setFailed] = useState("");
  const uri = book.thumbnail;
  if (
    uri &&
    uri !== failed &&
    /^data:image\/(?:jpeg|png|webp);base64,/i.test(uri)
  ) {
    return (
      <Image source={{ uri }} style={s.jacket} onError={() => setFailed(uri)} />
    );
  }
  const colors = ["#ffd194", "#a9dece", "#cdbafa", "#ffb49d"];
  return (
    <View
      style={[
        s.jacket,
        s.fallback,
        { backgroundColor: colors[book.title.length % colors.length] },
      ]}
    >
      <Cat size={23} color="#392a35" />
      <Text style={s.number} numberOfLines={1}>
        {book.volume || "★"}
      </Text>
    </View>
  );
}

export default function OfflineShelf({
  snapshot,
  onBack,
  onRefresh,
  refreshing,
  onOpenBook,
  onLookupISBN,
}: Props) {
  const dark = useColorScheme() === "dark";
  const bg = dark ? "#10131c" : "#fff8f1";
  const surface = dark ? "#1c2330" : "#ffffff";
  const color = dark ? "#fff6e9" : "#272331";
  const muted = dark ? "#b9c3d6" : "#645e69";
  const borderColor = dark ? "#30394c" : "#e4d9d3";
  const accent = dark ? "#ff9c77" : "#ab3819";
  const [tab, setTab] = useState<ShelfTab>("owned");
  const [query, setQuery] = useState("");
  const [scanning, setScanning] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const search = useRef<ComponentRef<typeof TextInput>>(null);
  const list = useRef<FlatList<ShelfEntry>>(null);
  const shelf = useMemo(() => snapshot && indexShelf(snapshot), [snapshot]);
  const result = useMemo(
    () => shelf && searchShelf(shelf, tab, query),
    [shelf, tab, query],
  );
  const match = result?.entries[0];
  const checking = !!(result?.isbn || result?.invalid);
  const hasQuery = query.trim().length > 0;

  useEffect(() => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [tab, query]);

  useEffect(() => {
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      if (hasQuery) setQuery("");
      else onBack();
      return true;
    });
    return () => back.remove();
  }, [hasQuery, onBack]);

  function enterCode() {
    setScanning(false);
    setQuery("");
    requestAnimationFrame(() => search.current?.focus());
  }

  async function openScanner() {
    Keyboard.dismiss();
    try {
      if (permission?.granted || (await requestPermission()).granted) {
        setScanning(true);
        return;
      }
      Alert.alert(
        "Allow camera access",
        "You can also type the ISBN or search by title.",
        [
          { text: "Enter ISBN", onPress: enterCode },
          {
            text: "Open settings",
            onPress: () => {
              void Linking.openSettings();
            },
          },
        ],
      );
    } catch {
      Alert.alert("Camera unavailable", "Enter the ISBN or search by title.");
    }
  }

  async function shareWishlist() {
    if (!snapshot?.wishlist.length) return;
    try {
      await Share.share({ message: wishlistText(snapshot.wishlist) });
    } catch {
      Alert.alert(
        "Unable to share wishlist",
        "Try opening the share sheet again.",
      );
    }
  }

  function renderEntry({ item }: { item: ShelfEntry }) {
    const { book, catalogISBN } = item;
    const Icon =
      item.tab === "owned"
        ? CheckCircle2
        : item.tab === "missing"
          ? BookmarkMinus
          : Heart;
    const volume = book.standalone
      ? standaloneLabel(book)
      : book.volume
        ? "Vol. " + book.volume
        : "Series";
    const edition = [
      volume,
      book.language && (languages[book.language] || book.language),
      book.edition,
      book.binding,
    ]
      .filter(Boolean)
      .join(" · ");
    const canOpen = !!onOpenBook && item.tab === "owned";
    return (
      <Pressable
        disabled={!canOpen}
        accessibilityRole={canOpen ? "button" : undefined}
        onPress={() => onOpenBook?.(book)}
        style={({ pressed }) => [
          s.row,
          { borderColor, opacity: pressed ? 0.65 : 1 },
        ]}
      >
        <Jacket book={book} />
        <View style={s.grow}>
          {checking && (
            <View style={s.badge}>
              <Icon color={accent} size={15} />
              <Text style={[s.label, { color: accent }]}>
                {labels[item.tab]}
              </Text>
            </View>
          )}
          <Text style={[s.title, { color }]}>{book.title}</Text>
          <Text style={[s.meta, { color: muted }]}>{edition}</Text>
          <Text selectable style={[s.meta, { color: muted }]}>
            {book.isbn ||
              (catalogISBN ? "Catalog ISBN " + catalogISBN : "No ISBN saved")}
          </Text>
        </View>
        {canOpen && <ChevronRight color={muted} size={18} />}
      </Pressable>
    );
  }

  const summary =
    match?.tab === "owned"
      ? match.catalogISBN
        ? "Likely owned · catalog ISBN"
        : "Already on your shelf"
      : match?.tab === "wishlist"
        ? "On your wishlist"
        : "Missing from your shelf";

  return (
    <View style={[s.screen, { backgroundColor: bg }]}>
      <View style={s.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to server"
          onPress={onBack}
          style={s.button}
        >
          <ArrowLeft color={color} />
        </Pressable>
        <View style={s.grow}>
          <Text style={[s.heading, { color }]}>Offline shelf</Text>
          <Text style={[s.time, { color: muted }]}>
            {snapshot
              ? "Saved " + new Date(snapshot.savedAt).toLocaleString()
              : "No saved copy"}
          </Text>
        </View>
        {onRefresh && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Refresh offline shelf"
            disabled={refreshing}
            onPress={onRefresh}
            style={s.button}
          >
            {refreshing ? (
              <ActivityIndicator color={accent} />
            ) : (
              <RefreshCw color={accent} size={21} />
            )}
          </Pressable>
        )}
      </View>
      {shelf ? (
        <>
          <View style={s.controls}>
            <View
              style={[s.searchBox, { backgroundColor: surface, borderColor }]}
            >
              <Search size={18} color={muted} />
              <TextInput
                ref={search}
                style={[s.input, { color }]}
                value={query}
                onChangeText={setQuery}
                placeholder="Title or ISBN"
                placeholderTextColor={muted}
                accessibilityLabel="Find a book by title or ISBN"
                autoCorrect={false}
                autoCapitalize="none"
                returnKeyType="search"
              />
              {query.length > 0 && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                  onPress={() => setQuery("")}
                  style={s.button}
                >
                  <X size={18} color={muted} />
                </Pressable>
              )}
            </View>
            <Pressable
              style={s.scan}
              accessibilityRole="button"
              accessibilityLabel="Scan an ISBN"
              onPress={openScanner}
            >
              <ScanBarcode color="white" size={23} />
              <Text style={[s.label, { color: "white" }]}>Scan</Text>
            </Pressable>
          </View>
          <View style={[s.tabs, { borderColor }]}>
            {tabs.map((key) => {
              const active = !checking && tab === key;
              const tint = active ? accent : muted;
              return (
                <Pressable
                  key={key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  style={[
                    s.tab,
                    { borderBottomColor: active ? accent : "transparent" },
                  ]}
                  onPress={() => {
                    if (checking) setQuery("");
                    setTab(key);
                  }}
                >
                  <Text style={[s.count, { color: tint }]}>
                    {shelf[key].length}
                  </Text>
                  <Text style={[s.label, { color: tint }]}>{labels[key]}</Text>
                </Pressable>
              );
            })}
          </View>
          <FlatList
            ref={list}
            data={result?.entries}
            renderItem={renderEntry}
            automaticallyAdjustKeyboardInsets
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={s.list}
            ListHeaderComponent={
              <View>
                {match && (
                  <Text
                    accessibilityLiveRegion="polite"
                    style={[s.subtitle, { color: checking ? accent : muted }]}
                  >
                    {checking
                      ? summary
                      : hasQuery
                        ? result?.entries.length +
                          (result?.entries.length === 1
                            ? " match in "
                            : " matches in ") +
                          labels[tab]
                        : details[tab]}
                  </Text>
                )}
                {tab === "wishlist" &&
                  !hasQuery &&
                  shelf.wishlist.length > 0 && (
                    <Pressable
                      onPress={shareWishlist}
                      accessibilityRole="button"
                      style={s.inlineAction}
                    >
                      <Share2 size={17} color={accent} />
                      <Text style={[s.label, { color: accent }]}>
                        Share wishlist
                      </Text>
                    </Pressable>
                  )}
                {onLookupISBN && result?.isbn && (
                  <Pressable
                    onPress={() => onLookupISBN(result.isbn!)}
                    accessibilityRole="button"
                    style={s.inlineAction}
                  >
                    <Search size={17} color={accent} />
                    <Text style={[s.label, { color: accent }]}>
                      Look up ISBN on server
                    </Text>
                  </Pressable>
                )}
              </View>
            }
            ListEmptyComponent={
              <View style={s.empty}>
                <Cat size={40} color={accent} />
                <Text style={[s.title, { color }]}>
                  {result?.invalid
                    ? "Invalid ISBN"
                    : result?.isbn
                      ? "No ISBN match"
                      : hasQuery
                        ? "No matches in " + labels[tab]
                        : "No " + labels[tab].toLowerCase() + " books"}
                </Text>
                <Text style={[s.message, { color: muted }]}>
                  {result?.invalid
                    ? "Check all 13 digits, including the 978 or 979 prefix."
                    : result?.isbn
                      ? "Try the title before buying. Some books may have no ISBN saved or a different edition."
                      : hasQuery
                        ? "Try another title or check a different tab."
                        : tab === "missing"
                          ? "Only verified releases in your saved editions appear here."
                          : "Refresh after adding books on your server."}
                </Text>
              </View>
            }
          />
        </>
      ) : (
        <View style={s.empty}>
          <Image source={require("../assets/icon.png")} style={s.icon} />
          <Text style={[s.title, { color }]}>Take your shelf shopping</Text>
          <Text style={[s.message, { color: muted }]}>
            Connect to your server and save a copy to check books away from
            home.
          </Text>
          <Pressable
            style={s.scan}
            accessibilityRole="button"
            disabled={refreshing}
            onPress={onRefresh ?? onBack}
          >
            <Text style={[s.label, { color: "white" }]}>
              {refreshing
                ? "Saving…"
                : onRefresh
                  ? "Save offline copy"
                  : "Connect to server"}
            </Text>
          </Pressable>
        </View>
      )}
      {scanning && (
        <BarcodeScanner
          onClose={() => setScanning(false)}
          onType={enterCode}
          onScan={(code) => {
            setScanning(false);
            setQuery(code);
          }}
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 16 },
  grow: { flex: 1, gap: 3 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 16,
    marginHorizontal: -8,
  },
  button: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  heading: { fontWeight: "800", fontSize: 24, letterSpacing: -0.8 },
  time: { fontSize: 12 },
  controls: { flexDirection: "row", gap: 10 },
  searchBox: {
    flex: 1,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 14,
    paddingLeft: 12,
  },
  input: { flex: 1, minHeight: 46, fontSize: 16, paddingHorizontal: 0 },
  scan: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 14,
    minHeight: 46,
    backgroundColor: "#ba3e20",
    borderRadius: 14,
  },
  tabs: { flexDirection: "row", borderBottomWidth: 1, marginTop: 6 },
  tab: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 10,
    borderBottomWidth: 3,
  },
  count: { fontWeight: "800", fontSize: 21, fontVariant: ["tabular-nums"] },
  inlineAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    minHeight: 44,
    alignSelf: "flex-start",
  },
  label: { fontSize: 13, fontWeight: "700" },
  list: { paddingBottom: 28 },
  subtitle: { marginTop: 14, fontSize: 13, fontWeight: "600" },
  row: {
    flexDirection: "row",
    gap: 14,
    alignItems: "center",
    paddingVertical: 15,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  jacket: { width: 58, height: 87, borderRadius: 6 },
  fallback: {
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderLeftWidth: 4,
    borderLeftColor: "#0002",
  },
  number: { color: "#392a35", fontSize: 12, fontWeight: "700" },
  badge: { flexDirection: "row", alignItems: "center", gap: 5 },
  title: { fontSize: 17, fontWeight: "700" },
  meta: { fontSize: 13, lineHeight: 18 },
  empty: {
    alignItems: "center",
    alignSelf: "center",
    maxWidth: 320,
    paddingVertical: 36,
    gap: 14,
  },
  message: { textAlign: "center", fontSize: 14, lineHeight: 21 },
  icon: { width: 64, height: 64, borderRadius: 16 },
});
