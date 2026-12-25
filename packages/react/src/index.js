"use client";
/**
 * @imagepp/react — imagepp images and uploads in React (plain JavaScript, no build step needed).
 *
 *   <ImageppProvider baseUrl="https://img.example.com">
 *     <Image id={img.id} width={600} height={400} widths={[320, 640, 960]} placeholder={img.placeholder} alt="Holiday" />
 *     <Avatar id={user.avatarId} name={user.name} size={48} />
 *     <UploadWidget signUrl="/api/imagepp/sign" crop maxBytes="5mb" onUpload={(img) => save(img.id)} />
 *     <ImageEditor id={photo.id} version={photo.version} signUrl="/api/imagepp/sign" onSave={(img) => ...} />
 *     <PdfPreview id={doc.id} pages={doc.pages} width={720} />
 *     <Video id={clip.id} width={640} height={360} formats={["webm", "mp4"]} />   (imagepp 0.19)
 *     <Audio id={song.id} waveform />
 *     <MediaLibraryButton multiple kind="video" onSelect={(assets) => ...} />   (imagepp 0.21)
 *     <AvatarUploader id={user.avatarId} name={user.name} signUrl="/api/imagepp/sign" />
 *   </ImageppProvider>
 *
 * The upload engine without React: import from "@imagepp/react/upload".
 */
export { ImageppContext, ImageppProvider, useImageppUrl, Image, Avatar } from "./image.js";
export { ImageEditor } from "./editor.js";
export { PdfPreview, pdfPageTransformation } from "./pdf.js";
export { Video, Audio, videoSources, trackElements, WaveScrubber } from "./video.js";
export { MediaLibraryButton, MediaLibrary, useMediaLibrary, mediaLibraryUrl, readLibraryMessage } from "./library.js";
export { UploadWidget, AvatarUploader, Cropper, useImageppUpload } from "./widget.js";
export * from "./upload.js";
export * from "./crop.js";
export * from "./edit.js";
export { defaultLabels, mergeLabels } from "./labels.js";
export { widgetCss, injectStyles } from "./styles.js";
export * from "@imagepp/js";
