// Run: node lib/body.test.js
import assert from "node:assert";
import { cleanBody } from "./body.js";

const IMAGE = "\\[Image: open the PR on GitHub to see it\\]";
assert.equal(cleanBody(null), "");
assert.equal(cleanBody("## What\r\n<!-- Say `why`,\nnot how -->\r\n- [x] Tests"), "## What\n\n- [x] Tests");
assert.equal(cleanBody("a ![x](https://x.example/a.png) b <IMG width=3 src='https://x.example/b.png'>"), `a ${IMAGE} b ${IMAGE}`);
assert.equal(cleanBody("<details><summary>More</summary>\n\ntext\n</details>"), "**More**\n\n\n\ntext");
assert.equal(cleanBody("takes <3m for List<String> and <config>"), "takes <3m for List<String> and <config>"); // only tags that format
assert.equal(cleanBody("```html\n<!-- kept --><img src=x>\n```\nand `<br>`"), "```html\n<!-- kept --><img src=x>\n```\nand `<br>`");
console.log("ok");
