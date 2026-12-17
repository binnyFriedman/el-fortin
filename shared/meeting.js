/* The group meeting the Hebrew page promises a link for.
   The join URL is MEETING_URL, never written here: it is a secret because
   the room should not be guessable from the repository. */

export const MEETING = {
  startsAt: "2026-12-28T19:30:00+02:00",
  whenHe: "יום שני, 28 בדצמבר 2026, 19:30 (שעון ישראל)",
  fromName: "אוריאל נַבֶּל",
  fromEmail: "uriel.nabel@elfortincapital.com",
  replyTo: "uriel.nabel@elfortincapital.com",
};

/* The Hebrew desk is the only page that offers this meeting. */
export function isMeetingSignup(page) {
  let path;
  try {
    path = new URL(page).pathname;
  } catch {
    return false;
  }
  path = path.replace(/\/+$/, "") || "/";
  return path === "/index-he" || path === "/index-he.html";
}

/* https only. Anything else is treated as "no link yet". */
export function meetingUrl(value) {
  try {
    const url = new URL(String(value || "").trim());
    if (url.protocol !== "https:") return "";
    return url.toString();
  } catch {
    return "";
  }
}

/* The confirmation and the morning reminder.
   Null unless this lead is a meeting sign-up and a real https link is configured. */
export function meetingMail(lead, url) {
  const link = meetingUrl(url);
  if (!lead?.email || !isMeetingSignup(lead.page) || !link) return null;

  const confirmation = letter(lead.name, link, {
    subject: "הקישור למפגש — אל פורטין, 28 בדצמבר",
    intro: "המקום שלכם שמור למפגש האונליין עם אוריאל.",
  });
  const reminder = letter(lead.name, link, {
    subject: "היום ב־19:30: המפגש עם אוריאל",
    intro: "תזכורת למפגש האונליין היום.",
  });

  return {
    to: lead.email,
    startsAt: MEETING.startsAt,
    url: link,
    replyTo: MEETING.replyTo,
    from: { email: MEETING.fromEmail, name: MEETING.fromName },
    confirmation,
    reminder,
  };
}

function letter(name, link, { subject, intro }) {
  const text = [
    `שלום ${name},`,
    "",
    intro,
    "",
    MEETING.whenHe,
    link,
    "",
    "ללא עלות. מפגש קבוצתי. בלי התחייבות.",
    "",
    "אוריאל נַבֶּל",
    "אל פורטין",
  ].join("\n");

  const html = [
    `<div dir="rtl" style="font-family:Georgia,serif;font-size:16px;line-height:1.5;color:#1c130e">`,
    `<p>שלום ${escapeHtml(name)},</p>`,
    `<p>${escapeHtml(intro)}</p>`,
    `<p>${escapeHtml(MEETING.whenHe)}<br><a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>`,
    `<p>ללא עלות. מפגש קבוצתי. בלי התחייבות.</p>`,
    `<p>אוריאל נַבֶּל<br>אל פורטין</p>`,
    `</div>`,
  ].join("");

  return { subject, text, html };
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char]));
}
