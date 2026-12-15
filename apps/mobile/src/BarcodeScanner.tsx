import { serverOrigin } from "./connection";
import { useRef, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { CameraView } from "expo-camera";
import { Flashlight, FlashlightOff, Keyboard, X } from "lucide-react-native";
import { validCode } from "../../../packages/core/books";

type Props = {
  pairing?: boolean;
  onScan: (code: string) => void;
  onClose: () => void;
  onType: () => void;
};

export default function BarcodeScanner({
  onScan,
  onClose,
  onType,
  pairing = false,
}: Props) {
  const [torch, setTorch] = useState(false);
  const [hint, setHint] = useState(
    pairing
      ? "Scan the QR code under Open on phone on your computer."
      : "Fit the full barcode inside the frame.",
  );
  const scanning = useRef(true);

  function stop(action: () => void) {
    if (!scanning.current) return;
    scanning.current = false;
    action();
  }

  return (
    <Modal animationType="fade" onRequestClose={() => stop(onClose)}>
      <View style={s.screen}>
        <View style={s.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cancel scan"
            style={s.button}
            onPress={() => stop(onClose)}
          >
            <X color="white" />
          </Pressable>
          <Text style={s.title}>{pairing ? "Your server" : "Check ISBN"}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              torch ? "Turn off flashlight" : "Turn on flashlight"
            }
            style={s.button}
            onPress={() => setTorch(!torch)}
          >
            {torch ? (
              <FlashlightOff color="#ffa784" />
            ) : (
              <Flashlight color="white" />
            )}
          </Pressable>
        </View>
        <View style={s.preview}>
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            enableTorch={torch}
            barcodeScannerSettings={{
              barcodeTypes: pairing ? ["qr"] : ["ean13"],
            }}
            onMountError={() =>
              setHint("Camera unavailable. Use the keyboard instead.")
            }
            onBarcodeScanned={({ data }) => {
              if (pairing) {
                const origin = serverOrigin(data);
                if (!origin || !data.startsWith("https://"))
                  return setHint("Scan the HTTPS code from Open on phone.");
                return stop(() => onScan(origin));
              }
              if (validCode(data)) stop(() => onScan(data));
              else setHint("Find the book barcode starting with 978 or 979.");
            }}
          />
          <View
            pointerEvents="none"
            style={[s.frame, pairing && { aspectRatio: 1 }]}
          >
            <View style={s.line} />
          </View>
        </View>
        <Text accessibilityLiveRegion="polite" style={s.hint}>
          {hint}
        </Text>
        <Pressable
          accessibilityRole="button"
          style={s.type}
          onPress={() => stop(onType)}
        >
          <Keyboard color="#ff9a76" />
          <Text style={s.title}>
            {pairing ? "Type server address" : "Enter ISBN instead"}
          </Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#10131c",
    paddingTop: 54,
    paddingBottom: 36,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingBottom: 16,
  },
  title: { color: "white", fontWeight: "700", fontSize: 17 },
  button: { backgroundColor: "#262c39", padding: 12, borderRadius: 24 },
  preview: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  frame: {
    width: "85%",
    maxWidth: 450,
    aspectRatio: 2.4,
    borderWidth: 2,
    borderRadius: 18,
    borderColor: "white",
    justifyContent: "center",
    padding: 8,
  },
  line: { height: 2, backgroundColor: "#ff9066" },
  hint: { color: "#e5e8f2", textAlign: "center", padding: 16 },
  type: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    justifyContent: "center",
    minHeight: 48,
  },
});
