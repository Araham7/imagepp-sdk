# @imagepp/cli

[imagepp](https://github.com/Araham7/imagepp) from your terminal. Node.js 18.17+.

```bash
npm install -g @imagepp/cli
export IMAGEPP_URL="imagepp://ak_x7Hq2…:<secret>@img.example.com?secure=true"

imagepp upload ./photos --folder avatars --tags user        # a folder: every .jpg .jpeg .png .webp, 4 at a time
imagepp upload https://example.com/pic.jpg --on-duplicate reuse
#   bytes already stored: "(same as a, b and 13 more (15 copies))" (imagepp 0.27.0+, CLI 0.15.1)
imagepp list --folder avatars --recursive --tag user --sort bytes --order asc
imagepp info <id>
imagepp tag <id> <id> --add featured --remove draft
imagepp move <id> <id> --folder archive/2026
imagepp delete <id>            # trash;  --permanent for good
imagepp restore <id>
imagepp url <id> -t w_96,h_96,c_thumb,g_face,r_max --sign --expires 600
imagepp initials "Ada Lovelace" -t w_64,r_max
imagepp folders · imagepp move-folder old new · imagepp tags · imagepp trash · imagepp versions <id>
imagepp purge [id] · imagepp whoami · imagepp health
imagepp backup ./backup        # every original (exact version) + metadata.json; run again: only new files

# imagepp 0.13+
imagepp moderation list [--status pending|approved|rejected] [--folder ugc]
imagepp moderation approve <id>...
imagepp moderation reject <id>... --reason "not a photo"
imagepp webhooks list
imagepp webhooks add https://api.example.com/hooks/imagepp --events image.uploaded,image.deleted   # prints the secret once
imagepp webhooks test <id> · imagepp webhooks deliveries <id> · imagepp webhooks redeliver <n> · imagepp webhooks remove <id>

# imagepp 0.15+
imagepp system · imagepp stats · imagepp usage --days 7
imagepp events --types image.uploaded,moderation.pending          # live, until Ctrl-C (--json: one event per line)
imagepp tags rename old-name new-name · imagepp tags delete draft
imagepp bulk --folder ugc --tag old --dry-run                    # how many match
imagepp bulk --folder ugc --tag old --move-to archive --add archived   # or --delete, --set-access private
imagepp validate "w_400,h_300,c_fill"                            # exit 1 if invalid

# imagepp 0.19+: videos and sounds
imagepp upload holiday.mp4 --folder videos      # over 8 MB: in pieces, resumes after a dropped connection
imagepp upload ./media --media                   # a folder: pictures, videos and sounds
imagepp list --kind video
imagepp prepare <id> "h_720,f_mp4" "sp_hls"      # make them ahead (queued on the server)
imagepp jobs                                     # the server's video job queue

# imagepp 0.18+: AI on the server's CPU
imagepp ai                                                       # what the server can do, what is missing
imagepp analyze <id>... [--tasks tags,ocr,moderation] [--dry-run]   # --dry-run: only report
imagepp list --ocr "grand opening"                               # by the text in the picture
imagepp remove-object <id> --box 0.4,0.4,0.2,0.2 --out preview.jpg   # several: "a,b,c,d;e,f,g,h"
imagepp remove-object <id> --mask mask.png --save --image-version 3  # white = remove -> a new version
imagepp ai-edit <id> --improve 70 --remove-background --out cutout.png   # steps in the order given
```

`--json` prints raw JSON, `--url imagepp://…` instead of the environment variable. Exit codes: 0 ok,
1 something failed, 2 wrong usage. MIT.
