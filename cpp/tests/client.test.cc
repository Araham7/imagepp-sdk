// Signatures vs the server's own test vectors, connection strings, URLs; and (with
// IMAGEPP_TEST_URL=imagepp://root:<key>@host + IMAGEPP_FIXTURES) calls to a real server.
#include <imagepp/client.hpp>

#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <functional>
#include <chrono>
#include <sstream>
#include <stdexcept>
#include <thread>

static int passed = 0, failed = 0;
static void check(bool ok, const std::string &what) {
    if (ok) passed++;
    else {
        failed++;
        std::printf("FAIL %s\n", what.c_str());
    }
}
static int statusOf(const std::function<void()> &f) {
    try {
        f();
    } catch (const imagepp::Error &e) {
        return e.status() ? e.status() : -1;
    } catch (const std::invalid_argument &) {
        return -2;
    }
    return 0;
}

int main() {
    std::ifstream in(IMAGEPP_VECTORS);
    std::stringstream ss;
    ss << in.rdbuf();
    auto v = axios::parseJson(ss.str());
    std::string secret = v["secret"].asString(), appId = v["appId"].asString();

    for (const auto &u : v["urls"]) {
        check(imagepp::urlMac(secret, u["rest"].asString(), u["expires"].asInt64()) == u["mac"].asString(), "url mac " + u["rest"].asString());
        check(imagepp::urlToken(appId, secret, u["rest"].asString(), u["expires"].asInt64()) == u["token"].asString(), "url token");
    }
    for (const auto &u : v["uploads"]) {
        std::map<std::string, std::string> f;
        for (const auto &k : u["fields"].getMemberNames()) f[k] = u["fields"][k].asString();
        check(imagepp::canonicalParams(f) == u["canonical"].asString(), "canonical " + u["canonical"].asString());
        check(imagepp::uploadSignature(secret, f) == u["signature"].asString(), "upload signature");
    }

    auto c = imagepp::parseConnectionString("imagepp://ak_abc:s3cr%2Ft@img.example.com?secure=true");
    check(c.baseUrl == "https://img.example.com" && c.appId == "ak_abc" && c.secret == "s3cr/t", "connection string (app)");
    auto r = imagepp::parseConnectionString("imagepp://root:KEY@localhost:4000");
    check(r.baseUrl == "http://localhost:4000" && r.apiKey == "KEY" && r.appId.empty(), "connection string (root)");
    bool bad = false;
    try {
        imagepp::parseConnectionString("https://x");
    } catch (const std::invalid_argument &) {
        bad = true;
    }
    check(bad, "bad connection string refused");

    imagepp::Client ip(imagepp::Config{.url = "imagepp://" + appId + ":" + secret + "@img.example.com?secure=true"});
    check(ip.url("abc", "w_96") == "https://img.example.com/img/w_96/abc", "url");
    check(ip.url("abc", "", 3) == "https://img.example.com/img/v3/abc", "versioned url");
    check(ip.url("abc", "w_400/l_text:arial_20:Hi%20there,g_south") ==
              "https://img.example.com/img/w_400/l_text:arial_20:Hi%2520there,g_south/abc",
          "layers: components kept, '%' encoded for the wire");
    check(imagepp::encodePath("a b+c/\xC3\xA4") == "a%20b%2Bc/%C3%A4", "encodePath");
    check(ip.initialsUrl("Ada Lovelace", "w_64") == "https://img.example.com/img/w_64/initials:Ada%20Lovelace", "initials url");
    check(ip.signedUrl("abc123", {.transformation = "w_200,h_200,c_fill"}) ==
              "https://img.example.com/img/" + v["urls"][0]["token"].asString() + "/w_200,h_200,c_fill/abc123",
          "signed url equals the server's");
    auto fields = ip.signUpload({.id = "user-42", .folder = "users/42", .tags = {"a", "b"}});
    auto copy = fields;
    copy.erase("signature");
    copy.erase("key");
    check(fields["key"] == appId && fields["signature"] == imagepp::uploadSignature(secret, copy), "signUpload");
    bool notId = false;
    try {
        ip.url("../x");
    } catch (const std::invalid_argument &) {
        notId = true;
    }
    check(notId, "bad id refused");
    imagepp::Client root(imagepp::Config{.url = "imagepp://root:K@localhost:1"});
    check(statusOf([&] { root.signedUrl("abc"); }) == -1, "root can't sign");
    check(ip.posterUrl("clip") == "https://img.example.com/img/f_jpg/clip", "posterUrl");
    check(ip.posterUrl("clip", "w_320,so_2") == "https://img.example.com/img/w_320,so_2,f_jpg/clip", "posterUrl size");
    check(ip.posterUrl("clip", "w_320,f_webp/l_logo,g_south_east") == "https://img.example.com/img/w_320,f_webp/l_logo,g_south_east/clip",
          "posterUrl with a format and a layer");
    check(ip.posterUrl("clip", "l_logo") == "https://img.example.com/img/f_jpg/l_logo/clip", "posterUrl layer only");
    check(ip.streamUrl("clip") == "https://img.example.com/img/sp_hls/clip", "streamUrl hls");
    check(ip.streamUrl("clip", "dash", 2) == "https://img.example.com/img/v2/sp_dash/clip", "streamUrl dash, version");
    check(ip.spriteUrl("clip") == "https://img.example.com/img/fl_sprite/clip", "spriteUrl");
    check(ip.spriteVttUrl("clip", 120, 3) == "https://img.example.com/img/v3/fl_sprite,w_120,f_vtt/clip", "spriteVttUrl width, version");
    check(statusOf([&] { ip.spriteUrl("clip", 20); }) == -2, "spriteUrl refuses a tiny width");
    check(ip.waveformDataUrl("song", 1200, 2) == "https://img.example.com/img/v2/fl_waveform,f_json,w_1200/song", "waveformDataUrl");
    check(ip.subtitlesUrl("clip") == "https://img.example.com/img/fl_subtitles/clip" &&
              ip.subtitlesUrl("clip", "hi-sdh") == "https://img.example.com/img/fl_subtitles:hi-sdh/clip",
          "subtitlesUrl: default and named track");
    check(ip.chaptersUrl("clip", true) == "https://img.example.com/img/fl_chapters,f_json/clip", "chaptersUrl json");
    check(statusOf([&] { ip.subtitlesUrl("clip", "Bad!"); }) == -2 && statusOf([&] { ip.waveformDataUrl("song", 5000); }) == -2,
          "subtitlesUrl / waveformDataUrl refuse a bad name / too many points");
    check(ip.mappedUrl("shop", "/products/red shoe.jpg", "w_400") == "https://img.example.com/img/w_400/@shop/products/red%20shoe.jpg",
          "mappedUrl");
    check(ip.mappedUrl("s-1", "a.mp4") == "https://img.example.com/img/@s-1/a.mp4", "mappedUrl without a transformation");
    for (auto bad : {std::pair<std::string, std::string>{"Shop", "a.jpg"}, {"-x", "a.jpg"}, {"shop", "../a.jpg"}, {"shop", "a//b.jpg"},
                     {"shop", ""}, {"waytoolongmappingname12345", "a.jpg"}})
        check(statusOf([&] { ip.mappedUrl(bad.first, bad.second); }) == -2, "mappedUrl refuses " + bad.first + " " + bad.second);
    check(statusOf([&] { ip.embedToken("https://x.example", 30); }) == -2, "embedToken ttl range");

    // ---- a real server
    const char *server = std::getenv("IMAGEPP_TEST_URL");
    const char *fixtures = std::getenv("IMAGEPP_FIXTURES");
    if (server && fixtures) {
        imagepp::Client s(imagepp::Config{.url = server});
        auto app = s.request("POST", "/api/v1/apps", axios::obj("name", "cpp-test", "permissions", axios::arr("upload", "read", "write"))).get();
        imagepp::Client a(imagepp::Config{.baseUrl = s.baseUrl(), .appId = app["id"].asString(), .secret = app["secret"].asString()});
        auto img = a.upload(std::string(fixtures) + "/photo.jpg", {.folder = "cpp", .tags = {"x"}, .context = {{"k", "v"}}}).get();
        check(!img.id.empty() && img.folder == "cpp" && img.tags.size() == 1 && img.context["k"] == "v" && !img.placeholder.empty(), "upload");
        check(a.get(img.id).get().id == img.id, "get");
        auto list = a.list({.folder = std::string("cpp"), .tags = {"x"}}).get();
        check(list.total == 1 && list.images[0].id == img.id, "list with filters");
        auto u = a.update(img.id, axios::obj("folder", "cpp2")).get();
        check(u.folder == "cpp2", "update");
        auto priv = a.upload(std::string(fixtures) + "/photo.png", {.id = "cpp-private", .access = "private"}).get();
        auto plain = axios::get(a.url(priv.id), {.validateStatus = [](int) { return true; }}).get();
        auto signedRes = axios::get(a.signedUrl(priv.id, {.transformation = "w_10", .expiresIn = 60}), {.validateStatus = [](int) { return true; }}).get();
        check(plain.status == 401 && signedRes.status == 200, "private image: plain 401, signed 200");
        check(a.remove(img.id).get(), "delete (trash)");
        check(statusOf([&] { a.get(img.id).get(); }) == 404, "trashed -> 404");
        check(a.restore(img.id).get().id == img.id, "restore");
        check(a.rename(img.id, "cpp-renamed").get().id == "cpp-renamed", "rename");
        auto again = a.upload(std::string(fixtures) + "/photo.jpg", {.onDuplicate = "reuse"}).get();
        check(again.reused, "duplicate reused");
        auto copy = a.upload(std::string(fixtures) + "/photo.jpg", {.onDuplicate = "allow"}).get();
        check(!copy.duplicateOf.empty() && copy.duplicateCount >= std::ssize(copy.duplicateOf), "duplicateCount");
        check(statusOf([&] { a.request("DELETE", "/api/v1/trash").get(); }) == 403, "no admin -> 403");
        check(a.me().get()["name"].asString() == "cpp-test", "me");

        // ---- imagepp 0.15 dashboard API
        check(s.system().get()["name"].asString() == "imagepp", "system");
        check(s.stats().get()["images"].asInt64() >= 1, "stats");
        auto t = a.upload(std::string(fixtures) + "/photo.png", {.folder = "cpp15", .tags = {"old-tag"}}).get();
        auto th = a.list({.folder = std::string("cpp15"), .thumb = "w_32,h_32,c_fill"}).get();
        check(th.total == 1 && th.images[0].raw["thumbnailUrl"].asString().find("w_32,h_32,c_fill") != std::string::npos, "list thumb");
        check(a.renameTag("old-tag", "new-tag").get()["changed"].asInt() == 1 && a.get(t.id).get().tags[0] == "new-tag", "renameTag");
        check(a.deleteTag("new-tag").get()["changed"].asInt() == 1, "deleteTag");
        auto dry = a.bulk(axios::obj("query", axios::obj("folder", "cpp15"), "dryRun", true)).get();
        check(dry["matched"].asInt() == 1, "bulk by query (dry run)");
        check(a.validateTransform("w_10,c_fill").get()["ok"].asBool() && !a.validateTransform("w_abc").get()["ok"].asBool(), "validateTransform");
        check(s.usage(3).get()["perDay"].size() == 3, "usage (admin)");
        check(statusOf([&] { a.usage().get(); }) == 403, "usage needs admin");
        auto first = s.pollEvents(0, 0).get();
        a.upload(std::string(fixtures) + "/photo.jpg", {.folder = "cpp-ev"}).get();
        auto ev = s.pollEvents(first.lastId, 5).get();
        bool seen = false;
        for (const auto &e : ev.events) seen = seen || (e.type == "image.uploaded" && e.data["folder"].asString() == "cpp-ev");
        check(seen && ev.lastId > first.lastId, "pollEvents sees a new upload");

        // ---- imagepp 0.17: ifVersion and signed replace
        check(a.replace(t.id, std::string(fixtures) + "/photo.jpg", 1).get().version == 2, "replace ifVersion=1 -> v2");
        check(statusOf([&] { a.replace(t.id, std::string(fixtures) + "/photo.jpg", 1).get(); }) == 409, "stale ifVersion -> 409");
        auto f = a.signReplace(t.id, 2);
        axios::Multipart mp;
        for (const auto &[k, v] : f) mp.fields.emplace_back(k, v);
        mp.files.push_back(axios::File{.path = std::string(fixtures) + "/photo.png", .field = "file"});
        auto r = axios::post(a.uploadEndpoint(), std::move(mp), {.validateStatus = [](int) { return true; }}).get();
        check(r.status == 200 && r.data["version"].asInt() == 3 && r.data["id"].asString() == t.id, "signed replace -> v3");
        check(f.count("replace") && f.at("replace") == "true" && f.at("version") == "2", "signReplace fields");

        // ---- imagepp 0.19: videos and sounds (the server needs ffmpeg)
        if (s.system().get()["media"]["video"].asBool()) {
            std::vector<std::int64_t> seen;
            std::string session;
            auto v = s.uploadLarge(std::string(fixtures) + "/clip.mp4", {.id = "cpp-clip", .folder = "cppvid"},
                                   {.chunkSize = 64 * 1024,
                                    .onProgress = [&](std::int64_t sent, std::int64_t) { seen.push_back(sent); },
                                    .onSession = [&](const std::string &u) { session = u; }});
            check(v.kind == "video" && v.durationMs == 3000 && v.folder == "cppvid", "uploadLarge: a video in pieces");
            check(seen.size() >= 3 && session.find("/api/v1/uploads/") != std::string::npos, "uploadLarge: progress + session");
            auto a = s.upload(std::string(fixtures) + "/tone.mp3", {.id = "cpp-tone", .folder = "cppvid"}).get();
            check(a.kind == "audio", "upload: a sound");
            auto vids = s.list({.folder = std::string("cppvid"), .kind = "video"}).get();
            check(vids.total == 1 && vids.images[0].id == "cpp-clip", "list kind=video");
            auto p = s.prepare("cpp-clip", {"h_120,f_webm", "f_jpg", "w_99999"}).get();
            check(p["results"][0]["status"] == "queued" && p["results"][1]["status"] == "on request" && p["results"][2]["status"] == "failed",
                  "prepare");
            check(s.mediaJobs().get()["available"].asBool(), "mediaJobs");
            bool listed = false;
            for (int i = 0; i < 100 && !listed; i++) {
                for (const auto &j : s.mediaJobsList().get())
                    listed = listed || (j["transformation"] == "h_120,f_webm" && j["state"] == "done" && j["imageId"] == "cpp-clip");
                if (!listed) std::this_thread::sleep_for(std::chrono::milliseconds(200));
            }
            check(listed, "mediaJobsList: the prepared job ran");
            // imagepp 0.24: subtitles + chapters through the client
            auto en = s.saveSubtitles("cpp-clip", "en", "WEBVTT\n\n00:00.000 --> 00:01.000\nHello C++\n", "en", "English").get();
            check(en["default"].asBool() && en["cues"].asInt() == 1, "saveSubtitles: the first track is the default one");
            auto chap = s.saveChapters("cpp-clip", axios::arr(axios::obj("start", 0, "title", "One"), axios::obj("start", "0:01.5", "title", "Two"))).get();
            check(chap["cues"].asInt() == 2, "saveChapters");
            auto tl = s.tracks("cpp-clip").get();
            check(tl.size() == 2 && tl[0]["id"] == "en" && tl[1]["kind"] == "chapters", "tracks");
            auto tr = s.getTrack("cpp-clip", "chapters").get();
            check(tr["chapters"][1]["title"] == "Two" && tr["chapters"][1]["start"].asDouble() == 1.5, "getTrack: the chapters");
            check(statusOf([&] { s.saveSubtitles("cpp-clip", "x", "not subtitles").get(); }) == 400, "saveSubtitles: bad text 400");
            check(s.deleteTrack("cpp-clip", "en").get() && s.tracks("cpp-clip").get().size() == 1, "deleteTrack");
            check(statusOf([&] { s.retryMediaJob("nope").get(); }) == 404, "retryMediaJob unknown: 404");
            check(statusOf([&] { s.cancelMediaJob("nope").get(); }) == 409, "cancelMediaJob unknown: 409");
            std::string gone;
            check(statusOf([&] {
                      s.uploadLarge(std::string(fixtures) + "/clip.mp4", {}, {.chunkSize = 64 * 1024, .onSession = [&](const std::string &u) {
                                                                                  gone = u;
                                                                                  s.cancelUpload(u);
                                                                              }});
                  }) == 404,
                  "cancelUpload: the next piece finds no upload");
        } else {
            std::printf("(video tests skipped: the server has no ffmpeg)\n");
        }

        // ---- imagepp 0.20 / 0.21: CDN status, upload mappings, the Media Library's token
        check(s.cdn().get()["provider"] == "none", "cdn(): no provider");
        check(s.mappings().get().size() == 0, "mappings(): none yet");
        s.saveMapping("cpp-shop", axios::obj("origin", "https://shop.example/media", "folder", "shop")).get();
        auto ms = s.mappings().get();
        check(ms.size() == 1 && ms[0]["name"] == "cpp-shop" && ms[0]["folder"] == "shop", "saveMapping + mappings()");
        s.deleteMapping("cpp-shop").get();
        check(s.mappings().get().size() == 0, "deleteMapping");
        if (const char *eo = std::getenv("IMAGEPP_EMBED_ORIGIN")) {
            auto t = s.embedToken(eo, 600).get();
            check(t["token"].asString().size() > 20 && t["url"].asString().find("/admin/embed?") != std::string::npos, "embedToken");
        }
        check(statusOf([&] { s.embedToken("https://not-listed.example").get(); }) == 403, "embedToken: an origin not in EMBED_ORIGINS");

        // ---- imagepp 0.18: AI (the parts that need a model only when the server has it)
        auto info = s.ai().get();
        check(info.isMember("features") && info["features"]["enhance"]["available"].asBool(), "ai(): enhance always there");
        auto spot = s.upload(std::string(fixtures) + "/spot.jpg", {.id = "cpp-spot"}).get();
        auto pv = s.removeObjectPreview(spot.id, {{0.4, 0.37, 0.2, 0.27}}).get();
        check(pv.contentType == "image/jpeg" && pv.bytes.size() > 1000, "removeObjectPreview: a JPEG");
        check(s.removeObject(spot.id, {{0.4, 0.37, 0.2, 0.27}}, 1).get().version == 2, "removeObject saved as v2");
        check(statusOf([&] { s.removeObject(spot.id, {{0.4, 0.37, 0.2, 0.27}}, 1).get(); }) == 409, "removeObject stale ifVersion: 409");
        check(statusOf([&] { s.removeObjectPreview(spot.id, {{0, 0, 1, 1}}).get(); }) == 400, "removeObject over 40%: 400");
        imagepp::Json steps(::Json::arrayValue);
        steps.append(axios::obj("improve", 60));
        auto ed = s.aiEdit(spot.id, steps, 100).get();
        check(ed.contentType == "image/jpeg" && ed.version == 2, "aiEdit: improve, says the version");
        auto ocr = s.list({.ocr = "nothing-like-this"}).get();
        check(ocr.total == 0, "list ocr filter");
        if (info["features"]["tagging"]["available"].asBool()) {
            auto cat = s.upload(std::string(fixtures) + "/cat.jpg").get();
            auto an = s.analyze(cat.id, {"tags"}).get();
            bool isCat = false;
            for (const auto &x : an["analysis"]["tags"]) isCat = isCat || x["tag"].asString() == "cat";
            check(isCat && an["image"]["tags"].size() > 0, "analyze: the cat is tagged");
        } else {
            check(statusOf([&] { s.analyze(spot.id, {"tags"}).get(); }) == 501, "analyze without the model: 501");
        }
    } else {
        std::printf("(server tests skipped: set IMAGEPP_TEST_URL and IMAGEPP_FIXTURES)\n");
    }
    std::printf("%d passed, %d failed\n", passed, failed);
    return failed ? 1 : 0;
}
