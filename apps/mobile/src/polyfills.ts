// uuid v7 needs crypto.getRandomValues, which Hermes does not provide.
import 'react-native-get-random-values';

// Hermes has no Intl.PluralRules. Without it i18next falls back to a
// one/other rule, so every Polish count above 1 got the `_other` form
// ("7 aktywnego", "5 zdjęcia"). Each polyfill installs itself only when
// the engine lacks the API; order matters (PluralRules needs Locale,
// Locale needs getCanonicalLocales).
import '@formatjs/intl-getcanonicallocales/polyfill.js';
import '@formatjs/intl-locale/polyfill.js';
import '@formatjs/intl-pluralrules/polyfill.js';
import '@formatjs/intl-pluralrules/locale-data/pl.js';
