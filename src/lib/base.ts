// The common base (src/common/) with the data of this app: language, colors, new versions, bugs and ideas.
import { createBase } from '../common/base.js';
import { appVersion, openUrl, store } from './host';
import { BASE_TEXTS, type Lang } from './i18n';

const APP = 'Json Visualizer';
export const REPO = 'alejandrodeveloper7/JsonVisualizer';

// Before the common base, the language was a preference of the app ("jv.lang"): keep the one the person chose.
const KEY = `${APP.toLowerCase()}.settings`;
const oldLang = store.get<string>('lang', '');
if (oldLang && localStorage.getItem(KEY) === null) localStorage.setItem(KEY, JSON.stringify({ lang: oldLang }));

/** Variables of styles.css that follow the background color. */
const GREYS = 'bg panel panel2 border border2 muted faint hover guide'.split(' ');

let changed: (name: string) => void = () => {};
/** `fn(name)` runs when the person changes the language or a color. */
export const onBaseChange = (fn: (name: string) => void) => { changed = fn; };

export const base = createBase({
  app: APP, repo: REPO, texts: BASE_TEXTS, greys: GREYS, version: await appVersion(), openUrl,
  onChange: ((name: string) => changed(name)) as () => void,
});
export const baseLang = () => base.lang() as Lang;
/** The check of this start: once here, not in an effect, which React may run twice. */
export const startCheck = base.check();
