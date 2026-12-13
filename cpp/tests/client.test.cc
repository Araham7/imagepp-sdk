// Signatures vs the server's own test vectors, connection strings, URLs; and (with
// IMAGEPP_TEST_URL=imagepp://root:<key>@host + IMAGEPP_FIXTURES) calls to a real server.
#include <imagepp/client.hpp>

#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <functional>
#include <sstream>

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
        check(statusOf([&] { a.request("DELETE", "/api/v1/trash").get(); }) == 403, "no admin -> 403");
        check(a.me().get()["name"].asString() == "cpp-test", "me");
    } else {
        std::printf("(server tests skipped: set IMAGEPP_TEST_URL and IMAGEPP_FIXTURES)\n");
    }
    std::printf("%d passed, %d failed\n", passed, failed);
    return failed ? 1 : 0;
}
