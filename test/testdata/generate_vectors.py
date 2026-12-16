"""Generate vectors.json, the test vectors for codecard.js, from the original Python implementation.

semirandom_table below is copied unchanged from codecard/cli.py of the original Python
implementation (commit e1fbacf), so codecard.js is checked against the real thing rather than a
port of it. Run with any Python 3.9+ and no dependencies:

    python3 test/testdata/generate_vectors.py > test/testdata/vectors.json

The output is deterministic, so rerunning it must not change vectors.json.
"""

import collections
import hashlib
import json
import random
import string
import sys

full_samples = len(string.ascii_uppercase) // len(string.digits)


# --- Copied from codecard/cli.py (e1fbacf) ---------------------------------------------------
def semirandom_table(salt, code, key):
    """Generate a semi-random table - fit a known numeric key to a codeword

    This works by matching digits to the letters. However, since digits can duplicate, we still achieve a decent level of entropy
    across multiple cards.
    """
    # Semi-random tables could leak information if multiple dis-similar cards generate for the same code/key combination.
    # Therefore although they are randomized, it is deterministic - the number generator is seeded with a hash of a salt, key and code.

    if len(salt.encode()) < 16:
        raise Exception(f"Please set a salt which is at least 16 bytes long (yours: {len(salt.encode())} bytes)")

    h = hashlib.sha256()
    h.update(salt.encode("utf8"))
    h.update(code.encode("utf8"))
    h.update(key.encode("utf8"))

    rand = random.Random(h.digest())

    SRC_TABLE = {string.ascii_uppercase[idx]: string.digits[idx % 10] for idx in
                 range(full_samples * len(string.digits))}
    SRC_TABLE |= {letter: rand.choice(string.digits) for letter in
                  string.ascii_uppercase[full_samples * len(string.digits):]}

    if len(key) < len(code):
        raise Exception("The password key must be at least as long as the code.")
    code_table = SRC_TABLE.copy()
    key = key.upper()

    counter = collections.Counter()
    for letter in key:
        counter[letter] += 1

    repeats = counter[max(counter, key=counter.get)]

    # Keep repeats sensibly limited (no more then 3)
    if repeats > 3:
        raise Exception(f"Too many repeated characters in the keyword: {repeats} > 3")

    # Build a table with random repeats in it up to max
    for letter in code_table:
        code_table[letter] = [code_table[letter]] + [rand.choice(string.digits) for _ in range(repeats - 1)]

    # Build the substitution for letters we *must* set. The rule is that letters are chosen based on the number of times
    # they're used - i.e. if O occurs twice, then the first usage is position 1, and the second usage is position 2.
    # We already know the maximum number of repeats from above, so all spaces are always populated.
    # IMPORTANT: this has a failure mode of bad codes - i.e. AAAAAA for 123456 would just output the whole pin somewhere
    # against the letter A, which drastically improves the odds (i.e. you have a 1 in 26 chance of just guessing correctly
    # since the whole pin is somewhere on the card).
    set_counter = collections.Counter()
    for digit, letter in zip(code, key):
        code_table[letter][set_counter[letter]] = digit
        set_counter[letter] += 1

    # for digit,letter in zip(code,key):

    return code_table
# --- End of copy -------------------------------------------------------------------------------


def table_rows(table):
    """Format a table the way CodeCard.tableRows does: "A 0 4", one row per letter."""
    return ",".join(f"{letter} {' '.join(digits)}" for letter, digits in table.items())


def tables(rng):
    """Random valid inputs, plus some that the original rejects for too many repeats."""
    cases, rejected = [], []
    while len(cases) < 200:
        salt = "".join(rng.choice(string.ascii_lowercase + string.digits + "!@#") for _ in range(16 + rng.randrange(20)))
        # Every other keyword comes from a few letters, so repeated letters (and rejections) are common.
        alphabet = string.ascii_letters if len(cases) % 2 else rng.choice(["abAB", "xyzXYZ", "pqrst"])
        keyword = "".join(rng.choice(alphabet) for _ in range(1 + rng.randrange(12)))
        code = "".join(rng.choice(string.digits) for _ in range(rng.randrange(len(keyword) + 1)))
        try:
            cases.append({"salt": salt, "code": code, "keyword": keyword,
                          "rows": table_rows(semirandom_table(salt, code, keyword))})
        except Exception as exc:  # The original only raises plain Exceptions.
            if "Too many repeated" in str(exc) and len(rejected) < 20:
                rejected.append({"salt": salt, "code": code, "keyword": keyword})
    return cases, rejected


def pyrandom(seeds):
    """The raw generator: random.Random(bytes) as used above, via getrandbits(32) and _randbelow(10)."""
    out = []
    for seed_hex in seeds:
        r = random.Random(bytes.fromhex(seed_hex))
        out.append({"seed": seed_hex,
                    "bits32": [r.getrandbits(32) for _ in range(700)],
                    "below10": [r._randbelow(10) for _ in range(50)]})
    return out


def main():
    rng = random.Random(20261217)
    cases, rejected = tables(rng)
    data = {
        "generator": "test/testdata/generate_vectors.py",
        "pyrandom": pyrandom(["", "68656c6c6f", "0000616263", "ab" * 32]),
        "tables": cases,
        "rejected": rejected,
    }
    # One entry per line keeps diffs readable.
    sys.stdout.write("{\n")
    for idx, (key, value) in enumerate(data.items()):
        sep = "," if idx < len(data) - 1 else ""
        if isinstance(value, list):
            items = ",\n".join("  " + json.dumps(item) for item in value)
            sys.stdout.write(f" {json.dumps(key)}: [\n{items}\n ]{sep}\n")
        else:
            sys.stdout.write(f" {json.dumps(key)}: {json.dumps(value)}{sep}\n")
    sys.stdout.write("}\n")


if __name__ == "__main__":
    main()
