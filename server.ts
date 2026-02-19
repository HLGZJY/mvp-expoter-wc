import { serve } from "std/http/server.ts";
import { serveDir } from "std/http/file_server.ts";

const distRoot = new URL("./.output/public", import.meta.url).pathname;

console.log("static root:", distRoot);

serve((req) => {
  return serveDir(req, {
    fsRoot: distRoot,
    urlRoot: "",
    showDirListing: false
  });
});
