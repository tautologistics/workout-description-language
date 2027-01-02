// Which requests came through DreamHost's proxy, for ../wdl_proxy.pb.js.
//
// The proxy runs on this server and connects over the server's own public address, so to
// PocketBase a request through it comes from this machine. Nobody outside can send from that
// address and get an answer. It is asked of the machine and not written down here, because this
// repo is public.

const KEY = "wdlOwnAddresses"; // in the app's store, as text: each handler runs in a context of its own
const AGAIN = 60 * 1000;

/** This machine's addresses, each between spaces. Asked at most once a minute, whoever calls. */
function own(app, ip) {
  const [asked, known] = String(app.store().get(KEY) || "0|").split("|");
  if (known.includes(` ${ip} `) || Date.now() - Number(asked) < AGAIN) return known;
  let found = "";
  try {
    found = ` ${toString($os.cmd("hostname", "-I").output()).trim().split(/\s+/).join(" ")} `;
  } catch (err) {
    app.logger().warn("couldn't ask for this server's addresses, so visitors count as one", "error", String(err));
  }
  app.store().set(KEY, `${Date.now()}|${found}`);
  return found;
}

/** Whether a connection from `ip` was made on this machine: by the proxy, a tunnel or a script. */
function fromHere(app, ip) {
  return ip.startsWith("127.") || own(app, ip).includes(` ${ip} `);
}

module.exports = { fromHere };
