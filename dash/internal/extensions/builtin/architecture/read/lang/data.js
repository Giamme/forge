// data.js: which tables a file reads and writes, and what it sends to others without calling them: events, messages,
// jobs. Both are told by names alone, in SQL or in the words of the usual libraries. Whether a name is a table of the
// project, or a message somebody takes, is known once all files are read: wires.js decides it. What may be a table, but
// may as well be something else that is found or created, has a question mark: 'READ Order?'.
import { found } from '../bare.js'
import { closing, each } from './each.js'
import { plain } from './ruby.js'

const READS = new Set('find get where all first last join joins includes pluck pick ids page exists exist count order select query filter exclude aggregate group groupby any single many with latest paginate distinct values annotate as include to sum max min maximum minimum average take skip from fetch list read search load reorder having raw scalar'.split(' '))
const WRITES = new Set('create insert update upsert delete destroy save add remove bulk truncate replace attach detach sync persist merge store'.split(' '))
const EITHER = /^(first|find|get|update)_?or_?(create|new|insert)|^find_?(one|by_?id)_?and|^new$/i
// doneBy says what a method does to a table by its name, null where that does not tell. Its first word counts:
// updateMany and delete_all do what they say, addressedBy adds nothing.
export const doneBy = (verb) => {
  const [first] = verb.replace(/([a-z\d])([A-Z])/g, '$1_$2').toLowerCase().split(/[_!?]/)
  return EITHER.test(verb) || WRITES.has(first) ? 'WRITE' : READS.has(first) ? 'READ' : null
}

// What is asked first may only choose the rows for what comes last: Order::where(...)->update(...).
const GOES = /^(or|lock|chunk|when|unless|on|has|doesnt|limit|offset|scope|by|for|unscope|in_|each|tap|oldest|returning|values|execute|set|group|having|as|cursor|lazy)/i
const LAST = /^(?:touch|increment|decrement|restore|forceDelete|execute(?:Delete|Update))/i
// lastOf is the verb at the end of a chain that begins at a place, or the first one where nothing after it changes a row.
function lastOf(text, from, verb) {
  let at = text[from - 1] === '(' ? from - 1 : from
  for (let i = 0; i < 12; i++) {
    const open = /^\s*\(/.exec(text.slice(at, at + 20))
    if (open) {
      const end = closing(text, at + open[0].length - 1)
      if (end < 0) break
      at = end + 1
    }
    const next = /^\s*(?:\?\.|\.|->)\s*(\w+)[!?]?(?=\s*(\()?)/.exec(text.slice(at, at + 300))
    if (!next || (doneBy(next[1]) === null && !GOES.test(next[1]) && !LAST.test(next[1]))) break
    if (LAST.test(next[1]) || doneBy(next[1]) === 'WRITE') return next[1]
    at += next[0].length
  }
  return verb
}

// sqlIn tells what the words of one SQL text do: work(verb, table, place).
export function sqlIn(text, work) {
  // What a text names for itself, with new_users as (select ...), is no table.
  const own = new Set([...text.matchAll(/\b(\w+)\s+as\s+(?:not\s+)?(?:materialized\s+)?\(/gi)].map((m) => m[1].toLowerCase()))
  const name = String.raw`(["'\x60[]?[a-z_]\w*["'\x60\]]?(?:\.["'\x60[]?\w+["'\x60\]]?)?)`
  for (const m of text.matchAll(new RegExp(String.raw`\b(from|join|insert\s+(?:or\s+\w+\s+)?into|replace\s+into|merge\s+into|delete\s+from|truncate(?:\s+table)?)\s+(?:only\s+)?${name}|\bupdate\s+(?:only\s+)?${name}(?=\s+(?:as\s+)?(?:\w+\s+)?set\b)`, 'gi'))) {
    const table = (m[2] ?? m[3]).replace(/["'\x60[\]]/g, '')
    if (/^(select|set|the|a|an|this|that|your|lateral|unnest|values|only|table|where|as|on|conflict|current_\w+)$/i.test(table) || own.has(table.toLowerCase())) continue
    // A name in brackets after it is a function, not a table.
    if (/^(from|join)$/i.test(m[1]) && text[m.index + m[0].length] === '(') continue
    work(/^(from|join)$/i.test(m[1]) ? 'READ' : 'WRITE', table, m.index)
  }
}

// SQL is written in one size of letters: 'Select a file' is a sentence.
const VERB = /^\W{0,4}\s*(?:--[^\n]*\n\s*)*(SELECT|INSERT|UPDATE|DELETE|WITH|MERGE|REPLACE|TRUNCATE|select|insert|update|delete|with|merge|replace|truncate)\b/

// What stands in the languages' own words for tables: a group for the table, a group for the verb.
const WORDS = {
  js: [
    [/\b(?:prisma|db|tx|trx|client|orm)\.(\w+)\.(find\w*|count|aggregate|groupBy|create\w*|update\w*|upsert|delete\w*)\(/g, 1, 2],
    [/\.(insert|update|delete|from)\(\s*(?:schema\.)?([a-z]\w*)\s*\)/g, 2, 1],
    [/\bquery\.(\w+)\.(findMany|findFirst)\(/g, 1, 2],
    [/\.(selectFrom|insertInto|updateTable|deleteFrom|innerJoin|leftJoin|rightJoin|fullJoin|from|into|table)\(\s*['"`]([\w.]+)(?:\s+as\s+\w+)?['"`]/g, 2, 1],
    [/\b(?:knex|trx|db)\(\s*['"`]([\w.]+)['"`]\s*\)(?:\s*\.\s*(\w+)\()?/g, 1, 2],
    [/\b([A-Z]\w+)\.(find\w*|countDocuments|aggregate|create|insertMany|updateOne|updateMany|deleteOne|deleteMany|findByIdAnd\w+|findOneAnd\w+|bulkWrite)\(/g, 1, 2],
  ],
  py: [
    [/\b([A-Z]\w+)\.objects\.(\w+)/g, 1, 2],
    [/\b(select|insert|update|delete|query)\(\s*(?:models\.)?([A-Z]\w+)/g, 2, 1],
    [/\bsession\.(get)\(\s*(?:models\.)?([A-Z]\w+)/g, 2, 1],
  ],
  rb: [[/(?<![\w:])([A-Z]\w+(?:::[A-Z]\w+)*)\.(find\w*|where|all|first|last|joins|includes|pluck|pick|ids|page|paginate|exists\?|count|sum|maximum|minimum|average|order|group|distinct|select|create!?|insert_all!?|upsert_all|update_all|delete_all|destroy_all|new)\b/g, 1, 2]],
  php: [
    [/\b([A-Z]\w+)::(where\w*|find\w*|all|query|with|first\w*|create|insert|update\w*|upsert|destroy|count|latest)\(/g, 1, 2],
    [/\bDB::(table)\(\s*['"](\w+)/g, 2, 1],
  ],
  cs: [
    [/\b\w*(?:[cC]ontext|[dD]b)\.([A-Z]\w+)\s*\.\s*(\w+)/g, 1, 2],
    [/\b\w*(?:[cC]ontext|[dD]b)\.([A-Z]\w+)(?=\s*[;,)])/g, 1, 2],
  ],
  dart: [[/\b(select|into|update|delete)\(\s*(\w+)\s*\)/g, 2, 1]],
  java: [
    [/\b(?:extends|:)\s+(?:\w*Repository|\w*Dao)\s*<\s*(\w+)\s*,/g, 1, 2],
    [/\b(?:em|entityManager|session)\.(find|get|load|getReference)\(\s*([A-Z]\w+)(?:\.|::)class/g, 2, 1],
  ],
}
const FAMILY = { ts: 'js', vue: 'js', svelte: 'js', astro: 'js', kt: 'java', scala: 'java', groovy: 'java', razor: 'cs' }
// A row may be asked for first and then act by itself: order = Order.find(1), order.save!. HOLDS say what a name stands
// for, the latest before it is used; ACTS what is done with one.
const HOLDS = {
  js: [/\b(?:const|let|var)\s+(?<name>\w+)\s*(?::[^=\n]+)?=\s*(?:await\s+)?(?:new\s+)?(?<of>[A-Z]\w+)(?:\.(?:find|create|build)\w*)?\(/g, /\b(?<name>\w+)\s*[?!]?\s*:\s*\w*(?:Repository|Model)<\s*(?<of>[A-Z]\w+)/g],
  py: [
    /\b(?<name>\w+)\s*(?::[^=\n]+)?=\s*(?:await\s+)?(?:models\.)?(?<of>[A-Z]\w+)(?:\.objects(?:\.\w+\([^()\n]*\))*\.(?:a?get|a?create|a?first|a?last|get_or_create)|\.(?:model_validate|from_orm|parse_obj))?\(/g,
    /\b(?<name>\w+)\s*=\s*(?:await\s+)?[\w.]*session\.(?:get|merge|scalars?|exec|execute|query)\(\s*(?:select\(\s*)?(?:models\.)?(?<of>[A-Z]\w+)/g,
    /\b(?<name>\w+)\s*=\s*get_object_or_404\(\s*(?:models\.)?(?<of>[A-Z]\w+)/g,
    /\b(?<name>\w+)\s*:\s*(?:models\.)?(?<of>[A-Z]\w+)\s*(?=[,)=|])/g,
  ],
  rb: [/(?<name>@?\w+)\s*(?:\|\|)?=\s*(?<of>(?:[A-Z]\w+::)*[A-Z]\w+)\.(?:new|build|create|find|where|first|last|unscoped)/g],
  php: [/\$(?:this->)?(?<name>\w+)\s*=\s*(?:new\s+)?(?<of>[A-Z]\w+)(?=::|\()/g, /\b(?<of>[A-Z]\w+)\s+\$(?<name>\w+)/g],
  java: [/\b(?<of>[A-Z]\w+)\s+(?<name>[a-z]\w*)\s*(?=[=,);])/g, /\b(?<name>[a-z]\w*)\s*:\s*(?<of>[A-Z]\w+)/g],
  go: [/\b(?<name>[a-z]\w*)\s+(?:\[\])?\*?(?:\w+\.)?(?<of>[A-Z]\w+)(?=[\s,){]|$)/gm, /\b(?<name>[a-z]\w*)\s*:?=\s*&?(?:\[\]\*?)?(?:\w+\.)?(?<of>[A-Z]\w+)\{/g],
}
const ACTS = {
  js: /\b(?<name>\w+)\.(?<verb>save|remove|destroy|delete\w*|update\w*|insert\w*|upsert|softDelete|find\w*|count|create\w*|exists?)\(/g,
  py: /(?:(?<=\bself\.)|(?<!\w\.))\b(?<name>\w+)\.a?(?<verb>save|delete)\(|\bsession\.(?<verb2>add|delete|merge)\(\s*(?<name2>\w+)\s*[,)]/g,
  rb: /(?<name>@?\b[a-z_]\w*)&?\.(?<verb>save|update|destroy|delete|touch|increment|decrement|toggle|discard)(?:_(?:all|columns?|attributes?))?!?(?![\w?])(?<given>\(?)/g,
  php: /\$(?:this->)?(?<name>\w+)->(?<verb>save|update|delete|forceDelete|restore|push|touch|increment|decrement)\w*\(/g,
  java: /\b(?:em|entityManager|session)\.(?<verb>persist|merge|remove|save|update|delete|saveOrUpdate)\(\s*(?<name>\w+)\s*\)/g,
  go: /\.(?<verb>Create|Save|Delete|Updates|FirstOrCreate|First|Find|Take|Last)\(\s*&?(?<name>\w+)\s*[,)]/g,
}
const HINTS = { py: /\.a?(?:save|delete)\(|session\.(?:add|merge)\(/ } // as in clients.js
// Those of another are its table too: account.statuses.create!, $user->orders()->where(...), user.order_set.filter(...).
const JOINED = {
  rb: [/(?<=[\w)\]])\.([a-z]\w*s)\.(create|build|find\w*|where|exists|delete_all|destroy_all|update_all|insert_all|pluck|count|order|includes|joins|reorder|select|in_batches|each)\b/g],
  php: [/->([a-z]\w*)\(\)(?=\s*->\s*(\w+)\()/g],
  py: [/\.(\w+)_set\.(\w+)\(/g],
}
// By the habit of Ruby a row goes by the name of its model, order or current_order, wherever it is from.
const HABIT = /^@?(?:(?:current|target|parent|source|original|existing|new|old|other)_)?([a-z]\w*)$/
const OFTEN = /^(touch|discard|increment|decrement|toggle|restore|push|persist|merge|softdelete|saveorupdate|forcedelete|updates)$/i

// asked tells the tables that are used through a name, or through another row: say(verb, table, line).
function asked(family, text, lines, say) {
  for (const pattern of JOINED[family] ?? []) {
    each(text, lines, pattern, ({ 0: all, 1: table, 2: verb, index }, line) => {
      const at = all.includes(verb, table.length + 1) ? index + all.length : text.indexOf(verb, index + all.length) + verb.length
      const said = lastOf(text, at, verb)
      say(LAST.test(said) ? 'WRITE' : (doneBy(said) ?? 'READ'), table, line)
    })
  }
  if (!ACTS[family]) return
  let held = null
  each(text, lines, ACTS[family], ({ index, groups }, line) => {
    const [name, verb] = [groups.name ?? groups.name2, groups.verb ?? groups.verb2]
    if (!held) {
      held = new Map()
      for (const pattern of HOLDS[family]) for (const m of text.matchAll(pattern)) held.get(m.groups.name)?.push([m.index, m.groups.of]) ?? held.set(m.groups.name, [[m.index, m.groups.of]])
    }
    const all = held.get(name)
    if (!all) {
      // to.delete(:key) is said of a list.
      const [, own] = (family === 'rb' && !(verb === 'delete' && groups.given) && HABIT.exec(name)) || []
      if (own) say('WRITE', own, line)
      return
    }
    // What an object of Ruby holds may be set in a method further down.
    const [, table] = all.filter(([place]) => place < index).sort((a, b) => b[0] - a[0])[0] ?? (name[0] === '@' ? all[0] : [])
    const done = OFTEN.test(verb) ? 'WRITE' : doneBy(verb)
    if (table && done) say(done, table, line)
  }, HINTS[family])
}

// A model of Rails asks its own table with no name before the question, scope :open, -> { where(open: true) }, and changes
// its own row: save!, update!(paid: true). So does what is mixed into one, by the module around it: Order::Search.
const MODEL = /^[ \t]*(?:class[ \t]+((?:\w+::)*\w+)[ \t]*<[ \t]*(?:::)?(?:ActiveRecord::Base|\w*Record)\b|module[ \t]+([A-Z]\w*)::\w)/m
const OWN = /^[ \t]*(scope)[ \t]+:\w|(?<![\w.:@&$]|\bdef )(where|find_by|find_or_create_by|find_each|joins|left_joins|left_outer_joins|includes|preload|eager_load|pluck|unscoped|create!|insert_all|upsert_all|update_all|delete_all|destroy_all|save|update|update_columns?|update_attributes?|destroy)\b(?![?=\w])(!?)(?=[ \t]*[.(\n]|[ \t]+(?:[:{\w'"[]|if\b|unless\b))/gm
function ownTable(path, text, lines, say) {
  if (!/(^|\/)models\//.test(path)) return
  const [, model, mixed] = MODEL.exec(text) ?? []
  if (!model && !mixed) return
  each(text, lines, OWN, ({ 0: all, 1: scope, 2: verb, index }, line) => {
    const said = scope ? 'where' : lastOf(text, index + all.length, verb)
    say(LAST.test(said) ? 'WRITE' : (doneBy(said) ?? 'READ'), model ?? mixed, line)
  })
}

const HERE = { selectfrom: 'READ', innerjoin: 'READ', leftjoin: 'READ', rightjoin: 'READ', fulljoin: 'READ', table: 'READ', into: 'WRITE' }

export function tables(language, raw, text, lines, out, comments) {
  const say = (verb, table, line, sure) => out.offer(line, 'data', `${verb} ${table}${sure ? '' : '?'}`)
  if (/\b(?:from|into|update)\s+\S/i.test(raw)) {
    // The words of an SQL text stand in one string, however many lines it has.
    for (const { at, words, comment } of comments ? found(raw, comments) : []) {
      const [, first] = (!comment && words.length > 12 && VERB.exec(words)) || []
      if (first) sqlIn(words, (verb, table, place) => say(verb, table, lines.at(at + place), first < 'a'))
    }
    for (const one of raw.matchAll(/<<[~-]?['"]?(\w*SQL)\b['"]?[^\n]*\n([\s\S]*?)\n\s*\1\b/g)) sqlIn(one[2], (verb, table, place) => say(verb, table, lines.at(one.index + one[0].indexOf('\n') + 1 + place), true))
  }
  for (const [pattern, table, verb] of WORDS[FAMILY[language] ?? language] ?? []) {
    each(text, lines, pattern, (match, line) => {
      const said = lastOf(text, match.index + match[0].length, match[verb] ?? 'find')
      const done = HERE[said.toLowerCase()] ?? (LAST.test(said) ? 'WRITE' : doneBy(said))
      if (done) say(done, match[table], line, false)
    })
  }
  // t('orders.destroy.done') asks nothing.
  asked(FAMILY[language] ?? language, language === 'rb' ? plain(text) : text, lines, (verb, table, line) => say(verb, table, line, false))
  if (language === 'rb') ownTable(out.path, text, lines, (verb, table, line) => say(verb, table, line, false))
}

// ---- what is sent, and who takes it

// A name one part gives to another holds more than one word: order.created, order-paid, orderPaid.
const NAME = String.raw`([A-Za-z][\w]*(?:[.:/-][\w.:/-]*\w|(?<=[a-z])[A-Z]\w*|_\w+))`
const SENDS = new RegExp(String.raw`(?:\.|\b)(?:emit|emitAsync|publish|Publish|PublishAsync|produce|enqueue|sendToQueue|basicPublish|send_message|broadcast|convertAndSend|send)\(\s*(?:\{\s*topic\s*:\s*)?(?:['"\x60])${NAME}['"\x60]|\bnew\s+Queue(?:<[^>\n]*>)?\(\s*['"\x60]([\w.:/-]{3,80})['"\x60]|@InjectQueue\(\s*['"\x60]([\w.:/-]{3,80})['"\x60]|\bnew\s+(?:Custom)?Event(?:<[^()\n]*>)?\(\s*['"\x60]${NAME}['"\x60]`, 'g')
const TAKES = new RegExp(String.raw`(?:\.(?:on|once|addListener|subscribe|Subscribe|consume|listen|process)|\baddEventListener)\(\s*(?:\{\s*topics?\s*:\s*\[?\s*)?['"\x60]${NAME}['"\x60]|\bnew\s+Worker(?:<[^>\n]*>)?\(\s*['"\x60]([\w.:/-]{3,80})['"\x60]|@(?:OnEvent|SubscribeMessage|EventPattern|MessagePattern|Processor|OnQueue\w*)\(\s*(?:\{\s*\w+\s*:\s*)?['"\x60]([\w.:/-]{3,80})['"\x60]|@(?:KafkaListener|RabbitListener|JmsListener|SqsListener)\([^)]*?\b(?:topics|queues|destination|value)?\s*=?\s*\{?\s*"([\w.:/-]{3,80})"`, 'g')
// A message may be an object of its own class: whoever makes one sends it, and who takes it says so by the class.
const CLASS = String.raw`(?:\w+\.)*([A-Z]\w*(?:Event|Command|Query|Message|Notification|Job|Request|Mail)(?:V\d+)?)`
const MAKES = new RegExp(String.raw`\bnew\s+${CLASS}\s*(?:<[^<>()\n]*>)?\s*[({]|\b${CLASS}(?:::|\.)(?:dispatch\w*|publish|create|of|builder|newBuilder|perform_later|perform_async)\s*\(|(?:publish\w*|emit|dispatch|send|raise|handle|execute)\(\s*${CLASS}\(`, 'g')
const HANDLES = new RegExp(
  [
    // C#: IRequestHandler<CreateOrder, bool>, IConsumer<OrderPaid>; Java: ApplicationListener<OrderPaidEvent>
    String.raw`\b(?:I\w*(?:Handler|Consumer|Subscriber|Listener|Handle|HandleMessages)|(?:Application|Message|Event|Command|Query)(?:Listener|Handler|Consumer))(?:Async)?\s*<\s*${CLASS}\s*[,>]`,
    // Nest: @CommandHandler(CreateOrderCommand), @EventsHandler(OrderPaidEvent)
    String.raw`@(?:CommandHandler|EventsHandler|QueryHandler)\(\s*${CLASS}\s*[,)]`,
    // Spring, Axon: @EventListener void paid(OrderPaidEvent event)
    String.raw`@(?:\w*(?:EventListener|EventHandler|CommandHandler|QueryHandler|EventSourcingHandler|Subscribe)|ApplicationModuleListener)\b(?:\([^)]*\))?\s+(?:@\w+(?:\([^)]*\))?\s+)*(?:[\w<>?]+\s+)*?(?:fun\s+)?\w+\(\s*(?:final\s+)?(?:\w+\s*:\s*)?${CLASS}\b`,
    // Laravel: public function handle(OrderPaid $event)
    String.raw`\bfunction\s+(?:handle|__invoke)\(\s*${CLASS}\s+\$`,
  ].join('|'),
  'g',
)
// A name out of a list of them: queue({ name: JobName.Resize }) and @OnJob({ name: JobName.Resize }).
const LISTED = /(@\w+\(\s*)?\{\s*(?:name|type|pattern|event|topic)\s*:\s*(\w*(?:Job|Event|Topic|Queue|Message)\w*\.\w+)/g
// One that wraps another: new IdentifiedCommand<CancelOrderCommand, bool>(command, id).
const WRAPS = new RegExp(String.raw`\bnew\s+\w+(?:Event|Command|Query|Message|Notification|Job|Request|Envelope)<\s*${CLASS}\s*[,>]`, 'g')
// One that is handed on: bus.Send(command), where the command is an argument with its class before it, or after it.
const HANDED = /\b(?:[sS]end|[pP]ublish|dispatch|execute|emit)(?:Async|Sync|Event)?\(\s*\$?(\w+)\s*[,)]/g
const typeOf = (text, name, end) => [...text.slice(Math.max(0, end - 4000), end).matchAll(new RegExp(String.raw`\b${CLASS}\??\s+[$@]?${name}\b|\b${name}\??\s*:\s*${CLASS}`, 'g'))].at(-1)?.slice(1).find(Boolean)
// What a browser, Node or a library sends by itself.
const THEIRS = /^(uncaughtException\w*|unhandledRejection|rejectionHandled|(DOM|webkit|moz|ms|MS)[A-Z]\w+|o(Transition|Animation)\w+|before\w+|aria-\w+|data-\w+|utf-?8|page(show|hide)|app\.(use|get)|SIG\w+)$|\.(js|ts|css|json|html|png|svg|md|txt|ya?ml)$|^https?:/

export function messages(language, text, lines, out) {
  if (/\b[A-Z]\w*(?:Event|Command|Query|Message|Notification|Job|Request|Mail)(?:V\d+)?\b/.test(text)) {
    const names = (m) => m.slice(1).filter(Boolean)
    each(text, lines, HANDLES, (m, line) => names(m).forEach((name) => out.offer(line, 'take', name)))
    if (language !== 'go' && language !== 'rs') {
      for (const pattern of [MAKES, WRAPS]) each(text, lines, pattern, (m, line) => names(m).forEach((name) => out.offer(line, 'send', name)))
      each(text, lines, HANDED, (m, line) => {
        const name = typeOf(text, m[1], m.index)
        if (name) out.offer(line, 'send', name)
      })
    }
  }
  if (/@\w+\(\s*\{|\bqueue\w*\(/i.test(text)) each(text, lines, LISTED, ([, mark, name], line) => out.offer(line, mark ? 'take' : 'send', name))
  if (/\b(emit|publish|Publish|produce|enqueue|Queue|broadcast|send|new\s+(Custom)?Event\b)/.test(text)) {
    each(text, lines, SENDS, (m, line) => {
      const name = m[1] ?? m[2] ?? m[3] ?? m[4]
      if (!THEIRS.test(name)) out.offer(line, 'send', name)
    })
  }
  if (/\.(on|once|addListener|subscribe|Subscribe|consume|listen|process)\(|\baddEventListener\(|\bWorker|@\w+(Event|Message|Pattern|Processor|Listener|Queue)/.test(text)) {
    each(text, lines, TAKES, (m, line) => {
      const name = m[1] ?? m[2] ?? m[3] ?? m[4]
      if (!THEIRS.test(name)) out.offer(line, 'take', name)
    })
  }
}
