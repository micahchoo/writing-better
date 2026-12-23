// What a paragraph shows by itself of the problems in the Cards: words that a
// Card names ("very", "it is important to note"), and what can be counted, such
// as sentence lengths or line ends. A reader's claim says what is wrong; this
// says where the page agrees. No import from "obsidian".

/** The paragraph, taken apart once for all tests. */
interface Page {
  /** The words the narrator says: the text without what stands between quotation marks. */
  told: string;
  /** What stands between quotation marks. */
  spoken: string[];
  /** Sentences of `told` as they are written. */
  raw: string[];
  /** The same sentences, each as its words in lower case. */
  sentences: string[][];
  /** The lines of a poem; empty for prose. */
  lines: string[];
  all: string;
}

const wordsOf = (s: string) => s.toLowerCase().match(/[\p{L}\p{M}\d]+(?:'[\p{L}\p{M}]+)*/gu) ?? [];
/** `re` must be global. */
const count = (s: string, re: RegExp) => s.match(re)?.length ?? 0;
/** 0 below `from`, 1 at `full` and above. */
const ramp = (n: number, from: number, full: number) => (n < from ? 0 : Math.min(1, (n - from + 1) / (full - from + 1)));
const anyOf = (words: string) => new RegExp(`\\b(?:${words})\\b`, 'gi');

function read(text: string): Page {
  const all = text.replace(/[’‘]/g, "'").replace(/[“”«»]/g, '"');
  const spoken = Array.from(all.matchAll(/"([^"]+)"/g), (m) => m[1] ?? '');
  const lines = all.split('\n').map((l) => l.trim()).filter(Boolean);
  const isList = lines.every((l) => /^(?:[-*+]|\d+[.)])\s/.test(l));
  const isVerse = lines.length >= 4 && !isList && !spoken.length && wordsOf(all).length / lines.length <= 11;
  const told = all.replace(/"[^"]*"/g, ' " ');
  const raw = told.split(/(?<=[.!?])["')\s]+|\n+/).map((s) => s.trim()).filter((s) => /\p{L}/u.test(s));
  return { told, spoken, raw, sentences: raw.map(wordsOf), lines: isVerse ? lines : [], all };
}

const LIGHT_END = /\b(?:the|a|an|of|and|or|to|in|on|at|with|for|from|by|that|was|is|were|but|as|his|her|my|its)$/i;
const LIGHT_START = /^(?:it|the|of|and|a|to|in|that|is|was|or|but|for)\b/i;
const FEELING = 'sad|angry|afraid|scared|terrified|frightened|happy|unhappy|lonely|jealous|ashamed|embarrassed|disappointed|nervous|anxious|furious|excited|devastated|heartbroken|miserable|proud|guilty|overjoyed|worried|upset|sadness|anger|fear|grief|joy|loneliness|shame|happiness|despair|sorrow|rage|panic|dread';
const TRAIT = 'kind|generous|honest|brave|proud|stubborn|clever|careful|patient|selfish|loyal|cruel|gentle|ambitious|shy|humble|arrogant|wise|intelligent|hard-?working|strong-willed|cheerful|good-natured|greedy|lazy|modest|warm-hearted|impatient|determined|practical|private|difficult|charming|reliable|talented';
const ABSTRACT = 'sorrow|grief|despair|hope|silence|love|loneliness|doubt|memory|memories|time|fear|peace|regret|longing|desire|forgiveness|joy|truth|darkness|loss|freedom|sadness|uncertainty|guilt|solitude|anger|dreams|eternity|possibility';
const BODY = 'tears?|cried|crying|sobb\\w+|trembl\\w+|shook|shaking|clench\\w+|slammed|blush\\w+|wept|fists?|stomach|throat|heart|sweat\\w*|smil\\w+|laughed';
const MIND = 'thought|wondered|knew|remembered|believed|hoped|felt|decided|realized|realised|feared|wished|regretted|envied|hated|wanted';
const DANGER = 'fire|gun|knife|crash\\w*|storm|drown\\w*|explo\\w+|attack\\w*|chas\\w+|flood\\w*|blood|screamed|lorry|truck|brakes?|ran|leapt|swerv\\w+|shouted|falling|fell|grabbed|trapped|danger\\w*';
const TURN = 'died|dead|married|divorce\\w*|left (?:him|her|me|us)|proposed|confessed|killed|pregnant|fired|custody|arrested|cancer|diagnos\\w+|funeral|born|broke up|told (?:him|her|them|me) (?:everything|the truth)|decided to|never (?:saw|spoke|came back)';
const KIN = 'grand(?:father|mother)|father|mother|uncle|aunt|brother|sister';
const COMMON = new Set('about after again against because before being could every first from have having into just like made make many more most much only other over said same should some such than that their them then there these they thing this those through under very were what when where which while will with would your'.split(' '));

const stemOf = (w: string) => w.replace(/(?:ing|ed|es|s|ly)$/, '');
const content = (words: string[]) => new Set(words.filter((w) => w.length > 3 && !COMMON.has(w)).map(stemOf));
/** Which part of the smaller set is in the other. */
function shared(a: Set<string>, b: Set<string>): number {
  const small = Math.min(a.size, b.size);
  return small < 2 ? 0 : [...a].filter((x) => b.has(x)).length / small;
}
function longestRun(flags: boolean[]): number {
  let best = 0;
  let now = 0;
  for (const f of flags) {
    now = f ? now + 1 : 0;
    best = Math.max(best, now);
  }
  return best;
}
function mostRepeated(words: string[]): number {
  const seen = new Map<string, number>();
  for (const w of words) seen.set(w, (seen.get(w) ?? 0) + 1);
  return Math.max(0, ...seen.values());
}

/** By Card id: 0 to 1, how much the page shows that Card's problem. */
type Signals = Record<string, number>;

function ofVerse({ lines, all }: Page): Signals {
  const ends = lines.slice(0, -1).filter((l) => LIGHT_END.test(l)).length;
  const starts = lines.slice(1).filter((l) => LIGHT_START.test(l)).length;
  const stops = longestRun(lines.map((l) => /[.,;:!?]$/.test(l)));
  const sound = lines.map((l) => wordsOf(l).at(-1)?.slice(-2) ?? '');
  const rhymes = sound.filter((s, i) => s !== '' && (s === sound[i + 1] || s === sound[i + 2])).length;
  const feeling = (s: string) => ramp(count(s, anyOf(`${FEELING}|${ABSTRACT}`)), 1, 2);
  return {
    'lineation.weak-line-end': ramp(ends, 1, 3),
    'lineation.break-splits-phrase': 0.4 + 0.4 * ramp(ends, 1, 3),
    'lineation.light-word-lifted': (ends > 1 ? 0.55 : 0.8) * ramp(starts, 2, 4),
    'lineation.every-line-stops': ramp(stops, 3, 5),
    'lineation.breaks-follow-syntax': stops < 4 && !ends ? 0.8 : 0.3,
    'lineation.chopped-prose': rhymes || ends ? 0.6 : 0.8,
    'lineation.rhyme-inversion': (/\b(?:did|doth|does|do)\b/i.test(all) ? 1 : 0.7) * ramp(rhymes, 2, 3),
    'redundancy.poem-explains-ending': 0.3 + 0.7 * feeling(lines.slice(-2).join(' ')),
    'specificity.poem-statement': 0.2 + 0.7 * feeling(lines.join(' ')),
  };
}

function ofSpeech({ spoken, told }: Page): Signals {
  const said = spoken.join(' ');
  const lines = spoken.length;
  const lengths = spoken.map((s) => wordsOf(s).length);
  const longest = Math.max(...lengths);
  const outside = wordsOf(told).length;
  /** The part of the paragraph that is not speech. */
  const bare = outside / (outside + lengths.reduce((a, b) => a + b, 0) || 1);
  const tags = count(told, anyOf('hissed|growled|barked|exclaimed|retorted|snapped|sneered|smirked|sighed|chortled|snarled|gasped|bellowed|muttered|quipped|roared|shrieked|laughed|grinned|smiled|demanded|declared|cried|whimpered|spat|purred|chuckled|groaned|intoned|blurted'))
    + count(told, /\b(?:said|asked|replied|answered|whispered|shouted)\s+\w+ly\b|"\s+\w+\s+\w+\s+\w+ly\b/gi);
  const contractions = count(said, /\b\w+'(?:s|t|re|ve|ll|d|m)\b/gi);
  const formal = count(said, /\b(?:I am|do not|cannot|will not|it is|you are|I have|did not|shall|I would|that is)\b/gi);
  const agree = count(said, anyOf("yes|good idea|I agree|of course|sure|great|me too|sounds good|exactly|absolutely|perfect|you're right|so do I|lovely"));
  const isTalk = lines >= 4;
  return {
    'dialogue.fancy-tags': ramp(tags, 2, 4),
    'dialogue.dialect-stereotype': ramp(count(said, /\b\w+in'(?!\w)|(?:^|\s)'\w+|\b(?:ain't|ye|yer|dinnae|wee|ze|zis|zat|dat|dem|dis|gonna|innit|aye|och|o')(?=[\s,.!?])/gi), 2, 5),
    'dialogue.as-you-know': ramp(count(said, /\bas you (?:know|remember|recall|are aware)|\byou(?:'ll)? (?:know|remember) (?:that|how|when|our)|\bever since|\bour (?:father|mother|brother|sister|son|daughter|parents)|\bsince (?:we|you|our)|\b(?:years|months) ago\b/gi), 1, 2),
    'dialogue.exposition-dump': 0.7 * ramp(count(said, /\b(?:1[5-9]|20)\d\d\b|\bfounded|\bborn in|\bcentury|\bwhen I was|\b(?:years|months) ago|\boriginally|\bhistory/gi), 1, 3) + 0.3 * ramp(longest, 35, 60),
    'dialogue.speechifying': (outside < 45 ? 1 : 0.6) * ramp(longest, 45, 70),
    'dialogue.quote-block': (lines <= 2 ? 1 : 0.3) * ramp(longest, 45, 70),
    'dialogue.stilted': formal > contractions ? ramp(formal, 2, 5) : 0,
    'dialogue.idle-line': ramp(count(said, anyOf("hello|hi|hey|how are you|fine|not bad|good morning|good evening|nice weather|lovely day|thanks|thank you|see you|bye|goodbye|and you|can't complain|how was")), 2, 5),
    'dialogue.no-friction': 0.8 * ramp(agree, 2, 4),
    'stakes.no-clash': 0.4 * ramp(agree, 2, 4),
    'dialogue.too-direct': ramp(count(said, /\bI(?: am|'m| feel| felt)(?: so| very| really)? (?:angry|sad|hurt|afraid|jealous|lonely|scared|upset|sorry|ashamed|unhappy|disappointed|worried)|\bI (?:want|need) you to|\bbecause you|\bI love you|\bI feel|\byou make me|\bI resent|\bmy feelings/gi), 1, 3),
    'dialogue.mouthpiece': ramp(count(said, /\b(?:is|are) what (?:really )?matters?|\bthe (?:real|important|true) \w+ (?:is|in)|\bwe must (?:all|never)|\b(?:life|love|money|freedom|family|friendship|forgiveness|happiness) (?:is|isn't|can|can't|cannot)|\bteaches us|\bin the end\b|\bthat's what \w+ is about/gi), 1, 2),
    'dialogue.voices-in-void': isTalk ? Math.max(0, 1 - bare * 2.5) : 0,
    'orientation.unclear-speaker': isTalk ? Math.max(0, 1 - count(told, anyOf('said|asked|says|replied|\\w+ed')) / (lines * 0.5)) : 0,
    'dialogue.same-voice': isTalk ? 0.4 : 0.1,
    'dialogue.outside-idiom': 0.4 * ramp(wordsOf(said).filter((w) => w.length >= 11).length, 1, 3),
    'character.one-channel': isTalk && bare < 0.25 ? 0.4 : 0,
    'stakes.scene-no-want': isTalk ? 0.2 : 0,
  };
}

function ofSentences({ sentences, raw, told }: Page): Signals {
  const n = sentences.length;
  if (!n) return {};
  const lengths = sentences.map((s) => s.length);
  const mean = lengths.reduce((a, b) => a + b, 0) / n;
  const spread = Math.sqrt(lengths.reduce((a, b) => a + (b - mean) ** 2, 0) / n) / mean;
  const longest = Math.max(...lengths);
  const shortRun = longestRun(lengths.map((l) => l <= 9));
  const openers = sentences.map((s) => s[0] ?? '');
  const sameOpener = mostRepeated(openers);
  const sets = sentences.map(content);
  const none = new Set<string>();
  const next = sets.slice(1).map((s, i) => shared(s, sets[i] ?? none));
  /** Sentences that take up nothing from the one before them. */
  const loose = next.filter((v, i) => !v && !/^(?:it|they|he|she|this|that|these|those|so|but|then|and|we|i|his|her|their|its|there)$/.test(openers[i + 1] ?? '')).length;
  const half = Math.ceil(n / 2);
  const joined = (part: Set<string>[]) => new Set(part.flatMap((s) => [...s]));
  const close = shared(sets[0] ?? none, sets.at(-1) ?? none);
  const words = sentences.flat();
  const alliteration = longestRun(words.map((w, i) => i > 0 && w[0] === words[i - 1]?.[0] && !/^[atiwo]/.test(w)));
  const ands = Math.max(...sentences.map((s) => s.filter((w) => w === 'and').length));
  const long = raw[lengths.indexOf(longest)] ?? '';
  const many = n >= 4;
  const apart = many ? Math.max(0, (loose / (n - 1) - 0.5) * 2) : 0;
  return {
    'clarity.long-sentence-lost': ramp(longest, 38, 60),
    'clarity.subject-verb-gap': longest >= 22 && /^[^,.]{3,60}, (?:which|who|whose|where|that|an?|the|having|after|despite|in|with)\b[^.]{50,}, \w+/.test(long) ? 0.8 : 0,
    'clarity.dangling-modifier': Math.min(1, 0.8 * raw.filter((s) => /^(?:(?:After |While |When |Before |Upon )?\w+ing|Once \w+ed|\w+ed)\b[^,.]{2,70}, (?:the|its|an?|my|his|her|their|our|there|it)\b/.test(s) && !/^(?:During|Nothing|Something|Everything|Morning|Evening|According|Following)/.test(s)).length),
    'clarity.comma-changes-meaning': Math.min(1, 0.4 * raw.filter((s) => /^(?:While|If|When|After|Before|As|Because|Since|Although) [^,]{12,}$/.test(s)).length),
    'economy.cut-to-half': 0.5 * ramp(mean, 24, 36),
    'economy.one-idea-chain': ramp(shortRun, 4, 6),
    'rhythm.monotony': Math.max(many && spread < 0.32 ? Math.min(1, (0.42 - spread) / 0.2) : 0, 0.6 * ramp(shortRun, 5, 8)),
    'rhythm.opener-rut': many ? (sameOpener / n > 0.5 ? 1 : 0.5) * ramp(sameOpener, 4, 6) : 0,
    'rhythm.length-against-content': 0.7 * ramp(shortRun, 4, 6) * ramp(count(told, anyOf(`${FEELING}|${BODY}`)), 1, 3),
    'rhythm.pace-mismatch': ramp(count(told, anyOf(DANGER)), 1, 3) * ramp(mean, 22, 34),
    'rhythm.chopped-connection': Math.max(ramp(ands, 4, 6), 0.3 * ramp(shortRun, 4, 7)),
    'rhythm.obvious-chime': ramp(alliteration, 2, 4),
    'rhythm.read-aloud': 0.5 * ramp(alliteration, 2, 4) + 0.3 * ramp(longest, 35, 50),
    'rhythm.stress-position': ramp(raw.filter((s) => /\b(?:it|at the time|as well|too|though|then|in a way|of course|or so|at least|somehow|that (?:day|night|morning|year)|for (?:some|a) \w+|really|anyway|to me|for me|I think|I suppose|by the way|around)[.!?]$/i.test(s)).length, 1, 3),
    'redundancy.restating-close': n >= 3 && close >= 0.34 ? Math.min(1, close * 1.4) : 0,
    'redundancy.said-twice': 0.7 * Math.max(0, ...next.filter((v) => v >= 0.5)),
    'redundancy.echo-word': ramp(mostRepeated(words.filter((w) => w.length > 4 && !COMMON.has(w)).map(stemOf)), 3, 5),
    'orientation.sentence-link-broken': 0.8 * apart,
    'orientation.no-recurring-subject': 0.6 * apart,
    'purpose.two-points': many && shared(joined(sets.slice(0, half)), joined(sets.slice(half))) < 0.08 ? 0.3 : 0,
  };
}

/** Words that a Card names, or that writers use when they make its fault. The numbers: how many before it shows, and how many show it fully. */
const LEXICON: readonly (readonly [card: string, words: RegExp, from: number, full: number])[] = [
  ['economy.intensifier', anyOf('very|really|extremely|quite|incredibly|truly|absolutely|totally|completely|so much|utterly|deeply|highly|amazingly'), 2, 4],
  ['economy.tic-word', anyOf('just|actually|basically|really|simply|literally|honestly|kind of'), 2, 4],
  ['economy.filter-verb', /\b(?:I|[Hh]e|[Ss]he|[Ww]e|[Tt]hey|\p{Lu}\p{L}+) (?:could |can )?(?:saw|see|heard|hear|noticed?|felt|feel|watched|smelled|realized|realised|sensed|observed|sees|hears|feels|notices)\b/gu, 2, 4],
  ['economy.empty-structure', /(?:^|[.!?]\s+)(?:There (?:is|are|was|were|has|have|had)|It (?:is|was|has|seems))\b|\b(?:began|started) to\b|\bis an? (?:interesting|important) one\b/g, 2, 4],
  ['economy.not-un', /\b(?:not|never) (?:\w+ )?(?:un|in|im|dis|il|ir)\p{L}{4,}|\bnot without\b|\bnot \w*less\b/giu, 1, 2],
  ['economy.passive-hides-doer', /\b(?:was|were|been|be|is|are|being) (?:\w+ly )?(?:\w{3,}ed|made|taken|given|lost|found|sent|told|done|seen|broken|written|known|held|put|left|chosen)\b(?! by\b)/gi, 2, 5],
  ['economy.hidden-verb', /\b(?:made?|makes|making|undertook|undertake|conduct\w*|carry out|carried out|carrying out|g[ai]ve|giving|given|reach\w*|perform\w*|provid\w+|had|have|there was|took|take)\b(?: \w+){0,3} \w+(?:tion|sion|ment|ance|ence|ysis|iew|val)\b|\bthe \w+(?:tion|sion|ment|ance) of\b/gi, 2, 4],
  ['economy.redundant-modifier', /\b\w+ly\b|\b(?:final outcome|tiny little|end result|past memories|added bonus|free gift|very unique)\b/gi, 3, 6],
  ['economy.spelled-out-connection', anyOf('which meant that|because of this|this (?:showed|meant|shows|means|was because)|showing that|meaning that|as if to say|which is why|this is how|it was clear|in order to show|symboli[sz]\\w+|represent\\w*'), 1, 2],
  ['economy.stand-in-word', anyOf('somehow|suddenly|for some reason|something|I remember|all of a sudden|someone|in some way'), 1, 3],
  ['economy.throat-clearing', /\b(?:it is (?:important|worth|interesting) (?:to|noting)|it should (?:also )?be (?:noted|mentioned|said)|needless to say|it goes without saying|in my (?:humble |personal )?opinion|I (?:would like|want) to (?:say|point out|start|begin)|what I (?:would like|want|mean)|as a matter of fact|the fact (?:is|of the matter)|for what it's worth|to be honest|when it comes to|at the end of the day|I (?:just )?think that|first of all)\b/gi, 1, 3],
  ['character.emotion-named', new RegExp(`\\b(?:was|were|felt|feel|am|is|feeling|became|got|of|a|an|my|his|her)(?: \\w+){0,2} (?:${FEELING})\\b`, 'gi'), 1, 3],
  ['character.trait-told', new RegExp(`\\b(?:was|is|were|been|are|being)(?: \\w+){0,4} (?:${TRAIT})\\b|\\b(?:kind|sort) of (?:man|woman|person) who|\\bhad always been\\b|\\b(?:a|an|most|very) (?:${TRAIT}) (?:man|woman|person|boy|girl|one)`, 'gi'), 1, 3],
  ['character.generic-description', anyOf('tall|handsome|beautiful|pretty|blue eyes|green eyes|brown eyes|dark hair|long hair|blonde?|brown hair|broad shoulders|slim|slender|strong jaw|high cheekbones|warm smile|attractive|muscular|average height|medium height'), 2, 4],
  ['character.description-all-at-once', anyOf('hair|eyes|nose|face|chin|lips|wore|wearing|shirt|jacket|dress|trousers|shoes|boots|coat|beard|skin|hands|tall|scar|glasses|hat'), 4, 8],
  ['character.motive-spelled-out', /\b(?:he|she|they)\b[^.]{0,40}\b(?:because (?:he|she|they)|really wanted|secretly|in order to|the real reason|was trying to|hoping (?:that|to)|so that (?:he|she))\b|\bthe truth was\b/gi, 1, 2],
  ['character.cartoon', anyOf('evil|villain\\w*|cackl\\w+|never once|always|hated everyone|every single|sneer\\w*|cruelly|perfect|not a single|nobody ever|worst|most \\w+ (?:man|woman) (?:alive|in the world)'), 2, 4],
  ['character.change-without-cause', anyOf('suddenly|from that (?:day|moment)|all at once|for no reason|without warning|abruptly|changed (?:his|her) mind|a (?:different|new) (?:man|woman|person)|never again'), 1, 2],
  ['mode.blow-by-blow', anyOf('stood|walked|turned|opened|closed|picked|put|reached|took|lifted|sat|stepped|pulled|pushed|placed|pressed|swung|punched|kicked|ducked|grabbed|raised|lowered|bent|moved'), 5, 9],
  ['mode.over-scened', anyOf('kettle|breakfast|coffee|tea|parked|car|bus|walked|drove|arrived|keys|door|counter|queue|ordered|menu|shopping|bag|shower|lift|elevator|corridor|locked'), 4, 7],
  ['order.slow-entry', anyOf('woke|alarm|brushed|shower\\w*|dressed|breakfast|coffee|packed|drove|the weather|toast|teeth|parked|train|suitcase|got up|yawned'), 2, 5],
  ['mode.repeated-as-scene', anyOf('every (?:day|morning|night|week|summer|sunday|evening|time|year)|always|used to|again|each (?:day|morning|night|summer|time|year)|as usual|would'), 2, 4],
  ['specificity.cliche', anyOf("like a rock|cold as ice|time stood still|heart (?:was )?(?:pounding|skipped|sank|raced|racing|broke)|butterflies|roller-?coaster|light at the end|crystal clear|dead of night|white as a (?:sheet|ghost)|avalanche|tip of the iceberg|at the end of the day|needle in a haystack|blood ran cold|calm before the storm|sparkling eyes|breath away|bright as|busy as a bee|quiet as a mouse|think outside|the rest is history|every fibre|sea of faces|deafening silence|tears streamed|pin drop|weight of the world|like a (?:baby|dream|glove|log|knife|ton of bricks|blanket)|once in a lifetime|raining cats|heart of gold|last straw|fish out of water|strong as an ox|broken heart|more than life itself"), 1, 2],
  ['specificity.abstraction-glued', new RegExp(`\\b\\w+ of (?:\\w+ )?(?:${ABSTRACT})\\b`, 'gi'), 1, 3],
  ['specificity.fact-not-sensation', /\b(?:it|the (?:room|air|house|street|weather|place|night|day|city|water|atmosphere|kitchen|hall|forest)) (?:was|were|is|felt) (?:\w+ )?(?:raining|cold|hot|warm|tense|noisy|quiet|dark|snowing|windy|crowded|busy|wet|silent|loud|dirty|beautiful|peaceful|empty|old|scary|uncomfortable|smelly|stormy|sunny)\b/gi, 1, 3],
  ['specificity.approximate-word', anyOf('nice|things?|stuff|kind of|sort of|interesting|a lot|regular|some|certain|various|good|bad|great|normal|different|special|whatever|somewhat|unusual|strange'), 2, 5],
  ['specificity.showy-sentence', /\blike (?:an?|the|some)\b|\bas (?:if|though)\b|\bas \w+ as\b|\b(?:cathedral|symphony|tapestry|velvet|crystalline|gossamer|diaphanous|orchestra|ballet|cosmic|labyrinth\w*|molten|iridescent)\b/gi, 2, 4],
  ['redundancy.double-image', /\blike (?:an?|the|some|\w+)\b|\bas (?:if|though)\b|\bas \w+ as\b/gi, 2, 3],
  ['specificity.image-misfit', /\blike (?:an?|the)\b|\b(?:ship|anchor|sails?|bridge|engine|roots?|seeds?|rails?|wave|storm|fire|flames?|ladder|foundation|mountain|river|wheel|road|door|puzzle|garden|machine|battle|flood|harvest|compass|fuel)\b/gi, 3, 6],
  ['specificity.idle-detail', anyOf('there was also|also|a pen|a calendar|on the (?:wall|table|shelf)|the colou?r of|bought at|made in|a poster|a stapler|beige'), 2, 4],
  ['specificity.symbol-heavy', anyOf('raven|crow|dead bird|dove|clock|stopped|mirror|cross|rose|wither\\w*|wilt\\w*|cage|candle|storm|ashes|crack\\w*|broken|shadow|snake|skull|butterfly|red|black'), 3, 6],
  ['support.strawman', /\b(?:many|some|most|a lot of|certain) (?:people |critics |experts |writers |of them |folks )?(?:will |would |may |might |still |even |also |always )?(?:say|claim|argue|think|believe|insist|tell)\b|\bcritics\b|\bthere are those who|\bso-called\b|\bpeople (?:say|think|claim|will tell)|\bthey say\b/gi, 1, 3],
  ['support.overclaim', anyOf('always|never|every|everyone|everybody|nobody|no one|all|proves?|proven|none|nothing|the only|the best|the greatest|guarantee\\w*|without exception|entire|undoubtedly|single-handedly'), 2, 4],
  ['support.no-counterargument', anyOf('always|should|must|obviously|clearly|simply|no reason|only way|everyone|ought to|it is time|need to|ban|undeniabl\\w+|of course'), 2, 4],
  ['support.claim-unsupported', anyOf('is|are|should|must|better|worse|important|essential|harm\\w*|benefit\\w*|society|people|cause\\w*|more than ever|the most'), 5, 9],
  ['support.hedged-claim', anyOf("perhaps|maybe|might|possibly|could|somewhat|seems?|may|arguably|in some (?:ways?|sense)|to some extent|I(?:'m| am) not sure|probably|sort of|kind of|I suppose|I guess|tends?|likely|appears?"), 3, 6],
  ['support.undefined-term', anyOf('real|natural|authentic|freedom|democracy|quality|success\\w*|true|normal|justice|progress|art|beauty|creativity|traditional|values|happiness|genuine|proper|nature'), 2, 4],
  ['support.unearned-emotion', /!|\b(?:tears|heart|wept|sobb\w+|beautiful|forever|precious|miracle|soul|heartbreaking|incredible|amazing|overwhelm\w*|breathtaking|angel|blessed|never forget|unbearabl\w+)\b/gi, 2, 5],
  ['support.verdict-imposed', anyOf('wonderful|terrible|awful|disgrace\\w*|hero\\w*|monster|cruel|selfish|heroic|shameful|remarkable|extraordinary|appalling|disgusting|unforgivable|saint|horrible|tragic|inspiring|the kind of|great man|great woman|a good man|coward\\w*|disrespectful|rude'), 1, 3],
  ['support.abstraction-before-concrete', /^\W*(?:Life|Love|Time|Freedom|Memory|Grief|Happiness|Death|Beauty|Truth|Loss|Home|Family|Friendship|Hope|Trust|Forgiveness|Change|Fear|Humans?|We (?:are )?all|All of us|Every(?:one| \w+)) \w+|\b(?:human (?:nature|condition|spirit|heart)|the nature of|essence of|meaning of)\b/g, 1, 2],
  ['redundancy.announcing', /\bin this (?:essay|post|article|section|paper|chapter|piece|report|note)\b|\bthis (?:essay|post|article|section|paper|chapter|report) (?:will|discusses|looks|examines|explores|is about|describes|covers)\b|\bI (?:will|am going to|'ll|shall|want to) (?:\w+ )?(?:discuss|describe|explain|look at|talk about|explore|show|argue|examine|compare|cover|outline|begin|start)\b/gi, 1, 2],
  ['redundancy.two-channels', new RegExp(`\\b(?:${BODY})\\b[^.]*\\.?[^.]*\\b(?:${FEELING})\\b|\\b(?:${FEELING})\\b[^.]*\\.?[^.]*\\b(?:${BODY})\\b`, 'gi'), 1, 1],
  ['voice.institutional-tone', anyOf('utili[sz]\\w+|in accordance|pursuant|with regards? to|in respect of|stakeholders?|facilitat\\w+|hereby|prior to|commenc\\w+|personnel|residents|are advised|are (?:requested|required)|implement\\w+|in the event (?:that|of)|undertak\\w+|endeavou?r\\w*|aforementioned|shall|procedures?|framework|ensur\\w+|relevant|appropriate|regarding|optimi[sz]\\w+'), 2, 4],
  ['voice.mirror-cliche', /\b(?:mirror|my (?:own )?reflection)\b/gi, 1, 1],
  ['voice.older-narrator-intrudes', /\blittle did (?:I|we)|\b(?:I|we) (?:would|did not|didn't) (?:later|yet|only|know then)|\b(?:years|much) later|\blooking back|\bI (?:now )?know now|\bnow I (?:know|see|understand|reali[sz]e)|\bin hindsight|\bI did not know (?:then|yet)|\bif I had known|\bas an adult/gi, 1, 2],
  ['voice.author-intrudes', /\breader\b|\bI must (?:say|add|confess)|\bas (?:the author|I write)|\bin my opinion|\bit must be said|\bif you ask me|\bpeople (?:today|nowadays|like (?:him|her|this))|\bshould be ashamed|\(\s*(?:and|which|as|I)\b/gi, 1, 2],
  ['voice.past-perfect-missing', /\bhad \w+/gi, 4, 7],
  ['voice.narrator-self-serving', /\bI (?:was|am|have|had) (?:always|the only|never|right|already|better|too)\b|\bI (?:alone|knew better|did everything|forgave|saved)\b|\bonly (?:I|one who)\b|\bproud of myself|\bnot my fault|\bnobody (?:else )?(?:understood|appreciated|thanked)|\bthank(?:ed)? me|\badmired me|\bmy (?:talent|generosity|patience|wisdom|courage)/gi, 1, 3],
  ['voice.they-i-blur', anyOf('argues?|claims?|writes?|according to|suggests?|believes?|the author|the book|holds|contends?|maintains?|scholars|says'), 1, 3],
  ['order.withheld-fact', /\bwhat (?:had )?(?:happened|came|he did|she did|I did|would (?:happen|come))\b|\bthe (?:incident|accident|diagnosis|secret|thing|events?)\b|\bI (?:will not|won't|can't|cannot|would rather not) (?:say|talk|go|write|explain|name)|\bnever (?:speak|talk|mention|spoke|talked)|\bthat (?:day|night|summer|year)\b|\bbefore (?:it|everything|all that)\b/gi, 1, 3],
  ['order.then-not-because', anyOf('by chance|luckily|just then|happened to|coincidence|as luck|fortunately|out of nowhere|at that (?:very )?moment|lucky|miraculously|then|as it happened|turned out'), 1, 3],
  ['stakes.relief-too-soon', anyOf('luckily|fortunately|but then|soon|within (?:minutes|seconds|an hour)|right away|immediately|thankfully|it was only|just a|no harm|safe|relie\\w+|in the end|fixed|a moment later|at once'), 1, 3],
  ['order.plateau', anyOf('also|another|in addition|furthermore|moreover|second(?:ly)?|third(?:ly)?|finally|besides|next|as well|too|first(?:ly)?'), 3, 5],
  ['purpose.reflection-idle', /\btime heals|\beverything happens for a reason|\blife (?:is|goes|has|can|teaches)|\bprecious|\bappreciate|\byou never know|\bwe (?:should|must|all)\b|\bin life|\bmoments?\b|\bit makes you think|\bjourney|\bcherish|\bthat's life/gi, 1, 3],
  ['purpose.no-so-what', /\b\d[\d.,:]*\b|\bper ?cent\b|%/g, 2, 5],
  ['purpose.expository-lump', /\b(?:1\d|20)\d\d\b|\bfounded|\bcentur(?:y|ies)|\bpopulation|\bking(?:dom)?|\bempire|\bwar\b|\btreaty|\bborder|\binhabitants|\bcouncil|\bruled?\b|\bhistory/gi, 3, 6],
  ['presence.no-reflection', anyOf('then|after that|next|later|the following (?:day|week|year)|afterwards|in \\d{4}|the next (?:day|week|year|month)|that (?:autumn|summer|winter|spring)|moved to'), 3, 5],
  ['specificity.flat-summary', anyOf('many|various|several|usually|often|years|activities|events|life|time|generally|different|things|enjoyed|spent|a lot|good|busy|places|people|always'), 3, 7],
  ['clarity.usage-slip', /\b(?:could of|should of|would of|between you and I|irregardless|less people|alot|their is|for all intensive|myself and|him and I|supposably|your welcome|its an?|whom (?:is|was)|loose (?:my|the|your)|amount of people|more better|[Mm]e and \w+)\b/g, 1, 1],
  ['clarity.works-only-aloud', /\.\.\.|…|\b(?:you know|I mean|like,|kind of|sort of|or whatever|and stuff|so yeah)/gi, 2, 4],
];

/** What the last sentence, or the first, says of how the paragraph is built. */
const LAST: readonly (readonly [card: string, words: RegExp, value: number])[] = [
  ['order.point-last', /\b(?:all (?:of )?(?:this|these|that)|this is why|which is why|therefore|in short|so|the point|thus|together|in other words|explains?|means that)\b/i, 0.7],
  ['purpose.neat-bow', /\b(?:learn(?:ed|t)|lesson|finally|at last|happily|at peace|everything (?:was|had)|taught me|forgave|from (?:that|then)|reali[sz]ed that|never again)\b/i, 0.8],
  ['purpose.ending-fizzles', /\b(?:goes on|who knows|time will tell|and so|anyway|one day|as they say|somehow|all in all|overall|still|in the end)\b/i, 0.6],
  ['redundancy.summary-restates-scene', /\b(?:it was (?:clear|obvious|plain)|clearly|obviously|that (?:was|is) (?:when|how|why)|showed|they were (?:finally|both|friends)|had (?:finally )?forgiven|knew (?:then )?that|the (?:truth|fact) (?:is|was)|it (?:meant|showed))\b/i, 0.9],
];
const FIRST: typeof LAST = [
  ['order.outcome-first', /\bwould (?:\w+ )?(?:die|win|lose|never|fail|survive|end)|\bin the end\b|\bwe (?:won|lost)\b|\bsurvived\b|\bdid not (?:make it|survive|work)|\bthe (?:last|day) (?:time|I|he|she|we)\b/i, 0.8],
  ['order.answer-first', /\b(?:the (?:answer|solution|best way|trick|key)|should|conclusion|was right|must)\b/i, 0.6],
];

function ofWords({ told, all, spoken, raw, sentences, lines }: Page): Signals {
  const out: Signals = Object.fromEntries(LEXICON.map(([card, re, from, full]) => [card, ramp(count(told, re), from, full)]));
  const n = raw.length;
  const start = raw[0] ?? '';
  const end = n >= 3 ? raw.at(-1) ?? '' : '';
  for (const [card, re, value] of LAST) out[card] = re.test(end) ? value : 0;
  for (const [card, re, value] of FIRST) out[card] = re.test(start) ? value : 0;

  // Every paragraph has some. It shows when they are one word in eight.
  const weak = count(told, anyOf('was|were|had|went|got|came|been|is|are'));
  out['economy.weak-verb'] = weak < 4 ? 0 : Math.min(1, Math.max(0, (weak / sentences.flat().length - 0.07) / 0.06));

  const sight = count(told, anyOf('red|blue|green|white|black|yellow|grey|gray|silver|gold\\w*|pink|orange|purple|brown|bright|shone|shine\\w*|gleam\\w*|glitter\\w*|glow\\w*|light|dark|colou?rs?|looked|shadows?|shapes?|sparkl\\w+|pale'));
  const other = count(told, anyOf('smell\\w*|scent|stank|sound\\w*|heard|hear|noise|loud|quiet|silen\\w+|warm|cold|hot|rough|smooth|taste\\w*|salt|bitter|sweet|damp|wet|creak\\w*|hum\\w*|rustl\\w*|whisper\\w*|soft|sticky|wind|music|rang|echo\\w*|touch\\w*'));
  out['specificity.sight-only'] = other > 1 ? 0 : (other ? 0.6 : 1) * ramp(sight, 3, 6);

  // Names, by their capital letter inside a sentence.
  const names = new Set(Array.from(told.matchAll(/(?<=[\p{Ll},;] )\p{Lu}\p{Ll}{2,}/gu), (m) => m[0]).filter((w) => !/day$|^(?:January|February|March|April|May|June|July|August|September|October|November|December|English|French|God)$/.test(w)));
  out['orientation.opening-unoriented'] = 0.8 * ramp(names.size, 3, 5);
  out['orientation.ground-the-strange'] = 0.7 * ramp(names.size, 3, 5) + 0.3 * ramp(count(told, anyOf('magic|spell|sorcer\\w+|realm|portal|dragon|moons|\\w+-(?:stone|born|keeper|blade)|guild|prophecy')), 1, 3);
  out['order.lead-overstuffed'] = ramp(count(start, /(?<=[\p{Ll},] )\p{Lu}\p{Ll}+|\d+/gu), 3, 6) * ramp(sentences[0]?.length ?? 0, 24, 36);

  const i = count(told, /\b(?:I|me|my)\b/g);
  const we = i > 0 || /\b(?:we|us|our)\b/i.test(told);
  const you = count(told, /\byou(?:r|rself)?\b/gi);
  const third = count(told, /\b(?:she|he)\b/gi);
  const one = /\bone (?:has|is|must|can|should|does|feels|learns|never)\b/i.test(told);

  /** Whose thoughts we are told. */
  const minds = new Set(Array.from(told.matchAll(new RegExp(`\\b(\\p{Lu}\\p{Ll}+|he|she|I)(?: had| also| still| never| always| secretly)? (?:${MIND})\\b`, 'gu')), (m) => (m[1] ?? '').toLowerCase()));
  const others = [...minds].filter((m) => m !== 'i').length;
  out['voice.pov-slip'] = i ? 0 : ramp(minds.size, 2, 3);
  out['voice.memoir-mind-reading'] = i && others ? ramp(others + count(told, new RegExp(`\\b(?:${KIN})\\b[^.]{0,30}\\b(?:${MIND}|was thinking)\\b`, 'gi')), 1, 3) : 0;
  out['voice.person-slip'] = Math.max(i && (you || one) ? 0.5 + 0.15 * Math.min(2, you) + (one ? 0.2 : 0) : 0, i && third > 1 ? 0.3 : 0);
  out['voice.hostile-you'] = (/\b(?:lazy|stupid|wrong|ignorant|pathetic|don't even|never bother|you people|ashamed|fault|fool\w*|excuses?|admit|pretend|weak|blind|stop)\b/i.test(told) ? 1 : 0.3) * ramp(you, 3, 6);

  const past = count(told, /\b(?:was|were|had|went|came|said|took|stood|sat|ran|told|knew|saw|gave|left|made|got|\w{3,}ed)\b/gi);
  const present = count(told, /\b(?:[Hh]e|[Ss]he|[Ii]t|[Ww]ho|(?:and|but|then)(?= (?:is|has|says|asks|goes|comes|looks|walks|takes|turns|opens|sits|stands|runs|gets|puts|tells|smiles|starts|sees|grabs|pulls)\b)) (?:\w+ly )?(?:is|has|can't|does|goes|\p{Ll}{2,}(?<!s|thi|alway|perhap|toward|afterward|hi|it|her|their|a|wa|ha)s)\b|\b(?:I am|[Ww]e are|[Tt]hey are|I'm|I (?:say|go|see|walk|run|look|turn|get|sit|stand|take|tell|ask|open))\b/gu);
  const fewer = Math.min(past, present);
  out['voice.tense-slip'] = fewer ? Math.min(1, (2.4 * fewer) / Math.max(past, present)) * ramp(fewer, 1, 3) : 0;

  const hurt = /\b(?:died|dead|death|funeral|hospital|cancer|coffin|divorce\w*|ashes|grave|buried|left us|chemo\w*|ambulance|miscarriage|suicide|stroke|widow\w*)\b/i.test(all);
  const joke = /!|\b(?:at least|haha|joke\w*|funny|on the bright side|lucky me|bonus|of all things|classic|refund|great timing)\b/i.test(all);
  out['voice.irony-dodges-feeling'] = hurt && joke ? 0.9 : 0;
  out['voice.tone-mismatch'] = hurt && joke ? 0.6 : 0;
  const isChild = /\b(?:when I was (?:a (?:child|boy|girl|kid)|little|young|three|four|five|six|seven|eight|nine|ten|\d)|I was (?:three|four|five|six|seven|eight|nine|ten|\d) (?:years|and)|(?:Mummy|Mommy|Daddy|Mama|Papa|Mum|Mom|Dad)\b|years old)/.test(told);
  out['voice.adult-view-absent'] = isChild && !/\b(?:now|today|later|looking back)\b/i.test(told) ? 0.7 : 0;
  out['voice.persona-slip'] = isChild ? 0.2 + 0.4 * ramp(sentences.flat().filter((w) => w.length >= 11).length, 1, 2) : 0;

  out['presence.narrator-absent'] = we && past > 3 && !/\bI (?:\w+ )?(?:felt|thought|remember|wanted|stood|saw|ran|knew|cried|held|could)\b/.test(told) ? 0.5 : 0;
  out['mode.speech-summarized'] = spoken.length ? 0 : ramp(count(told, anyOf('told (?:me|him|her|us|them)|explained|talked|argued|discussed|apologi[sz]ed|said (?:that|some|things|he|she|something|goodbye)|described|spoke|confessed|asked (?:me|him|her|if|whether|about)|the conversation')), 1, 3);
  const turn = ramp(count(told, anyOf(TURN)), 1, 2);
  out['mode.key-moment-rushed'] = turn * (n >= 3 ? 0.7 : 0.3);
  out['mode.reported-not-dramatized'] = turn * 0.7;
  out['specificity.no-instance'] = !/\d/.test(told) && !names.size && !i && !third && !spoken.length && !lines.length ? 0.6 : 0;
  out['specificity.overcrowded-description'] = (past < 8 ? 1 : 0.6) * ramp(Math.max(0, ...raw.map((s) => count(s, /,/g))), 5, 9);
  out['specificity.setting-against-mood'] = 0.4 * ramp(count(told, anyOf('sunny|sun|spring|afternoon|weather|pleasant|mild|morning|sky|birds')), 2, 4);
  return out;
}

/** Cards that only a poem can need, and Cards that only speech can need. */
const VERSE_ONLY = /^lineation\.|\.poem-/;
const SPEECH_ONLY = /^dialogue\.|^orientation\.unclear-speaker$/;

/** Common in English, and in few other languages. */
const ENGLISH = new Set('the and to that he she with for his her my they you but were this it from at there when'.split(' '));
/** The words and the measures here are those of English. A text too short to tell counts as English. */
function isEnglish(all: string): boolean {
  const words = wordsOf(all);
  return words.length < 12 || words.filter((w) => ENGLISH.has(w)).length / words.length >= 0.04;
}

/** By Card id: 0 to 1, how much the page shows that Card's problem; -1 for a Card that this page cannot need. */
export function signalsIn(paragraph: string, cards: readonly string[]): number[] {
  const page = read(paragraph);
  const found: Signals = !isEnglish(page.all) ? {} : {
    ...ofWords(page),
    ...ofSentences(page),
    ...(page.lines.length ? ofVerse(page) : {}),
    ...(page.spoken.length ? ofSpeech(page) : {}),
  };
  return cards.map((id) => ((VERSE_ONLY.test(id) && !page.lines.length) || (SPEECH_ONLY.test(id) && !page.spoken.length) ? -1 : found[id] ?? 0));
}
