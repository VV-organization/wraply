import {cp} from 'node:fs/promises';

// Next traces the server dependencies only. Local acceptance and Docker use the same release.
await Promise.all(['public', '.next/static'].map(path =>
  cp(path, '.next/standalone/' + path, {recursive:true}),
));
