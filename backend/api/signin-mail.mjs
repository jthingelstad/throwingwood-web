// The sign-in mail (API.md "Accounts"): the link and the six-digit code, in plain text
// and in HTML dressed as the game's home (the new look, web 3.1; docs/CLIENT.md "The new
// look"): "The park". A sky band with the game's logo and the home's speech bubble, a
// tree line, then mown grass with one paper card on it: a 3 px ink line, round 14 px
// corners, a hard 5 px ink shadow, the title in Londrina Solid, one marigold SIGN IN with
// ink type in capitals, and the code large in a white box. A dark green foot carries the
// site's name.
//
// Built for mail readers, not browsers: tables for layout, every style inline. One
// thing is fetched, the site's and the same for every mail, so it tells nobody who
// opened which mail: the logo (public/mail/logo.png, a 640 by 320 copy of the game's
// art/opening.png, drawn at 320 by 160). A reader that blocks pictures shows the logo's
// alt text in heavy type on the sky. No web font (Jamie, 2026-12-20): the display type
// names Londrina Solid first, for a reader that has it, and is Arial Black elsewhere. No
// tracking, no other picture. The <style> block adds only what inline styles cannot
// say: a narrow screen, and a dark palette (night sky, dark grass, a dark card with a wood line)
// for readers that honour prefers-color-scheme (Apple Mail, iOS) or Outlook.com's
// data-ogsc/data-ogsb attributes. A reader that inverts on its own (Gmail's app) gets the
// light mail inverted, which stays legible because every colour is set on an element,
// never left to the default. Outlook on Windows draws no rounded corners or shadows: the
// card is still a paper box with an ink line.
//
// The code is written as two spans with no space between them, so it copies (and iOS
// offers it to the code field) as six digits while it reads as two groups of three.

export const MAIL_LOGO = "https://throwingwood.com/mail/logo.png";

// Each colour by name: [light, dark]. An element wearing a colour as a background
// (bg), type (c), line (bd) or hard shadow (sh5, sh3) carries the class that swaps in
// the dark value.
export const MAIL_COLOURS = {
  sky: ["#9ecdec", "#1b2a40"],
  trees: ["#4a8a32", "#24411b"],
  grass: ["#5fa43c", "#2c4d22"],
  foot: ["#3d6b2a", "#1c3316"],
  card: ["#f7f0de", "#241d15"],
  bubble: ["#ffffff", "#241d15"],
  field: ["#ffffff", "#16130f"],
  ink: ["#16130f", "#16130f"],
  line: ["#16130f", "#c79a58"],
  text: ["#16130f", "#f7f0de"],
  muted: ["#5b4a2c", "#ecd09a"],
  marigold: ["#f2b705", "#f2b705"],
  paper: ["#f7f0de", "#ecd09a"],
};

const DISPLAY = `'Londrina Solid','Arial Black','Helvetica Neue',Helvetica,Arial,sans-serif`;
const BODY = `Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif`;

const escape = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const KINDS = {
  bg: (v) => `background:${v}`,
  c: (v) => `color:${v}`,
  bd: (v) => `border-color:${v}`,
  sh5: (v) => `box-shadow:5px 5px 0 ${v}`,
  sh3: (v) => `box-shadow:3px 3px 0 ${v}`,
};

// ` class=".." style=".."` from specs: "bg:sky", "c:text", "bd:line", "sh5:line",
// "cls:name", or plain CSS
function a(...specs) {
  const cls = [];
  let style = "";
  for (const spec of specs) {
    const m = /^(bg|c|bd|sh5|sh3|cls):([a-z-]+)$/.exec(spec);
    if (!m) {
      style += `${spec};`;
      continue;
    }
    const [, kind, name] = m;
    if (kind === "cls") {
      cls.push(name);
      continue;
    }
    const pair = MAIL_COLOURS[name];
    if (!pair) throw new Error(`no colour ${name}`);
    cls.push(`tw-${kind}-${name}`);
    style += `${KINDS[kind](pair[0])};`;
  }
  return `${cls.length ? ` class="${cls.join(" ")}"` : ""} style="${style}"`;
}

// a layout table; `fit` keeps it as narrow as its content, centred
function table(attrs, rows, { fit = false } = {}) {
  const size = fit ? ` align="center"` : ` width="100%"`;
  const base = `border-collapse:separate;border-spacing:0;${fit ? "margin:0 auto;" : "width:100%;"}`;
  return `<table role="presentation"${size} cellpadding="0" cellspacing="0" border="0"${attrs.replace('style="', `style="${base}`)}>${rows}</table>`;
}

// the dark palette, a rule a class, for every colour that changes: all of them for a
// reader that asks for dark; Outlook.com marks the backgrounds and the type it darkens
function darkRules(prefix = "", kinds = Object.keys(KINDS)) {
  const rules = [];
  for (const [name, [light, dark]] of Object.entries(MAIL_COLOURS)) {
    if (light === dark) continue;
    for (const kind of kinds)
      rules.push(
        `${prefix}.tw-${kind}-${name} { ${KINDS[kind](dark)} !important; }`,
      );
  }
  return rules.join("\n");
}

// All copy comes from these templates. Neither a locale supplied by a caller
// nor a stored preference is interpolated into markup.
const copy = {
  en: {
    subject: "Sign in to Throwing Wood",
    greeting: "Hej! Here is your way in.",
    link: "Sign in to Throwing Wood with this link:",
    orCode: "Or type this code:",
    button: "Sign in",
    instructions:
      "Tap the button to sign in. Or type the code where you asked for it.",
    yourCode: "Your code",
    preview: (code) => `Your code is ${code}. It works for 15 minutes, once.`,
    validity:
      "The link and the code work once, for 15 minutes. Asking again replaces them.",
    buttonValidity:
      "The button and the code work once, for 15 minutes. Asking again replaces them.",
    ignore:
      "Did not ask to sign in? Ignore this mail: nothing happens without it.",
    fallback: "Button not working? Open this link:",
  },
  sv: {
    subject: "Logga in på Throwing Wood",
    greeting: "Hej! Så här loggar du in.",
    link: "Följ länken för att logga in på Throwing Wood.",
    orCode: "Eller ange koden",
    button: "Logga in",
    instructions:
      "Tryck på knappen för att logga in eller ange koden där du begärde den.",
    yourCode: "Din kod",
    preview: (code) =>
      `Din kod är ${code}. Den gäller en gång inom 15 minuter.`,
    validity:
      "Länken och koden gäller för en inloggning inom 15 minuter. Om du ber om en ny kod ersätts båda.",
    ignore:
      "Bad du inte om att logga in? Då kan du bortse från det här meddelandet.",
    fallback: "Fungerar inte knappen? Öppna den här länken.",
  },
  de: {
    subject: "Bei Throwing Wood anmelden",
    greeting: "Hallo! So meldest du dich an.",
    link: "Melde dich über diesen Link bei Throwing Wood an.",
    orCode: "Oder gib diesen Code ein",
    button: "Anmelden",
    instructions:
      "Tippe auf die Schaltfläche oder gib den Code dort ein, wo du ihn angefordert hast.",
    yourCode: "Dein Code",
    preview: (code) =>
      `Dein Code ist ${code}. Er gilt einmal innerhalb von 15 Minuten.`,
    validity:
      "Link und Code gelten für eine Anmeldung innerhalb von 15 Minuten. Wenn du einen neuen Code anforderst, werden beide ersetzt.",
    ignore:
      "Du hast keine Anmeldung angefordert? Dann ignoriere diese Nachricht.",
    fallback: "Funktioniert die Schaltfläche nicht? Öffne diesen Link.",
  },
  es: {
    subject: "Iniciar sesión en Throwing Wood",
    greeting: "¡Hej! Ya puedes iniciar sesión.",
    link: "Usa este enlace para iniciar sesión en Throwing Wood.",
    orCode: "O ingresa este código:",
    button: "Iniciar sesión",
    instructions:
      "Toca el botón para iniciar sesión o ingresa el código donde lo solicitaste.",
    yourCode: "Tu código",
    preview: (code) =>
      `Tu código es ${code}. Puedes usarlo una sola vez en los próximos 15 minutos.`,
    validity:
      "Puedes iniciar sesión una sola vez con el enlace o el código en los próximos 15 minutos. Si pides otro código, se reemplazarán ambos.",
    ignore: "¿No solicitaste iniciar sesión? Puedes ignorar este correo.",
    fallback: "¿No funciona el botón? Abre este enlace.",
  },
};

export function signinMail({ link, code, language }) {
  if (!/^[0-9]{6}$/.test(code)) throw new Error("the code is six digits");
  const first = code.slice(0, 3);
  const last = code.slice(3);
  const spaced = `${first} ${last}`;
  const lang =
    typeof language === "string" && Object.hasOwn(copy, language)
      ? language
      : "en";
  const words = copy[lang];
  const { subject, ignore } = words;
  const text = [
    words.greeting,
    "",
    words.link,
    "",
    link,
    "",
    `${words.orCode} ${spaced}`,
    "",
    words.validity,
    ignore,
    "",
    "Kubb: Throwing Wood",
    "https://throwingwood.com",
  ].join("\n");

  const href = escape(link);
  const bubble = table(
    a(
      "bg:bubble",
      "bd:line",
      "sh3:line",
      "border-width:3px;border-style:solid;border-radius:12px",
    ),
    `<tr><td${a("c:text", `padding:10px 18px 8px;font-family:${DISPLAY};font-weight:900;font-size:22px;line-height:1.1`)}>${words.greeting}</td></tr>`,
    { fit: true },
  );
  const tail = table(
    a(),
    `<tr><td${a("bd:line", "width:0;height:0;border-style:solid;border-width:12px 10px 0 10px;border-left-color:transparent;border-right-color:transparent;font-size:0;line-height:0")}></td></tr>`,
    { fit: true },
  );
  const button = table(
    a(),
    `<tr><td align="center"${a("bg:marigold", "bd:line", "sh5:line", "border-width:3px;border-style:solid;border-radius:8px")}><a href="${href}"${a("cls:tw-button", "c:ink", `display:block;padding:16px 20px 14px;font-family:${DISPLAY};font-weight:900;font-size:28px;line-height:1;letter-spacing:0.02em;text-transform:uppercase;text-decoration:none`)}>${words.button}</a></td></tr>`,
  );
  const codeBox = table(
    a(
      "bg:field",
      "bd:line",
      "border-width:3px;border-style:solid;border-radius:8px",
    ),
    `<tr><td align="center"${a("cls:tw-code", "c:text", `padding:12px 10px 10px;font-family:${BODY};font-weight:800;font-size:44px;line-height:1.1;letter-spacing:0.08em;font-variant-numeric:tabular-nums`)}><span>${first}</span><span style="padding-left:0.3em;">${last}</span></td></tr>`,
  );
  const card = table(
    a(
      "bg:card",
      "bd:line",
      "sh5:line",
      "border-width:3px;border-style:solid;border-radius:14px",
    ),
    `<tr><td class="tw-inner" style="padding:26px 24px 22px;font-family:${BODY};">
<h1${a("cls:tw-title", "c:text", `margin:0 0 10px;font-family:${DISPLAY};font-weight:900;font-size:34px;line-height:1.05`)}>${subject}</h1>
<p${a("c:text", "margin:0 0 20px;font-size:17px;line-height:1.5")}>${words.instructions}</p>
${button}
<p${a("c:muted", "margin:24px 0 8px;font-size:15px;line-height:1.4")}>${words.yourCode}</p>
${codeBox}
<p${a("c:muted", "margin:20px 0 0;font-size:15px;line-height:1.5")}>${words.buttonValidity ?? words.validity} ${ignore}</p>
</td></tr>`,
  );

  const html = `<!DOCTYPE html>
<html lang="${lang}" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${subject}</title>
<style>
:root { color-scheme: light dark; supported-color-schemes: light dark; }
body { margin: 0; padding: 0; }
@media (max-width: 560px) {
  .tw-pad { padding-left: 14px !important; padding-right: 14px !important; }
  .tw-inner { padding-left: 18px !important; padding-right: 18px !important; }
  .tw-title { font-size: 30px !important; }
  .tw-code { font-size: 38px !important; }
}
@media (prefers-color-scheme: dark) {
${darkRules()}
}
${darkRules("[data-ogsb] ", ["bg"])}
${darkRules("[data-ogsc] ", ["c", "bd"])}
</style>
</head>
<body${a("bg:grass", "margin:0;padding:0;-webkit-text-size-adjust:100%")}>
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;opacity:0;">${words.preview(spaced)}</div>
${table(
  a("bg:sky"),
  `<tr><td align="center"${a("bg:sky", "padding:28px 20px 0")}>
<img src="${MAIL_LOGO}" width="320" height="160" alt="Throwing Wood"${a("c:text", "display:block;width:320px;max-width:100%;height:auto;margin:0 auto;border:0;outline:none;text-decoration:none;font-family:'Arial Black',Helvetica,Arial,sans-serif;font-weight:900;font-size:26px;line-height:1.15")}>
${table(a(), `<tr><td style="padding:14px 0 0;">${bubble}</td></tr>\n<tr><td style="padding:0 0 26px;font-size:0;line-height:0;">${tail}</td></tr>`, { fit: true })}
</td></tr>
<tr><td${a("bg:trees", "height:10px;font-size:0;line-height:0")}>&#8203;</td></tr>`,
)}
${table(
  a("bg:grass"),
  `<tr><td align="center" class="tw-pad" style="padding:28px 16px 32px;">
${table(a("max-width:520px"), `<tr><td>\n${card}\n</td></tr>`)}
<p${a("c:text", `margin:22px auto 0;max-width:520px;font-family:${BODY};font-size:14px;line-height:1.5;word-break:break-all`)}>${words.fallback} <a href="${href}"${a("c:text", "text-decoration:underline")}>${href}</a></p>
</td></tr>`,
)}
${table(
  a("bg:foot"),
  `<tr><td align="center"${a("c:paper", `padding:16px 20px 18px;font-family:${BODY};font-size:14px;line-height:1.5`)}>Kubb: Throwing Wood &middot; <a href="https://throwingwood.com"${a("c:paper", "text-decoration:underline")}>throwingwood.com</a></td></tr>`,
)}
</body>
</html>
`;
  return { subject, text, html };
}
