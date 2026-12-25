import * as chai from "chai";
import { describe, it } from "mocha";
import * as fs from "fs";
import * as path from "path";

const expect = chai.expect;

// A page without a UTF-8 charset reads the bundles as Latin-1: a non-ASCII character in a regular expression then
// breaks the whole script ("Range out of order in character class"). Write such characters as \uXXXX escapes.
describe("Bundles", () => {
  const dir = path.resolve("build");
  const bundles = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.min\.js$/.test(f)) : [];
  for (const file of bundles) {
    it(`${file} holds only ASCII characters`, () => {
      const text = fs.readFileSync(path.join(dir, file), "utf-8");
      const match = /[^\x00-\x7F]/.exec(text);
      expect(match ? text.substring(Math.max(0, match.index - 60), match.index + 20) : null).to.equal(null);
    });
  }
});
