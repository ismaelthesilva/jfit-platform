/* Which adapters the modules below server.js use. coach/ reads its files from deep inside, so it
 * asks here instead of building its own store: by default the files under `dir`, or whatever
 * useBackend() was given at boot (the Postgres adapters). */
import { createFileStateStore } from './state-file.js';
import { createFileCoachStore } from './coach-file.js';

let current = {};
const files = new Map();
const cached = (key, make) => files.get(key) || files.set(key, make()).get(key);

export function useBackend(adapters) { current = adapters || {}; }
export const stateStoreFor = dir => current.state || cached('state:' + dir, () => createFileStateStore({ dir }));
export const coachStoreFor = dir => current.coach || cached('coach:' + dir, () => createFileCoachStore({ dir }));
