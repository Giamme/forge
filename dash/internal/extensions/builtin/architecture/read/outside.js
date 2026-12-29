// outside.js: what lies outside the project: the packages it imports, and behind some of them the systems it talks to,
// such as a database or a payment service. What comes with a language itself is left out: it says nothing of a design.

const words = (text) => new Set(text.split(' '))

const NODE = words(
  'assert async_hooks buffer child_process cluster console constants crypto dgram diagnostics_channel dns domain events fs http http2 https inspector module net os path perf_hooks process punycode querystring readline repl stream string_decoder sys timers tls trace_events tty url util v8 vm wasi worker_threads zlib',
)
const PYTHON = words(
  '__future__ abc antigravity argparse array ast asyncio atexit audioop base64 bdb binascii bisect builtins bz2 cProfile calendar cgi cgitb chunk cmath cmd code codecs codeop collections colorsys compileall concurrent configparser contextlib contextvars copy copyreg crypt csv ctypes curses dataclasses datetime dbm decimal difflib dis distutils doctest email encodings ensurepip enum errno faulthandler fcntl filecmp fileinput fnmatch fractions ftplib functools gc genericpath getopt getpass gettext glob graphlib grp gzip hashlib heapq hmac html http idlelib imaplib imghdr imp importlib inspect io ipaddress itertools json keyword linecache locale logging lzma mailbox mailcap marshal math mimetypes mmap modulefinder msilib msvcrt multiprocessing netrc nis nntplib nt ntpath numbers opcode operator optparse os ossaudiodev pathlib pdb pickle pickletools pipes pkgutil platform plistlib poplib posix posixpath pprint profile pstats pty pwd py_compile pyclbr pydoc pydoc_data pyexpat queue quopri random re readline reprlib resource rlcompleter runpy sched secrets select selectors shelve shlex shutil signal site smtpd smtplib sndhdr socket socketserver spwd sqlite3 ssl stat statistics string stringprep struct subprocess sunau symtable sys sysconfig syslog tabnanny tarfile telnetlib tempfile termios textwrap this threading time timeit tkinter token tokenize tomllib trace traceback tracemalloc tty turtle turtledemo types typing unicodedata unittest urllib uu uuid venv warnings wave weakref webbrowser winreg winsound wsgiref xdrlib xml xmlrpc zipapp zipfile zipimport zlib zoneinfo',
)
const RUBY = words('abbrev base64 benchmark bigdecimal bundler cgi coverage csv date delegate digest erb etc fiddle fileutils find forwardable io json logger monitor mutex_m net objspace observer open open-uri open3 openssl optparse ostruct pathname pp pstore psych rbconfig readline resolv ripper securerandom set shellwords singleton socket stringio strscan syslog tempfile time timeout tmpdir tsort uri weakref yaml zlib')

const cut = (text, by, count) => text.split(by).slice(0, count).join(by)
const longest = (spec, names, by) => names.filter((name) => spec === name || spec.startsWith(name + by)).sort((a, b) => b.length - a.length)[0]

// A package's name by the language that asks for it: null when it comes with the language. needs is what the manifests
// ask for, by name.
const NAMES = {
  npm(spec) {
    if (/^(node|bun|virtual|data|file|blob|astro|cloudflare|deno):/.test(spec) || NODE.has(spec.split('/')[0])) return null
    if (/^(npm|jsr):/.test(spec)) return NAMES.npm(spec.replace(/^\w+:\/?/, '').replace(/(.)@[^/]*/, '$1'))
    return /^(@[\w.~-]+\/)?[\w.~-]+/.exec(spec)?.[0] ?? null
  },
  py: (spec) => (PYTHON.has(spec.split('.')[0]) || spec.startsWith('.') ? null : spec.split('.')[0]),
  go(spec, needs) {
    if (!spec.split('/')[0].includes('.')) return null
    return longest(spec, Object.keys(needs), '/') ?? cut(spec, '/', /^(github|gitlab|bitbucket)\./.test(spec) ? 3 : 2)
  },
  crate(spec) {
    const name = spec.split('::')[0]
    return /^(std|core|alloc|proc_macro|test|crate|self|super|Self)$/.test(name) || /^[A-Z]/.test(name) ? null : name
  },
  jvm: (spec) => (/^(java|javax|jdk|sun|kotlin|kotlinx|scala|groovy|android|dalvik)\./.test(`${spec}.`) ? null : cut(spec.replace(/\.[A-Z*].*$/, ''), '.', /^(com|org|io|net|dev|co|me|edu|gov|de|fr|nl)\./.test(spec) ? 3 : 2)),
  cs(spec, needs) {
    const all = Object.keys(needs)
    const asked = longest(spec, all, '.') ?? all.find((name) => name.startsWith(`${spec}.`))
    return asked ?? (/^(System|Microsoft|Windows)(\.|$)/.test(spec) ? null : cut(spec, '.', 2))
  },
  php: (spec) => (spec.includes('\\') ? cut(spec, '\\', 1) : null),
  ruby: (spec) => (RUBY.has(spec.split('/')[0]) || /^[.A-Z]/.test(spec) ? null : spec.split('/')[0]),
  dart: (spec) => (/^package:([^/]+)/.exec(spec)?.[1] ?? null),
  swift: (spec) => (/^(Foundation|Swift\w*|UIKit|AppKit|SwiftUI|Combine|XCTest|Testing|os|Darwin|Glibc|Dispatch|Core\w+|Observation|WebKit|MapKit|AV\w+|Security|Network|CryptoKit|StoreKit|PhotosUI|WidgetKit|Metal\w*|QuartzCore)$/.test(spec) ? null : spec),
}

// packageOf answers the outside package an import asks for, as {kind, name}; null for one of the language's own.
export function packageOf(kind, spec, needs = {}) {
  const name = NAMES[kind]?.(spec, needs)
  if (!name) return null
  if (kind !== 'py' && kind !== 'crate') return { kind, name }
  // A Python or Rust package is written with a dash where the code has an underscore.
  const same = (one) => one.toLowerCase().replace(/[-.]/g, '_')
  if (!WRITTEN.has(needs)) WRITTEN.set(needs, new Map(Object.keys(needs).toReversed().map((one) => [same(one), one])))
  return { kind, name: WRITTEN.get(needs).get(same(name)) ?? name }
}
const WRITTEN = new WeakMap() // what a manifest asks for, by the names the code writes

// ---- systems: [id, title, sort, the packages and images that talk to it]

const SYSTEMS = [
  ['postgres', 'PostgreSQL', 'database', 'npm:pg npm:postgres npm:pg-promise npm:slonik npm:@neondatabase/serverless npm:@vercel/postgres py:psycopg2 py:psycopg2-binary py:psycopg py:asyncpg go:github.com/lib/pq go:github.com/jackc/pgx crate:tokio-postgres crate:postgres jvm:org.postgresql ruby:pg cs:Npgsql image:postgres image:postgis'],
  ['mysql', 'MySQL', 'database', 'npm:mysql npm:mysql2 npm:mariadb py:pymysql py:mysqlclient py:MySQLdb go:github.com/go-sql-driver/mysql crate:mysql crate:mysql_async jvm:com.mysql ruby:mysql2 cs:MySqlConnector image:mysql image:mariadb'],
  ['sqlite', 'SQLite', 'database', 'npm:better-sqlite3 npm:sqlite3 npm:sql.js npm:@libsql/client py:aiosqlite go:github.com/mattn/go-sqlite3 go:modernc.org/sqlite crate:rusqlite ruby:sqlite3 cs:Microsoft.Data.Sqlite'],
  ['mongodb', 'MongoDB', 'database', 'npm:mongodb npm:mongoose py:pymongo py:motor go:go.mongodb.org/mongo-driver crate:mongodb jvm:com.mongodb ruby:mongoid cs:MongoDB.Driver image:mongo'],
  ['redis', 'Redis', 'cache', 'npm:redis npm:ioredis npm:@upstash/redis npm:bullmq npm:bull py:redis py:aioredis go:github.com/redis/go-redis go:github.com/go-redis/redis crate:redis jvm:redis.clients ruby:redis ruby:sidekiq cs:StackExchange.Redis image:redis image:valkey'],
  ['memcached', 'Memcached', 'cache', 'npm:memjs py:pymemcache go:github.com/bradfitz/gomemcache ruby:dalli image:memcached'],
  ['sql', 'SQL database', 'database', 'npm:knex npm:sequelize npm:typeorm npm:kysely npm:drizzle-orm npm:@prisma/client py:sqlalchemy py:sqlmodel py:peewee py:tortoise go:gorm.io/gorm go:github.com/jmoiron/sqlx crate:sqlx crate:diesel crate:sea-orm jvm:org.hibernate jvm:org.jooq cs:Microsoft.EntityFrameworkCore cs:Dapper'],
  ['elasticsearch', 'Elasticsearch', 'search', 'npm:@elastic/elasticsearch py:elasticsearch go:github.com/elastic/go-elasticsearch jvm:org.elasticsearch image:elasticsearch image:opensearch'],
  ['meilisearch', 'Meilisearch', 'search', 'npm:meilisearch py:meilisearch go:github.com/meilisearch/meilisearch-go crate:meilisearch-sdk ruby:meilisearch image:meilisearch'],
  ['typesense', 'Typesense', 'search', 'npm:typesense py:typesense go:github.com/typesense/typesense-go ruby:typesense image:typesense'],
  ['algolia', 'Algolia', 'search', 'npm:algoliasearch py:algoliasearch go:github.com/algolia/algoliasearch-client-go ruby:algolia'],
  ['qdrant', 'Qdrant', 'database', 'npm:@qdrant/js-client-rest py:qdrant-client py:qdrant_client go:github.com/qdrant/go-client crate:qdrant-client image:qdrant'],
  ['pinecone', 'Pinecone', 'database', 'npm:@pinecone-database/pinecone py:pinecone'],
  ['neo4j', 'Neo4j', 'database', 'npm:neo4j-driver py:neo4j go:github.com/neo4j/neo4j-go-driver jvm:org.neo4j image:neo4j'],
  ['mssql', 'SQL Server', 'database', 'npm:mssql npm:tedious py:pymssql go:github.com/microsoft/go-mssqldb cs:Microsoft.Data.SqlClient cs:System.Data.SqlClient image:mssql'],
  ['clickhouse', 'ClickHouse', 'database', 'npm:@clickhouse/client py:clickhouse-connect py:clickhouse_connect go:github.com/ClickHouse/clickhouse-go image:clickhouse'],
  ['dynamodb', 'DynamoDB', 'database', 'npm:@aws-sdk/client-dynamodb npm:@aws-sdk/lib-dynamodb npm:dynamoose image:dynamodb-local'],
  ['cassandra', 'Cassandra', 'database', 'npm:cassandra-driver py:cassandra-driver go:github.com/gocql/gocql image:cassandra'],
  ['kafka', 'Kafka', 'queue', 'npm:kafkajs py:kafka-python py:kafka py:confluent-kafka py:confluent_kafka py:aiokafka go:github.com/segmentio/kafka-go go:github.com/IBM/sarama crate:rdkafka jvm:org.apache.kafka cs:Confluent.Kafka image:kafka'],
  ['rabbitmq', 'RabbitMQ', 'queue', 'npm:amqplib py:pika py:aio-pika go:github.com/rabbitmq/amqp091-go jvm:com.rabbitmq ruby:bunny cs:RabbitMQ.Client image:rabbitmq'],
  ['nats', 'NATS', 'queue', 'npm:nats py:nats go:github.com/nats-io/nats.go crate:async-nats image:nats'],
  ['pubsub', 'Google Pub/Sub', 'queue', 'npm:@google-cloud/pubsub go:cloud.google.com/go/pubsub'],
  ['etcd', 'etcd', 'database', 'npm:etcd3 py:etcd3 go:go.etcd.io/etcd image:etcd'],
  ['sqs', 'Amazon SQS', 'queue', 'npm:@aws-sdk/client-sqs'],
  ['s3', 'Amazon S3', 'storage', 'npm:@aws-sdk/client-s3 npm:minio go:github.com/aws/aws-sdk-go-v2/service/s3 image:minio'],
  ['aws', 'Amazon Web Services', 'service', 'npm:aws-sdk py:boto3 py:botocore go:github.com/aws/aws-sdk-go go:github.com/aws/aws-sdk-go-v2 jvm:software.amazon.awssdk'],
  ['gcs', 'Google Cloud Storage', 'storage', 'npm:@google-cloud/storage go:cloud.google.com/go/storage'],
  ['stripe', 'Stripe', 'service', 'npm:stripe npm:@stripe/stripe-js py:stripe go:github.com/stripe/stripe-go jvm:com.stripe ruby:stripe cs:Stripe.net php:Stripe host:api.stripe.com'],
  ['paypal', 'PayPal', 'service', 'npm:@paypal/paypal-js npm:@paypal/checkout-server-sdk host:api.paypal.com host:api-m.paypal.com'],
  ['twilio', 'Twilio', 'service', 'npm:twilio py:twilio go:github.com/twilio/twilio-go ruby:twilio-ruby host:api.twilio.com'],
  ['sendgrid', 'SendGrid', 'service', 'npm:@sendgrid/mail py:sendgrid go:github.com/sendgrid/sendgrid-go host:api.sendgrid.com'],
  ['smtp', 'Mail server', 'service', 'npm:nodemailer ruby:mail go:gopkg.in/gomail.v2'],
  ['resend', 'Resend', 'service', 'npm:resend py:resend host:api.resend.com'],
  ['anthropic', 'Claude', 'service', 'npm:@anthropic-ai/sdk py:anthropic go:github.com/anthropics/anthropic-sdk-go host:api.anthropic.com'],
  ['openai', 'OpenAI', 'service', 'npm:openai py:openai go:github.com/openai/openai-go go:github.com/sashabaranov/go-openai host:api.openai.com'],
  ['gemini', 'Gemini', 'service', 'npm:@google/genai npm:@google/generative-ai py:google-genai py:google-generativeai go:google.golang.org/genai host:generativelanguage.googleapis.com'],
  ['supabase', 'Supabase', 'service', 'npm:@supabase/supabase-js py:supabase'],
  ['firebase', 'Firebase', 'service', 'npm:firebase npm:firebase-admin py:firebase-admin py:firebase_admin go:firebase.google.com/go'],
  ['auth0', 'Auth0', 'service', 'npm:auth0 npm:@auth0/auth0-react npm:@auth0/nextjs-auth0'],
  ['sentry', 'Sentry', 'service', 'npm:@sentry/node npm:@sentry/react npm:@sentry/browser npm:@sentry/nextjs py:sentry-sdk py:sentry_sdk go:github.com/getsentry/sentry-go ruby:sentry-ruby'],
  ['github', 'GitHub', 'service', 'npm:octokit npm:@octokit/rest npm:@octokit/core py:PyGithub go:github.com/google/go-github host:api.github.com'],
  ['slack', 'Slack', 'service', 'npm:@slack/web-api npm:@slack/bolt py:slack-sdk py:slack_sdk go:github.com/slack-go/slack host:slack.com host:hooks.slack.com'],
  ['posthog', 'PostHog', 'service', 'npm:posthog-js npm:posthog-node py:posthog go:github.com/posthog/posthog-go'],
  ['temporal', 'Temporal', 'service', 'npm:@temporalio/client npm:@temporalio/worker py:temporalio go:go.temporal.io/sdk image:temporal'],
]
const BY_NAME = new Map(SYSTEMS.flatMap(([id, title, sort, names]) => names.split(' ').map((name) => [name.toLowerCase(), { id, title, sort }])))

// The databases a mapper of tables may stand for: where the project shows just one of them, it is that one.
export const SQL = ['postgres', 'mysql', 'sqlite', 'mssql']

// systemOf is the system an outside package or a host leads to; null for a plain package.
export function systemOf(kind, name) {
  const asked = `${kind}:${name}`.toLowerCase()
  if (BY_NAME.has(asked)) return BY_NAME.get(asked)
  // A Go module may end with its version, and an address lead to a part of a module.
  for (const [known, system] of kind === 'go' ? BY_NAME : []) if (known.startsWith('go:') && asked.startsWith(`${known}/`)) return system
  if (kind === 'host') return { id: `host-${name}`, title: name, sort: 'service' }
  return null
}

// systemOfImage is the same for the image of a container: docker.io/library/postgres:16 is PostgreSQL.
export function systemOfImage(image) {
  const name = image.replace(/[@:][^/]*$/, '').split('/').pop().toLowerCase()
  for (const [known, system] of BY_NAME) if (known.startsWith('image:') && (name === known.slice(6) || name.startsWith(`${known.slice(6)}-`))) return system
  return null
}
