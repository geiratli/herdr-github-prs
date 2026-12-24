// Pure: a PR's description, ready to show as Markdown. GitHub's allows HTML too, which the card shows as plain text, so
// comments (a template's hints) go, common tags go, and an image becomes a note: nothing in it is ever loaded.
const IMAGE = "\\[Image: open the PR on GitHub to see it\\]";
const PARTS = new RegExp([
  "(^ {0,3}(?:```|~~~)[\\s\\S]*?^ {0,3}(?:```|~~~)[^\\n]*$|`[^`\\n]+`)", // code stays as it is
  "(<!--[\\s\\S]*?-->)",
  "(!\\[[^\\]]*\\](?:\\([^)]*\\)|\\[[^\\]]*\\])|<img\\b[^>]*>)",
  "<(/?)(summary|br|details|p|div|span|a|b|i|em|strong|sub|sup|kbd|code|h[1-6]|picture|source|video|center)\\b[^>]*>",
].join("|"), "gim");

export const cleanBody = (text) => (text ?? "").replace(/\r\n?/g, "\n").replace(PARTS, (all, code, comment, image, end, tag) => {
  if (code) return code;
  if (comment) return "";
  if (image) return IMAGE;
  const name = tag.toLowerCase();
  return name === "summary" ? (end ? "**\n\n" : "\n\n**") : name === "br" ? " " : ["details", "p", "div"].includes(name) || /^h\d$/.test(name) ? "\n\n" : "";
}).trim();
