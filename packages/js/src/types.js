/**
 * What the imagepp API returns for an image (GET /api/v1/images/:id, upload, ...).
 * @typedef {Object} ImageRecord
 * @property {string} id
 * @property {string} url latest version: /img/<id> (short browser cache)
 * @property {string} versionUrl this exact version: /img/v<n>/<id> (cached for a year)
 * @property {number} version
 * @property {"jpeg" | "png" | "webp" | "gif" | "pdf" | string} format
 * @property {string} mime
 * @property {number} width
 * @property {number} height for a PDF: the first page's size in points (72 per inch)
 * @property {number} bytes
 * @property {number} [pages] frames of an animation / pages of a PDF (only when more than 1)
 * @property {boolean} [animated] an animated GIF / WebP
 * @property {number} [duration] animations: one loop in milliseconds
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
 *   imagepp 0.13+: pending / rejected images are not delivered (unless signed by a moderate / admin app)
 * @property {number} [purgeAt] trash listing only
 * @property {string[]} [duplicateOf] upload responses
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
