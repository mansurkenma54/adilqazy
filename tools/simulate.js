// Runs the site without Zcash. Nothing is stored.
process.env.CHAIN = 'simulation';
await import('../apps/server/src/main.js');
