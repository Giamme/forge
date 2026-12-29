"""Says in words that nothing answered at an address, as the app does (dash/internal/reach). What Python writes of it is for people
who know networks: "<urlopen error [Errno -2] Name or service not known>"."""
from __future__ import annotations

import errno
import re
import urllib.parse

NO_WAY = (errno.ENETDOWN, errno.ENETUNREACH, errno.EHOSTDOWN, errno.EHOSTUNREACH)


def unreached(url: str, error) -> str | None:
    """The sentence for a request to `url` that came to no answer: no network, no such name, nothing at the address, no answer in
    time. None when `error` is something else, as when a server or a proxy did answer: what that said is what helps."""
    import socket   # here, not above: most commands that load this ask no server
    reason = getattr(error, 'reason', None) or error
    slow = isinstance(reason, (TimeoutError, socket.timeout))   # two classes before Python 3.10
    if not slow and not isinstance(reason, (socket.gaierror, ConnectionError)) and getattr(reason, 'errno', None) not in NO_WAY:
        return None
    host = urllib.parse.urlsplit(url).hostname or ''
    name = 'GitHub' if re.search(r'(^|\.)github(usercontent)?\.com$', host) else host
    why = 'no answer in time' if slow else getattr(reason, 'strerror', None) or str(reason)
    return f'{name} cannot be reached. This computer seems to be offline, or {name} is down ({why})'


def words(url: str, error) -> str:
    """The same sentence, else what `error` says by itself, cut to a line or two: of an answer its number too ("HTTP Error 503:
    Service Unavailable"), and of what stopped the request only the reason."""
    says = error if hasattr(error, 'code') else getattr(error, 'reason', None) or error
    return unreached(url, error) or str(says)[:200]
