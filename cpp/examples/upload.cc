// imagepp_upload <file> [folder]: upload with IMAGEPP_URL, print the avatar URLs.
#include <imagepp/client.hpp>

#include <iostream>

int main(int argc, char **argv) {
    if (argc < 2) {
        std::cerr << "usage: IMAGEPP_URL=imagepp://... imagepp_upload <file> [folder]\n";
        return 2;
    }
    try {
        auto ip = imagepp::Client::fromEnv();
        imagepp::UploadOptions o;
        if (argc > 2) o.folder = argv[2];
        auto img = ip.upload(argv[1], o).get();
        std::cout << "id:       " << img.id << " (" << img.width << "x" << img.height << " " << img.format << ")\n"
                  << "original: " << img.url << "\n"
                  << "avatar:   " << ip.url(img.id, "w_96,h_96,c_thumb,g_face,r_max,f_auto") << "\n"
                  << "initials: " << ip.initialsUrl("Ada Lovelace", "w_96,r_max") << "\n";
    } catch (const imagepp::Error &e) {
        std::cerr << "imagepp: " << e.what() << (e.status() ? " (HTTP " + std::to_string(e.status()) + ")" : "") << "\n";
        return 1;
    } catch (const std::exception &e) {
        std::cerr << e.what() << "\n";
        return 1;
    }
}
