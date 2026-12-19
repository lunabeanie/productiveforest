import { test } from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_WHITELIST,
  domainOf,
  isWhitelisted,
} from "../src/core/whitelist.js";

test("domainOf returns the lowercased host of http(s) URLs", () => {
  assert.equal(domainOf("https://github.com/user/repo"), "github.com");
  assert.equal(domainOf("http://Docs.Google.com/document/d/1"), "docs.google.com");
  assert.equal(domainOf("https://github.com:8443/x"), "github.com", "port stripped");
  assert.equal(domainOf("https://en.wikipedia.org./wiki/X"), "en.wikipedia.org", "trailing dot stripped");
});

test("domainOf rejects non-web URLs and junk", () => {
  assert.equal(domainOf("chrome://extensions"), null);
  assert.equal(domainOf("chrome-extension://abc/src/newtab/newtab.html"), null);
  assert.equal(domainOf("file:///C:/x.html"), null);
  assert.equal(domainOf("about:blank"), null);
  assert.equal(domainOf("not a url"), null);
  assert.equal(domainOf(""), null);
  assert.equal(domainOf(undefined), null);
});

test("isWhitelisted matches exact domains and subdomains", () => {
  assert.ok(isWhitelisted("https://github.com/anthropics"));
  assert.ok(isWhitelisted("https://gist.github.com/x"), "subdomain counts");
  assert.ok(isWhitelisted("https://docs.google.com/document/d/1"));
});

test("isWhitelisted does not over-match sibling or parent domains", () => {
  // docs.google.com is whitelisted; bare google.com and siblings are not.
  assert.equal(isWhitelisted("https://google.com/search?q=x"), false);
  assert.equal(isWhitelisted("https://mail.google.com/"), false);
  // A domain that merely *contains* a listed one as a substring must not match.
  assert.equal(isWhitelisted("https://notgithub.com/"), false);
  assert.equal(isWhitelisted("https://github.com.evil.test/"), false);
});

test("isWhitelisted handles the *.wikipedia.org wildcard", () => {
  assert.ok(isWhitelisted("https://en.wikipedia.org/wiki/Forest"));
  assert.ok(isWhitelisted("https://de.wikipedia.org/wiki/Wald"));
  assert.ok(isWhitelisted("https://wikipedia.org/"), "bare apex counts too");
});

test("isWhitelisted is case-insensitive and rejects non-web URLs", () => {
  assert.ok(isWhitelisted("https://GitHub.com/X"));
  assert.equal(isWhitelisted("chrome://newtab"), false);
  assert.equal(isWhitelisted("chrome-extension://abc/page.html"), false);
});

test("isWhitelisted accepts a custom list", () => {
  assert.equal(isWhitelisted("https://example.com/", ["example.com"]), true);
  assert.equal(isWhitelisted("https://example.com/", []), false);
  assert.equal(isWhitelisted("https://github.com/", ["example.com"]), false);
});

test("the default whitelist contains the outline's starter set", () => {
  for (const d of ["docs.google.com", "github.com", "notion.so", "*.wikipedia.org"]) {
    assert.ok(DEFAULT_WHITELIST.includes(d), `${d} present`);
  }
});

