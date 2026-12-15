import { useEffect, useRef, useState } from "react";
import { ScanBarcode, Camera, ImagePlus, SwitchCamera } from "lucide-react";
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";
import { FocusShelf } from "./art";
import { validCode } from "./books";
prepareZXingModule({
  overrides: { locateFile: () => "/build/zxing_reader.wasm" },
});

async function decode(data: ImageData | File) {
  const results = await readBarcodes(data, {
    formats: ["EAN13"],
    tryHarder: true,
    tryRotate: true,
  });
  return results.find((hit) => validCode(hit.text))?.text;
}

export function Barcode({
  onRead,
  fillOnly = false,
  inventory = false,
}: {
  onRead: (v: string) => void;
  fillOnly?: boolean;
  inventory?: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");
  const [camera, setCamera] = useState<"environment" | "user">("environment");
  const [value, setValue] = useState("");
  const [live, setLive] = useState(true);
  useEffect(() => {
    if (!live) return;
    let stopped = false,
      stream: MediaStream | undefined,
      timer: number;
    const stop = () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
    const run = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Error();
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: camera },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
        });
        if (stopped || !ref.current) {
          stop();
          return;
        }
        const video = ref.current;
        video.srcObject = stream;
        await video.play();
        const canvas = document.createElement("canvas"),
          ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        canvas.width = Math.min(1440, video.videoWidth);
        canvas.height = Math.round(
          (video.videoHeight * canvas.width) / video.videoWidth,
        );
        const tick = async () => {
          if (stopped) return;
          try {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const code = await decode(
              ctx.getImageData(0, 0, canvas.width, canvas.height),
            );
            if (stopped) return;
            if (code) {
              stop();
              onRead(code);
              return;
            }
            timer = window.setTimeout(tick, 250);
          } catch {
            stop();
            setError("Could not decode video. Try a photo or enter an ISBN.");
          }
        };
        void tick();
      } catch {
        if (!stopped) {
          stop();
          setError(
            "Camera unavailable. Allow camera access, choose a photo or type the ISBN.",
          );
        }
      }
    };
    void run();
    return stop;
  }, [camera, live]);
  async function photo(file: File) {
    setLive(false);
    setError("Reading barcode…");
    try {
      const code = await decode(file);
      if (code) {
        onRead(code);
        return;
      }
    } catch {}
    setError(
      "No ISBN found. Photograph the whole barcode in focus, including the white margins.",
    );
  }
  return (
    <>
      <div className="camera">
        <video ref={ref} muted playsInline autoPlay />
        {error ? <p role="status">{error}</p> : <div className="target" />}
        <button
          className="flip"
          aria-label="Switch camera"
          onClick={() => {
            setLive(true);
            setError("");
            setCamera(camera === "environment" ? "user" : "environment");
          }}
        >
          <SwitchCamera />
        </button>
      </div>
      <p className="muted">
        Center the barcode on the back of a volume.{" "}
        {inventory
          ? "The ISBN is checked against your shelf."
          : fillOnly
            ? "Only the ISBN field will change."
            : "Only its ISBN is used for online lookup."}
      </p>
      <label className="btn file">
        <ImagePlus />
        Choose barcode photo
        <input
          type="file"
          accept="image/*"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void photo(f);
            e.target.value = "";
          }}
        />
      </label>
      {!fillOnly && (
        <>
          {" "}
          <div className="or">or type the ISBN</div>
          <form
            className="inline"
            onSubmit={(e) => {
              e.preventDefault();
              onRead(value.replace(/[\s-]/g, ""));
            }}
          >
            <input
              aria-label="ISBN"
              inputMode="numeric"
              placeholder="978…"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
            <button
              className="primary"
              disabled={!validCode(value.replace(/[\s-]/g, ""))}
            >
              {inventory ? "Check ISBN" : "Look up"}
            </button>
          </form>
        </>
      )}
    </>
  );
}

export async function preparePhoto(file: File, maxSize = 2600) {
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    canvas
      .getContext("2d")!
      .drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(Error())),
        "image/jpeg",
        0.91,
      ),
    );
  } finally {
    image.close();
  }
}
export function PhotoPicker({
  choose,
  isbn = false,
}: {
  choose: (b: Blob) => void;
  isbn?: boolean;
}) {
  const [error, setError] = useState("");
  const input = (camera: boolean) => (
    <input
      type="file"
      accept="image/*"
      capture={camera ? "environment" : undefined}
      onChange={async (e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        try {
          setError("Preparing photo…");
          choose(await preparePhoto(file));
          setError("");
        } catch {
          setError("Try a JPEG or PNG photo.");
        }
      }}
    />
  );
  return (
    <>
      <div className="photo-area">
        {isbn ? (
          <>
            <ScanBarcode />
            <strong>Frame one printed ISBN</strong>
            <span>
              Include all 13 digits below the barcode or on the copyright page.
            </span>
          </>
        ) : (
          <>
            <FocusShelf />
            <strong>Frame one row of spines</strong>
            <span>
              Keep the titles and volume numbers in focus. A straight-on photo
              works best.
            </span>
          </>
        )}
      </div>
      <div className="inline">
        <label className="btn primary file">
          <Camera />
          Take photo{input(true)}
        </label>
        <label className="btn file">
          <ImagePlus />
          Choose photo{input(false)}
        </label>
      </div>
      {error && <p role="status">{error}</p>}
    </>
  );
}
