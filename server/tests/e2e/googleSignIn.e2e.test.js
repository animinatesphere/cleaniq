// Continue with Google: start → Google → callback → one-time code → login, for the website and the app.
// Google itself is faked; everything on our side is real (routes, accounts, tokens).
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.FRONTEND_URL = "https://www.cleaniqservices.com";
require("../../utils/emailService").sendEmail = async () => true;
const Customer = require("../../models/Customer");

let mongod, server, base, googleSays;
const realFetch = global.fetch;
const idToken = (p) => `x.${Buffer.from(JSON.stringify({ iss: "https://accounts.google.com", aud: "cid", email_verified: true, ...p })).toString("base64url")}.y`;

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  global.fetch = async (url, opts) => {
    if (String(url).startsWith("https://oauth2.googleapis.com/token")) {
      assert.match(String(opts.body), /client_secret=secret/);
      return { ok: true, json: async () => ({ id_token: idToken(googleSays) }) };
    }
    return realFetch(url, opts);
  };
  const app = express();
  app.use(express.json());
  app.use("/api/customer-auth", require("../../routes/customer-auth"));
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://localhost:${server.address().port}/api/customer-auth`;
});
test.after(async () => { global.fetch = realFetch; server.close(); await mongoose.disconnect(); await mongod.stop(); });

const go = async (path) => {
  const r = await realFetch(base + path, { redirect: "manual" });
  return new URL(r.headers.get("location"));
};
const signIn = async (to, next) => {
  const google = await go(`/google/start?to=${to}&next=${encodeURIComponent(next || "")}`);
  assert.equal(google.host, "accounts.google.com");
  assert.equal(google.searchParams.get("redirect_uri"), "https://api.cleaniqservices.com/api/customer-auth/google/callback");
  return go(`/google/callback?code=abc&state=${encodeURIComponent(google.searchParams.get("state"))}`);
};
const exchange = (code) => realFetch(base + "/google/exchange", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });

test("not switched on yet: back to login with a message", async () => {
  delete process.env.GOOGLE_LOGIN_CLIENT_ID;
  const back = await go("/google/start?to=web");
  assert.equal(back.pathname, "/account/login");
  assert.match(back.searchParams.get("googleError"), /isn't switched on/);
  process.env.GOOGLE_LOGIN_CLIENT_ID = "cid";
  process.env.GOOGLE_LOGIN_CLIENT_SECRET = "secret";
});

test("new customer signs up on the website and lands on the page they came from", async () => {
  googleSays = { sub: "g1", email: "New.Person@Gmail.com", given_name: "New", family_name: "Person" };
  const back = await signIn("web", "/booking?step=3");
  assert.equal(back.origin + back.pathname, "https://www.cleaniqservices.com/account/login");
  assert.equal(back.searchParams.get("returnTo"), "/booking?step=3");
  const r = await exchange(back.searchParams.get("google"));
  assert.equal(r.status, 200);
  const { token, customer } = await r.json();
  assert.equal(customer.email, "new.person@gmail.com");
  assert.equal(customer.firstName, "New");
  assert.equal(jwt.verify(token, process.env.JWT_SECRET).email, "new.person@gmail.com");
  const saved = await Customer.findOne({ email: "new.person@gmail.com" });
  assert.equal(saved.googleId, "g1");
  assert.ok(saved.passwordHash.length > 20, "random password hash, never readable");
  assert.equal((await exchange(back.searchParams.get("google"))).status, 400, "code works once only");
});

test("existing customer logs in from the app with the same email", async () => {
  await Customer.create({ firstName: "Jo", lastName: "Bloggs", email: "jo@test.uk", passwordHash: "x" });
  googleSays = { sub: "g2", email: "jo@test.uk", name: "Jo B" };
  const back = await signIn("app");
  assert.equal(back.protocol, "cleaniqcustomer:");
  const { customer } = await (await exchange(back.searchParams.get("google"))).json();
  assert.equal(customer.firstName, "Jo", "their own account, not a new one");
  assert.equal(await Customer.countDocuments({ email: "jo@test.uk" }), 1);
});

test("refuses unverified emails, other sites and bad links", async () => {
  googleSays = { sub: "g3", email: "x@y.com", email_verified: false };
  assert.match((await signIn("web")).searchParams.get("googleError"), /isn't verified/);
  googleSays = { sub: "g4", email: "x@y.com", aud: "someone-else" };
  assert.match((await signIn("web")).searchParams.get("googleError"), /didn't match/);
  googleSays = { sub: "g5", email: "z@y.com" };
  assert.equal((await signIn("web", "https://evil.example/x")).searchParams.get("returnTo"), "/account/dashboard");
  assert.equal((await signIn("web", "//evil.example")).searchParams.get("returnTo"), "/account/dashboard");
  assert.match((await go("/google/callback?code=abc&state=forged")).searchParams.get("googleError"), /expired/);
  assert.equal((await exchange("made-up")).status, 400);
});
