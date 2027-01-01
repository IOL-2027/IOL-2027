// Where uploaded files (payment proofs, guardian consents) are kept.
// On Cloud Run the local disk is wiped on every restart, so production sets UPLOAD_BUCKET
// and files go to a private Cloud Storage bucket. Without it, files stay on local disk,
// which is what local development uses.
import { createReadStream } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { Storage } from '@google-cloud/storage'

const bucketName = process.env.UPLOAD_BUCKET
const uploadDir = path.resolve(process.cwd(), process.env.UPLOAD_DIR || 'server/uploads')
const bucket = bucketName ? new Storage().bucket(bucketName) : null

/**
 * Store an uploaded file and return the value to keep in attachments.stored_path.
 * @param {string} key  - relative path, e.g. `<delegationId>/<file>.pdf`
 * @param {{ buffer: Buffer, mimetype: string }} file - the multer file
 */
export async function saveUpload(key, file) {
  if (bucket) {
    await bucket.file(key).save(file.buffer, {
      resumable: false,
      contentType: file.mimetype,
      metadata: { contentDisposition: 'attachment' },
    })
    return `gs://${bucketName}/${key}`
  }
  const storedPath = path.join(uploadDir, key)
  await fs.mkdir(path.dirname(storedPath), { recursive: true })
  await fs.writeFile(storedPath, file.buffer)
  return storedPath
}

/** Delete a stored upload (a signed consent form removed by its uploader). A file already gone is fine. */
export async function removeUpload(storedPath) {
  if (storedPath.startsWith('gs://')) {
    const prefix = `gs://${bucketName}/`
    if (!bucket || !storedPath.startsWith(prefix)) return
    await bucket.file(storedPath.slice(prefix.length)).delete({ ignoreNotFound: true })
    return
  }
  const resolved = path.resolve(storedPath)
  if (!resolved.startsWith(uploadDir + path.sep)) return
  await fs.rm(resolved, { force: true })
}

/** A whole stored upload in memory, to copy it or put it in a ZIP file. */
export async function uploadBuffer(storedPath) {
  const chunks = []
  for await (const chunk of await readUpload(storedPath)) chunks.push(chunk)
  return Buffer.concat(chunks)
}

/** Open a stored upload for reading. Only paths inside the configured bucket or upload folder are allowed. */
export async function readUpload(storedPath) {
  if (storedPath.startsWith('gs://')) {
    const prefix = `gs://${bucketName}/`
    if (!bucket || !storedPath.startsWith(prefix)) throw Object.assign(new Error('File is not in the configured bucket.'), { status: 404 })
    return bucket.file(storedPath.slice(prefix.length)).createReadStream()
  }
  const resolved = path.resolve(storedPath)
  if (!resolved.startsWith(uploadDir + path.sep)) throw Object.assign(new Error('File is outside the upload folder.'), { status: 404 })
  await fs.access(resolved)
  return createReadStream(resolved)
}
