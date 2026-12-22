import { useState } from "react";
import { createRoot } from "react-dom/client";
import { AvatarUploader, Image, ImageEditor, ImageppProvider, PdfPreview, UploadWidget } from "@imagepp/react";

// Hindi labels: every text of the widget can be replaced
const hindi = {
  drop: "फ़ोटो यहाँ छोड़ें",
  dropActive: "छोड़ दीजिए",
  or: "या",
  browse: "फ़ोटो चुनें",
  camera: "फ़ोटो खींचें",
  pasteHint: "आप Ctrl+V से फ़ोटो पेस्ट भी कर सकते हैं।",
  uploading: "अपलोड हो रहा है",
  done: "अपलोड हो गया",
  failed: "नहीं हुआ",
  cancel: "रोकें",
  retry: "फिर से",
  cropTitle: "फ़ोटो काटें",
  confirm: "यही रखें",
  cancelCrop: "रद्द करें",
  useWhole: "पूरी फ़ोटो",
  rotate: "घुमाएँ",
  reset: "पहले जैसा",
  cropAndEditTitle: "फ़ोटो काटें और बदलें",
  cropTab: "काटें",
  editTab: "बदलाव",
  pen: "पेन",
  highlighter: "हाइलाइटर",
  arrow: "तीर",
  rect: "आयत",
  ellipse: "अंडाकार",
  text: "लिखें",
  blur: "धुंधला",
  pixelate: "पिक्सेल",
  erase: "हटाएँ",
  brush: "ब्रश",
  box: "डिब्बा",
  transparent: "पारदर्शी",
  fillColor: "रंग भरें",
  color: "रंग",
  size: "आकार",
  strength: "ताक़त",
  undo: "वापस",
  redo: "दोबारा",
  clearEdits: "सब बदलाव हटाएँ",
  textPlaceholder: "लिखें, फिर Enter",
  transparentNote: "हटाया हुआ हिस्सा पारदर्शी रहेगा, इसलिए फ़ोटो PNG में सेव होगी।",
  changePhoto: "फ़ोटो बदलें",
  uploadPhoto: "फ़ोटो लगाएँ",
  animationAsIs: "एनिमेशन: जैसा है वैसा अपलोड (हर फ़्रेम रहेगा)",
  pdfAsIs: "PDF: जैसा है वैसा अपलोड",
  pdfPages: (n) => `PDF, ${n} पेज`,
};

function App({ baseUrl }) {
  const [lang, setLang] = useState("en");
  const [avatar, setAvatar] = useState(null);
  const [images, setImages] = useState([]);
  const [editing, setEditing] = useState(null); // the image being edited (a new version on save)
  const labels = lang === "hi" ? hindi : undefined;
  const remember = (img) => {
    window.__uploads = [...(window.__uploads ?? []), img];
    setImages((list) => [img, ...list]);
  };
  return (
    <ImageppProvider baseUrl={baseUrl}>
      <main>
        <div className="top">
          <h1>imagepp upload widget</h1>
          <button type="button" onClick={() => setLang(lang === "en" ? "hi" : "en")}>
            {lang === "en" ? "हिन्दी" : "English"}
          </button>
        </div>

        <section aria-labelledby="avatar-h">
          <h2 id="avatar-h">Profile photo</h2>
          <AvatarUploader
            id={avatar}
            name="Araham Abeddin"
            size={112}
            signUrl="/api/sign?kind=avatar"
            maxBytes="5mb"
            labels={labels}
            onUpload={(img) => {
              setAvatar(img.id);
              remember({ ...img, kind: "avatar" });
            }}
          />
        </section>

        <section aria-labelledby="gallery-h">
          <h2 id="gallery-h">Gallery (crop and edit, up to 10 photos)</h2>
          <UploadWidget
            signUrl="/api/sign"
            crop={{ aspects: ["free", "1:1", "4:3", "16:9"] }}
            maxBytes="5mb"
            minWidth={100}
            minHeight={100}
            maxFiles={10}
            downscale={{ maxWidth: 2400, maxHeight: 2400 }}
            labels={labels}
            onUpload={remember}
          />
        </section>

        <section aria-labelledby="quick-h">
          <h2 id="quick-h">Quick upload (no crop)</h2>
          <UploadWidget
            signUrl="/api/sign?kind=quick"
            maxBytes="5mb"
            camera={false}
            paste={false}
            labels={labels}
            onUpload={remember}
            data-testid="quick"
          />
        </section>

        <section aria-labelledby="files-h">
          <h2 id="files-h">Animated GIFs and PDFs (uploaded as they are)</h2>
          <UploadWidget
            signUrl="/api/sign?kind=files"
            accept={["image/*", "application/pdf"]}
            crop={{ aspects: ["free", "1:1"] }}
            paste={false}
            maxBytes="5mb"
            labels={labels}
            onUpload={remember}
          />
        </section>

        {images.length > 0 && (
          <section aria-labelledby="up-h">
            <h2 id="up-h">Uploaded ({images.length})</h2>
            <div className="grid">
              {images.map((img) => (
                <figure key={img.id} data-id={img.id} className={img.format === "pdf" ? "pdf" : undefined}>
                  {img.format === "pdf" ? (
                    <PdfPreview id={img.id} pages={img.pages} width={300} thumbWidth={48} title={img.originalName} />
                  ) : (
                    <Image id={img.id} width={300} height={225} crop="fit" version={img.version} alt={img.originalName} />
                  )}
                  <figcaption>
                    {img.width} × {img.height} · {img.folder || "/"} · v{img.version}
                    {img.format !== "pdf" && !img.animated && (
                      <button type="button" className="edit" onClick={() => setEditing(img)}>
                        Edit
                      </button>
                    )}
                  </figcaption>
                </figure>
              ))}
            </div>
          </section>
        )}
        {editing && (
          <ImageEditor
            id={editing.id}
            version={editing.version}
            signUrl="/api/sign"
            labels={labels}
            onSave={(img) => {
              window.__edits = [...(window.__edits ?? []), img];
              setImages((list) => list.map((i) => (i.id === img.id ? { ...img, kind: i.kind } : i)));
              setEditing(null);
            }}
            onError={(e) => (window.__editErrors = [...(window.__editErrors ?? []), { status: e.status, message: e.message }])}
            onCancel={() => setEditing(null)}
          />
        )}
      </main>
    </ImageppProvider>
  );
}

fetch("/api/config")
  .then((r) => r.json())
  .then((config) => createRoot(document.getElementById("root")).render(<App baseUrl={config.baseUrl} />));
