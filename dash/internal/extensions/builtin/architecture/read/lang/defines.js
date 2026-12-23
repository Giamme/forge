// defines.js: how each language begins what a file is made of: its functions, its classes with their methods, its types
// and its values. Each is told by the line it begins on; how far it goes the lines after it say (each.js: extents).
//
// A language has two lists, top for what stands by itself and member for what stands in a class or the like, of
// [kind, pattern, how]. The pattern names the groups name and of, the type a method is written for outside of it; how is
//   box    others may stand in it: a class, an object with functions
//   space  it only holds others and says nothing of its own: a namespace
//   exact  it looks like many other things, so it counts only where the first member of its box begins
//   flat   it counts only at the edge of the file, or of its space
//   ask    what is after it decides: a function, a class, an object or a value (inside.js: whatIs)
//   joins  it goes to the one of its name that stands before it: an extension, or what a type of Rust has
//   apart  it is written apart from its type, which may also come after it

const NAME = String.raw`[A-Za-z_$][\w$]*`
const at = (pattern, flags = '') => new RegExp(String.raw`^\s*(?:${pattern})`, flags)

// What may stand before a member in C#, Java and their like.
const MODS = String.raw`(?:(?:public|protected|private|internal|static|final|abstract|sealed|virtual|override|synchronized|native|default|strictfp|async|partial|extern|unsafe|new|readonly|open|data|inner|value|annotation|inline|suspend|operator|infix|tailrec|expect|actual|lateinit|external|const|implicit|lazy|required|mutating|nonmutating|convenience|fileprivate|package|indirect|nonisolated|dynamic|optional|weak|class|final|base|interface|mixin|factory|covariant|file|ref|transparent|erased|explicit|scoped)\s+)*?`
const MARKS = String.raw`(?:@[\w.:]+(?:\((?:[^()]|\([^()]*\))*\))?\s+|\[[^\]\n]*\]\s*)*`
const TYPE = String.raw`[\w.$?]+(?:\s*<[^=;()]*>)?(?:\s*\[[\s,]*\])*[?!]?`
// A name in these is a word of the language, not one that is defined.
export const WORDS = new Set('if for foreach while switch catch return function new throw else do try with using lock super await yield typeof delete in of case when match loop assert fixed checked elif not and or print raise'.split(' '))

const EXPORT = String.raw`(?:export\s+)?(?:default\s+)?(?:declare\s+)?`
const script = {
  top: [
    ['function', at(String.raw`${EXPORT}(?:async\s+)?function\s*\*?\s*(?<name>${NAME})?\s*[(<]`)],
    ['class', at(String.raw`${MARKS}${EXPORT}(?:abstract\s+)?class\b(?:\s+(?<name>(?!(?:extends|implements)\b)${NAME}))?`), { box: true }],
    ['type', at(String.raw`${EXPORT}(?:interface|(?:const\s+)?enum)\s+(?<name>${NAME})`)],
    ['type', at(String.raw`${EXPORT}type\s+(?<name>${NAME})\s*[=<]`)],
    ['space', at(String.raw`${EXPORT}(?:namespace|module)\s+(?<name>[\w$.]+)\s*\{`), { space: true }],
    ['value', at(String.raw`(?:export\s+)?(?:declare\s+)?(?:const|let|var)\s+(?<name>${NAME})\s*(?::(?:[^=]|=>)+?)?=(?![=>])`), { ask: true, flat: true }],
    // Its type may go over many lines.
    ['value', at(String.raw`(?:export\s+)?(?:const|let|var)\s+(?<name>${NAME})\s*:(?=[^=]*$)`), { ask: true, typed: true, flat: true }],
    ['value', at(String.raw`(?:module\.)?exports\.(?<name>${NAME})\s*=(?!=)`), { ask: true, flat: true }],
    ['value', at(String.raw`(?:window|globalThis|self)\.(?<name>${NAME})\s*=(?!=)`), { ask: true, flat: true }],
    ['value', at(String.raw`(?:export\s+default|module\.exports\s*=)\s*(?=[\w$({<'"\x60[]|=>)`), { ask: true, flat: true, whole: true }],
    ['method', at(String.raw`(?<of>${NAME})\.prototype\.(?<name>${NAME})\s*=`), { flat: true }],
    ['value', at(String.raw`(?<of>${NAME})\.(?<name>${NAME})\s*=(?![=>])`), { ask: 'function', flat: true }],
    ['test', at(String.raw`(?:describe|suite|context)(?:\.\w+)*(?:\([^()]*\))?\(\s*(?<quote>['"\x60])(?<name>.+?)\k<quote>`), { box: true }],
    ['test', at(String.raw`(?:it|test)(?:\.\w+)*(?:\([^()]*\))?\(\s*(?<quote>['"\x60])(?<name>.+?)\k<quote>`)],
  ],
  member: [
    ['test', at(String.raw`(?:describe|suite|context)(?:\.\w+)*(?:\([^()]*\))?\(\s*(?<quote>['"\x60])(?<name>.+?)\k<quote>`), { box: true }],
    ['test', at(String.raw`(?:it|test)(?:\.\w+)*(?:\([^()]*\))?\(\s*(?<quote>['"\x60])(?<name>.+?)\k<quote>`)],
    ['method', at(String.raw`${MARKS}(?:(?:public|private|protected|static|override|readonly|abstract|declare|async|get|set|accessor)\s+)*\*?\s*(?<name>#?[\w$]+)\s*[?!]?\s*(?:<[^()]*>)?\s*\(`), { exact: true }],
    ['method', at(String.raw`(?:(?:public|private|protected|static|override|readonly|declare)\s+)*(?<name>#?[\w$]+)\s*[?!]?\s*(?::(?:[^=]|=>)+?)?=(?![=>])`), { ask: 'function', exact: true }],
    ['method', at(String.raw`(?:async\s+)?(?<quote>['"]?)(?<name>[\w$-]+)\k<quote>\s*:(?!:)`), { ask: 'object', exact: true }],
  ],
}

const jvmMember = [
  ['class', at(String.raw`${MARKS}${MODS}(?:class|interface|enum(?:\s+class)?|record|@interface|trait|object)\s+(?<name>\w+)`), { box: true }],
  ['method', at(String.raw`${MARKS}${MODS}(?:<[^(]+>\s*)?${TYPE}\s+(?<name>\w+)\s*\(`), { exact: true }],
  ['method', at(String.raw`${MARKS}${MODS}(?<name>\w+)\s*\(`), { exact: true, maker: true }],
]
const java = { top: [jvmMember[0]], member: jvmMember }
const kotlin = {
  top: [
    ['class', at(String.raw`${MARKS}${MODS}(?:(?:enum|fun)\s+)?(?:class|interface|object)\s+(?<name>\w+)`), { box: true }],
    ['function', at(String.raw`${MARKS}${MODS}fun\s+(?:<[^>]*>\s*)?(?:(?:[\w<>?,. *]+)\.)?(?<name>\w+|\x60[^\x60\n]+\x60)\s*\(`)],
    ['value', at(String.raw`${MARKS}${MODS}va[lr]\s+(?:<[^>]*>\s*)?(?:[\w<>?,. ]+\.)?(?<name>\w+)\b`), { flat: true }],
    ['type', at(String.raw`${MODS}typealias\s+(?<name>\w+)`)],
  ],
  member: [
    ['space', at(String.raw`${MODS}companion\s+object\b(?<name>)`), { space: true }],
    ['class', at(String.raw`${MARKS}${MODS}(?:(?:enum|fun)\s+)?(?:class|interface|object)\s+(?<name>\w+)`), { box: true }],
    ['method', at(String.raw`${MARKS}${MODS}fun\s+(?:<[^>]*>\s*)?(?:(?:[\w<>?,. *]+)\.)?(?<name>\w+|\x60[^\x60\n]+\x60)\s*\(`)],
  ],
}
const scala = {
  top: [
    ['class', at(String.raw`${MARKS}${MODS}(?:case\s+)?(?:class|trait|object|enum)\s+(?<name>\w+)`), { box: true }],
    ['function', at(String.raw`${MARKS}${MODS}def\s+(?<name>[^\s([:=]+)`)],
    ['value', at(String.raw`${MODS}(?:va[lr]|given|type)\s+(?<name>\w+)`), { flat: true }],
  ],
  member: [
    ['class', at(String.raw`${MARKS}${MODS}(?:case\s+)?(?:class|trait|object|enum)\s+(?<name>\w+)`), { box: true }],
    ['method', at(String.raw`${MARKS}${MODS}def\s+(?<name>[^\s([:=]+)`)],
  ],
}
const groovy = { top: [...java.top, ['function', at(String.raw`${MARKS}${MODS}(?:def|void|${TYPE})\s+(?<name>\w+)\s*\([^)]*\)\s*\{`)]], member: java.member }

const csharpMember = [
  ['class', at(String.raw`${MARKS}${MODS}(?:class|interface|struct|enum|record(?:\s+(?:struct|class))?)\s+(?<name>\w+)`), { box: true }],
  ['method', at(String.raw`${MARKS}${MODS}(?:${TYPE}|\([^()=]*\)\??)\s+(?:\w+(?:<[^>]*>)?\.)?(?<name>\w+)\s*(?:<[^>(]*>)?\s*\(`), { exact: true }],
  ['method', at(String.raw`${MARKS}${MODS}(?<name>\w+)\s*\(`), { exact: true, maker: true }],
]
const csharp = { top: [['space', at(String.raw`namespace\s+(?<name>[\w.]+)\s*$`), { space: true }], ['space', at(String.raw`namespace\s+(?<name>[\w.]+)\s*\{`), { space: true }], csharpMember[0], ['type', at(String.raw`${MODS}delegate\s+${TYPE}\s+(?<name>\w+)`)]], member: csharpMember }
csharp.top.push(['function', at(String.raw`${MARKS}(?:static\s+)?(?:async\s+)?(?:void|${TYPE})\s+(?<name>\w+)\s*(?:<[^>(]*>)?\s*\([^;]*$`), { flat: true }])

// The code of a Razor page is a class without a name: that of the file.
const razor = { top: [['class', at(String.raw`@(?:code|functions)\b`), { box: true }], ...csharp.top], member: csharpMember }

const python = {
  top: [
    ['function', at(String.raw`(?:async\s+)?def\s+(?<name>\w+)`)],
    ['class', at(String.raw`class\s+(?<name>\w+)`), { box: true }],
    ['value', at(String.raw`(?<name>[A-Za-z_]\w*)\s*(?::[^=]+)?=(?!=)`), { flat: true }],
  ],
  member: [
    ['method', at(String.raw`(?:async\s+)?def\s+(?<name>\w+)`)],
    ['class', at(String.raw`class\s+(?<name>\w+)`), { box: true }],
  ],
}

const go = {
  labels: true,
  top: [
    ['method', at(String.raw`func\s+\(\s*(?:\w+\s+)?\*?(?<of>\w+)(?:\[[^\]]*\])?\s*\)\s*(?<name>\w+)\s*[([]`)],
    ['function', at(String.raw`func\s+(?<name>\w+)\s*[([]`)],
    ['type', at(String.raw`type\s+(?<name>\w+)(?:\[[^\]]*\])?\s+\S`), { box: 'late' }],
    ['space', at(String.raw`type\s*\(\s*$(?<name>)`), { space: true }],
    ['values', at(String.raw`(?:var|const)\s*\(\s*$(?<name>)`)],
    ['value', at(String.raw`(?:var|const)\s+(?<name>\w+)`)],
  ],
  member: [['type', at(String.raw`(?<name>\w+)(?:\[[^\]]*\])?\s+(?:struct|interface|func|map|\[|\*|\w)`), { exact: true, box: 'late' }]],
  // The names a block of values gives, one on a line.
  each: /^\t(\w+)/,
}

const PUB = String.raw`(?:pub(?:\([^)]*\))?\s+)?`
const FN = String.raw`${PUB}(?:default\s+)?(?:const\s+)?(?:async\s+)?(?:unsafe\s+)?(?:extern\s+(?:"[^"]*"\s+)?)?fn\s+(?<name>\w+)`
const rust = {
  top: [
    ['function', at(FN)],
    ['class', at(String.raw`(?:unsafe\s+)?impl\b(?:\s*<(?:[^<>]|<[^<>]*>)*>)?\s+(?:[^{]*?\s+for\s+)?&?(?:mut\s+)?(?:dyn\s+)?(?:\w+::)*(?<name>\w+)`), { box: true, joins: true, apart: true }],
    ['type', at(String.raw`${PUB}(?:struct|enum|union)\s+(?<name>\w+)`), { box: 'late' }],
    ['class', at(String.raw`${PUB}(?:unsafe\s+)?trait\s+(?<name>\w+)`), { box: true }],
    ['space', at(String.raw`${PUB}mod\s+(?<name>\w+)\s*\{`), { space: true }],
    ['function', at(String.raw`macro_rules!\s*(?<name>\w+)`)],
    ['type', at(String.raw`${PUB}type\s+(?<name>\w+)`)],
    ['value', at(String.raw`${PUB}(?:const|static)\s+(?:mut\s+)?(?<name>\w+)\s*:`)],
  ],
  member: [['method', at(FN)]],
}

const php = {
  top: [
    ['class', at(String.raw`(?:(?:abstract|final|readonly)\s+)*(?:class|interface|trait|enum)\s+(?<name>\w+)`), { box: true }],
    ['function', at(String.raw`function\s+&?(?<name>\w+)\s*\(`)],
    ['space', at(String.raw`namespace\s+(?<name>[\w\\]+)\s*\{`), { space: true }],
  ],
  member: [['method', at(String.raw`(?:(?:public|protected|private|static|final|abstract)\s+)*function\s+&?(?<name>\w+)\s*\(`)]],
}

const ruby = {
  top: [
    ['class', at(String.raw`class\s+(?<name>[A-Z][\w:]*)`), { box: true }],
    ['class', at(String.raw`module\s+(?<name>[A-Z][\w:]*)`), { box: true, holder: true }],
    ['function', at(String.raw`def\s+(?:self\.)?(?<name>[\w]+[?!=]?|[^\s\w(]+)`)],
    ['function', at(String.raw`task\s+:?['"]?(?<name>[\w:]+)[^\n]*\bdo\b`)],
    ['test', at(String.raw`(?:RSpec\.)?(?:describe|context|feature)\s+(?<name>[^\n]+?)(?:,[^\n]*)?\s+do\b`), { box: true }],
    ['test', at(String.raw`(?:it|specify|scenario|test)\s+(?<quote>['"])(?<name>.+?)\k<quote>[^\n]*\bdo\b`)],
    ['value', at(String.raw`(?<name>[A-Z][A-Z0-9_]+)\s*=(?!=)`), { flat: true }],
  ],
  member: [
    ['class', at(String.raw`(?:class|module)\s+(?<name>[A-Z][\w:]*)`), { box: true }],
    ['space', at(String.raw`(?:class\s*<<\s*self|included\s+do|class_methods\s+do|namespace\s+:?[\w'"]+\s+do)\b(?<name>)`), { space: true }],
    ['method', at(String.raw`(?:(?:private|protected|public|private_class_method|memoize)\s+)?def\s+(?:self\.)?(?<name>[\w]+[?!=]?|[^\s\w(]+)`)],
    // A question that a model of Rails can be asked: scope :open, -> { where(open: true) }.
    ['method', at(String.raw`scope\s+:(?<name>\w+)\s*,`)],
    ['function', at(String.raw`task\s+:?['"]?(?<name>[\w:]+)[^\n]*\bdo\b`)],
    ['test', at(String.raw`(?:describe|context|feature)\s+(?<name>[^\n]+?)(?:,[^\n]*)?\s+do\b`), { box: true }],
    ['test', at(String.raw`(?:it|specify|scenario|test)\s+(?<quote>['"])(?<name>.+?)\k<quote>[^\n]*\bdo\b`)],
  ],
}

const elixir = {
  top: [
    ['class', at(String.raw`def(?:module|protocol|impl)\s+(?<name>[\w.]+)`), { box: true }],
    ['function', at(String.raw`defp?\s+(?<name>\w+[?!]?)`)],
    ['test', at(String.raw`test\s+"(?<name>[^"\n]+)"`)],
  ],
  member: [
    ['class', at(String.raw`def(?:module|protocol|impl)\s+(?<name>[\w.]+)`), { box: true }],
    ['method', at(String.raw`def(?:p|macrop?|delegate|guardp?|callback)?\s+(?<name>\w+[?!]?)`)],
    ['test', at(String.raw`describe\s+"(?<name>[^"\n]+)"`), { box: true }],
    ['test', at(String.raw`test\s+"(?<name>[^"\n]+)"`)],
  ],
}

// A function of C begins at the edge, with its type; what is after its brackets says that it is one (inside.js).
const C_FUNCTION = /^(?![#{}/*;]|(?:typedef|return|else|if|for|while|switch|do|goto|case|using|namespace|class|template|struct\s+\w+\s*[{;]|enum\b[^(]*[{;]|union\s+\w+\s*[{;])\b)(?:[\w*&:<>,~[\]]+\s+)*?[*&]*(?:(?<of>\w+)(?:<[^>]*>)?::)?(?<name>~?\w+|operator\s*\S{1,3})\s*\(/
const c = {
  labels: true,
  top: [
    ['type', /^(?:typedef\s+)?(?:struct|union|enum(?:\s+class)?)\s+(?:\w+\(\w+\)\s+|\w+_API\s+)?(?<name>\w+)\s*(?::[^{;]*)?(?=\{|$)/, { box: 'late' }],
    ['type', /^typedef\s+(?:struct|union|enum)\s*\{(?<name>)/, { tail: true }],
    ['class', at(String.raw`(?:template\s*<[^{]*>\s*)?(?:class|struct)\s+(?:\w+_API\s+|\w+_EXPORT\s+)?(?<name>\w+)\s*(?:final\s*)?(?::[^;{]*)?(?=\{|$)`), { box: true }],
    ['space', at(String.raw`(?:inline\s+)?namespace(?:\s+(?<name>[\w:]+))?\s*(?=\{|$)`), { space: true }],
    ['space', /^extern\s+"C"\s*\{(?<name>)/, { space: true }],
    ['function', /^#\s*define\s+(?<name>\w+)\(.*\\\s*$/, { macro: true }],
    ['function', C_FUNCTION, { body: true }],
    ['value', /^(?:static\s+|const\s+|extern\s+)*(?:struct\s+)?[\w:<>*]+[\s*]+(?<name>\w+)\s*(?:\[[^\]]*\]\s*)*=\s*\{?\s*$/],
  ],
  member: [
    ['class', at(String.raw`(?:template\s*<[^{]*>\s*)?(?:class|struct|union|enum(?:\s+class)?)\s+(?<name>\w+)\s*(?:final\s*)?(?::[^;{]*)?(?=\{|$)`), { box: true }],
    ['method', at(String.raw`(?:(?:virtual|static|inline|explicit|constexpr|friend|const|unsigned|\[\[\w+\]\])\s+)*(?:[\w:]+(?:<[^;()]*>)?[\s*&]+)*(?<name>~?\w+|operator\s*\S{1,3})\s*\(`), { exact: true }],
  ],
}
const objc = {
  ...c,
  top: [
    ['class', /^@(?:implementation|interface|protocol)\s+(?<name>\w+)(?!.*;\s*$)/, { box: true, joins: true, until: /^@end\b/ }],
    ...c.top,
  ],
  member: [['method', /^[-+]\s*\([^)]*\)\s*(?<name>\w+)/]],
}

const swiftMember = [
  ['class', at(String.raw`${MARKS}${MODS}(?:class|struct|enum|protocol|extension|actor)\s+(?<name>\w+)`), { box: true, joins: true }],
  ['method', at(String.raw`${MARKS}${MODS}func\s+(?<name>\w+|[^\s\w(]+)`)],
  ['method', at(String.raw`${MARKS}${MODS}(?<name>init|deinit|subscript)\s*[?!]?\s*(?:<[^>]*>)?\s*[({]`)],
  ['method', at(String.raw`${MARKS}${MODS}var\s+(?<name>\w+)\s*:\s*[^={\n]+\{\s*$`)],
]
const swift = { top: [swiftMember[0], ['function', swiftMember[1][1]], ['value', at(String.raw`${MODS}(?:let|var)\s+(?<name>\w+)`), { flat: true }]], member: swiftMember }

const dart = {
  top: [
    ['class', at(String.raw`(?:(?:abstract|sealed|base|final|interface|mixin)\s+)*(?:class|mixin|enum|extension(?:\s+type)?)\s+(?<name>\w+)`), { box: true }],
    ['function', at(String.raw`(?:external\s+)?(?:${TYPE}\s+)?(?:get\s+)?(?<name>\w+)\s*(?:<[^>(]*>)?\s*\((?!.*;\s*$)`), { flat: true }],
    ['type', at(String.raw`typedef\s+(?<name>\w+)`)],
    ['value', at(String.raw`(?:late\s+)?(?:final|const|var)\s+(?:${TYPE}\s+)?(?<name>\w+)\s*=`), { flat: true }],
  ],
  member: [
    ['method', at(String.raw`${MARKS}(?:(?:static|external|factory|const|covariant)\s+)*(?:${TYPE}\s+)?(?:(?:get|set)\s+)?(?<name>\w+)(?:\.\w+)?\s*(?:<[^>(]*>)?\s*\(`), { exact: true }],
    ['method', at(String.raw`${MARKS}(?:static\s+)?${TYPE}\s+get\s+(?<name>\w+)\b`)],
  ],
}

const DEFINES = {
  ts: script,
  py: python,
  go,
  rs: rust,
  java,
  kt: kotlin,
  scala,
  groovy,
  cs: csharp,
  razor,
  php,
  rb: ruby,
  ex: elixir,
  c,
  objc,
  swift,
  dart,
  lua: { top: [['function', at(String.raw`(?:local\s+)?function\s+(?:(?<of>\w+)[.:])?(?<name>[\w.:]+)`)], ['function', at(String.raw`(?:local\s+)?(?:(?<of>\w+)\.)?(?<name>\w+)\s*=\s*function\b`)], ['value', at(String.raw`(?:local\s+)?(?<name>\w+)\s*=(?!=)`), { flat: true }]] },
  zig: { top: [['function', at(String.raw`(?:pub\s+)?(?:export\s+|inline\s+|extern\s+)?fn\s+(?<name>\w+)`)], ['class', at(String.raw`(?:pub\s+)?const\s+(?<name>\w+)\s*=\s*(?:packed\s+|extern\s+)?(?:struct|enum|union)\b`), { box: true }], ['test', at(String.raw`test\s+"(?<name>[^"\n]+)"`)], ['value', at(String.raw`(?:pub\s+)?(?:const|var)\s+(?<name>\w+)`), { flat: true }]], member: [['method', at(String.raw`(?:pub\s+)?(?:inline\s+)?fn\s+(?<name>\w+)`)], ['class', at(String.raw`(?:pub\s+)?const\s+(?<name>\w+)\s*=\s*(?:packed\s+|extern\s+)?(?:struct|enum|union)\b`), { box: true }]] },
  hs: { joins: true, top: [['function', /^(?<name>[a-z_][\w']*)(?:\s*,\s*[\w']+)*\s*::/], ['type', /^(?:data|newtype|type)\s+(?:family\s+|instance\s+)?(?:[^=\n]*=>\s*)?(?<name>[A-Z][\w']*)/], ['class', /^(?:class|instance)\s+(?:[^=\n]*=>\s*)?(?<name>[A-Z][\w' ()[\],]*?)(?:\s+where)?\s*$/], ['function', /^(?!(?:import|module|where|type|data|newtype|class|instance|infix\w*|deriving|default|foreign|pattern)\b)(?<name>[a-z_][\w']*)\b[^=|\n]*(?:=|\||$)/]] },
  pl: { top: [['function', at(String.raw`sub\s+(?<name>\w+)`)]] },
  sh: { until: /^\s*\}/, top: [['function', at(String.raw`(?:function\s+)?(?<name>[\w:.-]+)\s*\(\)`)], ['function', at(String.raw`function\s+(?<name>[\w:.-]+)`)]] },
  sql: { statement: true, top: [['table', at(String.raw`create\s+(?:or\s+replace\s+)?(?:temp(?:orary)?\s+|unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?["'\x60[]?(?:\w+["'\x60\]]?\.["'\x60[]?)?(?<name>\w+)`, 'i')], ['function', at(String.raw`create\s+(?:or\s+replace\s+)?(?:function|procedure|trigger)\s+(?:if\s+not\s+exists\s+)?["'\x60[]?(?:\w+["'\x60\]]?\.["'\x60[]?)?(?<name>\w+)`, 'i')], ['type', at(String.raw`create\s+(?:or\s+replace\s+)?(?:materialized\s+)?(?:view|type)\s+(?:if\s+not\s+exists\s+)?["'\x60[]?(?:\w+["'\x60\]]?\.["'\x60[]?)?(?<name>\w+)`, 'i')]] },
  prisma: { top: [['table', at(String.raw`model\s+(?<name>\w+)`)], ['type', at(String.raw`(?:enum|type|view)\s+(?<name>\w+)`)], ['value', at(String.raw`(?:datasource|generator)\s+(?<name>\w+)`)]] },
  proto: { top: [['type', at(String.raw`(?:message|enum)\s+(?<name>\w+)`)], ['class', at(String.raw`service\s+(?<name>\w+)`), { box: true }]], member: [['method', at(String.raw`rpc\s+(?<name>\w+)`)]] },
  graphql: { top: [['type', at(String.raw`(?:extend\s+)?(?:type|input|interface|enum|union|scalar|directive)\s+@?(?<name>\w+)`)], ['function', at(String.raw`(?:query|mutation|subscription|fragment)\s+(?<name>\w+)`)]] },
  tf: { top: [['type', at(String.raw`(?:resource|data)\s+"(?<of>\w+)"\s+"(?<name>[\w-]+)"`)], ['class', at(String.raw`module\s+"(?<name>[\w-]+)"`)], ['value', at(String.raw`(?:variable|output|provider)\s+"(?<name>[\w-]+)"`)], ['value', at(String.raw`(?<name>locals|terraform)\s*\{`)]] },
}
const SAME = { js: 'ts', vue: 'ts', svelte: 'ts', astro: 'ts', cpp: 'c' }

// definesOf is what is known of a language; null for one whose files hold no functions, such as a style sheet.
export const definesOf = (language) => DEFINES[SAME[language] ?? language] ?? null
