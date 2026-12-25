#include "imagepp/client.hpp"

#include <openssl/evp.h>
#include <openssl/hmac.h>

#include <chrono>
#include <cstdlib>
#include <fstream>
#include <regex>
#include <thread>

namespace imagepp {

namespace {

std::string hmacSha256(const std::string &key, const std::string &data) {
    unsigned char out[EVP_MAX_MD_SIZE];
    unsigned int len = 0;
    HMAC(EVP_sha256(), key.data(), static_cast<int>(key.size()), reinterpret_cast<const unsigned char *>(data.data()), data.size(),
         out, &len);
    return std::string(reinterpret_cast<char *>(out), len);
}

std::string base64url(const std::string &in) {
    static const char *abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    std::string out;
    std::size_t i = 0;
    for (; i + 2 < in.size(); i += 3) {
        unsigned v = (unsigned char)in[i] << 16 | (unsigned char)in[i + 1] << 8 | (unsigned char)in[i + 2];
        out += abc[v >> 18 & 63];
        out += abc[v >> 12 & 63];
        out += abc[v >> 6 & 63];
        out += abc[v & 63];
    }
    if (i + 1 == in.size()) {
        unsigned v = (unsigned char)in[i] << 16;
        out += abc[v >> 18 & 63];
        out += abc[v >> 12 & 63];
    } else if (i + 2 == in.size()) {
        unsigned v = (unsigned char)in[i] << 16 | (unsigned char)in[i + 1] << 8;
        out += abc[v >> 18 & 63];
        out += abc[v >> 12 & 63];
        out += abc[v >> 6 & 63];
    }
    return out;
}

std::string hex(const std::string &in) {
    static const char *d = "0123456789abcdef";
    std::string out;
    for (unsigned char c : in) {
        out += d[c >> 4];
        out += d[c & 15];
    }
    return out;
}

std::string pctDecode(const std::string &s) {
    std::string out;
    for (std::size_t i = 0; i < s.size(); i++) {
        if (s[i] == '%' && i + 2 < s.size()) {
            out += static_cast<char>(std::stoi(s.substr(i + 1, 2), nullptr, 16));
            i += 2;
        } else out += s[i];
    }
    return out;
}

std::int64_t nowSeconds() {
    return std::chrono::duration_cast<std::chrono::seconds>(std::chrono::system_clock::now().time_since_epoch()).count();
}

bool isImageId(const std::string &id) {
    static const std::regex ok("^[A-Za-z0-9_-]{1,64}$"), version("^v[0-9]+$");
    return std::regex_match(id, ok) && !std::regex_match(id, version);
}

std::string join(const std::vector<std::string> &v, const char *sep) {
    std::string out;
    for (const auto &s : v) out += (out.empty() ? "" : sep) + s;
    return out;
}

std::string path(const std::string &id, const std::string &tx, int version) {
    if (!isImageId(id)) throw std::invalid_argument("imagepp: \"" + id + "\" is not an image id");
    if (!tx.empty() && (tx.front() == '/' || tx.back() == '/' || tx.find("//") != std::string::npos))
        throw std::invalid_argument("imagepp: empty component in the transformation (stray '/')");
    std::string p;
    if (version > 0) p += "v" + std::to_string(version) + "/";
    if (!tx.empty()) p += tx + "/";
    return p + id;
}

Image imageOf(const axios::Response &r) { return Image::fromJson(r.data); }
Json jsonOf(const axios::Response &r) { return r.data; }

}  // namespace

// ------------------------------------------------------------------ signatures

std::string urlMac(const std::string &secret, const std::string &rest, std::int64_t expires) {
    std::string exp = expires > 0 ? std::to_string(expires) : "";
    return base64url(hmacSha256(secret, "url:" + exp + ":" + rest)).substr(0, 24);
}

std::string urlToken(const std::string &appId, const std::string &secret, const std::string &rest, std::int64_t expires) {
    return "s--" + appId + "." + (expires > 0 ? std::to_string(expires) + "." : "") + urlMac(secret, rest, expires) + "--";
}

std::string canonicalParams(const std::map<std::string, std::string> &fields) {
    std::string out;
    for (const auto &[k, v] : fields) {
        if (k == "file" || k == "key" || k == "signature") continue;
        out += (out.empty() ? "" : "&") + k + "=" + v;
    }
    return out;
}

std::string uploadSignature(const std::string &secret, const std::map<std::string, std::string> &fields) {
    return hex(hmacSha256(secret, "upload:" + canonicalParams(fields)));
}

Config parseConnectionString(const std::string &url) {
    static const std::regex re(R"(^imagepp://(?:([^:@/]*):([^@/]*)@)?([^/?#]+)/?(?:\?(.*))?$)");
    std::smatch m;
    if (!std::regex_match(url, m, re)) throw std::invalid_argument("IMAGEPP_URL must look like imagepp://appId:secret@host");
    std::string query = m[4];
    bool secure = query.find("secure=true") != std::string::npos || query.find("secure=1") != std::string::npos;
    Config c;
    c.baseUrl = std::string(secure ? "https://" : "http://") + m[3].str();
    std::string user = pctDecode(m[1]), pass = pctDecode(m[2]);
    if (!user.empty() && !pass.empty()) {
        if (user == "root") c.apiKey = pass;
        else {
            c.appId = user;
            c.secret = pass;
        }
    }
    return c;
}

Error toError(const axios::Error &e) {
    if (const auto *r = e.response()) {
        std::string msg = r->data.isObject() && r->data["error"].isString() ? r->data["error"].asString() : "HTTP " + std::to_string(r->status);
        return Error(msg, r->status, r->data);
    }
    return Error(std::string("imagepp: ") + e.what() + " (" + e.code() + ")", 0);
}

// ------------------------------------------------------------------ Image

Image Image::fromJson(const Json &j) {
    Image i;
    i.raw = j;
    auto s = [&](const char *k) { return j[k].isString() ? j[k].asString() : std::string(); };
    i.id = s("id");
    i.url = s("url");
    i.versionUrl = s("versionUrl");
    i.format = s("format");
    i.mime = s("mime");
    i.folder = s("folder");
    i.access = s("access");
    i.originalName = s("originalName");
    i.placeholder = s("placeholder");
    i.hash = s("hash");
    i.version = j["version"].asInt();
    i.width = j["width"].asInt();
    i.height = j["height"].asInt();
    i.bytes = j["bytes"].asInt64();
    i.createdAt = j["createdAt"].asInt64();
    i.updatedAt = j["updatedAt"].asInt64();
    i.deletedAt = j["deletedAt"].asInt64();
    i.reused = j["reused"].asBool();
    if (j["kind"].isString()) i.kind = j["kind"].asString();
    i.durationMs = j["duration"].isNumeric() ? j["duration"].asInt64() : 0;
    for (const auto &t : j["tags"]) i.tags.push_back(t.asString());
    for (const auto &d : j["duplicateOf"]) i.duplicateOf.push_back(d.asString());
    i.duplicateCount = j["duplicateCount"].isNumeric() ? j["duplicateCount"].asInt64() : static_cast<std::int64_t>(i.duplicateOf.size());
    if (j["context"].isObject())
        for (const auto &k : j["context"].getMemberNames()) i.context[k] = j["context"][k].asString();
    return i;
}

// ------------------------------------------------------------------ Client

Client::Client(Config c) {
    if (!c.url.empty()) {
        Config p = parseConnectionString(c.url);
        if (c.baseUrl.empty()) c.baseUrl = p.baseUrl;
        if (c.appId.empty()) c.appId = p.appId;
        if (c.secret.empty()) c.secret = p.secret;
        if (c.apiKey.empty()) c.apiKey = p.apiKey;
    }
    while (!c.baseUrl.empty() && c.baseUrl.back() == '/') c.baseUrl.pop_back();
    if (c.baseUrl.rfind("http://", 0) != 0 && c.baseUrl.rfind("https://", 0) != 0)
        throw std::invalid_argument("imagepp: set IMAGEPP_URL, or Config::url / Config::baseUrl");
    base_ = c.baseUrl;
    appId_ = c.appId;
    secret_ = c.secret;
    apiKey_ = c.apiKey;
    timeoutMs_ = c.timeoutMs;
}

Client Client::fromEnv() {
    const char *u = std::getenv("IMAGEPP_URL");
    if (!u || !*u) throw std::invalid_argument("imagepp: IMAGEPP_URL is not set");
    return Client(Config{.url = u});
}

axios::Pairs Client::authHeaders() const {
    if (!appId_.empty() && !secret_.empty()) return {{"Authorization", "Bearer " + appId_ + ":" + secret_}};
    if (!apiKey_.empty()) return {{"Authorization", "Bearer " + apiKey_}};
    return {};
}

axios::Config Client::cfg() const {
    axios::Config c;
    c.headers = authHeaders();
    c.timeout = timeoutMs_;
    return c;
}

std::map<std::string, std::string> Client::uploadFields(const UploadOptions &o) const {
    std::map<std::string, std::string> f;
    if (!o.id.empty()) f["id"] = o.id;
    if (o.folder) f["folder"] = *o.folder;
    if (!o.tags.empty()) f["tags"] = join(o.tags, ",");
    if (!o.context.empty()) {
        Json ctx(::Json::objectValue);
        for (const auto &[k, v] : o.context) ctx[k] = v;
        f["context"] = axios::stringify(ctx);
    }
    if (!o.access.empty()) f["access"] = o.access;
    if (!o.preset.empty()) f["preset"] = o.preset;
    if (!o.eager.empty()) f["eager"] = join(o.eager, "|");
    if (!o.onDuplicate.empty()) f["onDuplicate"] = o.onDuplicate;
    return f;
}

Pending<Image> Client::postUpload(axios::Multipart mp) const {
    return {axios::post(base_ + "/api/v1/upload", std::move(mp), cfg()), imageOf};
}

Pending<Image> Client::upload(const std::string &filePath, const UploadOptions &o) const {
    axios::Multipart mp;
    for (const auto &[k, v] : uploadFields(o)) mp.fields.emplace_back(k, v);
    mp.files.push_back(axios::File{.path = filePath, .field = "file"});
    return postUpload(std::move(mp));
}

Pending<Image> Client::uploadUrl(const std::string &remoteUrl, const UploadOptions &o) const {
    axios::Multipart mp;
    for (const auto &[k, v] : uploadFields(o)) mp.fields.emplace_back(k, v);
    mp.fields.emplace_back("url", remoteUrl);
    return postUpload(std::move(mp));
}

Pending<Image> Client::replace(const std::string &id, const std::string &filePath, int ifVersion) const {
    axios::Multipart mp;
    mp.files.push_back(axios::File{.path = filePath, .field = "file"});
    auto c = cfg();
    if (ifVersion > 0) c.params.emplace_back("ifVersion", std::to_string(ifVersion));
    return {axios::put(base_ + "/api/v1/images/" + axios::encodeURIComponent(id), std::move(mp), c), imageOf};
}

Pending<Image> Client::get(const std::string &id) const {
    return {axios::get(base_ + "/api/v1/images/" + axios::encodeURIComponent(id), cfg()), imageOf};
}

Pending<ImageList> Client::list(const SearchQuery &q) const {
    auto c = cfg();
    auto add = [&](const char *k, const std::string &v) {
        if (!v.empty()) c.params.emplace_back(k, v);
    };
    if (q.folder) c.params.emplace_back("folder", *q.folder);
    if (q.recursive) add("recursive", "true");
    add("tag", join(q.tags, ","));
    add("anyTag", join(q.anyTags, ","));
    add("format", q.format);
    add("access", q.access);
    add("kind", q.kind);
    add("q", q.q);
    add("hash", q.hash);
    add("sort", q.sort);
    add("order", q.order);
    add("moderation", q.moderation);
    add("thumb", q.thumb);
    add("ocr", q.ocr);
    if (!q.contextKey.empty()) c.params.emplace_back("context." + q.contextKey, q.contextValue);
    if (q.limit) add("limit", std::to_string(q.limit));
    if (q.offset) add("offset", std::to_string(q.offset));
    return {axios::get(base_ + "/api/v1/images", c), [](const axios::Response &r) {
                ImageList l;
                l.total = r.data["total"].asInt64();
                for (const auto &j : r.data["images"]) l.images.push_back(Image::fromJson(j));
                return l;
            }};
}

Pending<Image> Client::update(const std::string &id, const Json &patch) const {
    return {axios::patch(base_ + "/api/v1/images/" + axios::encodeURIComponent(id), patch, cfg()), imageOf};
}

Pending<bool> Client::remove(const std::string &id, bool permanent) const {
    auto c = cfg();
    if (permanent) c.params.emplace_back("permanent", "true");
    return {axios::del(base_ + "/api/v1/images/" + axios::encodeURIComponent(id), c), [](const axios::Response &) { return true; }};
}

Pending<Image> Client::restore(const std::string &id) const {
    return {axios::post(base_ + "/api/v1/images/" + axios::encodeURIComponent(id) + "/restore", {}, cfg()), imageOf};
}

Pending<Image> Client::rename(const std::string &id, const std::string &newId) const {
    return {axios::post(base_ + "/api/v1/images/" + axios::encodeURIComponent(id) + "/rename", axios::obj("id", newId), cfg()), imageOf};
}

Pending<Image> Client::setAccess(const std::string &id, const std::string &access) const {
    return {axios::post(base_ + "/api/v1/images/" + axios::encodeURIComponent(id) + "/access", axios::obj("access", access), cfg()),
            imageOf};
}

Pending<Json> Client::versions(const std::string &id) const {
    return {axios::get(base_ + "/api/v1/images/" + axios::encodeURIComponent(id) + "/versions", cfg()), jsonOf};
}

Pending<Json> Client::bulk(const Json &body) const { return {axios::post(base_ + "/api/v1/images/bulk", body, cfg()), jsonOf}; }
Pending<Json> Client::folders() const { return {axios::get(base_ + "/api/v1/folders", cfg()), jsonOf}; }
Pending<Json> Client::tags() const { return {axios::get(base_ + "/api/v1/tags", cfg()), jsonOf}; }
Pending<Json> Client::purgeCache(const std::string &id) const {
    return {axios::del(base_ + (id.empty() ? "/api/v1/cache" : "/api/v1/images/" + axios::encodeURIComponent(id) + "/cache"), cfg()),
            jsonOf};
}
Pending<Json> Client::me() const { return {axios::get(base_ + "/api/v1/apps/me", cfg()), jsonOf}; }
Pending<Json> Client::health() const { return {axios::get(base_ + "/health", axios::Config{.timeout = timeoutMs_}), jsonOf}; }

Pending<Json> Client::system() const { return {axios::get(base_ + "/api/v1/system", cfg()), jsonOf}; }
Pending<Json> Client::stats() const { return {axios::get(base_ + "/api/v1/stats", cfg()), jsonOf}; }
Pending<Json> Client::usage(int days) const {
    auto c = cfg();
    c.params.emplace_back("days", std::to_string(days));
    return {axios::get(base_ + "/api/v1/stats/usage", c), jsonOf};
}
Pending<Json> Client::validateTransform(const std::string &tx) const {
    return {axios::post(base_ + "/api/v1/transforms/validate", axios::obj("transformation", tx), cfg()), jsonOf};
}
Pending<Json> Client::renameTag(const std::string &from, const std::string &to) const {
    return {axios::post(base_ + "/api/v1/tags/rename", axios::obj("from", from, "to", to), cfg()), jsonOf};
}
Pending<Json> Client::deleteTag(const std::string &tag) const {
    return {axios::del(base_ + "/api/v1/tags/" + axios::encodeURIComponent(tag), cfg()), jsonOf};
}
Pending<EventBatch> Client::pollEvents(std::int64_t after, int waitSeconds) const {
    if (waitSeconds < 0 || waitSeconds > 25) throw std::invalid_argument("imagepp: pollEvents wait must be 0..25 seconds");
    auto c = cfg();
    c.params.emplace_back("format", "json");
    c.params.emplace_back("after", std::to_string(after));
    c.params.emplace_back("wait", std::to_string(waitSeconds));
    c.timeout = std::max(timeoutMs_, (waitSeconds + 15) * 1000.0);  // the server holds the answer up to `wait`
    return {axios::get(base_ + "/api/v1/events", c), [](const axios::Response &r) {
                EventBatch b;
                b.lastId = r.data["lastId"].asInt64();
                b.resync = r.data["resync"].asBool();
                for (const auto &e : r.data["events"])
                    b.events.push_back(Event{e["id"].asInt64(), e["at"].asInt64(), e["type"].asString(), e["data"]});
                return b;
            }};
}

// ------------------------------------------------------------------ AI (imagepp 0.18)

namespace {
Json boxesJson(const std::vector<Box> &boxes) {
    Json list(::Json::arrayValue);
    for (const auto &b : boxes) {
        Json one(::Json::arrayValue);
        for (double v : {b.left, b.top, b.width, b.height}) one.append(v);
        list.append(one);
    }
    return list;
}
Picture pictureOf(const axios::Response &r) {
    Picture p;
    p.bytes = r.text;
    p.contentType = r.header("content-type");
    std::string v = r.header("x-image-version");
    p.version = v.empty() ? 0 : std::atoi(v.c_str());
    return p;
}
}  // namespace

// ------------------------------------------------------------------ videos and sounds (imagepp 0.19)

namespace {
std::string base64(const std::string &in) {
    static const char *abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    std::string out;
    std::size_t i = 0;
    for (; i + 2 < in.size(); i += 3) {
        unsigned v = (unsigned char)in[i] << 16 | (unsigned char)in[i + 1] << 8 | (unsigned char)in[i + 2];
        out += abc[v >> 18 & 63];
        out += abc[v >> 12 & 63];
        out += abc[v >> 6 & 63];
        out += abc[v & 63];
    }
    if (i + 1 == in.size()) {
        unsigned v = (unsigned char)in[i] << 16;
        out += abc[v >> 18 & 63];
        out += abc[v >> 12 & 63];
        out += "==";
    } else if (i + 2 == in.size()) {
        unsigned v = (unsigned char)in[i] << 16 | (unsigned char)in[i + 1] << 8;
        out += abc[v >> 18 & 63];
        out += abc[v >> 12 & 63];
        out += abc[v >> 6 & 63];
        out += '=';
    }
    return out;
}
}  // namespace

Image Client::uploadLarge(const std::string &filePath, const UploadOptions &o, const LargeUploadOptions &l) const {
    std::ifstream in(filePath, std::ios::binary | std::ios::ate);
    if (!in) throw Error("uploadLarge: cannot open " + filePath, 0);
    const std::int64_t size = static_cast<std::int64_t>(in.tellg());
    if (size <= 0) throw Error("uploadLarge: the file is empty", 0);
    std::size_t chunk = std::max<std::size_t>(64 * 1024, l.chunkSize);
    auto any = [](int) { return true; };  // statuses are checked here
    auto tus = [&] {
        auto c = cfg();
        c.headers.emplace_back("Tus-Resumable", "1.0.0");
        c.validateStatus = any;
        c.responseType = "text";
        return c;
    };
    try {
        std::string url = l.resumeUrl;
        if (url.empty()) {
            auto c = tus();
            auto slash = filePath.find_last_of('/');
            c.headers.emplace_back("Upload-Length", std::to_string(size));
            c.headers.emplace_back("Upload-Metadata", "filename " + base64(slash == std::string::npos ? filePath : filePath.substr(slash + 1)));
            auto r = axios::post(base_ + "/api/v1/uploads", axios::Body{}, c).get();
            if (r.status != 201) throw Error(r.text.empty() ? "HTTP " + std::to_string(r.status) : r.text, r.status);
            url = r.header("location");
            if (url.rfind("http", 0) != 0) url = base_ + url;
            if (l.onSession) l.onSession(url);
        }
        auto offsetNow = [&] {
            auto r = axios::head(url, tus()).get();
            if (r.status != 200 && r.status != 204)
                throw Error(r.status == 404 ? "the upload expired; start again" : "HTTP " + std::to_string(r.status), r.status);
            return std::stoll(r.header("upload-offset"));
        };
        std::int64_t offset = l.resumeUrl.empty() ? 0 : offsetNow();
        int tries = 0;
        if (l.onProgress) l.onProgress(offset, size);
        while (offset < size) {
            std::string piece(static_cast<std::size_t>(std::min<std::int64_t>(static_cast<std::int64_t>(chunk), size - offset)), '\0');
            in.clear();
            in.seekg(offset);
            in.read(piece.data(), static_cast<std::streamsize>(piece.size()));
            auto c = tus();
            c.headers.emplace_back("Upload-Offset", std::to_string(offset));
            axios::Response r;
            try {
                r = axios::patch(url, axios::Raw{std::move(piece), "application/offset+octet-stream"}, c).get();
            } catch (const axios::Error &e) {
                if (e.status() || ++tries > l.retries) throw;
                std::this_thread::sleep_for(std::chrono::milliseconds(std::min(30000, 500 << tries)));
                try {
                    offset = offsetNow();
                } catch (...) {
                }
                continue;
            }
            if (r.status == 204) {
                offset = std::stoll(r.header("upload-offset"));
                tries = 0;
                if (l.onProgress) l.onProgress(offset, size);
            } else if (r.status == 409) {
                offset = offsetNow();
            } else if (r.status == 413 && chunk > 64 * 1024) {
                chunk = std::max<std::size_t>(64 * 1024, chunk / 2);
            } else {
                Json body;
                try {
                    body = axios::parseJson(r.text);
                } catch (...) {
                }
                throw Error(body["error"].isString() ? body["error"].asString() : "HTTP " + std::to_string(r.status), r.status, body);
            }
        }
        axios::Multipart mp;
        mp.fields.emplace_back("upload", url.substr(url.find_last_of('/') + 1));
        for (const auto &[k, v] : uploadFields(o)) mp.fields.emplace_back(k, v);
        auto c = cfg();
        c.timeout = std::max(timeoutMs_, 600000.0);
        return Image::fromJson(axios::post(base_ + "/api/v1/upload", std::move(mp), c).get().data);
    } catch (const axios::Error &e) {
        throw toError(e);
    }
}

void Client::cancelUpload(const std::string &uploadUrl) const {
    auto c = cfg();
    c.headers.emplace_back("Tus-Resumable", "1.0.0");
    c.validateStatus = [](int s) { return (s >= 200 && s < 300) || s == 404; };
    try {
        axios::del(uploadUrl, c).get();
    } catch (const axios::Error &e) {
        throw toError(e);
    }
}

Pending<Json> Client::prepare(const std::string &id, const std::vector<std::string> &transformations) const {
    Json list(::Json::arrayValue);
    for (const auto &t : transformations) list.append(t);
    Json body(::Json::objectValue);
    body["transformations"] = list;
    return {axios::post(base_ + "/api/v1/images/" + axios::encodeURIComponent(id) + "/prepare", body, cfg()), jsonOf};
}

Pending<Json> Client::mediaJobs() const { return {axios::get(base_ + "/api/v1/media/jobs", cfg()), jsonOf}; }

static Json jobsOf(const axios::Response &r) {
    Json d = jsonOf(r);
    return d.isMember("jobs") ? d["jobs"] : Json(::Json::arrayValue);
}
Pending<Json> Client::mediaJobsList() const {
    auto c = cfg();
    c.params.emplace_back("list", "true");
    return {axios::get(base_ + "/api/v1/media/jobs", c), jobsOf};
}
Pending<Json> Client::retryMediaJob(const std::string &key) const {
    return {axios::post(base_ + "/api/v1/media/jobs/retry", axios::obj("key", key), cfg()), jsonOf};
}
Pending<Json> Client::cancelMediaJob(const std::string &key) const {
    return {axios::post(base_ + "/api/v1/media/jobs/cancel", axios::obj("key", key), cfg()), jsonOf};
}
Pending<Json> Client::embedToken(const std::string &origin, int ttl) const {
    if (ttl != 0 && (ttl < 60 || ttl > 14400)) throw std::invalid_argument("imagepp: embedToken ttl must be 60..14400 seconds");
    Json body = axios::obj("origin", origin);
    if (ttl) body["ttl"] = ttl;
    return {axios::post(base_ + "/api/v1/embed/token", body, cfg()), jsonOf};
}

// ------------------------------------------------------------------ CDN and upload mappings

Pending<Json> Client::cdn() const { return {axios::get(base_ + "/api/v1/cdn", cfg()), jsonOf}; }
Pending<Json> Client::purgeCdn(const std::vector<std::string> &ids, bool wait) const {
    if (ids.empty()) throw std::invalid_argument("imagepp: purgeCdn needs ids (or purgeCdnAll)");
    Json list(::Json::arrayValue);
    for (const auto &i : ids) list.append(i);
    Json body(::Json::objectValue);
    body["ids"] = list;
    body["wait"] = wait;
    return {axios::post(base_ + "/api/v1/cdn/purge", body, cfg()), jsonOf};
}
Pending<Json> Client::purgeCdnAll(bool wait) const {
    return {axios::post(base_ + "/api/v1/cdn/purge", axios::obj("all", true, "wait", wait), cfg()), jsonOf};
}
static Json mappingsOf(const axios::Response &r) {
    Json d = jsonOf(r);
    return d.isMember("mappings") ? d["mappings"] : Json(::Json::arrayValue);
}
static void checkMappingName(const std::string &n) {
    bool ok = !n.empty() && n.size() <= 24 && n[0] != '-';
    for (char c : n) ok = ok && ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-');
    if (!ok) throw std::invalid_argument("imagepp: mapping name: 1-24 lower-case letters, digits and -");
}
Pending<Json> Client::mappings() const { return {axios::get(base_ + "/api/v1/mappings", cfg()), mappingsOf}; }
Pending<Json> Client::saveMapping(const std::string &name, const Json &m) const {
    checkMappingName(name);
    return {axios::put(base_ + "/api/v1/mappings/" + name, m, cfg()), jsonOf};
}
Pending<Json> Client::deleteMapping(const std::string &name) const {
    checkMappingName(name);
    return {axios::del(base_ + "/api/v1/mappings/" + name, cfg()), jsonOf};
}

std::string Client::posterUrl(const std::string &id, const std::string &transformation, int version) const {
    // f_jpg goes into the first component (layers after a '/' stay as they are)
    std::string t = transformation;
    auto slash = t.find('/');
    std::string first = t.substr(0, slash), rest = slash == std::string::npos ? "" : t.substr(slash);
    if (first.rfind("l_", 0) == 0) {
        rest = "/" + t;
        first.clear();
    }
    static const std::regex hasFormat("(^|,)f_");
    if (!std::regex_search(first, hasFormat)) first += (first.empty() ? "" : ",") + std::string("f_jpg");
    return url(id, first + rest, version);
}

std::string Client::streamUrl(const std::string &id, const std::string &kind, int version) const {
    if (kind != "hls" && kind != "dash") throw std::invalid_argument("streamUrl: \"hls\" or \"dash\"");
    return url(id, "sp_" + kind, version);
}

namespace {
std::string spriteText(int width, bool vtt) {
    if (width && (width < 40 || width > 480)) throw std::invalid_argument("spriteUrl: width 40..480 (one picture), 0 = default");
    return std::string("fl_sprite") + (width ? ",w_" + std::to_string(width) : "") + (vtt ? ",f_vtt" : "");
}
}  // namespace

std::string Client::spriteUrl(const std::string &id, int width, int version) const { return url(id, spriteText(width, false), version); }
std::string Client::spriteVttUrl(const std::string &id, int width, int version) const { return url(id, spriteText(width, true), version); }

// ------------------------------------------------------------------ subtitles, chapters, waveform data (0.24)

namespace {
void checkTrack(const std::string &t) {
    static const std::regex re("^[a-z0-9][a-z0-9_-]{0,31}$");
    if (!std::regex_match(t, re)) throw std::invalid_argument("imagepp: a track name is a-z, 0-9, _ and - (1-32)");
}
std::string tracksPath(const std::string &base, const std::string &id, const std::string &track) {
    return base + "/api/v1/images/" + axios::encodeURIComponent(id) + "/tracks" + (track.empty() ? "" : "/" + axios::encodeURIComponent(track));
}
}  // namespace

std::string Client::waveformDataUrl(const std::string &id, int points, int version) const {
    if (points && (points < 16 || points > 4000)) throw std::invalid_argument("waveformDataUrl: points 16..4000, 0 = default");
    return url(id, std::string("fl_waveform,f_json") + (points ? ",w_" + std::to_string(points) : ""), version);
}
std::string Client::subtitlesUrl(const std::string &id, const std::string &track) const {
    if (!track.empty()) checkTrack(track);
    return url(id, track.empty() ? "fl_subtitles" : "fl_subtitles:" + track, 0);
}
std::string Client::chaptersUrl(const std::string &id, bool json) const { return url(id, json ? "fl_chapters,f_json" : "fl_chapters", 0); }

Pending<Json> Client::tracks(const std::string &id) const {
    return {axios::get(tracksPath(base_, id, ""), cfg()), [](const axios::Response &r) {
                Json d = jsonOf(r);
                return d.isMember("tracks") ? d["tracks"] : Json(::Json::arrayValue);
            }};
}
Pending<Json> Client::getTrack(const std::string &id, const std::string &track) const {
    checkTrack(track);
    return {axios::get(tracksPath(base_, id, track), cfg()), jsonOf};
}
Pending<Json> Client::saveSubtitles(const std::string &id, const std::string &track, const std::string &text, const std::string &lang,
                                    const std::string &label, const std::string &kind, int isDefault) const {
    checkTrack(track);
    if (kind != "subtitles" && kind != "captions") throw std::invalid_argument("saveSubtitles: kind \"subtitles\" or \"captions\"");
    Json body = axios::obj("kind", kind, "text", text);
    if (!lang.empty()) body["lang"] = lang;
    if (!label.empty()) body["label"] = label;
    if (isDefault >= 0) body["default"] = isDefault > 0;
    return {axios::put(tracksPath(base_, id, track), body, cfg()), jsonOf};
}
Pending<Json> Client::saveChapters(const std::string &id, const Json &chapters, const std::string &track) const {
    checkTrack(track);
    if (!chapters.isArray()) throw std::invalid_argument("saveChapters: an array like [{\"start\": 0, \"title\": \"Intro\"}]");
    Json body = axios::obj("kind", "chapters");
    body["chapters"] = chapters;
    return {axios::put(tracksPath(base_, id, track), body, cfg()), jsonOf};
}
Pending<bool> Client::deleteTrack(const std::string &id, const std::string &track) const {
    checkTrack(track);
    return {axios::del(tracksPath(base_, id, track), cfg()), [](const axios::Response &) { return true; }};
}

Pending<Json> Client::ai() const { return {axios::get(base_ + "/api/v1/ai", cfg()), jsonOf}; }

Pending<Json> Client::analyze(const std::string &id, const std::vector<std::string> &tasks, bool apply) const {
    Json body(::Json::objectValue);
    if (!tasks.empty()) {
        Json t(::Json::arrayValue);
        for (const auto &x : tasks) t.append(x);
        body["tasks"] = t;
    }
    if (!apply) body["apply"] = false;
    auto c = cfg();
    c.timeout = std::max(timeoutMs_, 120000.0);
    return {axios::post(base_ + "/api/v1/images/" + axios::encodeURIComponent(id) + "/analyze", body, c), jsonOf};
}

Pending<Picture> Client::removeObjectPreview(const std::string &id, const std::vector<Box> &boxes) const {
    Json body(::Json::objectValue);
    body["boxes"] = boxesJson(boxes);
    auto c = cfg();
    c.timeout = std::max(timeoutMs_, 120000.0);
    return {axios::post(base_ + "/api/v1/images/" + axios::encodeURIComponent(id) + "/remove-object", body, c), pictureOf};
}

Pending<Image> Client::removeObject(const std::string &id, const std::vector<Box> &boxes, int ifVersion) const {
    Json body(::Json::objectValue);
    body["boxes"] = boxesJson(boxes);
    body["save"] = true;
    if (ifVersion > 0) body["ifVersion"] = ifVersion;
    auto c = cfg();
    c.timeout = std::max(timeoutMs_, 120000.0);
    return {axios::post(base_ + "/api/v1/images/" + axios::encodeURIComponent(id) + "/remove-object", body, c), imageOf};
}

Pending<Picture> Client::aiEdit(const std::string &id, const Json &steps, int maxSide) const {
    if (!steps.isArray() || steps.empty()) throw std::invalid_argument("imagepp: aiEdit needs a list of steps");
    Json body(::Json::objectValue);
    body["steps"] = steps;
    if (maxSide > 0) body["maxSide"] = maxSide;
    auto c = cfg();
    c.timeout = std::max(timeoutMs_, 120000.0);
    return {axios::post(base_ + "/api/v1/images/" + axios::encodeURIComponent(id) + "/ai-edit", body, c), pictureOf};
}

Pending<Json> Client::request(const std::string &method, const std::string &p, const Json &body) const {
    axios::Body b;
    if (!body.isNull()) b = body;
    return {axios::request(method, base_ + p, b, cfg()), jsonOf};
}

// ------------------------------------------------------------------ local

std::string encodePath(const std::string &p) {
    static const char *digits = "0123456789ABCDEF";
    static const std::string safe = "-_.~,:!$&'()*=@/";
    std::string out;
    for (unsigned char c : p) {
        if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || safe.find(static_cast<char>(c)) != std::string::npos)
            out += static_cast<char>(c);
        else {
            out += '%';
            out += digits[c >> 4];
            out += digits[c & 15];
        }
    }
    return out;
}

std::string Client::url(const std::string &id, const std::string &tx, int version) const {
    return base_ + "/img/" + encodePath(path(id, tx, version));
}

std::string Client::mappedUrl(const std::string &mapping, const std::string &path, const std::string &tx) const {
    checkMappingName(mapping);
    std::string p = path;
    while (!p.empty() && p[0] == '/') p.erase(0, 1);
    bool ok = !p.empty() && p.size() <= 512;
    std::string out;
    std::size_t start = 0;
    while (ok) {
        auto slash = p.find('/', start);
        std::string part = p.substr(start, slash == std::string::npos ? std::string::npos : slash - start);
        if (part.empty() || part == "." || part == "..") ok = false;
        else out += (out.empty() ? "" : "/") + axios::encodeURIComponent(part);
        if (slash == std::string::npos) break;
        start = slash + 1;
    }
    if (!ok) throw std::invalid_argument("imagepp: path: a file path at the origin (no empty, . or .. parts)");
    return base_ + "/img/" + (tx.empty() ? "" : encodePath(tx) + "/") + "@" + mapping + "/" + out;
}

std::string Client::initialsUrl(const std::string &name, const std::string &tx) const {
    if (name.empty() || name.size() > 100) throw std::invalid_argument("imagepp: name of 1-100 characters");
    return base_ + "/img/" + (tx.empty() ? "" : encodePath(tx) + "/") + "initials:" + axios::encodeURIComponent(name);
}

std::string Client::signedUrl(const std::string &id, const UrlOptions &o) const {
    if (appId_.empty() || secret_.empty()) throw Error("Signing needs an app key (appId + secret)", 0);
    std::string rest = path(id, o.transformation, o.version);
    std::int64_t expires = o.expiresIn > 0 ? nowSeconds() + o.expiresIn : 0;
    return base_ + "/img/" + urlToken(appId_, secret_, rest, expires) + "/" + encodePath(rest);
}

std::map<std::string, std::string> Client::signUpload(const UploadOptions &o) const {
    if (appId_.empty() || secret_.empty()) throw Error("Signing needs an app key (appId + secret)", 0);
    auto f = uploadFields(o);
    f["timestamp"] = std::to_string(nowSeconds());
    f["signature"] = uploadSignature(secret_, f);
    f["key"] = appId_;
    return f;
}

std::map<std::string, std::string> Client::signReplace(const std::string &id, int version) const {
    if (appId_.empty() || secret_.empty()) throw Error("Signing needs an app key (appId + secret)", 0);
    if (!isImageId(id)) throw std::invalid_argument("imagepp: \"" + id + "\" is not an image id");
    if (version < 0) throw std::invalid_argument("imagepp: signReplace version must be 1 or more (0 = any)");
    std::map<std::string, std::string> f{{"id", id}, {"replace", "true"}, {"timestamp", std::to_string(nowSeconds())}};
    if (version > 0) f["version"] = std::to_string(version);
    f["signature"] = uploadSignature(secret_, f);
    f["key"] = appId_;
    return f;
}

}  // namespace imagepp
