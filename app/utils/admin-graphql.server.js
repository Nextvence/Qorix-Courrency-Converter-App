// Small wrapper around admin.graphql that unwraps data, surfaces GraphQL errors
// and retries when Shopify throttles the app.
import { SessionNotFoundError } from "@shopify/shopify-app-react-router/server";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const offlineContextLoads = new Map();

export class ShopifyGraphqlError extends Error {
  constructor(
    message,
    {
      throttled = false,
      accessDenied = false,
      status = null,
      sessionUnavailable = false,
    } = {},
  ) {
    super(message);
    this.name = "ShopifyGraphqlError";
    this.throttled = throttled;
    this.accessDenied = accessDenied;
    this.status = status;
    this.sessionUnavailable = sessionUnavailable;
  }
}

function httpStatus(value) {
  return (
    value?.response?.code ?? value?.response?.status ?? value?.status ?? null
  );
}

export function isShopifySessionError(error) {
  return error?.sessionUnavailable || httpStatus(error) === 401;
}

function loadOfflineContext(shop, loadContext) {
  if (!offlineContextLoads.has(shop)) {
    // Both translation runners can share an SDK refresh for the same store.
    const load = loadContext(shop)
      .then((context) => {
        const { session } = context;
        if (!session.accessToken || session.expires?.getTime() <= Date.now()) {
          throw new ShopifyGraphqlError(
            "Shopify's offline access token has expired.",
            { status: 401 },
          );
        }
        return context;
      })
      .catch((error) => {
        const requiresReconnect =
          error instanceof SessionNotFoundError ||
          httpStatus(error) === 401 ||
          error?.response?.body?.error === "invalid_subject_token";
        throw new ShopifyGraphqlError(
          requiresReconnect
            ? "Shopify's offline session needs reauthorization."
            : "Could not load the Shopify offline session. Try again.",
          {
            status: requiresReconnect ? 401 : httpStatus(error),
            sessionUnavailable: true,
          },
        );
      })
      .finally(() => offlineContextLoads.delete(shop));
    offlineContextLoads.set(shop, load);
  }
  return offlineContextLoads.get(shop);
}

/** Resolves the store's offline session before each operation, including after a long AI wait. */
export function createOfflineAdmin(shop, loadContext) {
  return {
    async graphql(query, options) {
      const context = await loadOfflineContext(shop, loadContext);
      let rejection;
      try {
        const response = await context.admin.graphql(query, options);
        if (response.status !== 401) return response;
        rejection = response;
      } catch (error) {
        if (httpStatus(error) !== 401) throw error;
        rejection = error;
      }

      // The SDK can refresh an expired session or load a token saved by another request.
      const latest = await loadOfflineContext(shop, loadContext);
      if (latest.session.accessToken === context.session.accessToken)
        throw rejection;
      return latest.admin.graphql(query, options);
    },
  };
}

function describeError(error) {
  const parts = [error?.message];
  try {
    if (error?.body) parts.push(JSON.stringify(error.body));
  } catch {
    // body is not serializable; the message is enough
  }
  return parts.filter(Boolean).join(" ");
}

function toShopifyError(error) {
  if (error instanceof ShopifyGraphqlError) return error;
  const description = describeError(error);
  const status = httpStatus(error);
  return new ShopifyGraphqlError(error?.message || "Shopify request failed", {
    throttled: status === 429 || /THROTTLED|throttled/.test(description),
    accessDenied: /ACCESS_DENIED|access denied|required access/i.test(
      description,
    ),
    status,
  });
}

export async function adminQuery(
  admin,
  query,
  variables = {},
  { tries = 5 } = {},
) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await admin.graphql(query, { variables, tries: 2 });
      if (response.status === 401 || response.status === 429) throw response;
      const json = await response.json();
      if (json.errors?.length) {
        const message = json.errors.map((error) => error.message).join("; ");
        const codes = json.errors
          .map((error) => error.extensions?.code || "")
          .join(" ");
        throw new ShopifyGraphqlError(message, {
          throttled: codes.includes("THROTTLED"),
          accessDenied: codes.includes("ACCESS_DENIED"),
        });
      }
      return json.data;
    } catch (rawError) {
      const error = toShopifyError(rawError);
      if (!error.throttled || attempt >= tries) throw error;
      await sleep(2_000 * attempt);
    }
  }
}

export function userErrorMessage(userErrors) {
  return (userErrors || []).map((error) => error.message).join("; ");
}
