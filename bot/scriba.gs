/**
 * Scriba Senatus: reads motions and votes from mail, keeps them in a Google
 * Sheet, and answers in the manner of the Senate. The procedure it follows is
 * constitution/lex-orationis.md.
 *
 * Script properties:
 *   SHEET_ID  the spreadsheet that holds the tabs below
 *   MODE      "live" for the real Senate. Anything else is test mode, which
 *             uses the "(test)" tabs, reads only mail the running user sent,
 *             and writes back only to the running user.
 *
 * Tabs ("Motions (test)" and so on in test mode):
 *   Roll      the Censor's roll: one senator's email address per row, column A
 *   Motions   the log; see COL
 *   Consulta  passed motions: number, date, Markdown
 */

const COL = { time: 0, sender: 1, subject: 2, command: 3, body: 4, status: 5, faveo: 6, antiqvo: 7, abstineo: 8, number: 9 };
const VOTES = ["FAVEO", "ANTIQVO", "ABSTINEO"];
const INBOX_QUERY = 'is:unread {"PATRIBUS CONSCRIPTIS" subject:AUXILIUM subject:OPEM}';

function isLive() {
  return PropertiesService.getScriptProperties().getProperty("MODE") === "live";
}

function tab(name) {
  const id = PropertiesService.getScriptProperties().getProperty("SHEET_ID");
  if (!id) throw new Error("Set the script property SHEET_ID.");
  const full = isLive() ? name : name + " (test)";
  const sheet = SpreadsheetApp.openById(id).getSheetByName(full);
  if (!sheet) throw new Error('The spreadsheet has no tab named "' + full + '".');
  return sheet;
}

/** Runs on a timer. */
function checkSenateInbox() {
  Logger.log("Scriba Senatus, " + (isLive() ? "LIVE" : "TEST") + " mode");
  const roll = senators();
  const query = isLive() ? INBOX_QUERY : INBOX_QUERY + " from:me";
  GmailApp.search(query).forEach(thread =>
    thread.getMessages().filter(msg => msg.isUnread()).forEach(msg => {
      // Mail from anyone not on the roll is left alone: no reply, still unread.
      if (roll.indexOf(address(msg.getFrom())) === -1) return;
      handleSenateMessage(msg);
      msg.markRead();
    })
  );
}

function handleSenateMessage(msg) {
  const body = msg.getPlainBody();
  const act = parseAct(body);

  if (!act.command) {
    const asked = /AUXILIUM|OPEM/i.test(msg.getSubject());
    if (act.invoked || asked) reply(msg, helpMessage());
    return;
  }

  const sender = address(msg.getFrom());
  const subject = plainSubject(msg.getSubject());

  if (act.command === "ROGO") {
    const number = nextNumber();
    logRow(sender, subject, "ROGO", body, "Proposed", number);
    reply(msg, "📜 Scriba Senatus acknowledges your ROGO, entered as " + number + ". Awaiting SECONDO:");
    return;
  }

  const motion = openMotion(subject);
  if (!motion) {
    reply(msg, "⚠️ No open motion bears the subject “" + subject + "”. Reply in the thread of the motion you mean.");
    return;
  }

  if (act.command === "SECONDO") {
    setStatus(motion, "Seconded");
    logRow(sender, subject, "SECONDO", body, "", motion.number);
    reply(msg, "📣 SECONDO received for " + motion.number + ". Debate may now commence.");
  } else if (act.command === "DISCESSIO") {
    setStatus(motion, "In Voting");
    logRow(sender, subject, "DISCESSIO", body, "", motion.number);
    reply(msg, "🗳️ DISCESSIO received for " + motion.number + ". Senators may cast their votes with FAVEO, ANTIQVO, or ABSTINEO.");
  } else if (motion.status !== "In Voting") {
    reply(msg, "⚠️ Voting on " + motion.number + " is not open.");
  } else {
    logRow(sender, subject, act.command, body, "", motion.number);
    reply(msg, "🗳️ Vote recorded on " + motion.number + ": " + act.command);
    concludeIfQuorum(motion);
  }
}

/** The first command on a line of its own, if the Senate was addressed first. */
function parseAct(body) {
  let invoked = false;
  for (const raw of body.split(/\r\n|\r|\n/)) {
    const line = raw.trim().toUpperCase();
    if (!invoked) {
      invoked = line.startsWith("PATRIBUS CONSCRIPTIS");
      continue;
    }
    const proposal = line.match(/^(ROGO|SECONDO|DISCESSIO):/);
    if (proposal) return { invoked, command: proposal[1] };
    if (VOTES.indexOf(line) !== -1) return { invoked, command: line };
  }
  return { invoked, command: null };
}

/** Counts each senator's latest vote, and declares the result once a quorum has voted. */
function concludeIfQuorum(motion) {
  const latest = {};
  rows().forEach(row => {
    if (row[COL.number] === motion.number && VOTES.indexOf(row[COL.command]) !== -1) latest[row[COL.sender]] = row[COL.command];
  });
  const tally = VOTES.map(v => Object.keys(latest).filter(s => latest[s] === v).length);
  const sheet = tab("Motions");
  sheet.getRange(motion.row, COL.faveo + 1, 1, 3).setValues([tally]);

  // Lex Orationis 3.3: half the roll plus one must vote; most votes carries.
  if (tally[0] + tally[1] + tally[2] < Math.ceil(senators().length * 0.5 + 1)) return;
  const status = tally[0] > tally[1] ? "Passed" : "Failed";
  setStatus(motion, status);
  if (status === "Passed") tab("Consulta").appendRow([motion.number, new Date(), consultum(motion, tally, new Date())]);
  GmailApp.sendEmail(Session.getActiveUser().getEmail(), "Senate Vote Result: " + motion.number,
    "🧾 Voting concluded. " + motion.number + " " + status + " with " + tally[0] + " FAVEO / " + tally[1] + " ANTIQVO / " + tally[2] + " ABSTINEO.");
}

/** A passed motion as Markdown. */
function consultum(motion, tally, date) {
  const second = rows().filter(r => r[COL.number] === motion.number && r[COL.command] === "SECONDO")[0];
  const text = motion.body.split(/\r\n|\r|\n/).filter(l => !/^\s*(PATRIBUS CONSCRIPTIS|>)/i.test(l)).join("\n").trim();
  return [
    "# " + motion.number + ": " + motion.subject, "",
    text.replace(/^ROGO:\s*/i, ""), "",
    "- Proposed by " + motion.sender,
    "- Seconded by " + (second ? second[COL.sender] : "no one on record"),
    "- FAVEO " + tally[0] + ", ANTIQVO " + tally[1] + ", ABSTINEO " + tally[2],
    "- Passed " + date.toISOString().slice(0, 10), ""
  ].join("\n");
}

/** The latest motion with this subject that has not been decided. */
function openMotion(subject) {
  const all = rows();
  for (let i = all.length - 1; i >= 0; i--) {
    const r = all[i];
    if (r[COL.command] === "ROGO" && r[COL.number] && plainSubject(r[COL.subject]) === subject &&
        r[COL.status] !== "Passed" && r[COL.status] !== "Failed") {
      return { row: i + 2, number: r[COL.number], subject, sender: r[COL.sender], body: r[COL.body], status: r[COL.status] };
    }
  }
  return null;
}

/** SC-RPV-<year>-<nn>, counting from the highest already given this year. */
function nextNumber() {
  const prefix = "SC-RPV-" + new Date().getFullYear() + "-";
  const used = rows().map(r => String(r[COL.number] || "")).filter(n => n.startsWith(prefix)).map(n => parseInt(n.slice(prefix.length), 10));
  return prefix + String(Math.max(0, ...used) + 1).padStart(2, "0");
}

function senators() {
  return tab("Roll").getDataRange().getValues().map(r => address(String(r[0]))).filter(a => a.indexOf("@") !== -1);
}

/** The Motions rows below the heading. */
function rows() {
  return tab("Motions").getDataRange().getValues().slice(1);
}

function logRow(sender, subject, command, body, status, number) {
  tab("Motions").appendRow([new Date(), sender, subject, command, body, status, "", "", "", number]);
}

function setStatus(motion, status) {
  tab("Motions").getRange(motion.row, COL.status + 1).setValue(status);
}

function reply(msg, text) {
  if (isLive()) msg.reply(text);
  else GmailApp.sendEmail(Session.getActiveUser().getEmail(), "[Scriba test] " + msg.getSubject(), text);
}

function address(from) {
  const inside = from.match(/<([^>]+)>/);
  return (inside ? inside[1] : from).trim().toLowerCase();
}

function plainSubject(subject) {
  return subject.replace(/^(\s*(re|fwd?)\s*:\s*)+/i, "").trim();
}

function helpMessage() {
  return [
    "PATRIBUS CONSCRIPTIS:", "",
    "📜 Scriba Senatus stands ready to serve.", "",
    "To submit a valid motion, begin your message body with:", "",
    "  PATRIBUS CONSCRIPTIS:", "",
    "And follow it with a command phrase on its own line, such as:", "",
    "  ROGO: That we hold a festival in the forum.", "",
    "Other recognized commands include:", "",
    "  SECONDO:", "  DISCESSIO:", "  FAVEO / ANTIQVO / ABSTINEO", "",
    "May your words find form in the voice of the Senate."
  ].join("\n");
}
