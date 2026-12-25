import * as chai from "chai";
import { describe, it } from "mocha";

import { escapePowerShellString, powerShellLiteralAssignment } from "../../packages/yasqe/src/sparql.js";

const expect = chai.expect;

describe("PowerShell command", () => {
  it("escapes double-quoted strings", () => {
    expect(escapePowerShellString('a"b$c`d')).to.equal('a`"b`$c``d');
  });

  it("puts the query in a single-quoted here-string", () => {
    const query = 'SELECT $this ?label WHERE {\n  $this rdfs:label ?label .\n  FILTER(?label != "$(x)")\n}';
    expect(powerShellLiteralAssignment("query", query)).to.deep.equal([
      "$query = @'",
      "SELECT $this ?label WHERE {",
      "  $this rdfs:label ?label .",
      '  FILTER(?label != "$(x)")',
      "}",
      "'@",
    ]);
  });

  it('keeps a line that starts with "@ inside the here-string', () => {
    const lines = powerShellLiteralAssignment("query", 'SELECT * {\n"@\n}');
    expect(lines[0]).to.equal("$query = @'");
    expect(lines[lines.length - 1]).to.equal("'@");
    expect(lines).to.include('"@');
  });

  it("uses quoted lines when a line would end the here-string", () => {
    const lines = powerShellLiteralAssignment("update", "INSERT DATA {\n'@ it's\n}");
    expect(lines).to.deep.equal(["$update = @(", "    'INSERT DATA {'", "    '''@ it''s'", "    '}'", ') -join "`n"']);
  });

  it("splits Windows line endings", () => {
    expect(powerShellLiteralAssignment("query", "a\r\nb")).to.deep.equal(["$query = @'", "a", "b", "'@"]);
  });
});
