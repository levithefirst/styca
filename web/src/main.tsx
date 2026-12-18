import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/fraunces";
import "./styles.css";
import { Layout } from "./components/Layout";
import { RouterProvider, useRouter } from "./router";
import { Landing } from "./pages/Landing";
import { Judges } from "./pages/Judges";
import { Try } from "./pages/Try";
import { Proof } from "./pages/Proof";
import { Docs } from "./pages/Docs";
import { NotFound, Privacy, Terms } from "./pages/Legal";

function Routes() {
  const { path } = useRouter();
  const p = path.replace(/\/+$/, "") || "/";
  switch (p) {
    case "/":
      return <Landing />;
    case "/judges":
      return <Judges />;
    case "/try":
      return <Try />;
    case "/proof":
      return <Proof />;
    case "/docs":
      return <Docs />;
    case "/privacy":
      return <Privacy />;
    case "/terms":
      return <Terms />;
    default:
      return <NotFound />;
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider>
      <Layout>
        <Routes />
      </Layout>
    </RouterProvider>
  </StrictMode>,
);
