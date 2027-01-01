// A ZIP file of a few already-compressed files (PDFs), stored without further compression, so "Download all" on Consent
// forms needs no extra library. Node 22's zlib.crc32 gives the checksums.
import zlib from 'node:zlib'

// One download holds about this much: the website's host does not pass on very large files, and the server builds each
// one in memory. More than that comes as part 1, part 2 and so on.
const MAX_ZIP_BYTES = 22 * 1024 * 1024

/** A name safe for a folder or file on Windows, macOS and Google Drive. */
export const fileSafe = (text, max = 60) => String(text).replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).replace(/[. ]+$/, '') || 'Unnamed'

/** Things in groups small enough for one download each. `sizeOf` says how many bytes each adds. */
export function inParts(things, sizeOf) {
  const parts = []
  let size = 0
  for (const thing of things) {
    const own = sizeOf(thing)
    if (!parts.length || size + own > MAX_ZIP_BYTES) { parts.push([]); size = 0 }
    parts[parts.length - 1].push(thing); size += own
  }
  return parts
}

/** files: [{ name, content: Buffer }] → Buffer of a .zip. Names are ASCII (the consent form file names are). */
export function zipStore(files) {
  const locals = []
  const centrals = []
  let offset = 0
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8')
    const crc = zlib.crc32(file.content) >>> 0
    const size = file.content.length
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4) // version needed
    local.writeUInt16LE(0x0800, 6) // UTF-8 names
    local.writeUInt16LE(0, 8) // stored
    local.writeUInt32LE(0, 10) // time and date: none
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(size, 18)
    local.writeUInt32LE(size, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt16LE(0, 10)
    central.writeUInt32LE(0, 12)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(size, 20)
    central.writeUInt32LE(size, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    locals.push(local, name, file.content)
    centrals.push(central, name)
    offset += local.length + name.length + size
  }
  const centralSize = centrals.reduce((n, b) => n + b.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(centralSize, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, ...centrals, end])
}
