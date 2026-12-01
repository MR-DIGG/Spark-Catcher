# Sources of words.txt

`words.txt` lists the 20,000 most common English words (that have a known
pronunciation) with their stress pattern and rhyme sound. It is made by
`scripts/build-word-data.py` from:

- **wordfreq 3.1.1** by Robyn Speer, for how common each word is.
  Data licensed CC BY-SA 4.0. https://github.com/rspeer/wordfreq
- **The CMU Pronouncing Dictionary** (via the npm package
  cmu-pronouncing-dictionary 3.0.0), for pronunciations.
  Copyright Carnegie Mellon University, BSD-style licence.
  http://www.speech.cs.cmu.edu/cgi-bin/cmudict

Because of the wordfreq data, `words.txt` is shared under CC BY-SA 4.0.
