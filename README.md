# Scriba Senatus 🪶

The ceremonial mail bot of the digital Senate of the Res Publica Vaporwave. It
reads motions and votes from a Gmail inbox, keeps them in a Google Sheet, and
replies in the Roman manner. The procedure is
[`constitution/lex-orationis.md`](constitution/lex-orationis.md).

The Senate is dormant. This version has passed its tests and has not been
installed yet.

## A session

Every act starts with the salutation, then one command on its own line:

```
PATRIBUS CONSCRIPTIS:

ROGO: That we hold a festival in the forum.
```

| Command | Effect |
|---|---|
| `ROGO:` | proposes a motion, which gets a number such as `SC-RPV-2027-01` |
| `SECONDO:` | seconds it |
| `DISCESSIO:` | opens the vote |
| `FAVEO`, `ANTIQVO`, `ABSTINEO` | for, against, abstain; a senator's latest vote counts |

Reply in the motion's thread. Once half the roll plus one have voted, the result
is declared, and a passed motion is written out as Markdown in the Consulta tab.
Mail from anyone not on the roll gets no reply and stays unread.

## Installing it

1. Make a spreadsheet with the tabs `Roll (test)`, `Motions (test)` and
   `Consulta (test)`, and the same three without `(test)`. Give the Motions and
   Consulta tabs a heading row. Put one senator's address per row in column A of
   the Roll tabs.
2. Paste `bot/scriba.gs` into an Apps Script project, replacing what is there.
3. Set the script property `SHEET_ID` to the spreadsheet's id.
4. Add a timer for `checkSenateInbox`.

It starts in test mode: it reads only mail you send yourself and replies only to
you. For the real Senate, set the script property `MODE` to `live`.

## Tests

`node --test tests/*.js` runs whole sessions against a pretend inbox and sheet.
