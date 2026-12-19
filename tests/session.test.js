// Runs bot/scriba.gs against a pretend inbox and spreadsheet: node --test tests/*.js
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const CODE = fs.readFileSync(path.join(__dirname, "../bot/scriba.gs"), "utf8");
const ROLL = ["a@s.org", "b@s.org", "c@s.org", "d@s.org"]; // quorum: 3
const YEAR = new Date().getFullYear();

function senate(mode) {
  const suffix = mode === "live" ? "" : " (test)";
  const tabs = { Roll: ROLL.map(a => [a]), Motions: [["Time"]], Consulta: [["Number"]] };
  const opened = [], replies = [], sent = [], queries = [];
  let inbox = [];
  const sheet = data => ({
    getDataRange: () => ({ getValues: () => data.map(r => r.slice()) }),
    appendRow: r => data.push(r),
    getRange: (row, col) => ({
      setValue: v => { data[row - 1][col - 1] = v; },
      setValues: vs => vs[0].forEach((v, i) => { data[row - 1][col - 1 + i] = v; })
    })
  });
  const world = vm.createContext({
    Logger: { log() {} },
    Session: { getActiveUser: () => ({ getEmail: () => "me@s.org" }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => ({ MODE: mode, SHEET_ID: "x" })[k] }) },
    SpreadsheetApp: { openById: () => ({ getSheetByName: n => {
      opened.push(n);
      return n.endsWith(suffix) ? sheet(tabs[n.slice(0, n.length - suffix.length)]) : null;
    } }) },
    GmailApp: {
      search: q => { queries.push(q); return [{ getMessages: () => inbox }]; },
      sendEmail: (to, subject, text) => sent.push({ to, subject, text })
    }
  });
  vm.runInContext(CODE, world);
  const mail = (from, subject, body) => {
    const m = { unread: true, getFrom: () => from, getSubject: () => subject, getPlainBody: () => body,
      isUnread: () => m.unread, markRead: () => { m.unread = false; }, reply: t => replies.push(t) };
    inbox = [m];
    world.checkSenateInbox();
    return m;
  };
  return { tabs, opened, replies, sent, queries, mail };
}
const act = line => "PATRIBUS CONSCRIPTIS:\r\n\r\n" + line + "\r\n\r\n> ROGO: quoted text";

function toVote(s, subject) {
  s.mail("Ann <A@s.org>", subject, act("ROGO: That we hold a festival."));
  s.mail("b@s.org", "Re: " + subject, act("SECONDO: Aye."));
  s.mail("a@s.org", "Re: " + subject, act("DISCESSIO:"));
}

test("a motion goes from filing to a numbered consultum", () => {
  const s = senate("live");
  toVote(s, "Lex Festi");
  for (const who of ["a", "b"]) s.mail(who + "@s.org", "Re: Lex Festi", act("FAVEO"));
  assert.equal(s.tabs.Motions[1][5], "In Voting");
  s.mail("c@s.org", "RE: Re: Lex Festi", act("ANTIQVO"));
  assert.deepEqual(s.tabs.Motions[1].slice(5, 10), ["Passed", 2, 1, 0, `SC-RPV-${YEAR}-01`]);
  const [number, , markdown] = s.tabs.Consulta[1];
  assert.equal(number, `SC-RPV-${YEAR}-01`);
  for (const part of ["That we hold a festival.", "Proposed by a@s.org", "Seconded by b@s.org", "FAVEO 2, ANTIQVO 1, ABSTINEO 0"]) assert.ok(markdown.includes(part), part);
  assert.ok(!markdown.includes("quoted"));
  assert.ok(s.replies.every(r => r.includes(number)));
});

test("a failed motion leaves no consultum", () => {
  const s = senate("live");
  toVote(s, "Lex Vinum");
  for (const who of ["a", "b", "c"]) s.mail(who + "@s.org", "Re: Lex Vinum", act("ANTIQVO"));
  assert.equal(s.tabs.Motions[1][5], "Failed");
  assert.equal(s.tabs.Consulta.length, 1);
});

test("a senator has one vote, the latest", () => {
  const s = senate("live");
  toVote(s, "Lex Aqua");
  for (const v of ["FAVEO", "FAVEO", "ANTIQVO"]) s.mail("a@s.org", "Re: Lex Aqua", act(v));
  assert.deepEqual(s.tabs.Motions[1].slice(5, 9), ["In Voting", 0, 1, 0]);
});

test("mail from anyone not on the roll is left alone", () => {
  const s = senate("live");
  toVote(s, "Lex Ignis");
  const before = [s.replies.length, s.tabs.Motions.length];
  const m = s.mail("stranger@x.org", "Re: Lex Ignis", act("FAVEO"));
  assert.ok(m.unread);
  assert.deepEqual([s.replies.length, s.tabs.Motions.length], before);
});

test("two motions with one subject stay apart", () => {
  const s = senate("live");
  toVote(s, "Lex Eadem");
  for (const who of ["a", "b", "c"]) s.mail(who + "@s.org", "Lex Eadem", act("FAVEO"));
  toVote(s, "Lex Eadem");
  const motions = s.tabs.Motions.filter(r => r[3] === "ROGO");
  assert.deepEqual(motions.map(r => [r[9], r[5]]), [[`SC-RPV-${YEAR}-01`, "Passed"], [`SC-RPV-${YEAR}-02`, "In Voting"]]);
});

test("no vote counts before voting opens", () => {
  const s = senate("live");
  s.mail("a@s.org", "Lex Cito", act("ROGO: Now."));
  s.mail("b@s.org", "Re: Lex Cito", act("FAVEO"));
  assert.equal(s.tabs.Motions.length, 2);
});

test("a salutation without a command gets the help text", () => {
  const s = senate("live");
  s.mail("a@s.org", "Hm", "PATRIBUS CONSCRIPTIS:\n\nI have a thought.");
  assert.ok(s.replies[0].includes("stands ready to serve"));
});

for (const mode of [null, "test", "Live"]) test(`mode ${mode} never touches the real Senate`, () => {
  const s = senate(mode);
  toVote(s, "Lex Probatio");
  for (const who of ["a", "b", "c"]) s.mail(who + "@s.org", "Lex Probatio", act("FAVEO"));
  assert.equal(s.tabs.Consulta.length, 2);
  assert.equal(s.replies.length, 0);
  assert.ok(s.sent.length && s.sent.every(m => m.to === "me@s.org"));
  assert.ok(s.opened.every(n => n.endsWith(" (test)")));
  assert.ok(s.queries.every(q => q.includes("from:me")));
});
