/**
 * The watch app in Garmin's store: the one place that knows its address.
 *
 * Empty until Garmin has approved the app, and then no page says a word about a store. Put the
 * listing's address here, https://apps.garmin.com/apps/ and what follows, and everybody without a
 * connected watch is shown the way to it: in the settings, and after Send to watch in browse and on the
 * board. On a phone Garmin's Connect IQ app opens that address. The front page has a link of its own.
 */
export const WATCH_APP = '';

/** The watches it is listed for, as in watch/garmin/store/listing.json. */
export const WATCH_APP_FOR = 'The watch app is for the fēnix 7 family.';

/** Where an error says that no watch is connected: the address to get the app from, or nothing. */
export const appFor = (error, app = WATCH_APP) => (error?.noWatch && app) || '';
