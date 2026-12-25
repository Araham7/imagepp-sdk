# imagepp-client (C++)

The [imagepp](https://github.com/Araham7/imagepp) API from C++20: inside an
[Express++](https://github.com/Araham7/expresspp) / Drogon server (`co_await`) or in plain programs
(`.get()`). Built on [axiospp](https://github.com/Araham7/axiospp).

```bash
# needs axiospp installed (see its README), then:
cmake -S cpp -B cpp/build && cmake --build cpp/build -j && sudo cmake --install cpp/build
```

```cmake
find_package(imagepp_client CONFIG REQUIRED)
target_link_libraries(my_server PRIVATE imagepp_client::imagepp_client)
```

```cpp
#include <imagepp/client.hpp>

auto ip = imagepp::Client::fromEnv();   // IMAGEPP_URL=imagepp://ak_...:<secret>@img.example.com?secure=true

// Express++ route
app.post("/me/avatar", upload.single("avatar"), [ip](express::Req req, express::Res res) -> express::Task<> {
    auto *f = express::file(req, "avatar");
    auto img = co_await ip.upload(f->path, {.folder = "avatars", .tags = {"user"}, .onDuplicate = "reuse"});
    res.json(express::obj("avatar", ip.url(img.id, "w_96,h_96,c_thumb,g_face,r_max,f_auto"),
                          "placeholder", img.placeholder));
});

// bytes already stored (imagepp 0.27.0+): img.duplicateOf = the oldest 10 copies,
// img.duplicateCount = all of them (client 0.8.1)

// a script: .get() waits (never on a Drogon IO thread)
auto list = ip.list({.folder = std::string("avatars"), .tags = {"user"}, .limit = 20}).get();

// local, no request
ip.signedUrl(img.id, {.transformation = "w_800", .expiresIn = 600});
auto fields = ip.signUpload({.id = "user-42", .folder = "avatars"});   // for a browser upload to ip.uploadEndpoint()
```

Layers / watermarks (imagepp 0.9+) are plain transformation text with `/`-separated components:
`ip.url(id, "w_800/l_brand-logo,g_south_east,o_60,w_0.2")`; text in `l_text:` is percent-encoded
(`l_text:arial_30:Hi%20there`) and URLs are encoded for the wire (`imagepp::encodePath`).

Dashboard API and live events (imagepp 0.15+), editing uploaded images (0.17+):

```cpp
auto s = co_await ip.stats();                      // also system(), usage(days), validateTransform(tx)
co_await ip.renameTag("old", "new");               // deleteTag("draft")
co_await ip.bulk(axios::obj("query", axios::obj("folder", "ugc"), "addTags", axios::arr("seen")));
auto page = co_await ip.list({.folder = std::string("users"), .thumb = "w_160,h_160,c_fill"});  // raw["thumbnailUrl"]

std::int64_t last = (co_await ip.pollEvents(0, 0)).lastId;   // start from now
for (;;) {
    auto b = co_await ip.pollEvents(last);                     // waits up to 25 s
    for (auto &e : b.events) if (e.type == "image.uploaded") { /* e.data["id"] */ }
    last = b.lastId;
}

co_await ip.replace(id, "/tmp/edited.jpg", 3);     // only if v3 is still current, else Error status 409
auto f = ip.signReplace(id, 3);                    // a browser posts these + "file" to uploadEndpoint()
```

Videos and sounds (imagepp 0.19+):

```cpp
// a big file in pieces (resumable). Blocking: a worker thread or a command-line program, not a handler.
auto clip = ip.uploadLarge("/data/holiday.mp4", {.folder = "videos"},
                           {.onProgress = [](std::int64_t sent, std::int64_t total) { std::printf("%lld/%lld\n", (long long)sent, (long long)total); }});
// clip.kind == "video", clip.durationMs
co_await ip.prepare(clip.id, {"h_720,f_mp4", "sp_hls"});   // queue the slow work ahead
ip.url(clip.id, "w_640,du_10,f_mp4");                      // a transcode
ip.posterUrl(clip.id, "w_640,so_2");                       // .../w_640,so_2,f_jpg/<id>
ip.streamUrl(clip.id);                                     // .../sp_hls/<id> (HLS playlist), "dash" for DASH
ip.spriteUrl(clip.id, 120);                                // .../fl_sprite,w_120/<id> (timeline pictures in one sheet, imagepp 0.22)
ip.spriteVttUrl(clip.id, 120);                             // .../fl_sprite,w_120,f_vtt/<id> (their WebVTT)
ip.waveformDataUrl(clip.id, 1200);                         // .../fl_waveform,f_json,w_1200/<id> (imagepp 0.24)
co_await ip.saveSubtitles(clip.id, "en", vttText, "en", "English");             // WebVTT or SubRip (0.24)
co_await ip.saveChapters(clip.id, axios::arr(axios::obj("start", 0, "title", "Intro")));
ip.subtitlesUrl(clip.id, "en");                            // .../fl_subtitles:en/<id>; chaptersUrl(id, true): JSON
auto list = co_await ip.tracks(clip.id);                   // [{"id","kind","lang","label","default","cues","url"}]; getTrack(id, "en") adds "text"
co_await ip.deleteTrack(clip.id, "en");                    // (client 0.8.0)
auto vids = co_await ip.list({.kind = "video"});
```

Scale out, video jobs and the Media Library (imagepp 0.20 / 0.21):

```cpp
co_await ip.purgeCdn({img.id}, true);                       // purgeCdnAll(); cdn() for the status (admin)
co_await ip.saveMapping("old", axios::obj("origin", "https://old-site.example.com/media/"));
ip.mappedUrl("old", "products/shoe.jpg", "w_400");          // .../img/w_400/@old/products/shoe.jpg (fetched once)
auto jobs = co_await ip.mediaJobsList();                    // [{"key", "imageId", "transformation", "state", …}]
co_await ip.retryMediaJob(jobs[0]["key"].asString());       // cancelMediaJob(key) for a waiting one
auto t = co_await ip.embedToken("https://shop.example", 1800);   // t["token"] for the page's <MediaLibrary getToken>
```

AI on the server's CPU (imagepp 0.18; `ai()` says which features have their model):

```cpp
auto a = co_await ip.analyze(id, {"tags", "ocr"});           // {"image": ..., "analysis": {"tags": [...], "text": {...}}}
auto pv = co_await ip.removeObjectPreview(id, {{0.4, 0.4, 0.2, 0.2}});   // pv.bytes, pv.contentType
auto v = co_await ip.removeObject(id, {{0.4, 0.4, 0.2, 0.2}}, 3);        // saved as the next version (409 if v3 is old)
imagepp::Json steps(::Json::arrayValue);
steps.append(axios::obj("improve", 70));
steps.append(axios::obj("backgroundRemoval", true));
auto cut = co_await ip.aiEdit(id, steps, 1200);              // PNG with a transparent background (nothing kept)
auto found = co_await ip.list({.ocr = "grand opening"});    // by the text in the picture
```

Calls: `upload`, `uploadUrl`, `replace`, `get`, `list`, `update`, `remove`, `restore`, `rename`,
`setAccess`, `versions`, `bulk`, `folders`, `tags`, `purgeCache`, `me`, `health`, `system`, `stats`, `usage`,
`validateTransform`, `renameTag`, `deleteTag`, `pollEvents`, `ai`, `analyze`, `removeObjectPreview`, `removeObject`,
`aiEdit`, `request(method, path, json)`; local: `url`,
`initialsUrl`, `signedUrl`, `signUpload`, `signReplace`.
Errors: `imagepp::Error` (`status()`, `body()`). Signatures are tested against the server's own vectors. MIT.
