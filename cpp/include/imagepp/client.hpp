#pragma once
/* imagepp-client 🖼️: the imagepp API from C++ (Express++ / Drogon servers and plain programs),
   built on axiospp. Same signatures as @imagepp/node, checked against the server's test vectors.

     #include <imagepp/client.hpp>

     auto ip = imagepp::Client::fromEnv();   // IMAGEPP_URL=imagepp://ak_...:<secret>@img.example.com?secure=true

     // inside an Express++ handler (coroutine): co_await
     auto img = co_await ip.upload("/tmp/avatar.jpg", {.folder = "avatars", .tags = {"user"}});
     res.json(express::obj("avatar", ip.url(img.id, "w_96,h_96,c_thumb,g_face,r_max,f_auto")));

     // a plain program / script: .get() waits
     auto list = ip.list({.folder = "avatars", .limit = 10}).get();

     // local, no request: URLs, signed URLs, fields for a browser upload
     ip.signedUrl(img.id, {.transformation = "w_200", .expiresIn = 600});
     auto fields = ip.signUpload({.id = "user-42", .folder = "avatars"});

   Errors: imagepp::Error (status() = HTTP status, 0 for network problems; body() = the JSON answer).
   Don't call .get() on a Drogon IO thread: co_await there.                                          */

#include <axios/axios.hpp>

#include <coroutine>
#include <cstdint>
#include <functional>
#include <map>
#include <optional>
#include <stdexcept>
#include <string>
#include <vector>

namespace imagepp {

using Json = ::Json::Value;

class Error : public std::runtime_error {
  public:
    Error(const std::string &message, int status, Json body = Json())
        : std::runtime_error(message), status_(status), body_(std::move(body)) {}
    int status() const { return status_; }
    const Json &body() const { return body_; }

  private:
    int status_;
    Json body_;
};

// what the API returns for an image (the full JSON stays in `raw`)
struct Image {
    std::string id, url, versionUrl, format, mime, folder, access, originalName, placeholder, hash;
    std::string kind = "image";      // imagepp 0.19: "image" | "video" | "audio"
    std::int64_t durationMs = 0;     // videos / sounds (and one loop of an animation)
    int version = 1, width = 0, height = 0;
    std::int64_t bytes = 0, createdAt = 0, updatedAt = 0, deletedAt = 0;
    std::vector<std::string> tags;
    std::map<std::string, std::string> context;
    std::vector<std::string> duplicateOf;  // upload answers: the oldest 10 copies (imagepp 0.27+)
    std::int64_t duplicateCount = 0;       // upload answers: all copies (client 0.8.1; older servers: duplicateOf.size())
    bool reused = false;
    Json raw;
    static Image fromJson(const Json &j);
};

struct ImageList {
    std::int64_t total = 0;
    std::vector<Image> images;
};

struct UploadOptions {
    std::string id;                               // choose the id ("" = random)
    std::optional<std::string> folder;
    std::vector<std::string> tags;
    std::map<std::string, std::string> context;
    std::string access;                           // "" | "public" | "private"
    std::string preset;
    std::vector<std::string> eager;               // "t_avatar", "w_64,h_64,c_fill"
    std::string onDuplicate;                      // "" | "allow" | "reject" | "reuse"
};

struct SearchQuery {
    std::optional<std::string> folder;
    bool recursive = false;
    std::vector<std::string> tags, anyTags;
    std::string format, access, q, hash, sort, order;
    std::string contextKey, contextValue;
    std::string moderation;   // "" | "pending" | "approved" | "rejected" (imagepp 0.13)
    std::string thumb;        // imagepp 0.15: e.g. "w_160,h_160,c_fill" -> raw["thumbnailUrl"] on each image
    std::string ocr;          // imagepp 0.18: the text read from the picture contains
    std::string kind;         // imagepp 0.19: "" | "image" | "video" | "audio"
    int limit = 0, offset = 0;
};

// one live event (imagepp 0.15): the same names as webhooks ("image.uploaded", "moderation.pending" ...)
struct Event {
    std::int64_t id = 0, at = 0;
    std::string type;
    Json data;
};

struct EventBatch {
    std::vector<Event> events;
    std::int64_t lastId = 0;  // pass as `after` next time
    bool resync = false;      // events were missed (server restart / too far behind): reload what you show
};

// a picture the server made (imagepp 0.18 object removal / AI editing previews)
struct Picture {
    std::string bytes;
    std::string contentType;  // "image/jpeg", "image/png", ...
    int version = 0;          // the image version it was made from (aiEdit)
};

// a part to paint out: fractions 0..1 of the picture
struct Box {
    double left = 0, top = 0, width = 0, height = 0;
};

// a big video / sound sent in pieces (imagepp 0.19 resumable upload, tus 1.0)
struct LargeUploadOptions {
    std::size_t chunkSize = 8 * 1024 * 1024;  // at most the server's UPLOAD_CHUNK_SIZE (413 halves it)
    std::function<void(std::int64_t sent, std::int64_t total)> onProgress;
    std::function<void(const std::string &uploadUrl)> onSession;  // keep it to go on later with resumeUrl
    std::string resumeUrl;                                       // go on with an earlier upload of the same file
    int retries = 5;                                             // per piece, after network errors
};

struct UrlOptions {
    std::string transformation;  // "w_200,h_200,c_fill"
    int version = 0;             // 0 = latest
    std::int64_t expiresIn = 0;  // signedUrl only: seconds, 0 = never expires
};

struct Config {
    std::string url;      // IMAGEPP_URL form
    std::string baseUrl;  // or: "https://img.example.com"
    std::string appId, secret;
    std::string apiKey;   // root API_KEY (can't sign)
    double timeoutMs = 30000;
};

// a request in flight: co_await it (in a coroutine) or .get() (anywhere else)
template <class T>
class Pending {
  public:
    Pending(axios::Call call, std::function<T(const axios::Response &)> map) : call_(std::move(call)), map_(std::move(map)) {}
    bool await_ready() const noexcept { return false; }
    void await_suspend(std::coroutine_handle<> h) { call_.await_suspend(h); }
    T await_resume() { return finish([&] { return call_.await_resume(); }); }
    T get() { return finish([&] { return call_.get(); }); }

  private:
    template <class F>
    T finish(F &&f);
    axios::Call call_;
    std::function<T(const axios::Response &)> map_;
};

class Client {
  public:
    explicit Client(Config config);
    static Client fromEnv();  // IMAGEPP_URL

    const std::string &baseUrl() const { return base_; }

    // ---- images
    Pending<Image> upload(const std::string &filePath, const UploadOptions &o = {}) const;
    Pending<Image> uploadUrl(const std::string &remoteUrl, const UploadOptions &o = {}) const;  // the server downloads it
    // ifVersion > 0 (imagepp 0.17): only if that is still the current version, else Error with status 409
    Pending<Image> replace(const std::string &id, const std::string &filePath, int ifVersion = 0) const;
    Pending<Image> get(const std::string &id) const;
    Pending<ImageList> list(const SearchQuery &q = {}) const;
    Pending<Image> update(const std::string &id, const Json &patch) const;  // {"folder", "tags", "context", "access"}
    Pending<bool> remove(const std::string &id, bool permanent = false) const;
    Pending<Image> restore(const std::string &id) const;
    Pending<Image> rename(const std::string &id, const std::string &newId) const;
    Pending<Image> setAccess(const std::string &id, const std::string &access) const;
    Pending<Json> versions(const std::string &id) const;
    // {"ids": [...]} or (imagepp 0.15) {"query": {"folder", "tag": [...], ...}}, plus "folder", "addTags",
    // "removeTags", "access", "delete": true, "dryRun": true
    Pending<Json> bulk(const Json &body) const;
    Pending<Json> folders() const;
    Pending<Json> tags() const;
    Pending<Json> purgeCache(const std::string &id = "") const;
    Pending<Json> me() const;
    Pending<Json> health() const;

    // ---- dashboard API (imagepp 0.15)
    Pending<Json> system() const;                  // version, features, limits
    Pending<Json> stats() const;                   // images, bytes, formats, pending, trash, uploads per day
    Pending<Json> usage(int days = 30) const;      // per day and per key (admin)
    Pending<Json> validateTransform(const std::string &transformation) const;  // {ok, canonical, errors}
    Pending<Json> renameTag(const std::string &from, const std::string &to) const;
    Pending<Json> deleteTag(const std::string &tag) const;
    // live events after `after` (0 = from the oldest kept); waits up to `waitSeconds` (0..25) for the first.
    // Loop: auto b = co_await ip.pollEvents(last); for (auto &e : b.events) ...; last = b.lastId;
    Pending<EventBatch> pollEvents(std::int64_t after = 0, int waitSeconds = 25) const;
    // ---- AI on the server's CPU (imagepp 0.18)
    Pending<Json> ai() const;  // which features have their model, what is switched on, what is missing
    // tasks: "tags", "ocr", "moderation" (empty = all the server has); apply: keep it + add the tags.
    // -> {"image": {...}, "analysis": {...}}
    Pending<Json> analyze(const std::string &id, const std::vector<std::string> &tasks = {}, bool apply = true) const;
    // paint out boxes: a preview of the result (nothing kept)
    Pending<Picture> removeObjectPreview(const std::string &id, const std::vector<Box> &boxes) const;
    // ... or saved as the next version (ifVersion > 0: only if that is still current, else 409)
    Pending<Image> removeObject(const std::string &id, const std::vector<Box> &boxes, int ifVersion = 0) const;
    // the dashboard editor's steps, in order: [{"improve": 70}, {"backgroundRemoval": true},
    // {"removeObject": {"boxes": [[l, t, w, h]]}}]; maxSide > 0: a smaller preview. Nothing is kept.
    Pending<Picture> aiEdit(const std::string &id, const Json &steps, int maxSide = 0) const;

    // ---- videos and sounds (imagepp 0.19)
    // a big file in pieces; a dropped connection re-sends only the piece that failed. BLOCKING: call it
    // outside an event loop (a worker thread, a command-line program); never inside a Drogon handler.
    Image uploadLarge(const std::string &filePath, const UploadOptions &o = {}, const LargeUploadOptions &l = {}) const;
    void cancelUpload(const std::string &uploadUrl) const;  // blocking too; frees an unfinished upload
    // queue video results ahead: {"id", "results": [{"transformation", "url", "status", "error"?}]}
    Pending<Json> prepare(const std::string &id, const std::vector<std::string> &transformations) const;
    Pending<Json> mediaJobs() const;  // {"available", "backend", "waiting", "active", "failed"}
    // URLs (local): a video's poster, a sound's waveform, an HLS / DASH stream
    std::string posterUrl(const std::string &id, const std::string &transformation = "", int version = 0) const;
    std::string streamUrl(const std::string &id, const std::string &kind = "hls", int version = 0) const;
    // imagepp 0.22: a video's timeline pictures in one sheet (fl_sprite; width of one picture 40..480,
    // 0 = the server's 160) and its WebVTT (which part of the sheet shows which time, #xywh=)
    std::string spriteUrl(const std::string &id, int width = 0, int version = 0) const;
    std::string spriteVttUrl(const std::string &id, int width = 0, int version = 0) const;
    // imagepp 0.24: the waveform as data for a scrub bar (fl_waveform,f_json: audiowaveform JSON; points
    // 16..4000, 0 = the server's 800), a subtitle track as WebVTT (track "" = the file's default one),
    // the chapters as WebVTT or JSON ({"chapters": [{"start", "end", "title"}]})
    std::string waveformDataUrl(const std::string &id, int points = 0, int version = 0) const;
    std::string subtitlesUrl(const std::string &id, const std::string &track = "") const;
    std::string chaptersUrl(const std::string &id, bool json = false) const;

    // ---- subtitles and chapters (imagepp 0.24)
    Pending<Json> tracks(const std::string &id) const;  // [{"id", "kind", "lang", "label", "default", "cues", "url"}] (read)
    Pending<Json> getTrack(const std::string &id, const std::string &track) const;  // + "text" (and "chapters") (read)
    // WebVTT or SubRip text (max 512 KB) as the track `track` (a-z 0-9 _ -); kind "subtitles" | "captions";
    // isDefault: 1 = make it the default one, 0 = not, -1 = keep it as it is (the first track is the default) (write)
    Pending<Json> saveSubtitles(const std::string &id, const std::string &track, const std::string &text, const std::string &lang = "",
                                const std::string &label = "", const std::string &kind = "subtitles", int isDefault = -1) const;
    // [{"start": 0, "title": "Intro"}, {"start": "1:30", "end": 200, "title": "Demo"}] (seconds or "1:30";
    // a missing end is the next start / the end of the file). One chapter list per file. (write)
    Pending<Json> saveChapters(const std::string &id, const Json &chapters, const std::string &track = "chapters") const;
    Pending<bool> deleteTrack(const std::string &id, const std::string &track) const;  // (write)

    // ---- video jobs and the Media Library inside a page (imagepp 0.21)
    // [{"key", "imageId", "transformation", "state" (waiting | active | done | failed; active = running now), "error",
    //   "progress", "queuedAt", "startedAt", "finishedAt"}]
    Pending<Json> mediaJobsList() const;
    Pending<Json> retryMediaJob(const std::string &key) const;   // a failed one again (write; 404 if unknown)
    Pending<Json> cancelMediaJob(const std::string &key) const;  // a waiting one out (write; 409 if not waiting)
    // {"token", "expiresAt", "url"}: give the token to the page's <MediaLibrary getToken> / the loader's
    // getToken. origin must be in the server's EMBED_ORIGINS; ttlSeconds 60..14400, 0 = the server's 1800
    Pending<Json> embedToken(const std::string &origin, int ttlSeconds = 0) const;

    // ---- CDN and upload mappings (imagepp 0.20)
    Pending<Json> cdn() const;  // {"provider", "tags", "queued", "pending", "sent", "failed", "lastPurgeAt", "lastError"} (admin)
    Pending<Json> purgeCdn(const std::vector<std::string> &ids, bool wait = false) const;  // (admin)
    Pending<Json> purgeCdnAll(bool wait = false) const;
    Pending<Json> mappings() const;  // [{"name", "origin", "folder", "access", "allowPrivate"}]
    // m: {"origin": "https://shop.example/media", "folder"?, "access"?: "public" | "private", "allowPrivate"?} (admin)
    Pending<Json> saveMapping(const std::string &name, const Json &m) const;
    Pending<Json> deleteMapping(const std::string &name) const;
    // local: /img/[tx/]@<mapping>/<path> (the file is fetched from the mapping's origin the first time)
    std::string mappedUrl(const std::string &mapping, const std::string &path, const std::string &transformation = "") const;

    // anything else: request("GET", "/api/v1/audit")
    Pending<Json> request(const std::string &method, const std::string &path, const Json &body = Json()) const;

    // ---- local: URLs and signatures
    std::string url(const std::string &id, const std::string &transformation = "", int version = 0) const;
    std::string initialsUrl(const std::string &name, const std::string &transformation = "") const;
    std::string signedUrl(const std::string &id, const UrlOptions &o = {}) const;
    // fields for a browser to post with "file" to uploadEndpoint(): every option is signed
    std::map<std::string, std::string> signUpload(const UploadOptions &o = {}) const;
    std::string uploadEndpoint() const { return base_ + "/api/v1/upload"; }
    // fields for a browser to save an edit as the next version of `id` (imagepp 0.17; the app needs
    // upload + write). version > 0: refused (409) if someone saved another version meanwhile.
    std::map<std::string, std::string> signReplace(const std::string &id, int version = 0) const;

  private:
    axios::Pairs authHeaders() const;
    axios::Config cfg() const;
    std::map<std::string, std::string> uploadFields(const UploadOptions &o) const;
    Pending<Image> postUpload(axios::Multipart mp) const;

    std::string base_, appId_, secret_, apiKey_;
    double timeoutMs_;
};

// ---- signatures (exposed for tests; same as the server's src/security/signing.cc)
std::string urlMac(const std::string &secret, const std::string &rest, std::int64_t expires = 0);
std::string urlToken(const std::string &appId, const std::string &secret, const std::string &rest, std::int64_t expires = 0);
// a delivery path for the wire: '%', spaces, '+' and non-ASCII percent-encoded (layer text, imagepp 0.9);
// the server decodes it once back to what was signed
std::string encodePath(const std::string &path);
std::string canonicalParams(const std::map<std::string, std::string> &fields);
std::string uploadSignature(const std::string &secret, const std::map<std::string, std::string> &fields);
// "imagepp://appId:secret@host?secure=true" -> Config
Config parseConnectionString(const std::string &url);

// ---- template implementation
Error toError(const axios::Error &e);

template <class T>
template <class F>
T Pending<T>::finish(F &&f) {
    try {
        return map_(f());
    } catch (const axios::Error &e) {
        throw toError(e);
    }
}

}  // namespace imagepp
