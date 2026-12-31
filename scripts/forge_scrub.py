"""Personal data out of a captured page: what looks like it is replaced, and the page keeps its look.

A capture of a running app (`forge screens capture`) shows what its database holds: people's names and addresses, their
numbers, the keys in their settings. None of that belongs in a design. `Scrubber` is told every text, field and picture of
a page (forge_capture.js, `gather`) and says what stands there instead: as long as before and of the same shape, letter for
letter and digit for digit, so that the page is laid out as it was, and the same for the same value on every screen.

What is replaced: email addresses, telephone numbers, amounts of money, long numbers, ids, tokens and keys, wherever they
are; people's names where something beside them says that they are one: an email address, a picture of somebody, the head
of a column, the name of a field. `kept` lists the texts that look like a name or an address of a street with nothing beside
them that says so. Nobody but the person who made the capture can tell those from the names of things.

What a value turns into depends on a secret of this computer (`salt`), kept with forge's own data and never in the project:
without it a short number could be found again by trying them all.
"""
from __future__ import annotations

from collections import Counter
import hashlib
import hmac
import re
import string

EMAIL = re.compile(r'[\w.+%-]+@[\w-]+(?:\.[\w-]+)+', re.UNICODE)
MONEY = r'[$€£¥₹₽₩₺₪฿₫₴₦]|\b(?:USD|EUR|GBP|CHF|JPY|CNY|CAD|AUD|NZD|SEK|NOK|DKK|PLN|CZK|HUF|RON|BRL|MXN|INR|SGD|HKD|ZAR|TRY|AED|SAR)\b|\bkr\b|\bzł\b'
NUMBER = r'\d{1,3}(?:[ .,\'’\u00a0\u202f]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?'
AMOUNT = re.compile(rf'(?:{MONEY})\s?[-−–]?\s?(?:{NUMBER})(?!\d)|(?<![\w.,])(?:{NUMBER})\s?(?:{MONEY})')
PHONE = re.compile(r'(?<![\w/#.,:-])(?:\+|00)?\(?\d{1,4}\)?(?:[ .\-/\u00a0]?\(?\d{1,4}\)?){2,6}(?![\w/]|[.,:]\d)')
UUID = re.compile(r'\b[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}\b')
JWT = re.compile(r'\beyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]*')
KEY = re.compile(r'\b(?:sk|pk|rk|ghp|gho|ghs|ghu|github_pat|glpat|xox[abpr]|AKIA|ASIA|AIza|whsec|npm|key|tok|token|secret)[-_]?[A-Za-z0-9_\-]{12,}\b')
PREFIXED = re.compile(r'\b[a-z]{2,8}_[A-Za-z0-9]{6,}\b')
IBAN = re.compile(r'\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b')
CARD = re.compile(r'(?<![\w-])\d{4}(?:[ -]\d{4}){2,4}(?![\w-])')
LONG = re.compile(r'(?<![\w.,:/-])\d{7,}(?![\w]|[.,:]\d)')
MIXED = re.compile(r'(?<![\w/.-])(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{20,}(?![\w-])')
HEXES = re.compile(r'\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{12,}\b')
ADDRESS = re.compile(r'(?<![\w.])(?!127\.|0\.0\.0\.0|255\.)(?:\d{1,3}\.){3}\d{1,3}(?![\w.])')
HOME = re.compile(r'((?:/Users|/home)/|[A-Za-z]:\\Users\\)([^/\\\s"\'<>:]+)')
DATE = re.compile(r'\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.](?:\d{4}|\d{2})(?!\d)|(?:19|20)\d{2}\s?[-–]\s?(?:19|20)\d{2}|\d{1,2}:\d{2}')
SECRET = re.compile(r'token|key|secret|pass|auth|session|sig(?:nature)?|credential|code|jwt|otp|x-amz|sas|nonce|state', re.IGNORECASE)

WORD = r"[^\W\d_a-z][\w'’-]*\.?"
JOINS = r'(?:de|da|di|do|dos|del|della|der|den|van|von|la|le|al|bin|ben|ibn|ter|af|e|y)'
NAME = re.compile(rf'{WORD}(?:\s+(?:{JOINS}\s+){{0,2}}{WORD}){{1,3}}')
ONE_NAME = re.compile(r"[^\W\d_a-z][^\W\d_]*(?:['’-][^\W\d_]+)*")
GREETING = re.compile(rf'\b(?:hi|hello|hey|dear|welcome(?: back)?|good (?:morning|afternoon|evening)|ciao|buongiorno|bentornat[oa]|hallo|bonjour|hola)[,!]?\s+'
                      rf'({WORD}(?:\s+{WORD})?)', re.IGNORECASE)
BY = re.compile(rf'\b(?:by|from|assigned to|created by|updated by|invited by|owner:|author:|di|da|von|par|por)\s+({WORD}\s+{WORD})')
# What stands on buttons, in menus and over tables: a text with one of these is no name.
WORDS = frozenset('''about access account accounts action actions active activity add admin administrator agent alert alerts all amount analytics and api app
apply apps archive assets back balance bank billing blog board boards bold book brand bug build business buy calendar call campaign cancel card cards
cart case catalog category center change channel channels chart charts chat check checkout choose city clear client clients close cloud code collection
comment comments community company compare complete component components config contact contacts content continue copy cost country create credit current
custom customer customers daily dark dashboard data database date day days deal default delete deliver delivery deploy design details developer device
direct discount docs document documents domain done download draft drafts edit editor email empty end enter error event events example explore export
extension extensions failed feature features feedback file files filter filters find first follow for form free from full gallery general get getting go
goal group groups guide health help hide high history home hosting how image images import in inbox info input insights install integration integrations
inventory invite invoice invoices issue issues item items job jobs join journal key keys kitchen label language last latest launch layout learn legal less
library light link links list live loading location log login logout low mail main manage management manager map market marketing members menu message messages
method missing mobile mode model models month monthly more music my name network new news next no not note notes notification notifications number of
off office offer on online open optional or order orders other our out overview owner page pages paid parts password pay payment payments pending people
performance personal phone photo photos picture pin plan plans platform play please policy popular post posts preferences press preview price prices pricing
primary print privacy private pro process product products profile progress project projects public publish purchase quality queue quick rate read ready
recent red refresh region release remove rename report reports request requests reset resources restore results return review reviews role room row run runs sales save
schedule screen screens search section security see select send server service services session set settings setup share shipping shop show sign site size
skip sort source spend staff standard start started starter status step stock stop storage store stories street style submit subscribe subscription success
summary super support switch system tab table tag tags task tasks team teams template templates terminal terms test testing text the theme this time title to
today token tokens tool tools top total track traffic transfer trial type unread update updates upgrade upload usage use user users vat version video view
views visit visitors warehouse warning web website week weekly welcome what when where width with work workflow workspace write year yearly yes you your zone
january february march april may june july august september october november december monday tuesday wednesday thursday friday saturday sunday
north south east west united states kingdom new york san francisco los angeles hong kong great britain'''.split())
STREET = re.compile(r'\b\d{1,5}[A-Za-z]?,?\s+(?:[\w.\'’-]+\s+){1,4}(?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|boulevard|blvd|way|court|square|place|terrace)\b'
                    r'|\b(?:via|viale|piazza|corso|rue|avenue|calle|plaza|rua)\s+(?:[\w.\'’-]+\s+){1,5}\d{1,5}\b'
                    r'|\b[\w-]+(?:stra(?:ß|ss)e|platz|weg|gasse|straat|laan)\s+\d{1,4}\b', re.IGNORECASE)

# What a field, a column or a line above says of its value.
PERSON = re.compile(r'full.?name|first.?name|last.?name|given.?name|family.?name|sur.?name|nick.?name|middle.?name|user.?name|your name|card.?holder|customer|client\b|contact|'
                    r'owner|assignee|assigned|author|employee|member|patient|student|driver|recipient|sender|created by|updated by|reviewer|manager|person|people|user\b|'
                    r'\bcc-name|cognome|nome|vorname|nachname|\bnom\b|pr[ée]nom|nombre|apellido', re.IGNORECASE)
MAYBE = re.compile(r'^\W*name\W*$', re.IGNORECASE)
MONEYS = re.compile(r'amount|price|total|balance|revenue|salary|cost|fee|paid|spent|budget|income|payment|value|importo|prezzo|totale|saldo|betrag|preis|montant|prix|precio', re.IGNORECASE)
PLACE = re.compile(r'address|street|city|town|zip|postal|post.?code|indirizzo|via\b|citt|cap\b|stra(?:ß|ss)e|plz|ort\b|adresse|rue|ville|direcci', re.IGNORECASE)
PRIVATE = re.compile(r'phone|mobile|\btel|birth|\bdob\b|tax|\bvat|iban|account|\bssn\b|passport|licen[cs]e|card|cvc|cvv|secret|token|\bkey\b|password|social|national|fiscal', re.IGNORECASE)

GIVEN = {2: 'Bo Jo Al Ed', 3: 'Ana Leo Mia Max Ida Tom Eva Ben Amy Kai', 4: 'Nora Luca Emma Hugo Rosa Otto Lena Theo Alma Noah',
         5: 'Clara Simon Elena Oscar Greta Felix Marta Aaron Paula Bruno', 6: 'Sofia  Martin Amelia Julian Carmen Daniel Monica Robert Stella Victor',
         7: 'Camilla Antonio Matilda Gabriel Annette Bernard Juliana Raymond', 8: 'Penelope Benjamin Caroline Leonardo Angelica Santiago',
         9: 'Charlotte Alexander Valentina Sebastian Josephine Frederick', 10: 'Antoinette Maximilian Clementine Bartolomeo'}
FAMILY = {2: 'Li Wu Ng Xu', 3: 'Kim Lee Fox Ray Hay', 4: 'Berg Cole Hart Lind Moss Reed Wolf Ward', 5: 'Adler Blake Costa Evans Grant Moore Rossi Stone',
          6: 'Archer Becker Carter Dalton Fisher Harper Marino Parker', 7: 'Andrews Barrett Coleman Fischer Gardner Lambert Morelli Sanders',
          8: 'Anderson Bergmann Campbell Ferretti Holloway Marshall Sullivan', 9: 'Abernathy Blackwood Christian Hutchison Lindstrom Whitfield',
          10: 'Castellano Fitzgerald Hutchinson Montgomery Richardson'}


class Scrubber:
    """What stands in place of what. One for a whole capture: what it has learned on one page it knows on the next."""

    def __init__(self, salt: bytes = b'forge', keep: bool = False):
        self.salt, self.keep = salt, keep
        self.counts, self.kept, self.names, self.known = Counter(), {}, {}, set()

    # --- one value ----------------------------------------------------------------------------------------------------

    def noise(self, value: str) -> bytes:
        """As many numbers as anybody needs, always the same ones for the same value."""
        out, i = b'', 0
        while len(out) < len(value) + 8:
            out += hmac.new(self.salt, f'{i}:{value}'.encode(), hashlib.sha256).digest()
            i += 1
        return out

    def shape(self, value: str, spare: int = 0, letters: str = string.ascii_lowercase) -> str:
        """`value` with other letters and other digits; its first `spare` characters stay."""
        noise, out = self.noise(value), []
        for i, c in enumerate(value):
            n = noise[i]
            if i < spare:
                out.append(c)
            elif c.isdigit():
                first = i == 0 or not value[i - 1].isdigit()
                out.append(self.other(c, '123456789' if first and c != '0' else string.digits, n) if not (c == '0' and first) else c)
            elif c.isalpha():
                low = self.other(c.lower(), letters, n)
                out.append(low.upper() if c.isupper() else low)
            else:
                out.append(c)
        return ''.join(out)

    @staticmethod
    def other(c: str, among: str, n: int) -> str:
        among = among.replace(c, '') or among
        return among[n % len(among)]

    def amount(self, text: str) -> str:
        """Another number of as many digits; cents that are none stay none."""
        head = re.match(r'(.*\d)([.,])(00?)(\D*)$', text, re.DOTALL)
        digits = lambda part: self.shape(re.sub(r'[A-Za-z]', '\x00', part)) if not re.search(r'[A-Za-z]', part) else \
            re.sub(r'[\d][\d.,\' \u00a0\u202f’]*', lambda found: self.shape(found.group()), part)      # the currency's own letters stay
        return digits(head.group(1)) + head.group(2) + head.group(3) + head.group(4) if head else digits(text)

    def word(self, word: str, family: bool) -> str:
        """Another first or last name of the same length."""
        bare = word.rstrip('.')
        listed = (FAMILY if family else GIVEN).get(len(bare), '').split()
        listed = [name for name in listed if name.lower() != bare.lower()]
        noise = self.noise(bare.lower())
        if len(bare) == 1:
            made = self.other(bare, string.ascii_uppercase, noise[0])
        elif listed:
            made = listed[noise[0] % len(listed)]
        else:                                         # one that can be said: consonants and vowels in turn
            made = ''.join('aeiou'[noise[i] % 5] if i % 2 else 'bdfglmnprstv'[noise[i] % 12] for i in range(len(bare))).capitalize()
        return (made.upper() if bare.isupper() and len(bare) > 1 else made if bare[0].isupper() else made.lower()) + word[len(bare):]

    def person(self, name: str) -> str:
        name = ' '.join(name.split())
        if name not in self.names:
            words = name.split(' ')
            put = [word if re.fullmatch(JOINS, word) else self.word(word, i > 0) for i, word in enumerate(words)]
            self.names[name] = ' '.join(put)
            for word, to in zip(words, put):          # on its own too: "Hi Ada"
                if len(word) > 2 and word.lower() not in WORDS and not re.fullmatch(JOINS, word):
                    self.names.setdefault(word, to)
        return self.names[name]

    def email(self, email: str) -> str:
        user, _at, host = email.partition('@')
        labels = host.split('.')
        ends = 2 if len(labels) > 2 and labels[-2] in ('co', 'com', 'ac', 'gov', 'org', 'net') else 1
        told = [''.join(('example' * 5)[i] for i in range(len(label))) if i < len(labels) - ends else label for i, label in enumerate(labels)]
        parts = re.split(r'([._+%-]|\d+)', user)
        words = [part for part in parts if part.isalpha()]
        put = [self.names[known].lower() if part.isalpha() and (known := part.capitalize()) in self.names and len(self.names[known]) == len(part) else
               self.word(part, words.index(part) > 0).lower() if part.isalpha() else self.shape(part) for part in parts]
        return ''.join(put) + '@' + '.'.join(told)

    # --- a text ---------------------------------------------------------------------------------------------------------

    def patterns(self, text: str) -> str:
        """`text` without what can be told by its shape alone."""
        spots, taken = [], []

        def find(what: str, pattern, put, test=None) -> None:
            for found in pattern.finditer(text):
                span = found.span()
                if any(span[0] < end and begin < span[1] for begin, end in taken) or test and not test(found.group()):
                    continue
                taken.append(span)
                spots.append((span, put(found.group()), what))

        def is_phone(value: str) -> bool:
            digits = re.sub(r'\D', '', value)
            if DATE.search(value) or not 8 <= len(digits) <= 15:
                return False
            return value[0] in '+(' or value.startswith('00') or len(re.findall(r'\d+', value)) in (2, 3, 4, 5) and '/' not in value and value.count('.') != 1
        find('emails', EMAIL, self.email)
        find('ids', JWT, lambda value: self.shape(value, 3))
        find('ids', KEY, lambda value: self.shape(value, len(re.match(r'[A-Za-z]+[-_]?', value).group()) if re.match(r'[A-Za-z]+[-_]', value) else 4))
        find('ids', UUID, lambda value: self.shape(value, letters='abcdef'))
        find('ids', PREFIXED, lambda value: self.shape(value, value.index('_') + 1), lambda value: re.search(r'\d', value) and re.search(r'[a-z]', value.split('_')[1], re.I))
        find('numbers', IBAN, lambda value: self.shape(value, 2), lambda value: sum(c.isdigit() for c in value) >= 10)
        find('numbers', CARD, self.shape)
        find('amounts', AMOUNT, self.amount)
        find('ids', HEXES, lambda value: self.shape(value, letters='abcdef'))
        find('ids', MIXED, self.shape, looks_made)
        find('phones', PHONE, lambda value: self.shape(value, 1 if value[0] == '+' else 0), is_phone)
        find('numbers', LONG, self.shape)
        find('ids', ADDRESS, lambda value: '.'.join(str(1 + self.noise(value)[i] % (9 if len(part) == 1 else 89 if len(part) == 2 else 100) + (0 if len(part) == 1 else 9 if len(part) == 2 else 99))
                                                     for i, part in enumerate(value.split('.'))))
        for found in HOME.finditer(text):
            if found.group(2) not in ('Shared', 'runner', 'user', 'me', 'you', 'app'):
                taken.append(found.span(2))
                spots.append((found.span(2), self.word(found.group(2), False).lower() if found.group(2).isalpha() else self.shape(found.group(2)), 'names'))
        for (begin, end), put, what in sorted(spots, reverse=True):
            if put != text[begin:end]:
                self.counts[what] += 1
            text = text[:begin] + put + text[end:]
        return text

    def named(self, text: str) -> str:
        """`text` with the names that are known by now replaced."""
        known = [name for name in self.names if name in text]
        if not known:
            return text
        found = re.compile(r'(?<!\w)(?:' + '|'.join(re.escape(name) for name in sorted(known, key=len, reverse=True)) + r')(?!\w)')

        def put(match) -> str:
            self.counts['names'] += 1
            return self.names[match.group()]
        return found.sub(put, text)

    # --- a page ---------------------------------------------------------------------------------------------------------

    def page(self, items: list) -> list:
        """[(id, what stands there now)] for what forge_capture.js gathered: only where something changes."""
        if self.keep:
            return []
        self.learn(items)
        put = []
        for item in items:
            text = item.get('text') or ''
            if item['kind'] == 'picture':
                self.counts['pictures'] += 1
                put.append((item['id'], ''))
                continue
            now = self.item(item, text)
            if now != text:
                put.append((item['id'], now))
        return put

    def item(self, item: dict, text: str) -> str:
        field, kind = item.get('label') or '', item['kind']
        if kind == 'value':
            if item.get('type') == 'password':
                return 'x' * len(text)
            said = f'{field} {item.get("type")}'
            if PRIVATE.search(said) or PLACE.search(said):
                self.counts['fields'] += 1
                return self.shape(self.patterns(text)) if not EMAIL.search(text) else self.patterns(text)
        if item.get('round') and text.strip().isupper() and text.strip().isalpha():
            letters = text.strip()
            whose = next((to for name, to in self.names.items() if initials(name) == letters), None)
            self.counts['names'] += 1
            put = initials(whose) if whose else ''.join(self.other(c, string.ascii_uppercase, n) for c, n in zip(letters, self.noise(letters)))
            return text.replace(letters, put if len(put) == len(letters) else letters[::-1])
        if kind == 'text' and re.fullmatch(rf'\s*[-−–]?\s*(?:{NUMBER})\s*[kKmMbB]?\s*', text) and \
                (re.search(rf'(?:{MONEY})\s*[-−–]?$', item.get('before') or '') or re.match(rf'(?:{MONEY})', item.get('after') or '') or MONEYS.search(item.get('head') or '')):
            self.counts['amounts'] += 1
            return self.amount(text)
        now = self.named(self.patterns(text))
        if now == text and kind in ('text', 'value'):
            self.doubt(text)
        return now

    def learn(self, items: list) -> None:
        """Which texts of the page are the names of people."""
        rows = {}
        for item in items:
            if item.get('group'):
                rows.setdefault(item['group'], []).append(item)
        for item in items:
            text = ' '.join((item.get('text') or '').split())
            if item['kind'] == 'value' and PERSON.search(item.get('label') or '') and not EMAIL.search(text) and len(text) < 60 and ONE_NAME.match(text):
                self.person(text)
            for found in GREETING.finditer(text):
                name = ' '.join(word for word in found.group(1).split() if word.lower() not in WORDS)
                if name:
                    self.person(name)
            for found in BY.finditer(text):
                if looks_like_a_name(found.group(1)):
                    self.person(found.group(1))
            before = item.get('before') or ''
            head = item.get('head') or (before if before.endswith(':') or len(before) < 20 and PERSON.fullmatch(before.strip(' :')) else '')
            if item['kind'] == 'text' and head and PERSON.search(head) and looks_like_a_name(text):
                self.person(text)
            if item['kind'] == 'picture' and looks_like_a_name(re.sub(r"(?i)(?:['’]s)?\s*(?:avatar|photo|picture|profile)(?: of)?\s*", ' ', text).strip(), True):
                self.person(re.sub(r"(?i)(?:['’]s)?\s*(?:avatar|photo|picture|profile)(?: of)?\s*", ' ', text).strip())
        for row in rows.values():
            texts = [(i, ' '.join((item.get('text') or '').split())) for i, item in enumerate(row) if item['kind'] == 'text']
            emails = [(i, email) for i, item in enumerate(row) if item['kind'] != 'value' for email in EMAIL.findall(item.get('text') or '')]
            pinned = [item for item in row if item.get('round') and (item.get('text') or '').strip().isalpha()]
            spots = [i for i, _email in emails] + [i for i, item in enumerate(row) if item['kind'] == 'picture' or item in pinned]
            parts = {part.lower() for _i, email in emails for part in re.split(r'[._+%\d-]+', email.split('@')[0]) if len(part) > 2}
            names = [(i, text) for i, text in texts if looks_like_a_name(text) or ONE_NAME.fullmatch(text) and text.lower() in parts]
            sure = [text for _i, text in names if any(word.lower() in part or part in word.lower() for word in text.split() if len(word) > 2 for part in parts)]
            sure += [text for _i, text in names if any(initials(text) == item['text'].strip().upper() for item in pinned)]
            near = [text for i, text in sorted(names, key=lambda one: min((abs(one[0] - spot) for spot in spots), default=99)) if any(abs(i - spot) <= 2 for spot in spots)]
            for name in sure or near[:1]:
                self.person(name)

    def doubt(self, text: str) -> None:
        """Note a text that may be personal, with nothing beside it that says so."""
        text = ' '.join(text.split())
        if text and len(text) <= 60 and len(self.kept) < 60 and (looks_like_a_name(text) or STREET.search(text)):
            self.kept[text] = True

    def link(self, address: str) -> str:
        """An address that a page links to, or a file's, without what is personal in it."""
        address = plain_address(address)
        if self.keep or not address:
            return address
        scheme = re.match(r'(?i)(mailto|tel|sms):(.*)', address)
        if scheme and scheme.group(1).lower() == 'mailto':
            return 'mailto:' + self.patterns(scheme.group(2).split('?')[0])
        if scheme:
            self.counts['phones'] += 1
            return f'{scheme.group(1)}:{self.shape(scheme.group(2), 1 if scheme.group(2).startswith("+") else 0)}'
        return self.patterns(address)

    def told(self) -> dict:
        return {what: self.counts[what] for what in ('emails', 'phones', 'amounts', 'numbers', 'ids', 'names', 'fields', 'pictures') if self.counts[what]}


def initials(name: str) -> str:
    words = [word for word in (name or '').split() if word[0].isupper()]
    return (words[0][0] + words[-1][0] if len(words) > 1 else words[0][:1] if words else '').upper()


def looks_like_a_name(text: str, one: bool = False) -> bool:
    text = text.strip()
    if len(text) > 40 or not (NAME.fullmatch(text) or one and ONE_NAME.fullmatch(text)):
        return False
    words = [word.strip(".'’").lower() for word in re.split(r'[\s-]+', text)]
    return not any(word in WORDS for word in words) and not text.isupper()


def looks_made(value: str) -> bool:
    """A long run of letters and digits that nobody wrote: not a class name, a date or a slug of words."""
    parts = [part for part in re.split(r'[-_]', value) if part]
    if len(parts) > 2 and sum(part.isalpha() and part.islower() or part.isdigit() for part in parts) > len(parts) / 2:
        return False
    turns = sum(a.isdigit() != b.isdigit() or a.islower() != b.islower() for a, b in zip(value, value[1:]))
    return turns >= 5


def plain_address(address: str) -> str:
    """An address without what lets somebody in: a token in its query, a user in its host."""
    address = re.sub(r'(?i)^([a-z][\w+.-]*://)[^/@\s]+@', r'\1', address)
    base, mark, tail = address.partition('#')
    if not mark or '?' in tail:                                     # an app may keep its route behind the #: /#/runs?token=...
        return without_secrets(base) + mark + without_secrets(tail)
    left = [part for part in tail.split('&') if '=' not in part or not SECRET.search(part.partition('=')[0])]     # #access_token=..., but #keyboard stays
    return without_secrets(base) + (mark + '&'.join(left) if left else '')


def without_secrets(address: str) -> str:
    base, _mark, query = address.partition('?')
    left = [part for part in query.split('&') if part and not SECRET.search(part.partition('=')[0])]
    return base + ('?' + '&'.join(left) if left else '')


def plain_words(text: str) -> str:
    """A sentence, with every address in it without what lets somebody in: an error quotes the address that failed."""
    return re.sub(r'''[^\s"'()<>]*(?:[?#]|://)[^\s"'()<>]+?(?=[:,.;]*(?:[\s"'()<>]|$))''', lambda found: plain_address(found[0]), text)
