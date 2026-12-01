"""
Builds src/lyrics/words.txt: the most common English words with how they are
pronounced, for syllable counts, stress checks and rhyme suggestions.

Inputs (downloaded by hand, not committed):
  - wordfreq 3.1.1, file wordfreq/data/small_en.msgpack.gz (word frequency
    ranking; data CC BY-SA 4.0, Robyn Speer, https://github.com/rspeer/wordfreq)
  - cmu-pronouncing-dictionary 3.0.0 (npm), index.js (CMU Pronouncing
    Dictionary, BSD-style licence, Carnegie Mellon University)

Run:  PYTHONPATH=<dir with msgpack> python3 scripts/build-word-data.py <small_en.msgpack.gz> <cmu index.js>

Output: one line per word, most common first:
  word stress phones-of-the-rhyme
  e.g. "tonight 01 AY T"  (stress: 0 unstressed, 1 main stress, 2 lighter stress)
"""
import gzip
import json
import re
import sys

import msgpack

LIMIT = 20000

freq_path, cmu_path = sys.argv[1], sys.argv[2]
buckets = msgpack.unpackb(gzip.open(freq_path).read(), raw=False)[1:]
ranked = [w for bucket in buckets for w in bucket]

text = open(cmu_path, encoding='utf-8').read()
body = text[text.index('= {') + 2 : text.rindex('}') + 1]
cmu = json.loads(body)

out = []
for word in ranked:
    if not re.fullmatch(r"[a-z]+(?:'[a-z]+)?", word):
        continue
    phones = cmu.get(word)
    if not phones:
        continue
    phones = phones.split()
    stresses = [p[-1] for p in phones if p[-1].isdigit()]
    if not stresses:
        continue
    # The rhyme: from the last vowel with main stress (or, failing that, any stress) to the end.
    idx = None
    for mark in ('1', '2', '0'):
        for i in range(len(phones) - 1, -1, -1):
            if phones[i].endswith(mark):
                idx = i
                break
        if idx is not None:
            break
    rhyme = ' '.join(re.sub(r'\d', '', p) for p in phones[idx:])
    out.append(f"{word} {''.join(stresses)} {rhyme}")
    if len(out) >= LIMIT:
        break

with open('src/lyrics/words.txt', 'w', encoding='utf-8') as f:
    f.write('\n'.join(out) + '\n')
print(len(out), 'words')
