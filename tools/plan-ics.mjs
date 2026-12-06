// Generuje plan-gr2.ics (kalendarz zajęć) z assets/plan.js.
// Uruchom po każdej zmianie PLAN.days:  node tools/plan-ics.mjs
// Plik leży w katalogu głównym, więc GitHub Pages podaje go jako text/calendar —
// iPhone (webcal://) i Kalendarz Google subskrybują go i same pobierają zmiany.
import { writeFileSync } from "node:fs";
import { PLAN, planClasses } from "../assets/plan.js";

const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
// Linie dłuższe niż 75 bajtów zawijamy (RFC 5545), licząc bajty UTF-8.
const fold = (line) => {
  const out = []; let cur = "", len = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (len + b > (out.length ? 74 : 75)) { out.push(cur); cur = ""; len = 0; }
    cur += ch; len += b;
  }
  out.push(cur);
  return out.join("\r\n ");
};
const dt = (date, hm) => date.replace(/-/g, "") + "T" + hm.split(":").map((x) => x.padStart(2, "0")).join("") + "00";
const stamp = PLAN.updated.replace(/-/g, "") + "T000000Z";

const lines = [
  "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//J-Learner//Plan zajęć//PL", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
  "X-WR-CALNAME:" + esc("Plan · " + PLAN.title), "X-WR-TIMEZONE:Europe/Warsaw",
  "REFRESH-INTERVAL;VALUE=DURATION:PT12H", "X-PUBLISHED-TTL:PT12H",
  "BEGIN:VTIMEZONE", "TZID:Europe/Warsaw",
  "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "TZNAME:CEST", "DTSTART:19700329T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
  "BEGIN:STANDARD", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "TZNAME:CET", "DTSTART:19701025T030000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
  "END:VTIMEZONE",
];
for (const c of planClasses()) {
  const kind = (c.lecture ? "Wykład " : "Ćwiczenia ") + c.no;
  lines.push(
    "BEGIN:VEVENT",
    "UID:" + c.date + "-" + c.from.replace(":", "") + "-" + c.key + "@j-learner-web",
    "DTSTAMP:" + stamp,
    "DTSTART;TZID=Europe/Warsaw:" + dt(c.date, c.from),
    "DTEND;TZID=Europe/Warsaw:" + dt(c.date, c.to),
    "SUMMARY:" + esc((c.off ? "ODWOŁANE: " : "") + c.subject + " · " + kind),
    "LOCATION:" + esc(c.room),
    "DESCRIPTION:" + esc(kind + " · " + c.who + (c.note ? "\n" + c.note : "")),
    "STATUS:" + (c.off ? "CANCELLED" : "CONFIRMED"),
    "TRANSP:" + (c.off ? "TRANSPARENT" : "OPAQUE"),
    "END:VEVENT",
  );
}
lines.push("END:VCALENDAR");
writeFileSync(new URL("../plan-gr2.ics", import.meta.url), lines.map(fold).join("\r\n") + "\r\n");
console.log("plan-gr2.ics:", planClasses().length, "zajęć");
