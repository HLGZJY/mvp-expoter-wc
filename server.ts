import { serve } from "std/http/server.ts";
import { serveDir } from "std/http/file_server.ts";

const url = new URL("./.output/public", import.meta.url);
let distRoot = decodeURIComponent(url.pathname);

// On Windows the file URL pathname starts with a leading '/': '/C:/path',
// which causes an invalid fs path like '\\C:\...'. Remove the leading
// slash when running on Windows.
if (Deno.build.os === "windows" && distRoot.startsWith("/") && distRoot[2] === ":") {
  distRoot = distRoot.slice(1);
}

console.log("static root:", distRoot);

// in-memory store: session id -> cookie string from mp.weixin.qq.com
const cookieStore = new Map<string, string>();

// 读取 index.html（如果存在）以支持 SPA 回退
// 确保 base URL 有结尾斜杠，否则相对解析会回退到上层目录
const baseHref = url.href.endsWith("/") ? url.href : url.href + "/";
const indexUrl = new URL("index.html", baseHref);
let indexPath = decodeURIComponent(indexUrl.pathname);
if (Deno.build.os === "windows" && indexPath.startsWith("/") && indexPath[2] === ":") {
  indexPath = indexPath.slice(1);
}
let indexHtml: string | null = null;
try {
  indexHtml = await Deno.readTextFile(indexPath);
  console.log("index.html loaded");
} catch (_err) {
  console.log("index.html not found; SPA fallback disabled");
}

// 支持通过环境变量或命令行参数指定端口
function getPort(): number {
  // 支持 --port=XXXX
  const portArg = Deno.args.find((a) => a.startsWith("--port="));
  if (portArg) {
    const p = Number(portArg.split("=")[1]);
    if (!Number.isNaN(p)) return p;
  }
  const envPort = Deno.env.get("PORT");
  if (envPort && !Number.isNaN(Number(envPort))) return Number(envPort);
  return 8000;
}

const port = getPort();

serve(async (req) => {
  try {
    const url = new URL(req.url);

    // Proxy /api/login/* to mp.weixin.qq.com endpoints
    if (url.pathname.startsWith('/api/login')) {
      // determine our proxy session id (if any) from client cookie
      const incomingCookie = req.headers.get('cookie') || '';
      const cookieMap = Object.fromEntries(incomingCookie.split(';').map(s => s.trim()).filter(Boolean).map(s => s.split('=').map(decodeURIComponent)) );
      const proxySid = cookieMap['mp_proxy_sid'];
      // resolve mp cookie: prefer stored cookie for this proxy session, otherwise use raw incoming cookie
      const cookie = (proxySid && cookieStore.get(proxySid)) ? cookieStore.get(proxySid)! : incomingCookie;

      // route mapping
      if (url.pathname === '/api/login/getqrcode' && req.method === 'GET') {
        const target = `https://mp.weixin.qq.com/cgi-bin/scanloginqrcode?action=getqrcode&random=${Date.now()}`;
        const r = await fetch(target, { method: 'GET', headers: { Referer: 'https://mp.weixin.qq.com/', Cookie: cookie } });
        const body = await r.arrayBuffer();
        return new Response(body, { status: r.status, headers: r.headers });
      }

      if (url.pathname === '/api/login/scan' && req.method === 'GET') {
        const target = 'https://mp.weixin.qq.com/cgi-bin/scanloginqrcode?action=ask&token=&lang=zh_CN&f=json&ajax=1';
        const r = await fetch(target, { method: 'GET', headers: { Referer: 'https://mp.weixin.qq.com/', Cookie: cookie } });
        const body = await r.text();
        return new Response(body, { status: r.status, headers: r.headers });
      }

      if (url.pathname.startsWith('/api/login/session/') && req.method === 'POST') {
        const sessionid = url.pathname.split('/').pop() || '';
        const bodyObj = new URLSearchParams({
          userlang: 'zh_CN',
          redirect_url: '',
          login_type: '3',
          sessionid: sessionid || '',
          token: '',
          lang: 'zh_CN',
          f: 'json',
          ajax: '1',
        }).toString();
        const r = await fetch('https://mp.weixin.qq.com/cgi-bin/bizlogin?action=startlogin', {
          method: 'POST',
          body: bodyObj,
          headers: { Referer: 'https://mp.weixin.qq.com/', Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
        });
        const body = await r.text();

        // capture Set-Cookie from mp and store it under our proxy session id
        const setCookie = r.headers.get('set-cookie');
        if (setCookie) {
          cookieStore.set(sessionid, setCookie);
        }

        // return response but also set a proxy cookie so client sends session id in subsequent requests
        const headers = new Headers(r.headers);
        // set our own proxy cookie (HttpOnly to avoid JS access)
        headers.set('set-cookie', `mp_proxy_sid=${encodeURIComponent(sessionid)}; Path=/; HttpOnly`);
        return new Response(body, { status: r.status, headers });
      }

      if (url.pathname === '/api/login/bizlogin' && req.method === 'POST') {
        // forward form body if present, otherwise send defaults
        let bodyText = '';
        try { bodyText = await req.text(); } catch (_) { bodyText = ''; }
        const r = await fetch('https://mp.weixin.qq.com/cgi-bin/bizlogin?action=login', {
          method: 'POST',
          body: bodyText || new URLSearchParams({
            userlang: 'zh_CN',
            redirect_url: '',
            cookie_forbidden: '0',
            cookie_cleaned: '0',
            plugin_used: '0',
            login_type: '3',
            token: '',
            lang: 'zh_CN',
            f: 'json',
            ajax: '1',
          }).toString(),
          headers: { Referer: 'https://mp.weixin.qq.com/', Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
        });
        const body = await r.text();

        // capture Set-Cookie from mp and store it (or update) under current proxy session
        const setCookie = r.headers.get('set-cookie');
        if (proxySid && setCookie) {
          cookieStore.set(proxySid, setCookie);
        }

        const headers = new Headers(r.headers);
        // return without modifying cookies in response (mp's Set-Cookie will be in original headers)
        return new Response(body, { status: r.status, headers });
      }

      // unknown api path
      return new Response('Not Found', { status: 404 });
    }

    // serve static files
    const resp = await serveDir(req, {
      fsRoot: distRoot,
      urlRoot: "",
      showDirListing: false,
    });

    // SPA fallback to index.html when missing
    if (resp.status === 404 && req.method === "GET" && indexHtml) {
      return new Response(indexHtml, { headers: { "content-type": "text/html; charset=utf-8" } });
    }
    return resp;
  } catch (e) {
    console.error(e);
    return new Response('Internal Server Error', { status: 500 });
  }
}, { port });
