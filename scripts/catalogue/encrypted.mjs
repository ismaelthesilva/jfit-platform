// The exercise media are encrypted in the repository (git-crypt). A checkout without the key holds
// ciphertext, which starts with this header: nothing may read, copy or serve it as media.
import fs from 'node:fs'
import path from 'node:path'

const HEADER = Buffer.from('\0GITCRYPT\0', 'latin1')

export const isEncrypted = buf => buf.subarray(0, HEADER.length).equals(HEADER)

/** True when the still/ folder under `media` is still locked. */
export function mediaLocked(media) {
  const dir = path.join(media, 'still')
  const first = fs.existsSync(dir) && fs.readdirSync(dir).find(f => f.endsWith('.webp'))
  return !!first && isEncrypted(fs.readFileSync(path.join(dir, first)))
}
