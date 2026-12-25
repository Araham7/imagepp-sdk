/**
 * What the imagepp API returns for an image (GET /api/v1/images/:id, upload, ...).
 * @typedef {Object} ImageRecord
 * @property {string} id
 * @property {string} url latest version: /img/<id> (short browser cache)
 * @property {string} versionUrl this exact version: /img/v<n>/<id> (cached for a year)
 * @property {number} version
 * @property {"jpeg" | "png" | "webp" | "gif" | "pdf" | "mp4" | "mov" | "webm" | "mkv" | "mp3" | "m4a" | "wav" | "ogg" | "flac" | string} format
 * @property {string} mime
 * @property {number} width
 * @property {number} height for a PDF: the first page's size in points (72 per inch)
 * @property {number} bytes
 * @property {number} [pages] frames of an animation / pages of a PDF (only when more than 1)
 * @property {boolean} [animated] an animated GIF / WebP
 * @property {"image" | "video" | "audio"} [kind] imagepp 0.19: what the file is (pictures: "image")
 * @property {MediaInfo} [media] imagepp 0.19: videos and sounds only
 * @property {number} [duration] animations: one loop in milliseconds; videos / sounds: their length in milliseconds
 * @property {number} [loop] animations: times to play, 0 = forever
 * @property {string} originalName
 * @property {number} createdAt
 * @property {number} updatedAt
 * @property {"public" | "private"} access
 * @property {string} folder
 * @property {string[]} tags
 * @property {Record<string, string>} context
 * @property {string} [hash] sha256 of the stored bytes
 * @property {string} [placeholder] tiny blurred preview, a data: URI
 * @property {number} [deletedAt] set when the image is in the trash
 * @property {{ status: "approved" | "pending" | "rejected", by?: string, at?: number, reason?: string }} [moderation]
 *   (imagepp 0.18: by "ai" when MODERATION=auto decided)
 * @property {Analysis} [analysis] imagepp 0.18: what the AI found for this version
 *   imagepp 0.13+: pending / rejected images are not delivered (unless signed by a moderate / admin app)
 * @property {number} [purgeAt] trash listing only
 * @property {string[]} [duplicateOf] upload responses: ids that already hold the same bytes (imagepp 0.27+: the oldest 10)
 * @property {number} [duplicateCount] upload responses, imagepp 0.27+: how many copies there are in all
 *   (more than duplicateOf.length when there are over 10; page them with duplicates(id, { limit, offset }))
 * @property {boolean} [reused]
 * @property {{ transformation: string, url: string, status: string }[]} [eager]
 */

/**
 * @typedef {Object} ImageList
 * @property {number} total
 * @property {number} count
 * @property {number} limit
 * @property {number} offset
 * @property {ImageRecord[]} images
 */
export {};

/**
 * What the AI found (imagepp 0.18), for one version of an image.
 * @typedef {Object} Analysis
 * @property {number} version
 * @property {number} at unix seconds
 * @property {{ tag: string, score: number }[]} [tags] best first
 * @property {string[]} [addedTags] which of them were added to the image's tags
 * @property {{ text: string, confidence: number, words: number }} [text] the text in the picture
 * @property {{ score: number, decision: "approved" | "pending" | "rejected", model: string }} [moderation] 0 = safe .. 1
 * @property {string[]} [errors]
 */

/**
 * A video or sound (imagepp 0.19), as ffprobe saw it after the metadata was removed.
 * @typedef {Object} MediaInfo
 * @property {number} durationMs
 * @property {number} [fps]
 * @property {number} [rotation] 0 / 90 / 180 / 270 (width / height are already as shown)
 * @property {number} [bitrate] bits per second
 * @property {string} [videoCodec] "h264", "hevc", "vp9", "av1" ...
 * @property {string} [audioCodec] "aac", "opus", "mp3" ...
 * @property {number} [audioChannels]
 * @property {number} [sampleRate]
 */
