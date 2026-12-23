// data.js: which tables a file reads and writes, and what it sends to others without calling them: events, messages,
// jobs. Both are told by names alone, in SQL or in the words of the usual libraries. Whether a name is a table of the
// project, or a message somebody takes, is known once all files are read: wires.js decides it. What may be a table, but
// may as well be something else that is found or created, has a question mark: 'READ Order?'.
import { found } from '../bare.js'
import { each } from './each.js'

const READS = /^(find|get|where|all|first|last|joins?|includes|pluck|exists|count|order|select|query|filter|exclude|aggregate|groupby|any|single|many|with|latest|paginate|distinct|values|annotate|asnotracking|include|tolist|sum|max|min|take|skip|from)/i
const WRITES = /^(create|insert|update|upsert|delete|destroy|save|add|remove|bulk|truncate|replace|attach|sync|firstorcreate|findorcreate|get_or_create|find_or_create|findoneand|findbyidand|addrange|new$)/i
const does = (verb) => (WRITES.test(verb) ? 'WRITE' : READS.test(verb) ? 'READ' : null)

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
  rb: [[/(?<![\w:])([A-Z]\w+(?:::[A-Z]\w+)*)\.(find\w*|where|all|first|last|joins|includes|pluck|exists\?|count|order|select|create!?|insert_all!?|upsert_all|update_all|delete_all|destroy_all|new)\b/g, 1, 2]],
  php: [
    [/\b([A-Z]\w+)::(where\w*|find\w*|all|query|with|first\w*|create|insert|update\w*|upsert|destroy|count|latest)\(/g, 1, 2],
    [/\bDB::(table)\(\s*['"](\w+)/g, 2, 1],
  ],
  cs: [[/\b\w*(?:[cC]ontext|[dD]b)\.([A-Z]\w+)\s*\.\s*(\w+)/g, 1, 2]],
  dart: [[/\b(select|into|update|delete)\(\s*(\w+)\s*\)/g, 2, 1]],
  java: [[/\b(?:extends|:)\s+(?:\w*Repository|\w*Dao)\s*<\s*(\w+)\s*,/g, 1, 2]],
}
const FAMILY = { ts: 'js', vue: 'js', svelte: 'js', astro: 'js', kt: 'java', scala: 'java', groovy: 'java', razor: 'cs' }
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
      const said = match[verb] ?? 'find'
      const done = HERE[said.toLowerCase()] ?? does(said)
      if (done) say(done, match[table], line, false)
    })
  }
}

// ---- what is sent, and who takes it

// A name one part gives to another holds more than one word: order.created, order-paid, orderPaid.
const NAME = String.raw`([A-Za-z][\w]*(?:[.:/-][\w.:/-]*\w|(?<=[a-z])[A-Z]\w*|_\w+))`
const SENDS = new RegExp(String.raw`(?:\.|\b)(?:emit|emitAsync|publish|Publish|PublishAsync|produce|enqueue|sendToQueue|basicPublish|send_message|broadcast|convertAndSend|send)\(\s*(?:\{\s*topic\s*:\s*)?(?:['"\x60])${NAME}['"\x60]|\bnew\s+Queue(?:<[^>\n]*>)?\(\s*['"\x60]([\w.:/-]{3,80})['"\x60]|@InjectQueue\(\s*['"\x60]([\w.:/-]{3,80})['"\x60]`, 'g')
const TAKES = new RegExp(String.raw`(?:\.)(?:on|once|addListener|subscribe|Subscribe|consume|listen|process)\(\s*(?:\{\s*topics?\s*:\s*\[?\s*)?['"\x60]${NAME}['"\x60]|\bnew\s+Worker(?:<[^>\n]*>)?\(\s*['"\x60]([\w.:/-]{3,80})['"\x60]|@(?:OnEvent|SubscribeMessage|EventPattern|MessagePattern|Processor|OnQueue\w*)\(\s*(?:\{\s*\w+\s*:\s*)?['"\x60]([\w.:/-]{3,80})['"\x60]|@(?:KafkaListener|RabbitListener|JmsListener|SqsListener)\([^)]*?\b(?:topics|queues|destination|value)?\s*=?\s*\{?\s*"([\w.:/-]{3,80})"`, 'g')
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
const THEIRS = /^(uncaughtException\w*|unhandledRejection|rejectionHandled|DOMContentLoaded|before\w+|aria-\w+|data-\w+|utf-?8|page(show|hide)|app\.(use|get)|SIG\w+)$|\.(js|ts|css|json|html|png|svg|md|txt|ya?ml)$|^https?:/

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
  if (/\b(emit|publish|Publish|produce|enqueue|Queue|broadcast|send)/.test(text)) {
    each(text, lines, SENDS, (m, line) => {
      const name = m[1] ?? m[2] ?? m[3]
      if (!THEIRS.test(name)) out.offer(line, 'send', name)
    })
  }
  if (/\.(on|once|addListener|subscribe|Subscribe|consume|listen|process)\(|\bWorker|@\w+(Event|Message|Pattern|Processor|Listener|Queue)/.test(text)) {
    each(text, lines, TAKES, (m, line) => {
      const name = m[1] ?? m[2] ?? m[3] ?? m[4]
      if (!THEIRS.test(name)) out.offer(line, 'take', name)
    })
  }
}
