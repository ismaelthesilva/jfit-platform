/* The instance secret that signs sessions and seals credentials: DATA_DIR/secret, or in
 * CLOUD_MODE the APP_SECRET variable (a hosted container keeps no files). */
import fs from 'node:fs';
import path from 'node:path';

let fromEnv = null;
export function useAppSecret(value) { fromEnv = value || null; }
export const appSecret = dir => fromEnv || fs.readFileSync(path.join(dir, 'secret'), 'utf8').trim();
