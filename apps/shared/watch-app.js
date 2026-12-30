/**
 * The watch app in Garmin's store: the one place that knows its address.
 *
 * Everybody without a connected watch is shown the way to it: in the settings, and after Send to watch in
 * browse and on the board. On a phone Garmin's Connect IQ app opens that address. Empty, no page says a
 * word about a store. The front page has the same link in its own text, and a test holds the two together.
 */
export const WATCH_APP = 'https://apps.garmin.com/apps/dfa38503-06b5-4a5f-a8a2-185a27a8adc3';

/**
 * The watches it is listed for, as in watch/garmin/store/listing.json. The second sentence goes once
 * Garmin has approved the app: until then its page opens for nobody but Chris.
 */
export const WATCH_APP_FOR = 'The watch app is free, for the fēnix 7 family. If its page doesn\'t open yet, Garmin is still reviewing it.';

/** Where an error says that no watch is connected: the address to get the app from, or nothing. */
export const appFor = (error, app = WATCH_APP) => (error?.noWatch && app) || '';
