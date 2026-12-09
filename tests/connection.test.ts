import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { handle } from "../apex-systems/lib/handler.js";
import { ApexSystemError, apexSession, checkConnection } from "../lib/apex-systems";

// A wrong connection must never look like a finding. The mock of Apex's systems runs in-process behind a stubbed fetch;
// each test can swap in "something else" answering at the configured address.
process.env.APEX_SYSTEMS_URL = "http://apex.test";
process.env.APEX_SYSTEMS_TOKEN = "test-token";
process.env.APEX_SYSTEMS_LATENCY = "0";
const apex = (input: RequestInfo | URL, init?: RequestInit) => handle(new Request(input, init));
const otherSite = async () => new Response("<html>Not here</html>", { status: 404, headers: { "content-type": "text/html" } });
const unreachable = async () => { throw new TypeError("fetch failed"); };

describe("connection to Apex's systems", () => {
  afterEach(() => { globalThis.fetch = apex as typeof fetch; });

  test("the right address and token pass the check", async () => {
    globalThis.fetch = apex as typeof fetch;
    assert.equal((await checkConnection()).ok, true);
  });

  test("another site at the address fails the check with a reason", async () => {
    globalThis.fetch = otherSite as typeof fetch;
    const result = await checkConnection();
    assert.equal(result.ok, false);
    assert.match(!result.ok ? result.reason : "", /isn't Apex's systems/);
  });

  test("a refused token fails the check", async () => {
    // The in-process mock reads the same variable, so send a different token on the wire instead.
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      if (headers.has("authorization")) headers.set("authorization", "Bearer wrong-token");
      return apex(input, { ...init, headers });
    }) as typeof fetch;
    const result = await checkConnection();
    assert.equal(result.ok, false);
    assert.match(!result.ok ? result.reason : "", /refused/);
  });

  test("no answer at all fails the check", async () => {
    globalThis.fetch = unreachable as typeof fetch;
    const result = await checkConnection();
    assert.equal(result.ok, false);
    assert.match(!result.ok ? result.reason : "", /can't be reached/);
  });

  test("a real 'no such record' still reads as missing", async () => {
    globalThis.fetch = apex as typeof fetch;
    assert.equal(await apexSession("normal").material("RM-DOES-NOT-EXIST"), null);
  });

  test("a 404 from a wrong address is an error, never an empty or missing record", async () => {
    globalThis.fetch = otherSite as typeof fetch;
    const session = apexSession("normal");
    await assert.rejects(session.qualifications("FG-420-EU"), ApexSystemError);
    await assert.rejects(session.material("RM-CI-17"), ApexSystemError);
  });
});
