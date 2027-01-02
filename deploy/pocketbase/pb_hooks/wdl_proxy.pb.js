/// <reference path="../pb_data/types.d.ts" />

// A visitor's address is believed from DreamHost's proxy and from nobody else (DEC-088).
//
// PocketBase's request limit counts by address. Behind the proxy every visitor has the
// proxy's, unless Settings → Application → IP proxy headers names the header in which the
// proxy says who it was. But port 8090 answers the internet too (deploy/README.md, "Known
// issue"), and there anybody could write a new address into that header with every request,
// and never be limited. So a request that didn't come from this machine loses it, and counts
// by the address it really came from.
//
// It does nothing while no header is named there. It goes before everything of PocketBase's
// that asks for the address: the limit is at -1000, and the log is written after it.
//
// Deployed by the database step, like the others.

routerUse(new Middleware((e) => {
  const headers = e.app.settings().trustedProxy.headers;
  if (headers.length > 0) {
    const { fromHere } = require(`${__hooks}/lib/proxy.js`);
    if (!fromHere(e.app, e.remoteIP())) {
      for (const name of headers) e.request.header.del(name);
    }
  }
  return e.next();
}, -2000, "wdlProxy"));
