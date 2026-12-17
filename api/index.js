// The simulated version of the site on Vercel. Wallet daemons cannot run there, so it
// never writes to Zcash. Trials live in memory and may end when Vercel stops the process.

import { createHandler } from '../apps/server/src/app.js';
import { simulation } from '../apps/server/src/simulation.js';

const handler = simulation().then((options) => createHandler({ ...options, trustProxy: true }));
export default async (request, response) => (await handler)(request, response);
