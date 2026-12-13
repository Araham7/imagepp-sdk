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
    int version = 1, width = 0, height = 0;
    std::int64_t bytes = 0, createdAt = 0, updatedAt = 0, deletedAt = 0;
    std::vector<std::string> tags;
    std::map<std::string, std::string> context;
    std::vector<std::string> duplicateOf;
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
    int limit = 0, offset = 0;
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
    Pending<Image> replace(const std::string &id, const std::string &filePath) const;
    Pending<Image> get(const std::string &id) const;
    Pending<ImageList> list(const SearchQuery &q = {}) const;
    Pending<Image> update(const std::string &id, const Json &patch) const;  // {"folder", "tags", "context", "access"}
    Pending<bool> remove(const std::string &id, bool permanent = false) const;
    Pending<Image> restore(const std::string &id) const;
    Pending<Image> rename(const std::string &id, const std::string &newId) const;
    Pending<Image> setAccess(const std::string &id, const std::string &access) const;
    Pending<Json> versions(const std::string &id) const;
    Pending<Json> bulk(const Json &body) const;  // {"ids": [...], "folder", "addTags", "removeTags", "access"}
    Pending<Json> folders() const;
    Pending<Json> tags() const;
    Pending<Json> purgeCache(const std::string &id = "") const;
    Pending<Json> me() const;
    Pending<Json> health() const;
    // anything else: request("GET", "/api/v1/audit")
    Pending<Json> request(const std::string &method, const std::string &path, const Json &body = Json()) const;

    // ---- local: URLs and signatures
    std::string url(const std::string &id, const std::string &transformation = "", int version = 0) const;
    std::string initialsUrl(const std::string &name, const std::string &transformation = "") const;
    std::string signedUrl(const std::string &id, const UrlOptions &o = {}) const;
    // fields for a browser to post with "file" to uploadEndpoint(): every option is signed
    std::map<std::string, std::string> signUpload(const UploadOptions &o = {}) const;
    std::string uploadEndpoint() const { return base_ + "/api/v1/upload"; }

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
