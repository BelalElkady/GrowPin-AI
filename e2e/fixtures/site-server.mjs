// A tiny site for the website-reading e2e: a home page linking to /about and /pricing, plus /down
// which answers 500. Only the e2e app server is allowed to fetch it (WEBSITE_FETCH_ALLOW_HOSTS).
import { createServer } from "node:http";

const PORT = 3999;

const page = (title, body) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head>` +
  `<body><main><h1>${title}</h1><p>${body}</p>` +
  `<nav><a href="/about">About</a> <a href="/pricing">Pricing</a></nav></main></body></html>`;

const pages = {
  "/": page(
    "Nile Foods",
    "Nile Foods delivers fresh Egyptian meals to offices and homes across Cairo every day.",
  ),
  "/about": page(
    "About Nile Foods",
    "We started in 2019 with one kitchen and now serve thousands of customers each week.",
  ),
  "/pricing": page(
    "Pricing",
    "Weekly meal plans start at 400 EGP, with free delivery on orders above 1000 EGP.",
  ),
};

createServer((req, res) => {
  const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
  if (path === "/down") {
    res.writeHead(500, { "content-type": "text/plain" }).end("down");
    return;
  }
  const html = pages[path];
  if (!html) {
    res.writeHead(404, { "content-type": "text/plain" }).end("not found");
    return;
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html);
}).listen(PORT, "127.0.0.1");
