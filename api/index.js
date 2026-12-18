// The simulated version of the site on Vercel. Wallet daemons cannot run there, so it
// never writes to Zcash. Vercel runs several copies at once, so the browser carries the state.

import { createHandler } from '../apps/server/src/app.js';
import { simulation } from '../apps/server/src/simulation.js';

const handler = simulation().then((options) => createHandler({ ...options, trustProxy: true,
  liveUrl: 'https://168-107-88-143.sslip.io' }));
export default async (request, response) => (await handler)(request, response);
