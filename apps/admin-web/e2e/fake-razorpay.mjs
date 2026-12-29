// A stand-in for Razorpay's API in the end-to-end tests. The app reaches it
// through RAZORPAY_API_URL instead of api.razorpay.com. It creates plans and
// subscriptions and cancels them, as Razorpay's /v1 API does, and lists what
// it was asked for at GET /calls. Checkout itself is stubbed in the browser
// (stubThirdParties in helpers.ts).
import http from "node:http";

const calls = [];
let next = 0;
const id = (prefix) => `${prefix}_e2e${(++next).toString(36).padStart(6, "0")}`;

http
  .createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      const path = new URL(req.url ?? "/", "http://localhost").pathname;
      const send = (status, body) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (req.method === "GET" && path === "/calls") return send(200, calls);
      if (req.method === "GET" && path === "/health") return send(200, { ok: true });

      const body = raw ? JSON.parse(raw) : {};
      calls.push({ method: req.method, path, body });
      if (req.method === "POST" && path === "/v1/plans") {
        return send(200, { id: id("plan"), entity: "plan", ...body });
      }
      if (req.method === "POST" && path === "/v1/subscriptions") {
        return send(200, {
          id: id("sub"),
          entity: "subscription",
          status: "created",
          ...body,
        });
      }
      const cancel = path.match(/^\/v1\/subscriptions\/([^/]+)\/cancel$/);
      if (req.method === "POST" && cancel) {
        return send(200, { id: cancel[1], status: "cancelled" });
      }
      send(400, {
        error: { code: "BAD_REQUEST_ERROR", description: `No fake for ${path}` },
      });
    });
  })
  .listen(Number(process.env.RAZORPAY_FAKE_PORT), "127.0.0.1");
