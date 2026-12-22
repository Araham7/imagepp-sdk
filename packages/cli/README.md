# @imagepp/cli

[imagepp](https://github.com/Araham7/imagepp) from your terminal. Node.js 18.17+.

```bash
npm install -g @imagepp/cli
export IMAGEPP_URL="imagepp://ak_x7Hq2…:<secret>@img.example.com?secure=true"

imagepp upload ./photos --folder avatars --tags user        # a folder: every .jpg .jpeg .png .webp, 4 at a time
imagepp upload https://example.com/pic.jpg --on-duplicate reuse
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
```

`--json` prints raw JSON, `--url imagepp://…` instead of the environment variable. Exit codes: 0 ok,
1 something failed, 2 wrong usage. MIT.
