// Tests src/codecard.js against the original Python implementation's output
// (testdata/vectors.json, made by testdata/generate_vectors.py) and node:crypto, and checks that
// the built pages still work.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { build } from "../build.mjs";

const vectors = JSON.parse(readFileSync(new URL("testdata/vectors.json", import.meta.url), "utf8"));
const source = readFileSync(new URL("../src/codecard.js", import.meta.url), "utf8");

// load runs a copy of codecard.js in its own context, as a browser would, and returns CodeCard.
function load(script = source) {
  const context = vm.createContext({});
  vm.runInContext(script, context);
  return context.CodeCard;
}

// seeded returns a deterministic randBelow(n) source.
function seeded(CodeCard, seed) {
  const r = new CodeCard.PyRandom(seed);
  return (n) => r.randBelow(n);
}

const rows = (CodeCard, salt, code, keyword) => CodeCard.tableRows(CodeCard.semiRandomTable(salt, code, keyword)).join(",");

test("SHA-256 and SHA-512 match node:crypto", () => {
  const CodeCard = load();
  const messages = ["", "abc", "héllo wörld ✓ 🔑", ...[55, 56, 63, 64, 111, 112, 127, 128, 300].map((n) => "x".repeat(n))];
  for (const message of messages) {
    for (const algorithm of ["sha256", "sha512"]) {
      const want = createHash(algorithm).update(message, "utf8").digest("hex");
      const got = Buffer.from(CodeCard[algorithm](CodeCard.utf8(message))).toString("hex");
      assert.equal(got, want, `${algorithm}(${JSON.stringify(message)})`);
    }
  }
});

test("PyRandom matches CPython's random.Random(bytes)", () => {
  const CodeCard = load();
  for (const { seed, bits32, below10 } of vectors.pyrandom) {
    const r = new CodeCard.PyRandom([...Buffer.from(seed, "hex")]);
    assert.deepEqual(bits32.map(() => r.getRandBits(32)), bits32, `seed ${JSON.stringify(seed)}: getrandbits(32)`);
    assert.deepEqual(below10.map(() => r.randBelow(10)), below10, `seed ${JSON.stringify(seed)}: _randbelow(10)`);
  }
});

test("encoded tables match the Python implementation", () => {
  const CodeCard = load();
  // The default salt, hand-picked cases from the original tests.
  const cases = [
    ["1337code8Ackz0rs", "1234", "word", "A 0,B 1,C 2,D 4,E 4,F 5,G 6,H 7,I 8,J 9,K 0,L 1,M 2,N 3,O 2,P 5,Q 6,R 3,S 8,T 9,U 4,V 6,W 1,X 0,Y 9,Z 3"],
    ["1337code8Ackz0rs", "42", "Zyzzyva", "A 0 3 1,B 1 4 0,C 2 6 5,D 3 6 1,E 4 4 6,F 5 7 4,G 6 8 5,H 7 8 2,I 8 4 8,J 9 3 1,K 0 9 1,L 1 5 5,M 2 0 2,N 3 8 9,O 4 3 5,P 5 2 5,Q 6 9 6,R 7 4 4,S 8 7 0,T 9 5 1,U 0 6 7,V 0 2 8,W 0 7 7,X 4 7 6,Y 2 3 5,Z 4 3 5"],
  ];
  for (const [salt, code, keyword, want] of cases) assert.equal(rows(CodeCard, salt, code, keyword), want, keyword);
  for (const { salt, code, keyword, rows: want } of vectors.tables) {
    assert.equal(rows(CodeCard, salt, code, keyword), want, JSON.stringify({ salt, code, keyword }));
  }
  for (const { salt, code, keyword } of vectors.rejected) {
    assert.throws(() => CodeCard.semiRandomTable(salt, code, keyword), /Too many repeated characters/, keyword);
  }
});

test("encoded tables reject invalid input", () => {
  const CodeCard = load();
  const salt = CodeCard.DEFAULT_SALT;
  const cases = [
    ["short", "1234", "word", /at least 16 bytes/],
    [salt, "12345", "word", /at least as long as the code/],
    [salt, "1234", "aaaa", /Too many repeated characters/],
    [salt, "", "", /only contain the letters/],
    [salt, "1234", "w0rd", /only contain the letters/],
    [salt, "12a4", "word", /only contain the digits/],
  ];
  for (const [s, code, keyword, want] of cases) assert.throws(() => CodeCard.semiRandomTable(s, code, keyword), want, keyword);
});

test("encoded tables decode back to the code", () => {
  const CodeCard = load();
  const code = "314159";
  const keyword = "papaya";
  const table = CodeCard.semiRandomTable("a-sufficiently-long-salt", code, keyword);
  const seen = {};
  const decoded = [...keyword.toUpperCase()].map((letter) => {
    seen[letter] = (seen[letter] || 0) + 1;
    return table[letter.charCodeAt(0) - 65][seen[letter] - 1];
  });
  assert.equal(decoded.join(""), code);
});

test("random tables use every digit at least twice", () => {
  const CodeCard = load();
  const tableRows = CodeCard.tableRows(CodeCard.randomTable(seeded(CodeCard, [1, 2, 3])));
  assert.equal(tableRows.length, 26);
  const counts = {};
  tableRows.forEach((row, idx) => {
    assert.match(row, /^[A-Z] [0-9]$/);
    assert.equal(row[0], String.fromCharCode(65 + idx));
    counts[row[2]] = (counts[row[2]] || 0) + 1;
  });
  for (const digit of "0123456789") assert.ok(counts[digit] >= 2, `digit ${digit} used ${counts[digit]} times`);
});

test("random salts are valid salts", () => {
  const CodeCard = load();
  const salt = CodeCard.randomSalt(seeded(CodeCard, [4, 5, 6]));
  assert.match(salt, /^[A-Za-z0-9]{24}$/);
  assert.doesNotThrow(() => CodeCard.semiRandomTable(salt, "1234", "word"));
});

test("built pages inline a working script", async () => {
  const { unminified, minified, site } = await build("v1.2.3-test");
  for (const [name, page] of Object.entries({ unminified, minified, site })) {
    assert.ok(!page.includes("codecard.js\""), `${name}: still loads codecard.js`);
    assert.ok(page.includes('<meta name="code-card-version" content="v1.2.3-test">'), `${name}: no version`);
    const scripts = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
    assert.equal(scripts.length, 2, `${name}: script count`);
    const CodeCard = load(scripts[0]);
    for (const { salt, code, keyword, rows: want } of vectors.tables.slice(0, 20)) {
      assert.equal(rows(CodeCard, salt, code, keyword), want, `${name}: ${keyword}`);
    }
    // The page script needs a DOM to run: check it at least still compiles.
    assert.doesNotThrow(() => new vm.Script(scripts[1]), `${name}: page script`);
  }
  assert.ok(minified.length < unminified.length * 0.7, "minified page is not much smaller");
  // Only the GitHub Pages copy carries the banner pointing at the release file.
  const banner = /class="?hosted-banner/;
  assert.match(site, banner);
  assert.match(site, /releases\/latest\/download\/code-card\.html/);
  assert.doesNotMatch(minified, banner);
  assert.doesNotMatch(unminified, banner);
});
