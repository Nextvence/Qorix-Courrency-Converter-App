import assert from "node:assert/strict";
import test from "node:test";

test("the Shopify SDK refreshes and stores an expired offline session once for concurrent requests", async (t) => {
  const shop = "refresh-test.myshopify.com";
  let refreshRequests = 0;
  const tokensSent = [];

  // The isolated test process loads the SDK after installing this transport.
  t.mock.method(global, "fetch", async (url, options) => {
    const { hostname, pathname } = new URL(url);
    assert.equal(hostname, shop);
    if (pathname === "/admin/oauth/access_token") {
      const body = JSON.parse(options.body);
      assert.equal(body.grant_type, "refresh_token");
      assert.equal(body.refresh_token, "original-refresh");
      refreshRequests += 1;
      return Response.json({
        access_token: "renewed-access",
        expires_in: 3600,
        refresh_token: "rotated-refresh",
        refresh_token_expires_in: 86_400,
        scope: "write_translations",
      });
    }

    assert.match(pathname, /\/admin\/api\/.*\/graphql\.json$/);
    const token = new Headers(options.headers).get("X-Shopify-Access-Token");
    tokensSent.push(token);
    return Response.json({ data: { shop: { name: "Example" } } });
  });

  const { ApiVersion, LogSeverity, Session, shopifyApp } =
    await import("@shopify/shopify-app-react-router/server");
  const { adminQuery, createOfflineAdmin } =
    await import("../app/utils/admin-graphql.server.js");
  let stored = new Session({
    id: `offline_${shop}`,
    shop,
    state: "",
    isOnline: false,
    scope: "write_translations",
    accessToken: "expired-access",
    expires: new Date(Date.now() - 1_000),
    refreshToken: "original-refresh",
    refreshTokenExpires: new Date(Date.now() + 86_400_000),
  });
  const shopify = shopifyApp({
    apiKey: "test-app",
    apiSecretKey: "test-secret",
    appUrl: "https://example.com",
    apiVersion: ApiVersion.April26,
    future: { expiringOfflineAccessTokens: true },
    logger: { level: LogSeverity.Error },
    sessionStorage: {
      loadSession: async (id) => (id === stored.id ? stored : undefined),
      storeSession: async (session) => {
        stored = session;
        return true;
      },
    },
  });

  const admins = Array.from({ length: 2 }, () =>
    createOfflineAdmin(shop, shopify.unauthenticated.admin),
  );
  const results = await Promise.all(
    admins.map((admin) => adminQuery(admin, "{ shop { name } }")),
  );
  assert.deepEqual(results, Array(2).fill({ shop: { name: "Example" } }));
  assert.equal(refreshRequests, 1);
  assert.deepEqual(tokensSent, ["renewed-access", "renewed-access"]);
  assert.equal(stored.refreshToken, "rotated-refresh");
});
