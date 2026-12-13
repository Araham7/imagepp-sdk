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

// a script: .get() waits (never on a Drogon IO thread)
auto list = ip.list({.folder = std::string("avatars"), .tags = {"user"}, .limit = 20}).get();

// local, no request
ip.signedUrl(img.id, {.transformation = "w_800", .expiresIn = 600});
auto fields = ip.signUpload({.id = "user-42", .folder = "avatars"});   // for a browser upload to ip.uploadEndpoint()
```

Layers / watermarks (imagepp 0.9+) are plain transformation text with `/`-separated components:
`ip.url(id, "w_800/l_brand-logo,g_south_east,o_60,w_0.2")`; text in `l_text:` is percent-encoded
(`l_text:arial_30:Hi%20there`) and URLs are encoded for the wire (`imagepp::encodePath`).

Calls: `upload`, `uploadUrl`, `replace`, `get`, `list`, `update`, `remove`, `restore`, `rename`,
`setAccess`, `versions`, `bulk`, `folders`, `tags`, `purgeCache`, `me`, `health`, `request(method, path, json)`.
Errors: `imagepp::Error` (`status()`, `body()`). Signatures are tested against the server's own vectors. MIT.
