import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLoaderData,
  useNavigation,
} from "react-router";
import SupportBox from "./components/essentials/SupportBox";
import Loader from "./components/essentials/Loader";

export const loader = async () => {
  return {
    apiKey: process.env.SHOPIFY_API_KEY || "",
  };
};

export default function App() {
  const { apiKey } = useLoaderData() || {};
  const navigation = useNavigation();
  const isNavigating = navigation.state !== "idle";

  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <meta name="shopify-api-key" content={apiKey} />
        <link rel="preconnect" href="https://cdn.shopify.com/" />
        <link
          rel="stylesheet"
          href="https://cdn.shopify.com/static/fonts/inter/v4/styles.css"
        />
        <script src="https://cdn.shopify.com/shopifycloud/app-bridge.js"></script>
        <Meta />
        <Links />
        <style
          dangerouslySetInnerHTML={{
            __html: `
              body.is-navigating [class*="tawk"],
              body.is-navigating #tawk-bubble-container,
              body.is-navigating iframe[src*="tawk"],
              body.is-navigating div[id*="tawk"] {
                display: none !important;
                visibility: hidden !important;
                opacity: 0 !important;
                pointer-events: none !important;
              }
            `,
          }}
        />
      </head>
      <body className={isNavigating ? "is-navigating" : undefined}>
        <Outlet />
        {isNavigating && <Loader text="Loading..." />}
        <ScrollRestoration />
        <Scripts />
        {!isNavigating && <SupportBox isNavigating={isNavigating} />}
      </body>
    </html>
  );
}
