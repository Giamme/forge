"""where.py FOLDER: what those traces come to, for each process the places it was in, and for how long"""
from collections import Counter
from pathlib import Path
import re
import sys
for path in sorted(Path(sys.argv[1]).glob('*.txt')):
    head, *dumps = re.split(r'^Timeout \(.*\n', path.read_text(errors='replace'), flags=re.M)
    places = Counter()
    for dump in dumps:
        main = [re.sub(r'.*[\\/]', '', line.strip().replace('"', '')) for line in dump.split('Thread ')[-1].splitlines()[1:]]
        places[' < '.join(main[:5])] += 1
    if len(dumps) > 1:
        print(f'{len(dumps) / 2:.1f} s  {path.name}  {head.strip()[:150]}')
        for place, count in places.most_common(4):
            print(f'      {count / 2:.1f} s  {place}')
